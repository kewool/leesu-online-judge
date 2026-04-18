# Judge0 Roadmap

This document tracks the next engineering steps for the Judge0-based judge stack.

The current direction is to keep Judge0 as the execution engine and extend it for online-judge workloads instead of replacing it with a brand-new runner.

## Current Baseline

The stack already supports these Judge0 extensions:

- compile-only and run-only execution modes
- run-many execution mode for standard judging on compiled languages
- chunked run-many dispatch so large testcase sets can use multiple Judge0 worker slots
- temporary compile artifacts stored in shared object storage
- per-submission artifact cleanup after judging
- multi-worker-safe artifact restore through presigned URLs

Standard compiled-language submissions now use one compile-only step and chunked run-many steps instead of one Judge0 execution per testcase. The current orchestrator chunk policy is 16 cases per run-many job with up to 4 run-many jobs in flight for one submission.

The main remaining performance gaps are outside that core path:

- special judge checker compilation still is not on the same compile-once path
- interpreted languages still use per-case Judge0 executions
- run-many progress is still chunk-grained because Judge0 only exposes one token per run-many chunk

## Current Validation Commands

The fork now has two concrete regression entry points:

- `npm run tests:judge0:smoke`
  - Runs a live local smoke check against `judge0-server`, shared object storage, and the current artifact judging path.
  - Covers C++ compile-only/run-only flow, C++ run-many flow, Python accepted, Java artifact flow, compile error, runtime error, time limit, low-memory kill, and a `sleep(1)` CPU-time sanity submission.
- `bundle exec rspec spec/jobs/isolate_job_spec.rb spec/models/submission_spec.rb`
  - Runs targeted Judge0 unit coverage for artifact flow helpers, run-many aggregation, metric selection, and decoded submission-field cache invalidation inside [`infra/judge0/app/jobs/isolate_job.rb`](</C:/Users/kewool/Downloads/online_judge/infra/judge0/app/jobs/isolate_job.rb>) and [`infra/judge0/app/models/submission.rb`](</C:/Users/kewool/Downloads/online_judge/infra/judge0/app/models/submission.rb>).

Current live-smoke behavior to remember:

- Low-memory pressure currently comes back as Judge0 `Runtime Error (NZEC)` with exit code `137`, not as a distinct `MLE` status.
- The smoke suite intentionally locks that current behavior in until the platform introduces a separate memory-limit verdict mapping.

## Goals

- Reduce end-to-end latency for large testcase sets.
- Keep verdict semantics stable while tuning performance.
- Make multi-worker deployments safe by default.
- Improve runtime and memory interpretation without breaking correctness.
- Add missing online-judge features incrementally inside the Judge0 fork.

## Priority 0: Regression Safety

The fork now has a real regression entry point. This priority stays active because every deeper Judge0 change should extend the suite instead of going back to ad-hoc manual checks.

Work:

- Keep compile-only, run-only, run-many, and artifact cleanup flows covered.
- Keep language coverage for at least `cpp17`, `python3`, and `java17`.
- Keep sanity cases for compile error, runtime error, time limit, memory limit, and accepted output.
- Expand metric sanity tests beyond `sleep(1)` to include a busy-loop case.
- Add a multi-worker artifact test that verifies compile and run can land on different workers.

Done when:

- A future Judge0 image change can be validated without manual ad-hoc testing.
- The shared-artifact path is covered by automated checks, including different-worker execution.

## Priority 1: Run Many Inside Judge0

The baseline run-many path now exists for standard judging on compiled languages. This priority is now about finishing and hardening that path instead of inventing it.

Target direction:

- Keep one compiled artifact per submission.
- Restore that artifact into a fresh sandbox for each testcase inside the worker.
- Return one aggregated result payload that includes per-case outcomes.
- Keep per-case judge metadata available in the orchestrator even though Judge0 only returns one token per run-many chunk.
- Revisit payload size if embedding testcase data directly into Judge0 metadata becomes too large.
- Tune run-many chunk size and chunk concurrency using production data.

Why this matters:

- This already removed the largest remaining standard-judge overhead after compile-once reuse.
- The remaining work is about operational safety, observability, and scaling limits rather than raw feasibility.

Main files likely affected:

- [`infra/judge0/app/jobs/isolate_job.rb`](</C:/Users/kewool/Downloads/online_judge/infra/judge0/app/jobs/isolate_job.rb>)
- [`services/orchestrator/src/judge/judge.service.ts`](</C:/Users/kewool/Downloads/online_judge/services/orchestrator/src/judge/judge.service.ts>)

Done when:

- Standard compiled-language submissions reliably use one compile step and chunked Judge0 run-many steps.
- Case-level verdict data is still available in judge metadata.
- Payload size and progress reporting are acceptable in production.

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

1. Keep regression coverage current
2. Special judge checker compile once
3. Metric model hardening
4. Judge versioning and rejudge policy
5. Operational hardening
6. Interactive support
