# DOMjudge Integration Architecture

This document records the intended architecture for integrating a source-built DOMjudge stack into LOJ while reusing as much of the current Judge0 infrastructure as practical.

## Core Decision

LOJ should not move its problem source of truth into DOMjudge.

The platform should keep application-facing problem data in the main LOJ database and synchronize a judge-facing copy into DOMjudge.

```text
LOJ main PostgreSQL DB
- problem title
- statement
- input/output description
- constraints
- tags
- difficulty and votes
- visibility
- author and permissions
- verification status
- service problem number
- discussions, submissions, rankings, and stats

DOMjudge MariaDB/MySQL DB
- judge-facing problem
- testcase data
- checker/validator metadata
- time and memory limits
- submissions as consumed by judgehosts
- judgements and run results
```

This keeps LOJ independent from DOMjudge's internal schema and makes DOMjudge replaceable later if needed.

## Source Of Truth

LOJ remains the source of truth for user-facing product data.

DOMjudge becomes the source of truth only for judge-backend execution state.

```text
LOJ owns:
- problem identity and public number
- problem editing workflow
- draft/public state
- verification requirement state
- category/tag/search metadata
- user submissions as shown in LOJ
- profile/ranking/statistics

DOMjudge owns:
- judge package materialization
- testcase execution
- judgehost queue state
- raw judgements and run records
```

## Problem Sync Model

Problem creation and editing should write to LOJ first.

DOMjudge synchronization should happen when the problem becomes judgeable, for example during verification or publish flow.

Recommended flow:

```text
1. User creates or edits a problem in LOJ.
2. LOJ stores statement metadata in main DB and testcase assets in object storage.
3. Problem is marked as requiring verification.
4. Orchestrator builds or updates the matching DOMjudge problem package.
5. DOMjudge problem id/revision is stored back on the LOJ problem row.
6. Verification submission is sent to DOMjudge.
7. If accepted, LOJ marks the problem as verified and publishable.
```

Suggested fields on the LOJ `Problem` model:

```text
judgeBackend
domjudgeProblemId
domjudgeProblemRevision
judgeSyncedAt
judgeSyncStatus
judgeSyncError
```

The exact field names can change, but LOJ needs enough state to know whether the DOMjudge copy matches the current LOJ problem revision.

## Testcase Changes

Changing judge data must invalidate verification.

Expected behavior:

```text
1. Testcase data changes in LOJ.
2. LOJ updates object storage and problem metadata.
3. LOJ sets verificationStatus to unverified or required.
4. LOJ records a new judge revision requirement.
5. Orchestrator resynchronizes the DOMjudge problem.
6. Existing public state should be reviewed according to product policy.
```

DOMjudge should not be treated as the editing surface for LOJ problems. It receives a generated judge package from LOJ.

## Submission Flow

LOJ should keep its own submission record even if DOMjudge also stores source code.

Recommended flow:

```text
1. API stores the LOJ submission in the main DB.
2. API dispatches the submission to orchestrator.
3. Orchestrator maps LOJ problem number to DOMjudge problem id.
4. Orchestrator submits the source to DOMjudge.
5. Orchestrator polls or receives DOMjudge judgement updates.
6. Orchestrator converts DOMjudge verdicts and runs into LOJ submission/case results.
7. LOJ remains the UI source for submission history and user stats.
```

Duplicating submitted source in both LOJ and DOMjudge is acceptable. Source files are small compared with testcase data and the duplication preserves LOJ history if DOMjudge is replaced or rebuilt.

## Verdict Mapping

DOMjudge judgement types must be mapped into the LOJ verdict enum.

Example mapping:

```text
correct -> ACCEPTED
wrong-answer -> WRONG_ANSWER
timelimit -> TIME_LIMIT_EXCEEDED
run-error -> RUNTIME_ERROR
compiler-error -> COMPILE_ERROR
no-output -> WRONG_ANSWER or PRESENTATION_ERROR depending on product policy
output-limit -> OUTPUT_LIMIT_EXCEEDED if supported, otherwise RUNTIME_ERROR
internal-error -> SYSTEM_ERROR
```

The adapter should preserve raw DOMjudge judgement details for debugging where possible.

## Infrastructure Reuse

The first cutover may reuse the existing Judge0-shaped AWS services to reduce infrastructure churn.

Possible temporary mapping:

```text
judge0-server ECS service -> DOMjudge domserver image
judge0-worker ECS service -> DOMjudge judgehost image
judge0 DB endpoint/name slot -> DOMjudge MariaDB/MySQL endpoint
```

This is acceptable as a transition step, but long-term names should be changed to avoid operational confusion.

Preferred long-term names:

```text
loj/domjudge-server
loj/domjudge-judgehost
/ecs/loj-prod-domjudge-server
/ecs/loj-prod-domjudge-judgehost
```

## Database Position

DOMjudge should run with its upstream-supported MariaDB/MySQL database.

There are two valid deployment shapes:

```text
Short term:
- LOJ application databases remain on PostgreSQL
- add a separate DOMjudge MariaDB/MySQL database
- keep DOMjudge DB private to the judge backend

Long term:
- LOJ main database on one RDS instance
- DOMjudge MariaDB/MySQL database on a separate RDS instance
```

Do not block the migration on a PostgreSQL port. A PostgreSQL DOMjudge fork is a separate database-porting project with schema, migration, query, Docker, and upstream-compatibility risk.

The important constraint is to keep connection strings logically separate:

```text
MAIN_DATABASE_URL -> LOJ application database
JUDGE_DATABASE_URL -> existing LOJ judge metadata database while the platform still uses it
DOMjudge runtime MYSQL_* env -> DOMjudge domserver and judgehost
DOMJUDGE_* API env -> orchestrator-to-DOMjudge HTTP access
```

The orchestrator should prefer the DOMjudge HTTP API. Direct DOMjudge DB reads should only be added if the API cannot expose the required data efficiently enough.

## Orchestrator Changes

The orchestrator should not keep pretending DOMjudge is Judge0 internally.

Recommended implementation:

```text
1. Add JUDGE_BACKEND=judge0|domjudge.
2. Add a DomjudgeClient beside Judge0Client.
3. Add a judge backend adapter interface used by JudgeService.
4. Move Judge0-specific run_many and compile-artifact code behind the Judge0 adapter.
5. Implement DOMjudge submission, polling, result conversion, and problem sync in the DOMjudge adapter.
6. Fail fast if JUDGE_BACKEND=domjudge is configured without required DOMJUDGE_* env values.
```

Current implementation note:

```text
DOMjudge submission, polling, and result conversion exist in the orchestrator.
DOMjudge problem sync uploads ready platform problems before submission.
Runtime comes from DOMjudge /runs.
Memory comes from DOMjudge judging_run_output.metadata through DOMJUDGE_DATABASE_URL.
```

Current local verification on 2026-04-19:

```text
docker-compose.yml runs domjudge-mariadb, domjudge-domserver, and domjudge-judgehost.
Local API, orchestrator, and DOMjudge health endpoints return 200.
Local DOMjudge judgehost has executed accepted, wrong-answer, and compile-error submissions.
Prisma generation passes.
API build passes.
Orchestrator build passes.
Web build passes.
API tests pass.
Orchestrator tests pass, with a Jest open-handle warning to clean up later.
```

Current production preparation on 2026-04-19:

```text
Judge EC2 capacity was migrated from ECS Optimized AL2 to ECS Optimized AL2023.

DOMjudge MariaDB RDS:
- identifier: loj-prod-domjudge-mariadb
- endpoint: loj-prod-domjudge-mariadb.cva8awcc83nu.ap-northeast-2.rds.amazonaws.com
- engine: MariaDB 11.8.6
- class: db.t4g.small
- storage: 20 GiB gp3, encrypted
- Multi-AZ: false
- public access: false
- deletion protection: enabled
- subnet group: loj-prod-db-subnet-group
- security group: loj-prod-sg-domjudge-db / sg-09e038c1493d39313

DOMjudge DB security group ingress:
- 3306 from loj-prod-sg-judge / sg-0dff6e831b1cfa9fb
- 3306 from loj-prod-sg-orchestrator / sg-0f89db01d28641540
- 3306 from loj-prod-sg-db-admin / sg-049b3866ff11a4b8e

DOMjudge runtime secret:
- Secrets Manager secret: loj-prod-domjudge-env
- Contains MYSQL_*, DOMJUDGE_*, INITIAL_ADMIN_PASSWORD, and JUDGEDAEMON_* values.
- Password values must not be copied into docs or committed files.
```

Production RDS note:

```text
RDS MariaDB 11.8 does not expose innodb_snapshot_isolation in the custom DB parameter group.
The custom parameter group exists, but that DOMjudge warning cannot currently be applied through the RDS parameter list.
```

Expected DOMjudge env values:

```text
DOMJUDGE_BASE_URL
DOMJUDGE_USERNAME
DOMJUDGE_PASSWORD
DOMJUDGE_CONTEST_ID
DOMJUDGE_TEAM_ID
DOMJUDGE_USER_ID
DOMJUDGE_PROBLEM_ID_TEMPLATE
DOMJUDGE_DATABASE_URL
```

Language mapping should use DOMjudge language IDs, not Judge0 numeric language IDs.

Current supported DOMjudge language mapping is a code constant in:

```text
services/orchestrator/src/common/domjudge.constants.ts
```

Do not add `DOMJUDGE_LANGUAGE_ID_*` env values unless the runtime image truly needs per-deployment language remapping.

## Detailed Change Checklist

### 1. Judge Client Layer

The current orchestrator assumes the Judge0 HTTP API shape:

```text
POST /submissions/batch
GET /submissions/batch?tokens=...
base64 stdout/stderr/compile_output
numeric status_id values such as 3, 4, 5, 6, 13
```

DOMjudge does not use this execution model, so the judge client layer must change.

Primary files:

```text
services/orchestrator/src/common/judge0.client.ts
services/orchestrator/src/judge/judge.service.ts
```

Possible approaches:

```text
1. Add a separate DomjudgeClient and call it from a backend adapter.
2. Keep the Judge0Client-facing interface and replace the implementation behind it.
```

The first approach is cleaner. The second approach reduces short-term code churn, but DOMjudge cannot naturally emulate Judge0 batch submission and polling semantics.

Recommended approach:

```text
Add DomjudgeClient.
Add a judge backend adapter interface.
Keep Judge0Client only for the Judge0 adapter.
Move backend-specific execution flow out of JudgeService over time.
```

### 2. Judging Unit Model

Judge0 currently judges either individual testcase requests or custom `run_many` requests.

DOMjudge judges one submitted source against the problem's testcase set.

Current Judge0-specific functions that should shrink, move behind an adapter, or disappear for the DOMjudge path:

```text
compileProgramArtifact
runProgramCasesRunMany
runProgramCaseBatches
pollForResults
parseRunManyResult
```

DOMjudge path should be:

```text
1. Ensure the DOMjudge problem copy is synced.
2. Submit one source file submission to DOMjudge.
3. Wait for DOMjudge judgement completion.
4. Read judgement/run results.
5. Convert them into LOJ submission and case result rows.
```

The orchestrator should stop splitting testcase groups itself when using DOMjudge.

### 3. Verdict Mapping

Judge0 status values are numeric.

Example Judge0 values:

```text
3 Accepted
4 Wrong Answer
5 Time Limit Exceeded
6 Compilation Error
13 Internal Error
```

DOMjudge judgement types are string identifiers.

Example DOMjudge values:

```text
correct
wrong-answer
timelimit
run-error
compiler-error
no-output
```

These must be mapped to LOJ verdicts:

```text
ACCEPTED
WRONG_ANSWER
TIME_LIMIT_EXCEEDED
MEMORY_LIMIT_EXCEEDED
RUNTIME_ERROR
COMPILE_ERROR
SYSTEM_ERROR
```

The mapping should live in the DOMjudge adapter, not in UI code.

### 4. Language Mapping

The current production config uses Judge0 language IDs:

```text
JUDGE0_STANDARD_LANGUAGE_ID_CPP
JUDGE0_STANDARD_LANGUAGE_ID_PYTHON
JUDGE0_STANDARD_LANGUAGE_ID_JAVA
```

DOMjudge uses its own language identifiers.

Keep the supported DOMjudge language mapping in code:

```text
services/orchestrator/src/common/domjudge.constants.ts
```

Do not overload `JUDGE0_*` env names for DOMjudge long term. Also do not introduce a large `DOMJUDGE_LANGUAGE_ID_*` env list unless there is a concrete need to support multiple differently-built DOMjudge images.

### 5. Problem And Testcase Registration

Current LOJ/Judge0 flow:

```text
LOJ stores testcase assets in object storage.
The orchestrator reads testcase files from S3.
The orchestrator sends testcase input/output to Judge0 for each execution path.
```

DOMjudge expects judge-facing problem data to exist in DOMjudge.

Two options:

```text
1. Sync the DOMjudge problem lazily on each submission.
2. Sync the DOMjudge problem when a problem is created, edited, verified, or published.
```

Operational recommendation:

```text
Use option 2.
```

Reason:

```text
Submissions become faster.
Verification failures surface before users submit.
Testcase changes naturally invalidate verification.
DOMjudge judgehosts can treat problem data as already prepared.
```

### 6. Judge Database Boundary

The current `JUDGE_DATABASE_URL` and generated judge Prisma client were created around the Judge0-oriented judge metadata schema.

DOMjudge MariaDB/MySQL will not match that schema directly, and Prisma should not be treated as the first integration path for DOMjudge internals.

Files to review:

```text
prisma/judge/schema.prisma
packages/generated/judge-client
services/orchestrator/src/common/judge-prisma.service.ts
```

Preferred rule:

```text
Use DOMjudge HTTP API where practical.
Keep LOJ judge metadata in LOJ-owned PostgreSQL tables.
Use direct DOMjudge DB reads only for data that the API cannot expose efficiently enough.
Keep any direct DB access isolated in the DOMjudge adapter.
```

If direct DOMjudge DB access becomes unavoidable, add a separate MySQL/MariaDB access layer for that purpose. Do not point the existing PostgreSQL judge Prisma client at DOMjudge.

Do not copy DOMjudge's internal schema into LOJ as product data. Store only the stable foreign identifiers and raw debug payloads needed to trace a submission:

```text
domjudgeContestId
domjudgeProblemId
domjudgeSubmissionId
domjudgeJudgementId
rawDomjudgeVerdict
```

### 7. ECS Task And Service Names

Existing AWS service names can be reused during the first cutover:

```text
loj-prod-judge0-server-task -> DOMjudge server image
loj-prod-judge0-worker-task -> DOMjudge judgehost image
judge0-server ECS service -> DOMjudge server
judge0-worker ECS service -> DOMjudge judgehost
```

This reduces deployment churn but creates naming confusion.

Temporary reuse is acceptable:

```text
ECR repo loj/judge0-server can temporarily contain the DOMjudge server image.
ECR repo loj/judge0-worker can temporarily contain the DOMjudge judgehost image.
Existing ECS services and log groups can temporarily stay in place.
```

Long-term recommended names:

```text
loj/domjudge-server
loj/domjudge-judgehost
/ecs/loj-prod-domjudge-server
/ecs/loj-prod-domjudge-judgehost
```

### 8. Redis And Valkey

Judge0 currently depends on Redis/Valkey for its queue path.

The local DOMjudge stack does not reuse the Judge0 Redis queue. These can eventually be removed from the judge backend after production cutover:

```text
Judge0 Redis/Valkey
REDIS_HOST
REDIS_PORT
REDIS_PASSWORD
Judge0-specific queue env
```

Do not remove Valkey until the orchestrator no longer has any Judge0 path enabled and the production DOMjudge task definitions have their own health checks and queue observability.

If a future DOMjudge customization introduces Redis for caching or queueing, add it with DOMjudge-specific env names instead of reusing Judge0 queue names.

### 9. First Things To Verify

Before orchestrator cutover, confirm these facts against the local MariaDB-backed DOMjudge stack:

```text
1. Whether the normal DOMjudge HTTP API covers the submission and result data LOJ needs.
2. Exact submission creation endpoint and payload shape.
3. Exact judgement/result/runs endpoint and fields needed for LOJ case results.
4. How problem packages and testcases are created or updated.
5. Whether orchestrator can avoid direct DOMjudge DB access.
6. If direct DB access is needed, which DOMjudge tables are stable enough to read.
7. Whether judgehost requires privileged EC2/cgroups settings in production.
8. How queue depth, judging progress, and judgehost failures should be surfaced in LOJ admin UI.
```

## What Not To Do

Avoid these designs:

```text
Do not make DOMjudge the only problem database for LOJ.
Do not make LOJ problem pages read directly from DOMjudge tables.
Do not couple tags, voting, visibility, and permissions to DOMjudge schema.
Do not keep Judge0-specific env names for DOMjudge runtime long term.
Do not store only DOMjudge submission ids without LOJ submission records.
```

## Why This Design

This design keeps the product model stable while replacing the judge engine.

Benefits:

```text
LOJ UI and product features remain independent.
DOMjudge can be upgraded, rebuilt, or replaced without losing LOJ data.
Problem editing remains controlled by LOJ.
Judgehost performance benefits can be used without adopting DOMjudge as the whole product backend.
Future DB separation remains straightforward.
```
