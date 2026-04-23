# LOJ Fast Runner

`loj-fastrunner` is the BOJ-like execution backend for `STANDARD` problems.

It is intentionally separate from the orchestrator. The runner owns compiler/runtime tooling, cgroup checks, local testcase cache access, and untrusted-code execution. The orchestrator remains the control plane.

Current state:

- HTTP service skeleton
- request/response protocol types
- default exact checker and numeric checker implementation
- production preflight checks for Linux/cgroup v2/tmpfs/cpuset assumptions
- cgroup-backed execution engine for all currently supported submission languages
- per-execution UID/GID slots, PID/network/mount namespaces, `no_new_privs`, and seccomp policy split for compile/runtime execution
- compile/runtime syscall allowlists for all currently supported languages, with runtime thread-only `clone`, runtime `clone3` fallback to `ENOSYS`, and default `EPERM` for non-allowlisted syscalls
- runtime `execve` guard that allows only the launcher-prepared initial program exec and blocks later direct `execve`/`execveat` attempts from submitted code
- target-process CPU/memory reporting: `loj-secure-exec` subtracts its own pre-`execve` setup rusage and moves the submitted program into a separate target cgroup before `execve`, so sandbox setup overhead is not shown as runtime or display memory
- read-only root filesystem remount with writable per-execution workdir plus private `/tmp` and `/dev/shm`
- hidden testcase cache, cgroup filesystem, sensitive `/proc` paths, and common secret mount paths inside submitted-code namespaces
- tamper-resistant stdout/stderr capture from parent-held file descriptors, so submitted code cannot replace output paths after execution starts
- asset fetch accepts `downloadUrl` or `contentBase64`; `storageKey` is metadata only and is never interpreted as a local filesystem path
- fail-closed job endpoint unless `FAST_RUNNER_EXECUTION_ENABLED=true` and preflight passes
- async job API with Redis-backed queue, shared per-case progress snapshots, worker leases, stale-job recovery, and in-memory fallback when Redis is not configured
- bounded testcase cache with age/LRU cleanup for cached input/output blobs

Local development:

```sh
docker compose up --build loj-fastrunner
```

Load test:

```sh
node scripts/smoke-fastrunner-verdicts.mjs
node scripts/smoke-fastrunner-languages.mjs
node scripts/loadtest-fastrunner.mjs --jobs=64 --concurrency=16 --cases=50 --language=cpp17
node scripts/loadtest-fastrunner.mjs --jobs=24 --concurrency=8 --cases=50 --language=python3
```

The script also accepts positional arguments in the order `jobs concurrency cases language`, which is useful when a package manager wrapper rewrites option flags.

Checker policies:

- `loj-default-v1` compares normalized lines exactly. It ignores trailing spaces/tabs and trailing blank lines.
- `loj-numeric-v1` compares whitespace-separated finite floating point tokens with `absEps` and `relEps`. It rejects `NaN` and infinities.

Production execution requires a Linux host with delegated cgroup v2.
Per-run cgroups set `memory.max`, disable cgroup swap through `memory.swap.max=0` when the kernel exposes it, and sample `memory.current` during execution so environments without `memory.peak` still enforce memory use.
When `FAST_RUNNER_CPU_AFFINITY` is set, per-run cgroups also receive `cpuset.cpus` so submissions cannot escape the configured judge CPU set.
Runtime and memory display use target-process accounting from `loj-secure-exec` by default (`FAST_RUNNER_TARGET_USAGE_ENABLED=true`). The runner creates a base cgroup for enforcement, an `init` child cgroup for the wrapper, and a `target` child cgroup for the submitted program. The child moves itself into `target` immediately before `execve`; display memory then uses `target/memory.peak`, falling back to sampled `target/memory.current` when the kernel does not expose `memory.peak`. Cgroups still enforce memory, process count, wall-time cleanup, and a slightly padded CPU kill threshold for runaway programs; final accepted/TLE runtime uses submitted program CPU time instead of wrapper setup CPU.
Set `FAST_RUNNER_AUTH_TOKEN` on the runner and orchestrator to require `X-Fast-Runner-Token` for `/v1/*` execution and capacity endpoints. `GET /healthz` and `GET /readyz` remain unauthenticated for load balancer health checks.
The seccomp wrapper is currently linux/amd64-only. Compile and runtime steps both use syscall allowlists that support every language in `LanguageProfiles`. The compile allowlist is wider because compiler drivers need process creation and toolchain IPC. The runtime allowlist blocks process-style `clone`, returns `ENOSYS` for `clone3` so runtimes fall back to filterable `clone`, blocks submitted-code `execve`/`execveat` after startup, and fails non-allowlisted syscalls with `EPERM`. Keep the runner on isolated EC2 capacity and do not colocate unrelated workloads.
Seccomp user notification was evaluated for first-exec supervision, but Docker Desktop's default outer seccomp profile already consumes a listener in local testing and `SECCOMP_FILTER_FLAG_NEW_LISTENER` returns `EBUSY`. The production path therefore uses a classic-BPF exec pointer guard instead of requiring `seccomp=unconfined` or a host-specific listener setup.
The public fastrunner API container runs with `privileged=false`; the colocated `loj-sandboxd` helper owns the privileged namespace/cgroup setup path and exposes only the local Unix socket inside the task.
The local compose service leaves `security_opt` unset and has been smoke-tested with Docker's default outer seccomp/AppArmor profile.
ECS EC2 task definitions do not support Docker CLI-style `seccomp=unconfined` in `dockerSecurityOptions`; the deploy script intentionally leaves `dockerSecurityOptions` unset. If the ECS container instance default seccomp profile blocks sandbox setup syscalls on a target AMI, fix it at the dedicated judge host/runtime layer or move the runner to a host-managed service instead of adding unsupported task-definition options.

On Docker Desktop with WSL2, `docker info` must report `CgroupVersion=2`.
The local WSL config used for this is:

```ini
[wsl2]
kernelCommandLine=cgroup_no_v1=all systemd.unified_cgroup_hierarchy=1
```

After changing WSL config, run `wsl --shutdown`, restart Docker Desktop, and recreate the compose stack.

The work tmpfs must be executable because C/C++ binaries are compiled and run from it. The root compose service therefore mounts `/run/loj-fastrunner` with `exec,nosuid,nodev`.

Current WSL2 caveat: DOMjudge judgehost may not run under WSL kernel 5.15 + cgroup v2 because DOMjudge requires `memory.peak`. `loj-fastrunner` falls back to sampled `memory.current`, so direct fast-runner execution still works locally. Very short native submissions can still under-report display memory on kernels without `memory.peak`; production kernels should be checked with a trivial C++ submission after deployment.

API shape:

- `GET /healthz`
- `GET /readyz`
- `GET /v1/capacity`
- `POST /v1/jobs` creates an async job
- `GET /v1/jobs/{jobId}` returns status and case progress
- `POST /v1/jobs/{jobId}:cancel` or `DELETE /v1/jobs/{jobId}` cancels a queued/running job
- `POST /v1/jobs:run` runs synchronously for harness/debug use

Production routing is selected by setting `JUDGE_BACKEND=fast-runner` in the orchestrator. Keep `FAST_RUNNER_EXECUTION_ENABLED=false` if the runner should remain fail-closed while the service is deployed for health checks only.
Multiple judge instances can be configured with comma-separated `FAST_RUNNER_URLS`; `FAST_RUNNER_URL` remains supported for a single runner or backward compatibility.

Async job state:

- Set `FAST_RUNNER_REDIS_URL` to enable the production Redis job store. If omitted, the runner falls back to the old in-memory store for isolated development.
- `POST /v1/jobs` writes the job request and initial case states to Redis, then pushes the job ID onto a shared queue.
- Every fastrunner task starts `FAST_RUNNER_MAX_PARALLEL_JOBS` workers. Any task can execute a queued job and any task can serve `GET /v1/jobs/{jobId}` because snapshots live in Redis.
- Running jobs hold an owner token and a Redis lease. Heartbeats extend `FAST_RUNNER_JOB_LEASE_SECONDS`; expired leases are requeued until `FAST_RUNNER_JOB_MAX_ATTEMPTS`, then marked failed.
- Completion and failure updates are owner-checked, so an old worker cannot overwrite a job that was canceled, requeued, or taken over after a lease expiry.
- `GET /readyz` fails when the Redis job store is configured but unavailable, so new tasks do not receive execution traffic before shared state is usable.

Cache controls:

- `FAST_RUNNER_CACHE_MAX_MB` caps retained testcase blobs by approximate LRU size. Set `0` to disable size-based eviction.
- `FAST_RUNNER_CACHE_MAX_AGE_SECONDS` removes stale blobs by age. Set `0` to disable age-based eviction.
- `FAST_RUNNER_CACHE_EVICT_MIN_AGE_SECONDS` protects recently touched blobs from size-based eviction.
- `FAST_RUNNER_CACHE_CLEANUP_INTERVAL_SECONDS` controls the background cleanup interval.
