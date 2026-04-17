# AWS 인프라 정리

현재 운영 인프라를 기준으로 정리한 문서다.

- 리전: `ap-northeast-2`
- 도메인: `loj.kr`, `www.loj.kr`, `api.loj.kr`
- VPC: `loj-prod-vpc`

## 전체 구조

```text
Cloudflare
  -> ACM + ALB (loj-prod-alb)
    -> web  (ECS Fargate)
    -> api  (ECS Fargate)

api
  -> orchestrator (ECS Fargate, Service Connect: http://orchestrator:4010)

orchestrator
  -> Judge0 server (ECS on EC2, Service Connect: http://judge0-server:2358)
  -> oj_main / oj_judge (RDS PostgreSQL)
  -> app redis / judge redis (ElastiCache Valkey)
  -> S3 (problems, submissions)

Judge0 server / worker
  -> judge0 DB (RDS PostgreSQL)
  -> judge0 redis (ElastiCache Valkey)
```

## 네트워크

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
  - Internet Gateway 직접 연결
- app / judge subnet
  - NAT Gateway 경유 아웃바운드
- data subnet
  - 외부 직접 노출 없음

## 도메인 / 엣지

### Cloudflare

- `@` -> ALB DNS
- `www` -> ALB DNS
- `api` -> ALB DNS

### ACM

- ALB 443 리스너에 TLS 인증서 연결

## ALB

- 이름: `loj-prod-alb`
- 스킴: `internet-facing`
- 보안 그룹: `loj-prod-sg-alb`
- 서브넷:
  - `loj-prod-public-a`
  - `loj-prod-public-b`

### 리스너

- `HTTP : 80`
  - `HTTPS : 443`으로 리다이렉트
- `HTTPS : 443`
  - 기본 대상 그룹: `loj-prod-tg-web`
  - 호스트 규칙:
    - `api.loj.kr` -> `loj-prod-tg-api`

### 대상 그룹

- `loj-prod-tg-web`
  - target type: `ip`
  - port: `3000`
  - health check: `/`
- `loj-prod-tg-api`
  - target type: `ip`
  - port: `4000`
  - health check: `/health`

## 애플리케이션 플레인

### ECS 클러스터

- app cluster: `loj-prod-app-cluster`
- judge cluster: `loj-prod-judge-cluster`

### app cluster 서비스

- web
  - ECS 실행 형태: Fargate
  - task definition family: `loj-prod-web-task`
  - 실제 ECS 서비스 이름: `loj-prod-web-task-service-6n9bwkm3`
  - 컨테이너 포트: `3000`
  - 보안 그룹: `loj-prod-sg-web`
  - 외부 공개: ALB 뒤
  - Service Connect: 사용 안 함

- api
  - ECS 실행 형태: Fargate
  - task definition family: `loj-prod-api-task`
  - 실제 ECS 서비스 이름: `api`
  - 컨테이너 포트: `4000`
  - 보안 그룹: `loj-prod-sg-api`
  - 외부 공개: ALB 뒤
  - 내부 호출 대상:
    - `ORCHESTRATOR_BASE_URL=http://orchestrator:4010`

- orchestrator
  - ECS 실행 형태: Fargate
  - task definition family: `loj-prod-orchestrator-task`
  - 실제 ECS 서비스 이름: `loj-prod-orchestrator-task-service-z6joq556`
  - 컨테이너 포트: `4010`
  - 보안 그룹: `loj-prod-sg-orchestrator`
  - 외부 공개: 안 함
  - Service Connect:
    - namespace: `loj-internal`
    - discovery name: `orchestrator`
    - client alias: `orchestrator:4010`

## Judge 플레인

### judge cluster 서비스

- `judge0-server`
  - ECS 실행 형태: ECS on EC2
  - task definition family: `loj-prod-judge0-server-task`
  - privileged container
  - 컨테이너 포트: `2358`
  - 보안 그룹: `loj-prod-sg-judge`
  - Service Connect:
    - namespace: `loj-internal`
    - discovery name: `judge0-server`
    - client alias: `judge0-server:2358`

- `judge0-worker`
  - ECS 실행 형태: ECS on EC2
  - task definition family: `loj-prod-judge0-worker-task`
  - privileged container
  - command override: `./scripts/workers`
  - 보안 그룹: `loj-prod-sg-judge`
  - Service Connect: 사용 안 함

### Judge EC2 주의사항

Judge0 1.13.1 + isolate 조합은 현재 `Amazon Linux 2023`보다 `ECS-optimized Amazon Linux 2`에서 안정적으로 동작한다.

이유:
- AL2023는 `cgroup v2`
- 현재 Judge0/isolate는 사실상 `cgroup v1` 전제를 깔고 있음
- AL2023에서 `/box` 및 cgroup 관련 오류가 실제로 발생했음

따라서 judge cluster EC2는 아래 기준으로 유지한다.

- AMI: `Amazon ECS-optimized Amazon Linux 2 (AL2) x86_64`
- Launch template user data:

```bash
#!/bin/bash
echo ECS_CLUSTER=loj-prod-judge-cluster >> /etc/ecs/ecs.config
```

## 데이터 플레인

### RDS PostgreSQL

- 인스턴스: `loj-prod-rds`
- 엔진: `PostgreSQL 17`
- 보안 그룹: `loj-prod-sg-rds`
- 사용 DB:
  - `oj_main`
  - `oj_judge`
  - `judge0`

### ElastiCache Valkey

- app redis: `loj-prod-redis-app`
  - 용도: web/api 공용 Redis
  - 보안 그룹: `loj-prod-sg-redis-app`

- judge redis: `loj-prod-redis-judge`
  - 용도: orchestrator queue / lock / metrics
  - 보안 그룹: `loj-prod-sg-redis-judge`

- judge0 redis: `loj-prod-redis-judge0`
  - 용도: Judge0 server / worker 내부 Redis
  - 보안 그룹: `loj-prod-sg-redis-judge0`
  - primary endpoint:
    - `loj-prod-redis-judge0.nglygw.ng.0001.apn2.cache.amazonaws.com:6379`
  - reader endpoint:
    - `loj-prod-redis-judge0-ro.nglygw.ng.0001.apn2.cache.amazonaws.com:6379`

### Judge0 Redis 주의사항

Judge0 이미지는 현재 구성상 Redis TLS와 AUTH token을 제대로 쓰지 않는다.

따라서 `loj-prod-redis-judge0`는 아래 조건을 유지해야 한다.

- 전송 중 암호화: 끔
- AUTH token: 끔
- `REDIS_HOST`는 반드시 primary endpoint 사용
- `REDIS_PASSWORD`는 Judge0 task definition에 매핑하지 않음

### S3

- problems bucket:
  - `loj-prod-problems-404740456631-ap-northeast-2-an`
- submissions bucket:
  - `loj-prod-submissions-404740456631-ap-northeast-2-an`

## ECR

- `loj/web`
- `loj/api`
- `loj/orchestrator`
- `loj/judge0-server`
- `loj/judge0-worker`

## 내부 연결 규칙

- web -> api
  - `https://api.loj.kr`
- api -> orchestrator
  - `http://orchestrator:4010`
  - `INTERNAL_SERVICE_TOKEN` 일치 필요
- orchestrator -> judge0-server
  - `http://judge0-server:2358`
  - `JUDGE0_AUTH_TOKEN == judge0 AUTHN_TOKEN`

## IAM / Secrets

### 주요 IAM 역할

- `loj-prod-ecs-task-execution-role`
  - ECR pull
  - CloudWatch Logs
  - Secrets Manager 읽기
- `loj-prod-api-task-role`
  - API용 S3 접근
- `loj-prod-orchestrator-task-role`
  - Orchestrator용 S3 접근
- `loj-prod-judge-ec2-role`
  - judge cluster EC2 instance profile

### Secrets Manager

- `loj-prod-web-env`
- `loj-prod-api-env`
- `loj-prod-orchestrator-env`
- `loj-prod-judge0-env`

### 핵심 환경값

- `loj-prod-api-env`
  - `ORCHESTRATOR_BASE_URL=http://orchestrator:4010`
  - `INTERNAL_SERVICE_TOKEN=<orchestrator와 동일>`

- `loj-prod-orchestrator-env`
  - `JUDGE0_BASE_URL=http://judge0-server:2358`
  - `JUDGE0_AUTH_TOKEN=<judge0 AUTHN_TOKEN과 동일>`
  - `INTERNAL_SERVICE_TOKEN=<api와 동일>`

- `loj-prod-judge0-env`
  - `REDIS_HOST=<judge0 redis primary endpoint>`
  - `POSTGRES_HOST=loj-prod-rds.cva8awcc83nu.ap-northeast-2.rds.amazonaws.com`
  - `POSTGRES_DB=judge0`
  - `POSTGRES_PASSWORD=<원문 비밀번호>`
  - `PGSSLMODE=require`

## CloudWatch 로그 그룹

- `/ecs/loj-prod-web`
- `/ecs/loj-prod-api`
- `/ecs/loj-prod-orchestrator`
- `/ecs/loj-prod-judge0-server`
- `/ecs/loj-prod-judge0-worker`

## 배포

### ECS 배포

현재 운영 배포는 로컬에서 아래 스크립트로 수행한다.

```bash
npm run deploy:ecs -- --tag <image-tag>
```

이 스크립트가 하는 일:

1. `web`, `api`, `orchestrator` 이미지 build
2. ECR push
3. task definition revision 등록
4. one-off ECS migrate task 실행
5. 서비스 업데이트

관련 문서:

- [aws-ecs-deploy.md](./aws-ecs-deploy.md)
- [aws-ecs-migrate.md](./aws-ecs-migrate.md)

### 현재 배포 방식의 성격

- 현재 `deploy:ecs`는 ECS 롤링 배포다
- CodeDeploy 기반은 아니지만, `api` / `web`는 ALB 대상 그룹 전환 방식의 블루그린 스크립트를 지원함
- 문서: [aws-ecs-blue-green.md](./aws-ecs-blue-green.md)

## 운영 메모

### 문제 공개 정책

- 문제는 기본 `DRAFT`
- 검증 제출 Accepted 후에만 `PUBLIC` 가능
- 공개된 문제의 채점 데이터가 바뀌면 다시 `DRAFT`로 내려감

### 검증 제출 처리

- 검증 제출은 일반 제출과 분리해서 `Submission.kind = VERIFICATION`
- 일반 제출 목록, 통계, 랭킹 집계에서 제외

### Judge0 초기화

Judge0 DB를 새로 만들거나 비웠다면 아래 순서가 필요하다.

1. `judge0-server` 서비스 `desired = 0`
2. standalone task 1회 실행

```text
bash,-c,source ./scripts/load-config && exec rails db:create db:migrate db:seed
```

3. `judge0-server` 서비스 다시 `desired = 1`

### 장애 시 우선 확인 순서

1. `/ecs/loj-prod-api`
2. `/ecs/loj-prod-orchestrator`
3. `/ecs/loj-prod-judge0-server`
4. `/ecs/loj-prod-judge0-worker`

특히 아래를 먼저 본다.

- `INTERNAL_SERVICE_TOKEN` 불일치
- `ORCHESTRATOR_BASE_URL` 오설정
- Judge0 Redis가 reader endpoint를 보고 있는지 여부
- Judge0 Redis에 TLS / AUTH가 켜져 있는지 여부
- judge cluster EC2가 AL2023로 떠 있는지 여부
