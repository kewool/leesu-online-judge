# Online Judge Platform

Nuxt 3, NestJS, PostgreSQL, Redis, MinIO, and FastRunner based online judge platform.

## Services

- `apps/web`: Nuxt 3 frontend for the online judge service.
- `services/api`: public application API for auth, users, problems, submissions, boards, workbooks, and rankings.
- `services/orchestrator`: internal judging orchestrator that dispatches submissions to FastRunner and computes final verdicts.
- `prisma/main`: main service database schema.
- `prisma/judge`: judge metadata database schema.

## Local stack

1. Review the service-specific `.env` files:

- `services/api/.env`
- `services/orchestrator/.env`
- `apps/web/.env`
- `infra/bootstrap/.env`
- `infra/platform/*.env`
- `infra/loj-fastrunner`

2. Start infrastructure:

```bash
docker compose up -d main-db judge-meta-db app-redis judge-redis minio loj-fastrunner
```

3. Apply schemas and local development seed data:

```bash
docker compose --profile setup run --rm bootstrap
```

4. Start application services:

```bash
docker compose up --build -d api orchestrator web
```

5. Open:

- Web: `http://localhost:3000`
- API health: `http://localhost:4000/health`
- Orchestrator health: `http://localhost:4010/health`
- MinIO console: `http://localhost:9001`

## Demo accounts

- `admin / Admin1234!`
- `demo / Demo1234!`

## Local-only seed policy

- `npm run db:seed:dev` and `npm run storage:seed:dev` are for local development only.
- Production rollout must not run any seed script.
- Production uses migrations only: `npm run db:migrate:deploy`

## Architecture

- Browser traffic goes only to the Nuxt app and public API.
- The API stores service metadata in the main PostgreSQL database and dispatches submissions to the orchestrator.
- The orchestrator reads problem bundles from S3-compatible storage, submits standard jobs to FastRunner, polls results, applies scoring rules, and writes final verdicts back to the main database.
- FastRunner remains internal-only and is isolated from the public surface.

## Build and verification

```bash
npm ci
npm run prisma:generate
npm run build
npm test
```

## Production deployment

- Production rollout uses `infra/deploy/docker-compose.blue-green.yml`.
- Zero-downtime switch is handled by `npm run deploy:blue-green`.
- Automatic rollout blocks risky contract migrations by default.
- Details: `docs/deployment.md`
- Judge stack details and metric caveats: `docs/judging-infra.md`
