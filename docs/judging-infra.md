# Judging Infrastructure

This document explains how submissions flow through the current DOMjudge-backed judge stack and how runtime and memory numbers should be interpreted.

## Overview

The platform splits public application traffic from internal judging work:

- `apps/web` serves the frontend.
- `services/api` owns the public API and submission creation.
- `services/orchestrator` owns problem synchronization, submission execution, verdict aggregation, and judge metadata.
- `minio` stores platform problem bundles, testcase assets, and submission source objects.
- `domjudge-domserver` owns DOMjudge's HTTP API and judge state.
- `domjudge-judgehost` runs sandboxed program executions.
- `domjudge-mariadb` stores DOMjudge backend state.
- `main-db` stores application state and final submission records.
- `judge-meta-db` stores platform judge execution metadata.

In local development, these services are wired together through [`docker-compose.yml`](</C:/Users/kewool/Downloads/online_judge/docker-compose.yml>).

## Submission Flow

1. The API accepts a submission and persists it in the main database.
2. The API dispatches the submission to the orchestrator using the internal service token.
3. The orchestrator loads the platform problem manifest and testcase files from object storage.
4. If `JUDGE_BACKEND=domjudge`, the orchestrator ensures the corresponding DOMjudge problem exists and is up to date.
5. The orchestrator submits one source file to DOMjudge through `POST /api/v4/contests/{cid}/submissions`.
6. DOMjudge compiles and runs the submitted source against its synced testcase set on judgehost.
7. The orchestrator polls DOMjudge `judgements` and `runs`, converts verdicts back into platform verdicts, and writes platform case results.
8. Runtime comes from DOMjudge `/runs`; memory comes from DOMjudge `judging_run_output.metadata` via `DOMJUDGE_DATABASE_URL`.
9. The orchestrator writes the final aggregate result to `main-db` and detailed execution metadata to `judge-meta-db`.

For special judge and interactive problems, the DOMjudge adapter is not complete yet. The current DOMjudge path should be treated as standard-batch judging only.

## Runtime and Memory Semantics

The current system is designed for correctness and operational simplicity, not for benchmark-grade performance measurement.

Important details:

- DOMjudge returns per-run CPU runtime as `run_time`.
- DOMjudge's standard `/runs` API does not expose peak memory.
- Peak memory is read from DOMjudge run metadata as `memory-bytes` and converted to `memoryKb`.
- The final submission runtime and memory are the maximum values across all testcase results.
- If `DOMJUDGE_DATABASE_URL` is not configured or DOMjudge metadata is unavailable, memory remains `null` and the UI should show `-`.
- Small programs can still show numbers dominated by language runtime startup, sandbox overhead, and judgehost environment rather than algorithmic cost.

Because of that, these numbers are useful for:

- limit enforcement
- rough debugging
- comparing repeated submissions in the same language on the same judge

These numbers are not reliable for:

- comparing this judge against BOJ or another online judge
- comparing languages against each other using tiny programs
- treating `0 ms` or `1 MB` style outputs from another judge as an expected baseline here

## Why Numbers Differ From BOJ

BOJ and this platform do not share the same runner, measurement pipeline, sandbox implementation, or display rules.

This platform currently uses DOMjudge judgehost metrics. A solution that appears as `0 ms` and `1 MB` elsewhere may appear as a nonzero runtime and larger memory here because the runtime, interpreter startup, cgroup/isolate accounting, and display policy differ.

That difference does not imply an incorrect verdict. It means the execution environment and metric collection model are different.

## Local Stack Notes

The local stack uses:

- source-built DOMjudge domserver and judgehost images under [`infra/domjudge`](</C:/Users/kewool/Downloads/online_judge/infra/domjudge>)
- MariaDB for DOMjudge backend state
- PostgreSQL for platform application and judge metadata
- MinIO for platform object storage

Relevant configuration lives in:

- [`docker-compose.yml`](</C:/Users/kewool/Downloads/online_judge/docker-compose.yml>)
- [`services/orchestrator/.env`](</C:/Users/kewool/Downloads/online_judge/services/orchestrator/.env>)
- [`services/orchestrator/src/common/config.ts`](</C:/Users/kewool/Downloads/online_judge/services/orchestrator/src/common/config.ts>)

Required DOMjudge adapter settings:

- `JUDGE_BACKEND=domjudge`
- `DOMJUDGE_BASE_URL`
- `DOMJUDGE_USERNAME`
- `DOMJUDGE_PASSWORD`
- `DOMJUDGE_CONTEST_ID`
- `DOMJUDGE_TEAM_ID`
- `DOMJUDGE_USER_ID`
- `DOMJUDGE_PROBLEM_ID_TEMPLATE`
- `DOMJUDGE_DATABASE_URL`

Problem-specific testcase limits override orchestrator defaults at synchronization and execution time where DOMjudge supports them.

## When To Revisit The Design

If the platform needs BOJ-like or benchmark-oriented performance numbers, DOMjudge's default API and display metrics are not enough.

That would require a stricter runner and host policy, such as:

- CPU-time-first measurement and a separate generous wall-time guard
- pinned cores and disabled SMT for judgehost machines
- a stable cgroup/isolate configuration for peak memory
- explicit normalization or display policy for language-specific overhead

Until then, runtime and memory should be presented as judge-local reference values rather than absolute performance scores.

For the planned `STANDARD`-only fast path, see [`standard-fast-runner-plan.md`](./standard-fast-runner-plan.md).
