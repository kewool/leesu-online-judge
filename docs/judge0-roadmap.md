# Judge0 Roadmap

This document tracks the next engineering steps for the Judge0-based judge stack.

The current direction is to keep Judge0 as the execution engine and extend it for online-judge workloads instead of replacing it with a brand-new runner.

## Current Baseline

The stack already supports these Judge0 extensions:

- compile-only and run-only execution modes
- temporary compile artifacts stored in shared object storage
- per-submission artifact cleanup after judging
- multi-worker-safe artifact restore through presigned URLs

This removed the largest source of wasted work for compiled languages, but the system still pays too much per-testcase orchestration cost.

## Goals

- Reduce end-to-end latency for large testcase sets.
- Keep verdict semantics stable while tuning performance.
- Make multi-worker deployments safe by default.
- Improve runtime and memory interpretation without breaking correctness.
- Add missing online-judge features incrementally inside the Judge0 fork.

## Priority 0: Regression Safety

Before deeper Judge0 changes, the fork needs a repeatable regression suite.

Work:

- Add smoke tests for compile-only, run-only, and artifact cleanup flows.
- Add language coverage for at least `cpp17`, `python3`, and `java17`.
- Add sanity cases for compile error, runtime error, time limit, memory limit, and accepted output.
- Add metric sanity tests such as `sleep(1)` and busy-loop programs.
- Add a multi-worker artifact test that verifies compile and run can land on different workers.

Done when:

- A future Judge0 image change can be validated without manual ad-hoc testing.
- The shared-artifact path is covered by automated checks.

## Priority 1: Run Many Inside Judge0

The current stack still creates one Judge0 run-only submission per testcase. That means the platform still pays for per-case submission creation, queueing, polling, and Judge0 bookkeeping.

Target direction:

- Add a `run_many` style execution mode inside the Judge0 fork.
- Keep one compiled artifact per submission.
- Restore that artifact into a fresh sandbox for each testcase inside the worker.
- Return one aggregated result payload that includes per-case outcomes.

Why this matters:

- This is the largest remaining performance win after compile-once reuse.
- It reduces poll overhead and Judge0 submission churn for problems with many cases.

Main files likely affected:

- [`infra/judge0/overrides/isolate_job_compile_artifacts.rb`](</C:/Users/kewool/Downloads/online_judge/infra/judge0/overrides/isolate_job_compile_artifacts.rb>)
- [`services/orchestrator/src/judge/judge.service.ts`](</C:/Users/kewool/Downloads/online_judge/services/orchestrator/src/judge/judge.service.ts>)

Done when:

- A compiled submission with many testcases uses one compile step and one Judge0 run-many step instead of one run-only submission per testcase.
- Case-level verdict data is still available in judge metadata.

## Priority 2: Special Judge Checker Compile Once

Special judge problems still leave performance on the table if the checker path recompiles unnecessarily.

Work:

- Reuse the same compile-artifact model for checker binaries.
- Separate checker compile and checker run phases.
- Keep checker execution isolated per testcase.

Why this matters:

- Special judge workloads should not regress relative to standard judging.
- The same artifact pipeline can serve both contestant code and checker code.

Done when:

- Checker compilation is no longer repeated wastefully across testcase runs.

## Priority 3: Metric Model Hardening

The platform currently stores Judge0-derived runtime and memory values, which are good enough for enforcement but not yet ideal for display or benchmarking.

Work:

- Preserve raw judge metrics explicitly.
- Separate enforcement metrics from display metrics when needed.
- Keep memory on the current improved path and document exactly which Judge0 field is used.
- Add CPU-time and wall-time sanity checks to the regression suite.
- Decide whether display runtime should stay raw or use a judge-local normalization policy.

Why this matters:

- Metric changes are easy to introduce accidentally when optimizing the runner.
- BOJ-style expectations should not silently change without a versioned policy.

Done when:

- Runtime and memory changes are deliberate, documented, and testable.

## Priority 4: Judge Versioning and Rejudge Policy

Judge behavior now depends on runner logic, artifact policy, and metric interpretation. Those changes need an explicit version trail.

Work:

- Add a human-readable `judgeVersion` or equivalent policy version to stored submissions.
- Separate runner-version bumps from metric-policy bumps where practical.
- Define when a change requires mandatory rejudge versus optional rejudge.
- Make cache invalidation follow the same versioning model.

Why this matters:

- Without explicit versioning, old cached results and new judge behavior are easy to mix.
- Rejudge planning becomes much easier when submissions can be grouped by judge version.

Done when:

- It is easy to answer which submissions were judged under which runner behavior.

## Priority 5: Operational Hardening

The Judge0 fork is now doing more than vanilla code execution, so operations need stronger guardrails.

Work:

- Add lifecycle rules for temporary artifact objects.
- Add alerts for artifact upload, download, and delete failures.
- Record enough identifiers in logs to trace one submission across API, orchestrator, Judge0, and object storage.
- Track deployed image tags or digests in release notes or deploy logs.
- Document the minimum IAM permissions for orchestrator artifact handling.

Done when:

- Multi-worker production incidents can be debugged from logs without guessing.
- Temporary artifacts cannot accumulate forever after partial failures.

## Priority 6: Interactive Support

Interactive support is still out of scope for the current stack, but this is the natural next feature if the Judge0 fork continues to grow.

Work:

- Design an interactor execution model that keeps contestant code and interactor connected safely.
- Define timeout, idle timeout, transcript capture, and verdict mapping rules.
- Revisit CPU-core affinity and reproducibility concerns before calling the feature production-ready.

Important note:

- This should come after standard and special judging are faster and more stable.

## Explicit Non-Goals For Now

These are intentionally not the next step:

- replacing Judge0 with a brand-new custom runner
- adding long-lived cross-submission compile cache on judge disks
- migrating the whole stack to a new cgroup strategy immediately
- chasing BOJ-identical runtime numbers before the pipeline is operationally stable

## Recommended Order

1. Regression safety
2. Run many inside Judge0
3. Special judge checker compile once
4. Metric model hardening
5. Judge versioning and rejudge policy
6. Operational hardening
7. Interactive support
