# Judging Infrastructure

This document explains how submissions flow through the current FastRunner-backed judge stack and how runtime and memory numbers should be interpreted.

## Overview

The platform splits public application traffic from internal judging work:

- `apps/web` serves the frontend.
- `services/api` owns the public API and submission creation.
- `services/orchestrator` owns problem synchronization, submission execution, verdict aggregation, and judge metadata.
- `minio` stores platform problem bundles, testcase assets, and submission source objects.
- `loj-fastrunner` owns compilation, sandboxed execution, testcase caching, and per-case progress for standard problems.
- `main-db` stores application state and final submission records.
- `judge-meta-db` stores platform judge execution metadata.

DOMjudge remains as a legacy/fallback backend in code, but the default runtime path is `JUDGE_BACKEND=fast-runner`.

In local development, these services are wired together through [`docker-compose.yml`](</C:/Users/kewool/Downloads/online_judge/docker-compose.yml>).

## Submission Flow

1. The API accepts a submission and persists it in the main database.
2. The API dispatches the submission to the orchestrator using the internal service token.
3. The orchestrator loads the platform problem manifest and signs source/testcase object URLs.
4. If `JUDGE_BACKEND=fast-runner`, the orchestrator creates one FastRunner job through `POST /v1/jobs`.
5. FastRunner compiles the source once, executes standard testcases inside cgroup-backed worker slots, and reports per-case progress.
6. The orchestrator polls `GET /v1/jobs/{jobId}`, mirrors case progress into `judge-meta-db`, and converts the final response into platform verdicts.
7. The orchestrator writes the final aggregate result to `main-db` and detailed execution metadata to `judge-meta-db`.

FastRunner currently supports `STANDARD` problems without custom checkers. Unsupported problem strategies fail closed unless the deployment is explicitly rolled back to another backend.

## Runtime and Memory Semantics

The current system is designed to be faster than the DOMjudge path for standard batch judging while keeping judge-local metrics stable enough for user feedback.

Important details:

- FastRunner reports per-case runtime and memory from its cgroup-backed execution engine.
- The final submission runtime and memory are the maximum values across all testcase results.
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

This platform currently uses FastRunner metrics. A solution that appears as `0 ms` and `1 MB` elsewhere may appear as a nonzero runtime and larger memory here because the runtime, interpreter startup, cgroup accounting, and display policy differ.

That difference does not imply an incorrect verdict. It means the execution environment and metric collection model are different.

## Local Stack Notes

The local stack uses:

- FastRunner image under [`infra/loj-fastrunner`](</C:/Users/kewool/Downloads/online_judge/infra/loj-fastrunner>)
- PostgreSQL for platform application and judge metadata
- MinIO for platform object storage

Relevant configuration lives in:

- [`docker-compose.yml`](</C:/Users/kewool/Downloads/online_judge/docker-compose.yml>)
- [`services/orchestrator/.env`](</C:/Users/kewool/Downloads/online_judge/services/orchestrator/.env>)
- [`services/orchestrator/src/common/config.ts`](</C:/Users/kewool/Downloads/online_judge/services/orchestrator/src/common/config.ts>)

Required FastRunner adapter settings:

- `JUDGE_BACKEND=fast-runner`
- `FAST_RUNNER_URL` for a single runner, or `FAST_RUNNER_URLS` for multiple runner instances
- `FAST_RUNNER_AUTH_TOKEN` as an orchestrator secret/env value when runner execution endpoints should require `X-Fast-Runner-Token`
- `FAST_RUNNER_DEFAULT_CHECKER_POLICY`
- `FAST_RUNNER_REQUEST_TIMEOUT_MS`

When multiple URLs are configured, the orchestrator polls each runner's `/v1/capacity` and submits to the runner with the lowest active plus queued job count. Polling and cancellation stay sticky to the runner that accepted the job.

Problem-specific testcase limits override problem-level defaults when the FastRunner request is built.

## When To Revisit The Design

If the platform needs BOJ-like or benchmark-oriented performance numbers, the FastRunner host policy must stay strict and observable.

That would require a stricter runner and host policy, such as:

- CPU-time-first measurement and a separate generous wall-time guard
- pinned cores and a stable CPU policy for runner machines
- a stable cgroup configuration for peak memory
- explicit normalization or display policy for language-specific overhead

Until then, runtime and memory should be presented as judge-local reference values rather than absolute performance scores.

For the original FastRunner design notes, see [`standard-fast-runner-plan.md`](./standard-fast-runner-plan.md).
For the next product/code work, see [`judge-development-plan.md`](./judge-development-plan.md).
