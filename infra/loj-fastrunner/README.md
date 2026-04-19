# LOJ Fast Runner

`loj-fastrunner` is the planned BOJ-like execution backend for `STANDARD` problems.

It is intentionally separate from the orchestrator. The runner owns compiler/runtime tooling, cgroup checks, local testcase cache access, and untrusted-code execution. The orchestrator remains the control plane.

Current state:

- HTTP service skeleton
- request/response protocol types
- default checker implementation
- production preflight checks for Linux/cgroup v2/tmpfs/cpuset assumptions
- cgroup-backed execution engine for all currently supported submission languages
- fail-closed job endpoint unless `FAST_RUNNER_EXECUTION_ENABLED=true` and preflight passes
- async job API with in-memory queue and per-case progress snapshots
- bounded testcase cache with age/LRU cleanup for cached input/output blobs

Local development:

```sh
docker compose up --build loj-fastrunner
```

Production execution requires a Linux host with delegated cgroup v2.

On Docker Desktop with WSL2, `docker info` must report `CgroupVersion=2`.
The local WSL config used for this is:

```ini
[wsl2]
kernelCommandLine=cgroup_no_v1=all systemd.unified_cgroup_hierarchy=1
```

After changing WSL config, run `wsl --shutdown`, restart Docker Desktop, and recreate the compose stack.

The work tmpfs must be executable because C/C++ binaries are compiled and run from it. The root compose service therefore mounts `/run/loj-fastrunner` with `exec,nosuid,nodev`.

Current WSL2 caveat: DOMjudge judgehost may not run under WSL kernel 5.15 + cgroup v2 because DOMjudge requires `memory.peak`. `loj-fastrunner` falls back to `memory.current`, so direct fast-runner execution still works locally.

API shape:

- `GET /healthz`
- `GET /readyz`
- `GET /v1/capacity`
- `POST /v1/jobs` creates an async job
- `GET /v1/jobs/{jobId}` returns status and case progress
- `POST /v1/jobs/{jobId}:cancel` or `DELETE /v1/jobs/{jobId}` cancels a queued/running job
- `POST /v1/jobs:run` runs synchronously for harness/debug use

Production routing is selected by setting `JUDGE_BACKEND=fast-runner` in the orchestrator. Keep `FAST_RUNNER_EXECUTION_ENABLED=false` if the runner should remain fail-closed while the service is deployed for health checks only.

Cache controls:

- `FAST_RUNNER_CACHE_MAX_MB` caps retained testcase blobs by approximate LRU size. Set `0` to disable size-based eviction.
- `FAST_RUNNER_CACHE_MAX_AGE_SECONDS` removes stale blobs by age. Set `0` to disable age-based eviction.
- `FAST_RUNNER_CACHE_EVICT_MIN_AGE_SECONDS` protects recently touched blobs from size-based eviction.
- `FAST_RUNNER_CACHE_CLEANUP_INTERVAL_SECONDS` controls the background cleanup interval.
