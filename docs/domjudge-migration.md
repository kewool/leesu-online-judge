# DOMjudge Migration Plan

This document tracks the local-first migration from the current Judge0 execution path to a DOMjudge-based judge stack.

## Direction

- Keep the public/internal service names `judge0-server` and `judge0-worker` during the first cutover if that reduces deployment churn.
- Replace the implementation behind those names:
  - `judge0-server` becomes DOMjudge `domserver`.
  - `judge0-worker` becomes DOMjudge `judgehost`.
- Change the orchestrator locally first, then update AWS task definitions and service wiring.
- Do not expose DOMjudge publicly. The orchestrator remains the only service that talks to the judge backend.

## Current Local State

- DOMjudge source is stored at [`infra/domjudge/source`](</C:/Users/kewool/Downloads/online_judge/infra/domjudge/source>).
- Source-based local images are built by [`infra/domjudge/build.ps1`](</C:/Users/kewool/Downloads/online_judge/infra/domjudge/build.ps1>).
- Local compose stack is defined in [`infra/domjudge/docker-compose.yml`](</C:/Users/kewool/Downloads/online_judge/infra/domjudge/docker-compose.yml>).
- The local stack currently uses MariaDB because upstream DOMjudge is MySQL/MariaDB-oriented.
- One local judgehost has been verified to start, register against domserver, and wait for submissions.
- A local C submission to the sample `demo/hello` problem has been verified as `AC` through the DOMjudge API.

Local API smoke command:

```powershell
curl.exe -u admin:<printed-admin-password> -H "Accept: application/json" http://localhost:12345/api/v4/contests
```

The demo contest ID exposed by the local sample data is `demo`, so local orchestrator tests should use `DOMJUDGE_CONTEST_ID=demo`.

## Migration Phases

1. Freeze the current Judge0 path as the rollback target.
2. Add an orchestrator judge-backend switch.
3. Add a DOMjudge client in the orchestrator and verify it can authenticate against local `domserver`.
4. Map platform entities to DOMjudge entities.
5. Replace submission execution flow.
6. Update infrastructure while keeping existing service names where practical.
7. Run correctness, performance, and operational checks before removing Judge0-specific code.

## Orchestrator Work

The orchestrator cannot call DOMjudge through the current `Judge0Client` abstraction. Required changes:

- Add `JUDGE_BACKEND=judge0|domjudge`.
- Add DOMjudge API settings:
  - `DOMJUDGE_BASE_URL`
  - `DOMJUDGE_USERNAME`
  - `DOMJUDGE_PASSWORD`
  - `DOMJUDGE_CONTEST_ID`
  - `DOMJUDGE_TEAM_ID`
  - `DOMJUDGE_USER_ID`
  - `DOMJUDGE_PROBLEM_ID_TEMPLATE`
  - `DOMJUDGE_DATABASE_URL` for reading run metadata that the standard DOMjudge runs API does not expose.
- Add a `DomjudgeClient` for `/api/v4`.
- Build an adapter that can:
  - use one configured DOMjudge contest and internal submitter,
  - map platform languages to DOMjudge language IDs from `services/orchestrator/src/common/domjudge.constants.ts`,
  - map platform problem numbers to already-synced DOMjudge problem IDs,
  - submit source code through `POST /api/v4/contests/{cid}/submissions`,
  - poll `submissions`, `judgements`, and `runs`,
  - convert DOMjudge judgement types back to platform verdicts,
  - store per-case runtime and verdicts in the existing judge tables.

Current implementation status:

- `JUDGE_BACKEND=domjudge` now submits to DOMjudge instead of falling back to Judge0.
- Problem package sync uploads ready platform problems into DOMjudge before submission and skips unchanged packages by hash.
- DOMjudge standard `/runs` exposes runtime and verdict only. The orchestrator reads `judging_run_output.metadata` through `DOMJUDGE_DATABASE_URL` to fill `memoryKb` from `memory-bytes`.
- DOMjudge does not expose the same stdout/stderr detail as Judge0 through the standard run list, so stdout/stderr previews remain null for this adapter.

## Database Decision

DOMjudge is not a port-switch replacement for the current PostgreSQL judge database.

Recommended short-term path:

- Keep the platform databases on PostgreSQL.
- Run DOMjudge with its supported MariaDB/MySQL database.
- Treat DOMjudge DB as judge-backend state, not as the platform source of truth.
- Only store source files, problem bundles, and final platform results in the existing platform storage.

PostgreSQL fork path:

- Possible, but it is a separate DOMjudge fork project and should not block the orchestrator migration.
- The port needs code, schema, migration, Docker, setup-script, and query compatibility work.

## PostgreSQL Porting Scope

These are the known MySQL/MariaDB dependencies that must be changed for a real PostgreSQL DOMjudge fork:

- Docker/packaging:
  - replace MariaDB service with PostgreSQL,
  - replace `MYSQL_*` runtime variables with PostgreSQL equivalents,
  - replace `mariadb-admin` healthchecks with `pg_isready`,
  - install PostgreSQL clients instead of MariaDB clients.
- PHP/Symfony:
  - replace `pdo_mysql` with `pdo_pgsql`,
  - install `php-pgsql`,
  - update Doctrine DBAL platform assumptions,
  - remove MySQL charset/collation defaults.
- Schema and migrations:
  - rewrite migrations guarded by `getDatabasePlatform()->getName() !== 'mysql'`,
  - replace unsigned integer assumptions,
  - replace MySQL `AUTO_INCREMENT`, `enum`, collation, JSON, binary/blob, and timestamp behaviors,
  - rewrite privilege/setup SQL such as `sql/dj_setup_database.in`.
- Application queries:
  - audit MySQL-specific SQL and DQL functions,
  - replace locking, truncation, right/string helpers, and any MySQL-only expressions,
  - retest scoreboard, event feed, judgehost queue, submissions, and rejudging.
- Validation:
  - run DOMjudge upstream tests,
  - run local submit/judge/rejudge smoke tests,
  - run a high-testcase-count benchmark against the platform orchestrator.

Do not do a mechanical `mysql` to `psql` rename in source. That produces a tree that looks changed but cannot boot.

## AWS Cutover Tasks

If existing names are kept:

- `judge0-server` ECS service runs the DOMjudge `domserver` image.
- `judge0-worker` ECS service runs the DOMjudge `judgehost` image.
- ECR repositories may remain `loj/judge0-server` and `loj/judge0-worker`, but image contents become DOMjudge images.
- Service Connect alias for `judge0-server` should point to the DOMjudge HTTP port.
- Orchestrator env changes from `JUDGE0_*` runtime use to `JUDGE_BACKEND=domjudge` and `DOMJUDGE_*`.

Task definition changes are still required:

- `domserver` needs DOMjudge DB connectivity and secret injection.
- `judgehost` needs privileged/cgroup-capable host support; do not run it as plain Fargate.
- Existing Judge0 Redis/PostgreSQL env variables are not valid DOMjudge runtime variables.
- Health checks must change from Judge0 endpoints to DOMjudge endpoints.

## Verification Checklist

- Local `domserver` responds to `/api/v4/contests` with API credentials.
- One normal C submission produces accepted through the DOMjudge API.
- One normal C++ submission produces accepted and wrong-answer results.
- One Python submission works without per-case Judge0 overhead.
- A problem with 50+ testcases completes in expected time.
- Runtime and memory are stored consistently per case.
- Rejudge works.
- Queue metrics still reflect waiting/running submissions.
- Failure paths produce platform `SYSTEM_ERROR` with useful compiler/judge output.
