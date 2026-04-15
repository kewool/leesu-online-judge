# 운영 배포

이 프로젝트의 로컬 `docker-compose.yml`은 개발/검증용이다. 운영 배포는 `infra/deploy/docker-compose.blue-green.yml`과 `scripts/deploy/*`를 사용한다.

## 목표

- `web`과 `api`는 프록시 뒤에서 blue/green 슬롯으로 무정지 전환
- 이전 슬롯은 바로 내리지 않고 남겨서 즉시 롤백 가능
- DB 변경 배포는 `expand -> app deploy -> backfill -> contract` 순서로만 진행
- 자동 배포는 위험한 contract migration을 기본 차단

## 기본 원칙

1. 운영에서는 `db push`를 쓰지 않는다.
2. 운영 스키마 변경은 반드시 `prisma migrate` SQL 파일로 관리한다.
3. 자동 배포는 additive/expand migration만 허용한다.
4. 컬럼 삭제, 타입 변경, `SET NOT NULL`, rename, table drop은 같은 배포에서 하지 않는다.
5. contract migration은 새 코드가 충분히 안정화된 뒤 별도 배포에서 수행한다.

## Zero-downtime 절차

1. CI에서 빌드, 테스트, migration safety check를 통과시킨다.
2. `npm run deploy:blue-green` 실행
3. 스크립트가 다음 순서로 수행한다.
   - migration safety check
   - `migrate deploy`
   - 비활성 슬롯 blue/green 서비스 기동
   - healthcheck 통과 대기
   - Nginx upstream 스위치
   - 이전 슬롯 유지
4. 스모크 테스트 확인 후 `npm run deploy:cleanup`
5. 문제 있으면 `npm run deploy:rollback`

## DB 변경 배포 규칙

### 허용되는 expand 단계

- nullable column 추가
- 새 table 추가
- 새 index 추가
- 새 enum value 추가
- 코드에서 old/new 둘 다 읽을 수 있는 상태의 dual-read
- 코드에서 old/new 둘 다 쓰는 dual-write

### 별도 contract 단계로 미루는 변경

- 기존 column 삭제
- `NOT NULL` 강제
- column rename
- type 변경
- enum/type/table drop
- 기존 경로만 읽는 old code가 깨지는 변경

## 권장 배포 예시

### 예: 필드 추가

1. expand migration: nullable column 추가
2. 배포 1: 새 코드가 old/new 모두 읽고 새 column에도 기록
3. backfill job 실행
4. 배포 2: 읽기 경로를 새 column으로 완전 전환
5. contract migration: old column 제거

### 예: 필드 삭제

1. 배포 1: old field를 더 이상 읽지 않도록 코드 수정
2. 충분히 관찰
3. contract migration 배포에서만 제거

## 명령어

```bash
npm run deploy:check
npm run deploy:blue-green
npm run deploy:rollback
npm run deploy:cleanup
```

contract migration이 포함된 배포를 강제로 허용해야 하면 아래처럼 명시적으로만 실행한다.

```bash
npm run deploy:blue-green -- --allow-contract
```

## 전제 조건

- 운영 호스트에 Docker Compose v2
- `PLATFORM_NETWORK_NAME`으로 앱이 접근할 공용 네트워크 존재
- DB/Redis/MinIO/Judge0는 별도 고정 인프라 또는 외부 매니지드 서비스
- GitHub Actions 배포는 self-hosted runner 기준
