# Special Checker Artifact Design

This document defines the production design for precompiled custom-checker artifacts for `SPECIAL` judging in FastRunner.

The goal is to remove per-submission checker compilation from the critical path without weakening revision traceability, judge correctness, or sandbox guarantees.

## Problem

Current FastRunner `SPECIAL` flow compiles the submitted program once per submission and also compiles the custom checker once per submission. The checker build output is deleted with the submission work directory, so the next submission rebuilds the same checker again.

That has three bad effects:

- `SPECIAL` submissions pay a fixed startup delay that `STANDARD` submissions do not.
- progress UI can show `current case 1` while the runner is still compiling the checker
- repeated submissions and rejudges waste CPU on identical checker builds

The checker source belongs to the problem revision, not to the submission. The correct caching unit is therefore the checker definition, not the user submission.

## Core Decision

Use two separate identities:

- `judgeRevision`: the semantic problem judging contract
- `checkerBuild`: one compiled artifact for one checker definition under one toolchain fingerprint

The active problem route points to a `judgeRevision`. A `judgeRevision` may reuse an existing `checkerBuild` or require a new one.

This split is required because:

- testcase/limit/scoring edits should create a new semantic revision even if the checker binary is reusable
- toolchain upgrades should invalidate checker binaries even when the semantic problem revision did not change
- judge attempts must remain traceable to both the semantic revision and the concrete checker artifact used

## Non-Goals

This design does not introduce:

- interactive judging
- checker daemons or shared in-memory checker state across testcases
- user-provided checker uploads outside normal problem editing permissions
- compile-result reuse for user submissions

## Requirements

- no synchronous checker compilation on the submission critical path
- no permanent checker storage on judge hosts
- source of truth must be shared across runner instances
- local runner cache may be evicted at any time without data loss
- problem edits must not silently destroy the currently active ready judge revision
- submissions and rejudges must record the exact `judgeRevision` and `checkerBuild`
- toolchain changes must invalidate old checker artifacts
- missing or corrupt artifacts must fail safe, not produce `ACCEPTED`

## High-Level Architecture

```text
problem editor / API
  -> validate judge data
  -> create candidate judge revision
  -> enqueue checker build if needed

orchestrator
  -> owns revision activation
  -> owns checker-build queue orchestration
  -> records judgeRevisionId and checkerBuildId on judge attempts

fastrunner build worker
  -> compiles checker in sandbox
  -> emits artifact + metadata
  -> uploads to object storage

fastrunner runtime worker
  -> fetches prebuilt checker artifact by key
  -> keeps local LRU cache
  -> runs checker without recompiling

object storage
  -> source of truth for checker artifacts
```

The build path should stay on judge infrastructure, not in the API or web process, because it needs the real compiler toolchain and sandbox environment.

## Data Model

### 1. Problem judge revision

Add an immutable revision record for semantic judge data:

```text
ProblemJudgeRevision
  id
  problemId
  revisionNumber
  status: DRAFT | BUILDING | READY | FAILED | RETIRED
  strategy
  manifestSnapshot
  manifestHash
  checkerSpecHash nullable
  checkerBuildId nullable
  buildError nullable
  createdAt
  buildStartedAt nullable
  buildCompletedAt nullable
  activatedAt nullable
```

Problem points to the active revision:

```text
Problem.activeJudgeRevisionId
```

`manifestHash` is the hash of semantic judge inputs:

- strategy
- testcase input/output keys
- per-case limits
- subtask/group scoring
- checker type/policy/runtime config

Statement-only edits must not change `manifestHash`.

### 2. Checker build

Add a separate compiled-build record:

```text
CheckerBuild
  id
  checkerSpecHash
  toolchainFingerprint
  status: BUILDING | READY | FAILED
  languageKey
  sourceHash
  artifactKey
  artifactSizeBytes nullable
  compileOutput nullable
  buildError nullable
  createdAt
  completedAt nullable
```

`checkerSpecHash` is the hash of checker semantics and source inputs:

- checker language
- normalized checker source
- checker auxiliary files, if any are later supported
- checker compile flags and runner-side checker policy schema version

`toolchainFingerprint` is the hash of the execution environment:

- runner image digest or build id
- compiler version string
- compile command template
- target architecture
- artifact schema version

This means the same checker source may have multiple builds over time if the toolchain changes.

### 3. Judge attempt snapshot

Store both identities on each attempt:

```text
JudgeAttempt
  judgeRevisionId
  checkerBuildId nullable
```

This is required for:

- admin debugging
- rejudge traceability
- comparing results after checker or toolchain changes

## Artifact Key And Contents

Artifact key:

```text
judge-checkers/<checkerSpecHash>/<toolchainFingerprint>.tar.gz
```

The object must contain:

- compiled checker runtime files
- `metadata.json`
- optional bounded compile log for admin debugging

`metadata.json` must include:

- `artifactSchemaVersion`
- `checkerSpecHash`
- `toolchainFingerprint`
- `languageKey`
- `createdAt`
- `entrypoint`
- declared runtime files and per-file sha256

Do not use the object key itself as trust. The runtime must verify metadata and file hashes after download.

## Storage Policy

### Source of truth

Use shared object storage, under the problems bucket or a dedicated checker-artifact bucket. Do not keep the canonical copy on the judge host.

Recommended prefix:

```text
judge-checkers/
```

Reason:

- checker artifacts belong to problem judge data, not to submissions
- runner instances may scale horizontally
- local judge disks are small and non-authoritative

### Local runtime cache

Each FastRunner host keeps a local extracted cache:

```text
/var/lib/loj/checker-cache/
```

Properties:

- bounded by size
- LRU eviction
- safe to wipe on restart
- read-only at execution time

Recommended default:

- size cap: `2 GiB`
- eviction target: drop oldest entries until usage is below `85%`

This is enough for a very large number of C/C++ checkers and still reasonable if some Go/Kotlin checkers exist.

## Build Flow

### Problem save with `SPECIAL` custom checker

1. API validates the uploaded judge data.
2. API computes `manifestHash` and `checkerSpecHash`.
3. API creates a candidate `ProblemJudgeRevision`.
4. If checker type is not `custom`, the revision can become `READY` immediately.
5. If checker is `custom`, orchestrator looks up a `READY` `CheckerBuild` for `(checkerSpecHash, toolchainFingerprint)`.
6. If found, the revision attaches that build and becomes `READY`.
7. If not found, create or reuse a `BUILDING` `CheckerBuild`, mark the revision `BUILDING`, and enqueue a build job.
8. Build job compiles the checker in sandbox, uploads the artifact, verifies it, and marks the build `READY`.
9. Orchestrator atomically sets the candidate revision to `READY` and updates `Problem.activeJudgeRevisionId`.

### Build failure

If checker build fails:

- candidate revision becomes `FAILED`
- `buildError` and bounded `compileOutput` are stored for admin UI
- existing active ready revision remains unchanged

This is critical. Problem updates must be copy-on-write, not in-place replacement.

## Runtime Flow

Submission-time flow for a custom checker:

1. Orchestrator resolves `Problem.activeJudgeRevisionId`.
2. Orchestrator sends `checkerBuildId` and `artifactKey` to FastRunner, not checker source code.
3. FastRunner checks local cache.
4. On local miss, FastRunner downloads the artifact from object storage, verifies metadata and hashes, extracts into local cache, and marks last-access time.
5. FastRunner executes the checker artifact for each testcase.

Submission-time flow must never compile the checker.

## Update Policy

This is the policy the product should follow when a problem is edited.

### A. Statement-only edit

- no new `judgeRevision`
- no new `checkerBuild`
- no stale-submission marking

Examples:

- title
- statement markdown
- tags
- samples shown to users

### B. Testcase / limit / scoring edit

- new `judgeRevision`
- existing `checkerBuild` may be reused if checker spec is unchanged
- existing submissions become stale and rejudgeable

Examples:

- testcase input/output changed
- time limit changed
- memory limit changed
- subtask grouping or score changed

### C. Checker source or checker language edit

- new `judgeRevision`
- new `checkerSpecHash`
- new `checkerBuild` required
- existing submissions become stale and rejudgeable

Examples:

- custom checker source changed
- checker language changed from `cpp17` to `python3`
- checker auxiliary files changed

### D. Checker runtime config edit

If later we add checker args/env/runtime files:

- new `judgeRevision`
- rebuild only if the compile-time checker inputs changed
- otherwise reuse build and change only runtime metadata

### E. Toolchain change

- no new semantic `judgeRevision`
- new `checkerBuild` required for affected checker specs
- old submissions are not automatically marked stale
- admin may choose a mass rejudge if the toolchain change is judged semantically relevant

Examples:

- runner image changed
- `g++` version changed
- compile flags template changed

This distinction is important. Semantic problem edits and infrastructure rebuilds are not the same event.

## Activation Policy

Do not activate a candidate revision until:

- manifest validation passed
- checker build is `READY`, if a custom checker exists

Activation must be atomic:

- either the old ready revision remains active
- or the new ready revision becomes active

Never leave the problem pointing at a partially built revision.

If there is no previous ready revision and the first checker build fails:

- the problem remains unjudgeable
- public submissions are blocked
- admin sees the compile/build error

## Rejudge Policy

When a new active `judgeRevision` is published:

- submissions judged against older semantic revisions are marked stale
- admin UI can rejudge one submission, one problem, or all stale submissions

When only `checkerBuild` changes due to toolchain upgrade:

- attempts remain queryable by old build id
- old attempts are not automatically stale
- optional admin action may enqueue a maintenance rejudge

## Failure Handling

### Artifact missing in local cache

- download from object storage
- verify
- proceed

### Artifact missing in object storage but DB says `READY`

- fail judging with `SYSTEM_ERROR`
- mark the build unusable
- enqueue rebuild of that `checkerSpecHash`

Do not fall back to synchronous checker compilation on the user submission path. That would reintroduce the same latency problem and make runtime behavior unpredictable.

### Artifact hash mismatch or corrupted extraction

- fail the current build or run
- quarantine the local cache entry
- mark build as invalid
- enqueue rebuild

## Cleanup Policy

### Object storage cleanup

Keep:

- all `READY` builds referenced by an active `judgeRevision`
- all builds referenced by any `JudgeAttempt` inside the historical retention window
- recent `FAILED` build logs for debugging

Delete:

- orphaned `READY` builds with no referencing revision or attempt after retention
- old `FAILED` builds after a shorter debug retention

Recommended retention:

- orphaned ready build retention: `30 days`
- failed build log retention: `7 days`

### Local cache cleanup

Local cache is not authoritative.

Evict by:

- total size
- least recent access
- optional age floor to avoid thrashing

Recommended local cleanup:

- check every `5 minutes`
- size cap `2 GiB`
- evict until below `1.7 GiB`

## Security Model

Custom checker code is still code execution and must be treated with the same sandbox posture as current custom checker execution.

Required properties:

- checker build runs inside the judge sandbox, not on the app host
- checker runtime executes under the same no-network isolation
- local artifact cache is read-only during execution
- object storage access is least-privilege and judge-only
- artifact metadata and extracted files are hash-verified before execution

## Progress And Product Behavior

Current progress can misleadingly show `current case 1` before the first testcase starts. Once checker prebuild is introduced, progress should be corrected as part of the same feature set.

Required UI states:

- `dispatching`
- `compiling submission`
- `preparing checker`
- `running testcase N`

Do not show `currentCase` before the first actual testcase run starts.

## Rollout Plan

### Phase 1. Data model

- add `ProblemJudgeRevision`
- add `CheckerBuild`
- add `Problem.activeJudgeRevisionId`
- attach `judgeRevisionId` and `checkerBuildId` to `JudgeAttempt`

### Phase 2. Builder path

- add checker build queue
- add build worker path on judge infrastructure
- upload verified artifacts to object storage

### Phase 3. Problem editing

- problem save creates candidate revisions
- activate only on successful build
- admin UI shows build status and compile errors

### Phase 4. Runtime switch

- FastRunner accepts `checkerBuildId` / `artifactKey`
- runtime fetches cached artifact instead of source code
- remove submission-path checker compilation

### Phase 5. UX and operations

- fix progress states
- add stale-revision admin UI
- add cache/build metrics

## Acceptance Criteria

- repeated `SPECIAL` submissions with unchanged checker do not compile the checker again
- problem edits do not replace the active ready revision until checker build succeeds
- each judge attempt stores exact `judgeRevision` and `checkerBuild`
- toolchain changes invalidate old builds without forcing semantic revision churn
- local cache can be wiped without losing correctness
- missing artifacts fail closed and are rebuildable
- progress no longer shows testcase 1 while only build work is happening

## Recommended First Implementation Scope

Implement in this order:

1. immutable `judgeRevision`
2. `checkerBuild` table and object-storage artifact format
3. builder queue plus sandboxed checker compile
4. submission runtime artifact fetch/cache
5. progress state cleanup

Do not start with runtime lazy-build fallback. That hides the real architecture and keeps the user-visible latency problem alive.
