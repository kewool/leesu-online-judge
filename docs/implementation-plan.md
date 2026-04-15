# Online Judge Platform Implementation Plan

## Goal

Build a deployable online judge platform that follows the submitted technical design:

- Nuxt 3 frontend
- NestJS backend API
- NestJS submission orchestrator
- PostgreSQL split into `main` and `judge`
- Redis split into `app` and `judge`
- S3-compatible storage for problem assets and testcase bundles
- Judge0 CE as internal execution engine only
- Dockerized local/prod bootstrap with environment parity

## Delivery Scope

The repository must contain the following deliverables:

1. Root workspace and environment templates
2. Main service schema and judge schema
3. Backend API with auth, profile, problems, submissions, contests, groups, boards, rankings, admin endpoints
4. Internal orchestrator service for Judge0 dispatch, polling, result aggregation, and rejudge hooks
5. Nuxt 3 web UI for end-user and admin workflows
6. Docker-based execution environment for application services, data services, MinIO, and Judge0
7. Seed data and storage bootstrap for immediate local startup

## Architecture Decisions

### Control Plane

- `services/api` owns user-facing REST API and realtime gateway.
- `services/orchestrator` owns internal submission lifecycle and Judge0 interaction.
- `apps/web` is the public web application.

### Data Plane

- `prisma/main/schema.prisma` stores service data.
- `prisma/judge/schema.prisma` stores execution metadata.
- Problem statements and testcase bundles are stored in object storage.

### Judging Flow

1. API persists a submission.
2. API calls orchestrator internal endpoint with submission id.
3. Orchestrator loads problem manifest from object storage.
4. Orchestrator dispatches testcase executions to Judge0.
5. Orchestrator aggregates testcase results and writes final verdict.
6. API exposes the updated verdict to web clients and websocket subscribers.

## Implementation Order

1. Create root workspace, env templates, and documentation.
2. Add Prisma schemas and shared bootstrap scripts.
3. Replace generated Nest starter code with modular API and orchestrator services.
4. Replace generated Nuxt starter with actual application pages, composables, and layouts.
5. Add Dockerfiles, compose stack, seed data, and verification scripts.

## Non-Negotiable Constraints

- Judge0 is never exposed publicly.
- Judge0 must run on isolated worker hosts in production.
- Network access is disabled for user submissions.
- Default credentials are forbidden.
- Final verdicts are computed by orchestrator, not by Judge0 directly.
