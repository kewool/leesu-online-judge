# LOJ Fast Runner

`loj-fastrunner` is the planned BOJ-like execution backend for `STANDARD` problems.

It is intentionally separate from the orchestrator. The runner owns compiler/runtime tooling, cgroup checks, local testcase cache access, and untrusted-code execution. The orchestrator remains the control plane.

Current state:

- HTTP service skeleton
- request/response protocol types
- default checker implementation
- production preflight checks for Linux/cgroup v2/tmpfs/cpuset assumptions
- cgroup-backed C++17 execution engine behind an explicit disabled-by-default flag
- fail-closed job endpoint unless `FAST_RUNNER_EXECUTION_ENABLED=true` and preflight passes
- async job API with in-memory queue and per-case progress snapshots

Local development:

```sh
docker compose --profile fastrunner up --build loj-fastrunner
```

The Docker Desktop development environment may report `ready=false` if it exposes cgroup v1. That is expected. Production execution requires a Linux host with delegated cgroup v2.

API shape:

- `GET /healthz`
- `GET /readyz`
- `GET /v1/capacity`
- `POST /v1/jobs` creates an async job
- `GET /v1/jobs/{jobId}` returns status and case progress
- `POST /v1/jobs:run` runs synchronously for harness/debug use

Production routing must stay disabled until the acceptance criteria in `docs/standard-fast-runner-plan.md` are satisfied.
