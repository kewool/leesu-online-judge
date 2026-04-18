# Judging Infrastructure

This document explains how submissions flow through the local and production judge stack, what Judge0 is responsible for, and how runtime and memory numbers should be interpreted.

## Overview

The platform splits public application traffic from internal judging work:

- `apps/web` serves the frontend.
- `services/api` owns the public API and submission creation.
- `services/orchestrator` owns testcase execution, verdict aggregation, and judge metadata.
- `minio` stores problem bundles and testcase assets.
- `judge0-server` and `judge0-worker` run sandboxed program executions.
- `main-db` stores application state and final submission records.
- `judge-meta-db` stores judge execution metadata.

In local development, these services are wired together through [`docker-compose.yml`](</C:/Users/kewool/Downloads/online_judge/docker-compose.yml>).

## Submission Flow

1. The API accepts a submission and persists it in the main database.
2. The API dispatches the submission to the orchestrator using the internal service token.
3. The orchestrator loads the problem manifest and testcase files from object storage.
4. The orchestrator first creates one Judge0 compile-only request for the submission and gives it a presigned upload URL for a temporary compile artifact in shared object storage.
5. The orchestrator then creates one Judge0 run-only request per testcase with a presigned download URL so any Judge0 worker can restore the compile artifact into a fresh sandbox before execution.
6. The orchestrator maps Judge0 statuses to platform verdicts, stores per-case judge metadata, and writes the final aggregate result back to the main database.

For special judge problems, the orchestrator also runs a separate checker execution after the contestant program finishes.

## Runtime and Memory Semantics

The current system is designed for correctness and operational simplicity, not for benchmark-grade performance measurement.

Important details:

- The orchestrator compiles each supported compiled-language submission once, then executes testcase runs in fresh sandboxes using a temporary compile artifact.
- Temporary compile artifacts are scoped to one submission, stored in shared object storage, and deleted by the orchestrator after judging finishes.
- Judge workers only sweep stale local fallback artifacts by file age. Shared-object-storage leftovers should be handled by explicit deletion and bucket lifecycle policy.
- The displayed `runtimeMs` and `memoryKb` values are derived directly from Judge0 response fields.
- The final submission runtime and memory are the maximum values across all testcase results.
- Small programs can still show numbers that are dominated by language runtime startup, sandbox overhead, or Judge0 measurement characteristics rather than algorithmic cost.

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

This platform currently uses Judge0 raw metrics, so it is normal for a solution that appears as `0 ms` and `1 MB` elsewhere to appear as `16 ms` and `7 MB` here.

That difference does not imply an incorrect verdict. It means the execution environment and metric collection model are different.

## Local Stack Notes

The local stack uses:

- Judge0 CE with batched submissions enabled
- a dedicated Judge0 PostgreSQL instance
- a dedicated Judge0 Redis instance
- privileged Judge0 containers for local sandbox execution

Relevant configuration lives in:

- [`infra/judge0/.env`](</C:/Users/kewool/Downloads/online_judge/infra/judge0/.env>)
- [`services/orchestrator/.env`](</C:/Users/kewool/Downloads/online_judge/services/orchestrator/.env>)
- [`services/orchestrator/src/common/config.ts`](</C:/Users/kewool/Downloads/online_judge/services/orchestrator/src/common/config.ts>)

Default local limits come from both the orchestrator and Judge0:

- orchestrator defaults such as `DEFAULT_TIME_LIMIT_MS`, `DEFAULT_MEMORY_LIMIT_KB`, and poll timing
- Judge0 container limits such as `CPU_TIME_LIMIT`, `WALL_TIME_LIMIT`, and `MEMORY_LIMIT`

Problem-specific testcase limits override those defaults at execution time.

## When To Revisit The Design

If the platform needs BOJ-like or benchmark-oriented performance numbers, Judge0 raw metrics are not enough.

That would require a different measurement strategy, such as:

- a custom runner that measures CPU time and peak RSS directly
- tighter control over per-language runtime initialization
- explicit normalization or display policy for language-specific overhead

Until then, runtime and memory should be presented as judge-local reference values rather than absolute performance scores.
