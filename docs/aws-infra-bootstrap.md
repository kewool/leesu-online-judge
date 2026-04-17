# AWS Infra Bootstrap

이 문서는 `Cloudflare + AWS(ALB 중심)` 구조를 기준으로, 현재까지 생성한 AWS 자원과 남은 작업을 정리한 진행 기록이다.

## 목표 구조

- Cloudflare: DNS, WAF, CDN
- AWS ALB: 공개 원본 진입점
- ECS Fargate: `web`, `api`, `orchestrator`
- ECS on EC2: `Judge0 server`, `Judge0 worker`
- RDS PostgreSQL: 메인 데이터베이스
- ElastiCache Valkey: 앱용, 채점용 분리
- S3: 문제 자산, 제출 원문 저장
- ECR: 서비스 이미지 저장소

## 생성 완료 자원

### VPC

- VPC 이름: `loj-prod-vpc`
- VPC CIDR: `10.0.0.0/16`

### 서브넷

- `loj-prod-public-a`
- `loj-prod-public-b`
- `loj-prod-app-a`
- `loj-prod-app-b`
- `loj-prod-judge-a`
- `loj-prod-judge-b`
- `loj-prod-data-a`
- `loj-prod-data-b`

### 인터넷/NAT

- Internet Gateway: `loj-prod-igw`
- NAT Gateway: `loj-prod-nat`

### 라우팅 테이블

- `loj-prod-rt-public`
  - `10.0.0.0/16 -> local`
  - `0.0.0.0/0 -> loj-prod-igw`
- `loj-prod-rt-app`
  - `10.0.0.0/16 -> local`
  - `0.0.0.0/0 -> loj-prod-nat`
- `loj-prod-rt-judge`
  - `10.0.0.0/16 -> local`
  - `0.0.0.0/0 -> loj-prod-nat`
- `loj-prod-rt-data`
  - `10.0.0.0/16 -> local`

### 보안 그룹

- `loj-prod-sg-alb`
  - 설명: `Public ALB ingress for web and api`
- `loj-prod-sg-web`
  - 설명: `Web service ingress from ALB only`
- `loj-prod-sg-api`
  - 설명: `API service ingress from ALB only`
- `loj-prod-sg-orchestrator`
  - 설명: `Internal orchestrator ingress from API only`
- `loj-prod-sg-judge`
  - 설명: `Judge0 internal ingress from orchestrator only`
- `loj-prod-sg-rds`
  - 설명: `PostgreSQL ingress from app and judge services`
- `loj-prod-sg-redis-app`
  - 설명: `App Redis ingress from API only`
- `loj-prod-sg-redis-judge`
  - 설명: `Judge Redis ingress from orchestrator and judge only`

### S3

- `loj-prod-problems-404740456631-ap-northeast-2-an`
- `loj-prod-submissions-404740456631-ap-northeast-2-an`

생성 기준:

- 리전: `ap-northeast-2`
- 네임스페이스: `계정 리전 네임스페이스`
- 객체 소유권: `ACL 비활성화`, `버킷 소유자 적용`
- 퍼블릭 액세스 차단: 전체 활성화
- 버전 관리: 비활성화
- 기본 암호화: `SSE-S3`

### ECR

- `loj/web`
- `loj/api`
- `loj/orchestrator`
- `loj/judge0-server`
- `loj/judge0-worker`

생성 기준:

- 가시성: 비공개
- 이미지 태그 변경 가능성: `Immutable`
- 암호화: `AES-256`

### RDS PostgreSQL

- 식별자: `loj-prod-rds`
- 엔진: `PostgreSQL`
- 엔진 버전: `17.6-R2`
- 생성 방식: `전체 구성`
- 템플릿: `프로덕션`
- 배포 옵션: `다중 AZ DB 인스턴스 배포(인스턴스 2개)`
- 인스턴스 클래스: `db.t4g.small`
- 스토리지: `gp3`, `100 GiB`
- 초기 데이터베이스 이름: `oj_main`
- DB 파라미터 그룹: `default.postgres17`
- 옵션 그룹: `default:postgres-17`
- 퍼블릭 액세스: `아니요`
- 보안 그룹: `loj-prod-sg-rds`
- 자동 백업: 활성화
- 백업 보존 기간: `7일`
- 암호화: 활성화
- KMS 키: `aws/rds`
- 마이너 버전 자동 업그레이드: 활성화
- 삭제 방지: 활성화

추가 작업 예정:

- 동일 인스턴스에 `oj_judge` 데이터베이스 추가 생성

추가 진행:

- `oj_judge` 데이터베이스 생성 완료
- 임시 DB 관리자 EC2와 임시 보안 그룹은 작업 후 제거 예정

### ElastiCache Valkey

#### app 캐시

- 이름: `loj-prod-redis-app`
- 설명: `App cache and session store for loj production`
- 엔진: `Valkey`
- 배포 옵션: `노드 기반 캐시`
- 클러스터 모드: 비활성화
- 다중 AZ: 사용
- 자동 장애 조치: 사용
- 엔진 버전: `8.2`
- 파라미터 그룹: `default.valkey8`
- 노드 유형: `cache.t4g.micro`
- 복제본 개수: `1`
- 네트워크 유형: `IPv4`
- 서브넷 그룹: `loj-prod-redis-app-subnet-group`
- 보안 그룹: `loj-prod-sg-redis-app`
- 저장 중 암호화: 사용
- 전송 중 암호화: 사용
- 전송 암호화 모드: 필수
- 액세스 제어: 없음
- 자동 백업: 사용
- 백업 보존 기간: `1일`
- 마이너 버전 자동 업그레이드: 사용

#### judge 캐시

- 이름: `loj-prod-redis-judge`
- 설명: `Judge queue and lock store for loj production`
- 엔진: `Valkey`
- 배포 옵션: `노드 기반 캐시`
- 클러스터 모드: 비활성화
- 다중 AZ: 사용
- 자동 장애 조치: 사용
- 엔진 버전: `8.2`
- 파라미터 그룹: `default.valkey8`
- 노드 유형: `cache.t4g.small`
- 복제본 개수: `1`
- 네트워크 유형: `IPv4`
- 서브넷 그룹: `loj-prod-redis-judge-subnet-group`
- 보안 그룹: `loj-prod-sg-redis-judge`
- 저장 중 암호화: 사용
- 전송 중 암호화: 사용
- 전송 암호화 모드: 필수
- 액세스 제어: 없음
- 자동 백업: 사용
- 백업 보존 기간: `1일`
- 마이너 버전 자동 업그레이드: 사용

### Secrets Manager

생성 완료:

- `loj-prod-api-env`
- `loj-prod-orchestrator-env`
- `loj-prod-web-env`

저장 형식:

- `다른 유형의 보안 암호`
- 일반 텍스트(plaintext) `.env` 형식
- 자동 교체 비활성화
- 암호화 키: `aws/secretsmanager`

운영 메모:

- `S3_ACCESS_KEY`, `S3_SECRET_KEY`는 시크릿에서 제거한다.
- 현재 코드 기준으로 S3 자격 증명은
  - 값이 있으면 정적 액세스 키 사용
  - 값이 없으면 AWS 기본 credential chain, 즉 ECS task role / EC2 role 사용
- 현재 시크릿은 plaintext `.env` 묶음으로 저장되어 있다.
- ECS task definition에서 바로 쓰기엔 불편하므로, 실제 배포 전에는 JSON key-value 형식으로 재구성하는 쪽이 낫다.

### 도메인 / 인증서 계획

사용 도메인:

- `loj.kr`
- `www.loj.kr`
- `api.loj.kr`

ACM 계획:

- 서비스: `AWS Certificate Manager`
- 유형: 퍼블릭 인증서
- 검증 방식: `DNS 검증`
- 키 알고리즘: `RSA 2048`
- 내보내기 허용: 비활성화
- 상태: `발급됨`

Cloudflare 계획:

- DNS는 Cloudflare에서 관리
- ACM이 제공하는 검증용 CNAME을 Cloudflare에 `DNS only`로 추가
- 이후 서비스 DNS도 Cloudflare에서 ALB로 연결

### ALB / 대상 그룹

- ALB: `loj-prod-alb`
- 유형: `Application Load Balancer`
- 체계: `인터넷 경계`
- IP 주소 유형: `IPv4`
- VPC: `loj-prod-vpc`
- 서브넷:
  - `loj-prod-public-a`
  - `loj-prod-public-b`
- 보안 그룹: `loj-prod-sg-alb`

대상 그룹:

- `loj-prod-tg-web`
  - 대상 유형: `IP 주소`
  - 프로토콜: `HTTP`
  - 포트: `3000`
  - 상태 검사 경로: `/`
- `loj-prod-tg-api`
  - 대상 유형: `IP 주소`
  - 프로토콜: `HTTP`
  - 포트: `4000`
  - 상태 검사 경로: `/health`

리스너 / 규칙:

- `HTTP:80`
  - `HTTPS:443`으로 `301` 리디렉션
- `HTTPS:443`
  - 기본 대상 그룹: `loj-prod-tg-web`
  - 우선순위 `1`: `host = api.loj.kr` -> `loj-prod-tg-api`

### IAM

역할 생성 완료:

- `loj-prod-ecs-task-execution-role`
  - 사용 사례: `Elastic Container Service Task`
  - 정책:
    - `AmazonECSTaskExecutionRolePolicy`
    - `loj-prod-secrets-read-policy`
- `loj-prod-api-task-role`
  - 사용 사례: `Elastic Container Service Task`
  - 정책:
    - `loj-prod-s3-app-policy`
- `loj-prod-orchestrator-task-role`
  - 사용 사례: `Elastic Container Service Task`
  - 정책:
    - `loj-prod-s3-app-policy`
- `loj-prod-judge-ec2-role`
  - 사용 사례: `EC2`

정책 생성 완료:

- `loj-prod-secrets-read-policy`
- `loj-prod-s3-app-policy`

### CloudWatch Log Groups

생성 완료:

- `/ecs/loj-prod-web`
- `/ecs/loj-prod-api`
- `/ecs/loj-prod-orchestrator`
- `/ecs/loj-prod-judge0-server`
- `/ecs/loj-prod-judge0-worker`

### ECS

생성 완료:

- app cluster: `loj-prod-app-cluster`

메모:

- 초기 생성 실패 후 남은 CloudFormation 스택 `Infra-ECS-Cluster-loj-prod-app-cluster-bb8a1137`을 정리한 뒤 재생성했다.
- `AWSServiceRoleForECS` 서비스 연결 역할은 이미 존재하는 상태였다.

## 아직 생성하지 않은 자원

- ECS judge cluster
- VPC Endpoint
  - S3 Gateway Endpoint
  - ECR API
  - ECR DKR
  - CloudWatch Logs
  - Secrets Manager
- ECS task definition
  - `web`
  - `api`
  - `orchestrator`
- ECS service
  - `web`
  - `api`
  - `orchestrator`
- Judge용 ECS on EC2 관련 리소스
  - judge cluster
  - launch template / ASG / capacity provider
  - `judge0-server`
  - `judge0-worker`

## 다음 작업 순서

1. Secrets Manager 시크릿을 ECS에 넣기 쉬운 형식으로 정리
   - plaintext `.env` -> JSON key-value 권장
2. `web`, `api`, `orchestrator` 이미지 빌드 및 ECR push
3. 서비스 간 내부 주소 전략 확정
   - `web -> api`
   - `api -> orchestrator`
4. ECS task definition 생성
5. ECS service 생성
6. Cloudflare DNS를 ALB로 연결
7. `migrate deploy -> 서비스 기동 -> 헬스체크` 검증
8. Judge용 ECS on EC2 구성 진행

## 운영 메모

- 이 저장소의 `db:seed:dev`, `storage:seed:dev`는 로컬 개발 전용이다.
- 운영에서는 시드 금지, `db:migrate:deploy`만 사용한다.
- 현재 저장소의 `infra/deploy/docker-compose.blue-green.yml`은 VM/Compose 배포용이다.
- AWS 네이티브 운영으로 가면 `ECR + ECS + migrate task` 경로를 별도로 만들어야 한다.
- S3는 장기 액세스 키보다 IAM 역할 기반 접근을 우선 사용한다.
- 현재 코드도 이에 맞게 수정되어, `S3_ACCESS_KEY` / `S3_SECRET_KEY` 없이 동작할 수 있다.
- 현재 배포의 실제 막힌 지점은 `task definition`이 아니라 다음 3가지다.
  - ECR 이미지가 아직 올라가지 않음
  - Secrets Manager 시크릿이 ECS에서 바로 쓰기 좋은 구조가 아님
  - `web/api/orchestrator` 간 내부 주소가 아직 확정되지 않음
