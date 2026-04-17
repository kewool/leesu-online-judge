# AWS Infra Bootstrap

현재 운영 인프라의 실제 구성을 기준으로 정리한 문서다.  
리전은 `ap-northeast-2`, 도메인은 `loj.kr`, `www.loj.kr`, `api.loj.kr`를 사용한다.

## 전체 구조

```text
Cloudflare
  -> AWS ALB (public)
    -> ECS Fargate / web
    -> ECS Fargate / api

ECS Fargate / api
  -> ECS Fargate / orchestrator (Service Connect: orchestrator:4010)

ECS Fargate / orchestrator
  -> ECS EC2 / judge0-server (Service Connect: judge0-server:2358)
  -> Valkey / judge queue
  -> PostgreSQL / oj_main, oj_judge
  -> S3 / problems, submissions

ECS EC2 / judge0-server
  -> PostgreSQL / judge0
  -> Valkey / judge0 redis

ECS EC2 / judge0-worker
  -> PostgreSQL / judge0
  -> Valkey / judge0 redis
```

## 도메인 / 엣지

- DNS / 프록시: `Cloudflare`
- TLS 인증서: `ACM`
- ALB:
  - 이름: `loj-prod-alb`
  - 스키마: `internet-facing`
  - 서브넷:
    - `loj-prod-public-a`
    - `loj-prod-public-b`
  - 보안 그룹: `loj-prod-sg-alb`

### ALB 리스너 / 규칙

- `HTTP : 80`
  - 전부 `HTTPS : 443`으로 `301` 리디렉션
- `HTTPS : 443`
  - 기본 대상 그룹: `loj-prod-tg-web`
  - 우선순위 규칙:
    - `host = api.loj.kr` -> `loj-prod-tg-api`

### 대상 그룹

- `loj-prod-tg-web`
  - 타입: `IP`
  - 포트: `3000`
  - 헬스체크: `/`
- `loj-prod-tg-api`
  - 타입: `IP`
  - 포트: `4000`
  - 헬스체크: `/health`

## 네트워크

### VPC

- `loj-prod-vpc`
- CIDR: `10.0.0.0/16`

### 서브넷

- public
  - `loj-prod-public-a`
  - `loj-prod-public-b`
- app
  - `loj-prod-app-a`
  - `loj-prod-app-b`
- judge
  - `loj-prod-judge-a`
  - `loj-prod-judge-b`
- data
  - `loj-prod-data-a`
  - `loj-prod-data-b`

### 라우팅

- public subnet
  - Internet Gateway 경유
- app / judge subnet
  - NAT Gateway 경유 아웃바운드
- data subnet
  - 외부 직접 노출 없음

## 애플리케이션 플레인

### ECS 클러스터

- app cluster: `loj-prod-app-cluster`
- judge cluster: `loj-prod-judge-cluster`

### app cluster 서비스

- `web`
  - 실행: ECS Fargate
  - 컨테이너 포트: `3000`
  - 공개: ALB 뒤
  - 보안 그룹: `loj-prod-sg-web`
- `api`
  - 실행: ECS Fargate
  - 컨테이너 포트: `4000`
  - 공개: ALB 뒤
  - 보안 그룹: `loj-prod-sg-api`
- `orchestrator`
  - 실행: ECS Fargate
  - 컨테이너 포트: `4010`
  - 비공개 내부 서비스
  - 보안 그룹: `loj-prod-sg-orchestrator`
  - Service Connect:
    - namespace: `loj-internal`
    - DNS: `orchestrator`
    - endpoint: `http://orchestrator:4010`

### judge cluster 서비스

- `judge0-server`
  - 실행: ECS on EC2
  - privileged container
  - 포트: `2358`
  - 비공개 내부 서비스
  - 보안 그룹: `loj-prod-sg-judge`
  - Service Connect:
    - namespace: `loj-internal`
    - DNS: `judge0-server`
    - endpoint: `http://judge0-server:2358`
- `judge0-worker`
  - 실행: ECS on EC2
  - privileged container
  - 포트 노출 없음
  - 보안 그룹: `loj-prod-sg-judge`

## 데이터 플레인

### RDS PostgreSQL

- 인스턴스: `loj-prod-rds`
- 엔진: `PostgreSQL 17`
- 보안 그룹: `loj-prod-sg-rds`
- 현재 사용 DB:
  - `oj_main`
  - `oj_judge`
  - `judge0`

### ElastiCache Valkey

- app redis: `loj-prod-redis-app`
  - 용도: API/app 캐시
  - 보안 그룹: `loj-prod-sg-redis-app`
- judge redis: `loj-prod-redis-judge`
  - 용도: orchestrator queue / lock / judge orchestration
  - 보안 그룹: `loj-prod-sg-redis-judge`
- judge0 redis: `loj-prod-redis-judge0`
  - 용도: Judge0 server/worker 내부 큐

### S3

- `loj-prod-problems-404740456631-ap-northeast-2-an`
  - 문제 자산, 테스트케이스 번들
- `loj-prod-submissions-404740456631-ap-northeast-2-an`
  - 제출 원문 / 산출물

### ECR

- `loj/web`
- `loj/api`
- `loj/orchestrator`
- `loj/judge0-server`
- `loj/judge0-worker`

## 내부 서비스 연결 규칙

- web -> api
  - 공개 도메인 사용
  - `https://api.loj.kr`
- api -> orchestrator
  - Service Connect 사용
  - `http://orchestrator:4010`
- orchestrator -> judge0-server
  - Service Connect 사용
  - `http://judge0-server:2358`

## IAM / 시크릿

### IAM 역할

- `loj-prod-ecs-task-execution-role`
  - ECR pull
  - CloudWatch Logs
  - Secrets Manager 읽기
- `loj-prod-api-task-role`
  - app S3 접근
- `loj-prod-orchestrator-task-role`
  - app S3 접근
- `loj-prod-judge-ec2-role`
  - judge EC2 인스턴스 역할

### Secrets Manager

- `loj-prod-web-env`
- `loj-prod-api-env`
- `loj-prod-orchestrator-env`
- `loj-prod-judge0-env`

## CloudWatch 로그 그룹

- `/ecs/loj-prod-web`
- `/ecs/loj-prod-api`
- `/ecs/loj-prod-orchestrator`
- `/ecs/loj-prod-judge0-server`
- `/ecs/loj-prod-judge0-worker`

## 현재 배포 방식

### ECS 앱 배포

앱 플레인 배포는 로컬에서 아래 스크립트로 수행한다.

```bash
npm run deploy:ecs -- --tag <image-tag>
```

이 스크립트는 아래를 자동으로 수행한다.

1. `web`, `api`, `orchestrator` Docker build
2. ECR push
3. ECS task definition 새 revision 등록
4. one-off ECS migration task 실행
5. `orchestrator -> api -> web` 순서로 서비스 업데이트
6. 안정화 대기

관련 문서:

- [aws-ecs-deploy.md](./aws-ecs-deploy.md)
- [aws-ecs-migrate.md](./aws-ecs-migrate.md)

### 주의

- 현재 `deploy:ecs`는 **ECS 자동 롤링 배포**다.
- CodeDeploy 기반의 진짜 ECS 블루그린 배포는 아직 아니다.

## 운영 메모

- 문제 태그는 기존 태그 선택 방식으로 관리한다.
- 새 태그 생성은 관리자만 가능하다.
- 문제 judge data의 테스트케이스 기본 시간/메모리 제한은 문제 기본 제한값을 사용한다.
- 테스트케이스 점수 입력 UI는 숨겨져 있고, 저장 시 총점 100 기준으로 자동 분배된다.
- 운영 DB 스키마는 Prisma migration 기준으로 관리하며, 배포 시 one-off migrate task가 먼저 수행되어야 한다.
