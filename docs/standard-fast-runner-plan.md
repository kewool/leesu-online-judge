# STANDARD Fast Runner Production Design

> Historical design. The DOMjudge rollout and fallback described below were superseded. See [Judging Infrastructure](judging-infra.md) for the current stack.

This document defines the production-grade design for a BOJ-like fast runner for `STANDARD` problems.

The goal is not to ship a reduced first cut and improve it later. The fast runner must meet the correctness, isolation, measurement, and operational bar before it is enabled for any production traffic. Partial implementations may exist only in development or shadow mode.

## Reference Baseline

The production bar should follow proven contest-runner practices, especially:

- IOI/CMS `isolate` model for sandboxing, CPU-time limits, wall-time guards, cgroup v2 memory accounting, and reproducibility tuning: https://www.ucw.cz/isolate/isolate.1.html
- IOI technical checklist for judge infrastructure and operational reliability: https://ioi.github.io/checklist/

These references are not an implementation mandate. They define the level of rigor expected from the fast runner. If the implementation does not use `isolate` directly, it must still provide equivalent behavior for the items this document marks as required.

## Core Position

DOMjudge remains the general judge backend for features that need the DOMjudge model:

- special judge
- interactive judge
- DOMjudge-native contest operation
- unsupported languages
- emergency fallback

The fast runner is a dedicated backend for high-throughput `STANDARD` judging.

```text
STANDARD + supported language + default checker
  -> standard-fast-runner

SPECIAL / INTERACTIVE / unsupported case
  -> DOMjudge
```

When a problem or language is routed to the fast runner, the fast runner must be production-complete for that route. There should be no "best effort" execution path for user code.

## Product Target

The target is BOJ-like user experience for standard problems:

- compile once per submission
- avoid DOMjudge's per-testcase judgehost overhead
- low-latency testcase progress
- stable CPU-time-oriented runtime display
- peak memory display in KB/MB
- predictable verdicts
- fast completion for 50 to 150 small testcase problems
- safe execution of untrusted code on a judge-only host

This does not mean exact BOJ metric compatibility. It means the runner is designed around the same practical online judge priorities: fast standard batch judging, local testcase access, strict limits, and low orchestration overhead.

## Non-Negotiable Requirements

The fast runner must satisfy these before production enablement:

- user code never runs in the app/orchestrator container
- runner runs on a judge-only instance or a judge-only ECS capacity pool
- every compile and run is isolated from application secrets
- every run has CPU, wall, memory, process, file, and output limits
- network access is disabled for user programs
- displayed runtime is child CPU time, not wall-clock elapsed time
- wall-clock time is used as a separate guard against sleep or blocked I/O
- per-run scratch I/O uses bounded tmpfs or an equivalent in-memory filesystem policy
- testcase files are cached locally and verified by hash/key
- compile artifacts are scoped to one submission
- all scratch directories are cleaned after completion or on startup recovery
- progress updates remain visible
- verdicts match the defined LOJ default checker policy
- fallback to DOMjudge is available by environment toggle
- failed runner infrastructure does not produce Accepted

## Architecture

Use a separate `standard-fast-runner` service on the existing judge instance if that instance is already separate from application workloads.

```text
application side
  web
  api
  orchestrator
  main PostgreSQL
  judge metadata PostgreSQL
  object storage
  DOMjudge domserver

judge instance
  DOMjudge judgehost daemons
  standard-fast-runner service
  local testcase cache
  local compile/run scratch dirs
  cgroup v2 hierarchy
  fixed worker-slot CPU assignments
```

The fast runner should not be embedded in the orchestrator. The orchestrator is an application service; it should not need cgroup write access, privileged mounts, compiler toolchains, or direct untrusted-code execution capability.

Production deployment should prefer a host-managed runner service, for example systemd on a dedicated judge instance. Running the sandbox manager inside an ordinary container is not acceptable for production unless cgroup v2 delegation, namespace behavior, seccomp, mount isolation, and memory accounting are explicitly validated on the deployed host. A privileged container can be used only as an implementation detail after that validation; it must not be assumed safe because local Docker works.

Repository implementation starts under [`infra/loj-fastrunner`](../infra/loj-fastrunner). The initial service may expose health, readiness, capacity, and protocol validation endpoints, but production routing must remain disabled until the execution engine satisfies the acceptance criteria in this document.

## Control Plane

The orchestrator remains the control plane.

Responsibilities:

- receive submission dispatch
- load LOJ problem manifest
- decide backend route
- create `judgeBatch` and `judgeExecution` rows
- send a structured job to the fast runner
- receive structured case results and runner events
- write final `SubmissionTestcaseResult` rows
- finalize aggregate `Submission` result
- fall back to DOMjudge when fast runner is disabled or unsupported

The fast runner is the execution plane.

Responsibilities:

- fetch or receive source
- fetch or reuse testcase cache entries
- compile once
- execute cases under isolation
- compare output
- measure CPU time, wall time, and peak memory
- return structured case results
- expose health and capacity
- clean work directories

## Runner Protocol

The orchestrator should call the runner through an internal authenticated HTTP or gRPC API.

Request shape:

```json
{
  "submissionId": "uuid",
  "languageKey": "cpp17",
  "source": {
    "storageKey": "submissions/...",
    "sha256": "..."
  },
  "limits": {
    "timeLimitMs": 2000,
    "memoryLimitKb": 262144,
    "outputLimitKb": 65536,
    "wallTimeMultiplier": 2
  },
  "checker": {
    "type": "default",
    "policy": "loj-default-v1"
  },
  "cases": [
    {
      "index": 0,
      "score": 1,
      "inputKey": "problems/.../001.in",
      "inputSha256": "...",
      "outputKey": "problems/.../001.ans",
      "outputSha256": "...",
      "timeLimitMs": 2000,
      "memoryLimitKb": 262144
    }
  ]
}
```

Response shape:

```json
{
  "runnerVersion": "standard-fast-runner-v1",
  "verdict": "ACCEPTED",
  "runtimeMs": 0,
  "memoryKb": 156,
  "cases": [
    {
      "caseIndex": 0,
      "verdict": "ACCEPTED",
      "runtimeMs": 0,
      "wallTimeMs": 3,
      "memoryKb": 156,
      "exitCode": 0,
      "signal": null,
      "checkerMessage": "OK"
    }
  ]
}
```

The runner may also stream progress events. If streaming is not implemented initially, the orchestrator can poll runner job status, but status polling must not be on the testcase hot path.

Repository implementation starts with:

- `POST /v1/jobs` to create an asynchronous runner job
- `GET /v1/jobs/{jobId}` to poll job and per-case progress
- `POST /v1/jobs/{jobId}:cancel` or `DELETE /v1/jobs/{jobId}` to cancel queued/running work
- `POST /v1/jobs:run` for synchronous harness/debug execution

The asynchronous API is the production integration target. The synchronous endpoint is not the orchestrator hot path.

## Backend Routing

Routing must be explicit and reversible:

```text
JUDGE_BACKEND=fast-runner
FAST_RUNNER_SHADOW_MODE=true
FAST_RUNNER_URL=http://standard-fast-runner:4020
FAST_RUNNER_DEFAULT_CHECKER_POLICY=loj-default-v1
```

Current integration decision:

```text
if JUDGE_BACKEND == fast-runner
  and manifest.strategy == STANDARD
  and languageKey in FAST_RUNNER_SUPPORTED_LANGUAGE_KEYS
  and manifest checker == default
then run fast runner as official backend
else reject the submission route explicitly

if FAST_RUNNER_SHADOW_MODE and JUDGE_BACKEND != fast-runner
  and the same eligibility checks pass
then run the configured official backend and run fast runner as shadow comparison
```

The language allowlist is a code constant in the orchestrator, not an environment variable. Adding a language must update the API-visible language catalog, the orchestrator fast-runner language constant, and the fast-runner language profile together.

The chosen backend should be recorded on the submission or judge batch metadata so admin debugging can distinguish DOMjudge and fast-runner results.

## Security and Isolation

The runner must treat submitted code as hostile.

Minimum production isolation:

- dedicated unprivileged run user
- per-job build directory
- per-case run directory
- no inherited application environment
- no credentials mounted into run directories
- no network namespace or explicit network denial
- process count limit
- open file limit
- output file size limit
- CPU time limit
- hard wall clock limit
- cgroup v2 memory limit
- cgroup v2 CPU accounting
- cleanup of all child processes after timeout or failure

Preferred isolation:

- one cgroup subtree per compile and run
- mount namespace for each compile/run
- read-only language runtime root
- writable tmpfs for working directory
- seccomp profile per language family
- separate compile sandbox and run sandbox
- CPU affinity or cpuset assignment per worker slot
- PID namespace with strict process/thread accounting
- no writable bind mount outside runner-owned work directories

The runner must fail closed. If isolation setup fails, the result is `SYSTEM_ERROR`, not execution without limits.

Process and syscall policy must be language-specific. Native compiled languages such as C and C++ should default to one process/thread unless a problem or language profile explicitly requires more. JVM, Python, PyPy, Kotlin, Go, and Rust may need different process/thread allowances or syscall profiles because their runtimes can create helper threads or use different syscalls during startup. A language is not production-enabled until its sandbox profile is tested with both normal programs and hostile programs.

## CPU and Memory Measurement

The runner should measure CPU time, not just wall time.

Policy:

- displayed runtime is CPU time rounded to milliseconds
- `0ms` is valid when CPU time rounds to zero
- wall time is stored for diagnostics and timeout enforcement
- hard wall time should be more generous than CPU time
- final submission runtime is the max testcase CPU runtime
- final submission memory is the max testcase peak memory

Implementation:

- use a native supervisor process for accurate process control
- prefer `wait4` or `getrusage` for child CPU usage
- cross-check with cgroup v2 `cpu.stat` where useful
- read peak memory from cgroup v2 memory peak data
- record exit code and signal
- kill process tree on timeout

Do not use wall-clock APIs such as `gettimeofday`, `Date.now`, or `CLOCK_MONOTONIC` as the source of displayed runtime. They are useful for guard timers and diagnostics only. `CLOCK_PROCESS_CPUTIME_ID` and `CLOCK_THREAD_CPUTIME_ID` are useful for local experiments, but the production runner should not trust timing measured inside submitted code. The supervisor must measure the submitted child process externally.

Calibration requirement:

- a program that only calls `sleep(1)` should report `0ms` CPU runtime or a value rounded from near-zero CPU time
- the same program should still be killed if it exceeds the configured wall-time guard
- a busy loop should consume CPU time consistently across repeated runs on the same slot
- a fork/thread bomb should be stopped by process/thread limits or language policy
- a memory bomb should produce MLE through cgroup memory enforcement
- an output bomb should produce OLE through output size limits

This avoids wall-time noise for displayed runtime while still preventing sleeping or blocked programs from occupying worker slots forever.

## Judge Host Reproducibility Policy

BOJ-like timing consistency is a host-level property, not only a runner implementation detail.

Required production host policy:

- judge hosts are dedicated to judging, not shared with app/API/database workloads
- worker slots are pinned to fixed CPU cores or homogeneous core sets
- no CPU oversubscription for active measured runs
- CPU frequency governor is fixed to `performance` or an equivalent stable policy
- swap is disabled, or memory+swap accounting is explicitly enforced and tested
- cgroup v2 is available and delegated to the runner
- transparent huge page behavior is fixed, preferably `madvise` or `never`
- kernel, compiler, runtime, and sandbox versions are recorded in runner metadata

Strongly preferred production host policy:

- SMT/hyper-threading disabled for judge cores
- turbo/boost disabled or otherwise made consistent across the judge pool
- all judge hosts in the same pool use the same instance type and CPU generation
- each worker slot keeps the same CPU assignment across testcase executions

Address space randomization can affect timing and memory layout, but disabling ASLR weakens an exploit mitigation. Treat ASLR as a security-reviewed deployment decision, not a default application setting. If disabled for reproducibility, that decision must be documented with the compensating sandbox controls.

## Worker Slot Model

The runner should expose a fixed number of worker slots.

For a 4 vCPU judge instance:

```text
FAST_RUNNER_MAX_PARALLEL_JOBS=4
```

If DOMjudge judgehosts and fast runner share the same instance, capacity must be partitioned deliberately:

```text
Option A: DOMjudge active, fast runner limited
  DOMjudge judgedaemons: 2
  fast runner jobs: 2

Option B: fast runner primary
  DOMjudge judgedaemons: 1
  fast runner jobs: 3

Option C: separate pools
  DOMjudge judge instance
  fast runner judge instance
```

Do not simply oversubscribe CPU slots. Oversubscription improves queue throughput at the cost of runtime consistency.

Worker slots should map to CPU affinity/cpuset assignments. A job should keep its assigned slot for compilation and all testcase executions unless the language profile intentionally separates compile and run capacity. Cache-sensitive jobs can show large timing variance if the scheduler migrates them between cores.

## Language Execution Model

Each language must define:

- source filename
- compiler command
- run command
- compile timeout
- compile memory limit
- runtime environment
- allowed file extensions
- expected executable path
- language-specific memory policy

Production enablement should be language-by-language.

Initial language order:

1. C++17
2. C
3. Python 3
4. PyPy 3
5. Java 17
6. Rust
7. Go
8. Kotlin

Java and Kotlin require additional validation because VM startup and heap behavior can make memory accounting and startup latency different from compiled native languages.

## Compile Policy

Compilation happens once per submission.

Rules:

- compile in isolated build directory
- compiler output is captured with size limit
- compile timeout is separate from run timeout
- compile memory limit is separate from run memory limit
- compiled artifact is copied to a run-only directory
- compile artifact is never shared across users unless an explicit trusted cache is designed later
- compile failure returns `COMPILATION_ERROR`

The first production version should not implement cross-submission compile artifact reuse. That can be added later only if cache poisoning and invalidation are designed.

## Testcase Execution Policy

Each manifest testcase remains a logical testcase in LOJ.

Execution may be:

- one process per testcase
- grouped internally only if the problem declares a safe batch format

Do not automatically concatenate arbitrary testcases. Most standard problems read exactly one input instance and then terminate; blind concatenation changes semantics.

Execution rules:

- create per-case cgroup
- create per-case run directory
- copy or bind executable and input
- run with stdin from testcase input
- capture stdout and stderr with limits
- compare stdout to expected output
- delete run directory after result is recorded

I/O policy:

- testcase input and expected output are read from the verified local testcase cache
- per-case stdin/stdout/stderr paths should live on bounded tmpfs or an equivalent memory-backed work area
- output limits must be enforced before tmpfs can exhaust host memory
- tmpfs reduces disk I/O noise but does not remove the CPU/syscall cost of excessive flushing
- `endl` and `\n` may become closer when storage I/O is removed, but flush-heavy output is still validly slower because it performs more work

Stop policy must be explicit:

- default online judge mode: stop at first non-AC for final verdict speed
- full diagnostics mode: run all cases

If the product wants BOJ-like behavior, stop-at-first-failure is acceptable for user-facing speed, but admin/debug mode can run all cases.

## Default Checker Policy

The fast runner must define exactly what "standard output comparison" means.

Recommended `loj-default-v1`:

- normalize CRLF and CR to LF
- remove trailing spaces and tabs at end of each line
- ignore trailing blank lines at the end of output
- compare remaining lines exactly

This policy should be documented publicly if users rely on it.

DOMjudge default comparison and fast-runner comparison should be tested against the same golden cases. If they differ, the platform must choose one LOJ policy and accept that DOMjudge fallback may need a matching compare script.

## Testcase Cache Design

The runner must keep testcase data local to avoid repeated object storage fetches.

Cache root:

```text
/var/lib/loj/testcase-cache
```

Cache key:

```text
problemNumber / manifestHash / caseIndex / inputSha256
problemNumber / manifestHash / caseIndex / outputSha256
```

Rules:

- download to temporary file
- verify hash and size before making visible
- atomic rename into cache
- cache miss is safe
- hash mismatch deletes file and redownloads
- cache never becomes source of truth
- cache has max disk budget and LRU cleanup

This is required for BOJ-like speed. Fetching testcase data from object storage per submission is not acceptable for the final production path.

## Progress Model

Progress must remain visible without making the runner slow.

Rules:

- create `judgeExecution` rows before runner starts
- mark compile stage separately if compile progress is displayed
- mark a case `PROCESSING` immediately before execution
- mark terminal result after checker completes
- update only changed rows
- batch progress writes for very small cases
- keep UI polling or push updates independent of testcase execution

The runner should not block on UI progress writes for every tiny testcase. The orchestrator can buffer progress events and flush at a short interval, for example 100 to 250 ms, while final case results are always persisted.

## Storage and Cleanup

Working directories:

```text
/var/lib/loj/runner-work/build/{jobId}
/var/lib/loj/runner-work/run/{jobId}/{caseIndex}
/var/lib/loj/testcase-cache
```

Cleanup requirements:

- delete run directory after each case
- delete build directory after submission completes
- startup cleanup for stale work directories
- periodic cleanup for old logs/artifacts
- disk free-space guard
- fail new jobs with `SYSTEM_ERROR` if disk is below safety threshold

No user source, executable, stdout, or stderr should be permanently stored by the runner unless explicitly configured for debugging. LOJ source storage remains in object storage.

## Result Mapping

Runner results map to LOJ verdicts:

```text
AC -> ACCEPTED
WA -> WRONG_ANSWER
TLE -> TIME_LIMIT_EXCEEDED
MLE -> MEMORY_LIMIT_EXCEEDED
RTE -> RUNTIME_ERROR
OLE -> OUTPUT_LIMIT_EXCEEDED
CE -> COMPILATION_ERROR
IE -> SYSTEM_ERROR
```

The runner should return machine-readable fields, not only text messages.

Required case fields:

- case index
- verdict
- CPU runtime ms
- wall runtime ms
- peak memory KB
- exit code
- signal
- checker message
- stdout preview when allowed
- stderr preview when allowed

## Operational Observability

The runner must expose:

- health endpoint
- readiness endpoint
- current active jobs
- queue depth if runner owns a queue
- worker slot count
- per-language compile/run counters
- verdict counters
- timeout/MLE/RTE counters
- internal error counters
- cache hit/miss counters
- disk usage
- cgroup setup failure count

Logs must include:

- submission id
- job id
- backend route
- language
- case index
- verdict
- internal error reason

Logs must not include full source code by default.

## Deployment Strategy

Implementation can be staged, but production enablement cannot be partial.

Stage 1: Build runner service

- implement runner API
- implement native supervisor
- implement cgroup v2 sandbox
- implement C++17 language config
- implement default checker
- implement local cache
- implement result schema

Stage 2: Shadow validation

- orchestrator still uses DOMjudge for official verdict
- fast runner runs the same eligible submissions in shadow mode
- compare verdict, runtime, memory, and failure modes
- collect mismatch reports
- do not show shadow result to users

Stage 3: Production readiness gate

Enable fast runner for a language only after:

- no known sandbox bypass in test corpus
- verdict parity against DOMjudge or declared LOJ policy
- stable TLE/MLE behavior
- cache hit path validated
- disk cleanup validated
- process cleanup validated
- runner restart recovery validated
- failure toggles tested

Stage 4: Limited production enablement

- enable for selected `STANDARD` problems and C++17
- keep DOMjudge fallback enabled
- monitor latency and internal error rate
- expand by language/problem class after passing thresholds

Stage 5: Default production route

- fast runner becomes default for eligible `STANDARD` submissions
- DOMjudge remains fallback and non-standard backend

## Configuration

Proposed environment:

```text
JUDGE_BACKEND=fast-runner
FAST_RUNNER_SHADOW_MODE=false
FAST_RUNNER_URL=http://standard-fast-runner:4020
FAST_RUNNER_DEFAULT_CHECKER_POLICY=loj-default-v1
FAST_RUNNER_EXECUTION_ENABLED=false
FAST_RUNNER_MAX_PARALLEL_JOBS=4
FAST_RUNNER_MAX_QUEUE_SIZE=64
FAST_RUNNER_JOB_RETENTION_SECONDS=3600
FAST_RUNNER_PROGRESS_FLUSH_MS=150
FAST_RUNNER_CACHE_DIR=/var/lib/loj/testcase-cache
FAST_RUNNER_CACHE_MAX_MB=8192
FAST_RUNNER_CACHE_MAX_AGE_SECONDS=604800
FAST_RUNNER_CACHE_EVICT_MIN_AGE_SECONDS=3600
FAST_RUNNER_CACHE_CLEANUP_INTERVAL_SECONDS=300
FAST_RUNNER_WORK_DIR=/var/lib/loj/runner-work
FAST_RUNNER_CGROUP_ROOT=/sys/fs/cgroup/loj-fastrunner
FAST_RUNNER_RUN_UID=50000
FAST_RUNNER_RUN_GID=50000
FAST_RUNNER_MIN_FREE_DISK_MB=4096
FAST_RUNNER_NETWORK_DISABLED=true
FAST_RUNNER_REQUIRE_CGROUP_V2=true
FAST_RUNNER_REQUIRE_TMPFS_WORKDIR=true
FAST_RUNNER_CPU_AFFINITY=0,1,2,3
```

Local Docker Desktop requirements:

- `docker info` must show `CgroupVersion=2`
- WSL2 may require `kernelCommandLine=cgroup_no_v1=all systemd.unified_cgroup_hierarchy=1` in `%USERPROFILE%\.wslconfig`
- the runner service must use host cgroup namespace
- `/run/loj-fastrunner` must be tmpfs with `exec,nosuid,nodev`; `noexec` prevents compiled C/C++ binaries from running
- WSL kernel 5.15 can run `loj-fastrunner`, but DOMjudge judgehost may fail because DOMjudge requires cgroup v2 `memory.peak`

Emergency rollback:

```text
JUDGE_BACKEND=domjudge
FAST_RUNNER_SHADOW_MODE=false
```

## Acceptance Criteria

A fast-runner route is production-ready only when all of these are true:

- eligible C++17 submissions compile once and run without DOMjudge
- 50 to 150 tiny testcase problems complete materially faster than DOMjudge
- per-case progress remains visible
- verdicts match LOJ default checker policy
- CPU runtime is based on child CPU usage, not wall-only timing
- `sleep(1)` reports near-zero CPU runtime while wall guard remains effective
- wall-time guard kills sleeping or blocked programs
- peak memory is enforced and reported through cgroup v2
- process, output, file, and disk limits are enforced
- network access is denied
- tmpfs work directories are bounded and cannot exhaust host memory
- fixed worker-slot CPU assignment is configured and observable
- stale child processes do not survive a timeout
- runner restart does not leave active submissions permanently stuck
- testcase cache validates hashes and recovers from corruption
- testcase cache has bounded retention by size/age and leaves recent in-use blobs alone
- fallback to DOMjudge works by configuration
- internal runner failure never becomes Accepted

## Open Design Decisions

These must be resolved before production enablement:

- exact LOJ default checker whitespace policy
- stop-at-first-failure vs run-all-cases product behavior
- whether shadow mode stores comparison records in `judge-meta-db`
- whether admin UI displays backend route and runner version
- whether DOMjudge receives mirrored submissions for audit
- whether fast runner and DOMjudge share the same judge instance long term
- exact cgroup v2 layout on the deployed Linux distribution
- seccomp profile scope per language
- exact SMT/turbo/ASLR policy for production judge hosts
- whether the runner uses `isolate` directly or implements an equivalent supervisor

## Recommended Next Step

Do not start by wiring a half-finished runner into live submissions.

Start by implementing the runner as a separate service with a local command/API harness and a shadow-mode orchestrator integration. Production routing should remain disabled until the acceptance criteria above are met for at least C++17 standard problems.
