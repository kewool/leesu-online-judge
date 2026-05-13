# FastRunner ECS Configuration

`fastrunner` uses ECS EC2 tasks. Cost is primarily determined by the judge EC2
instance type and instance count, not by the task CPU/memory reservation alone.
The task reservation is still important because it defines what instance sizes
can place the task safely.

## Default Capacity

The deploy script defaults are intentionally sized for the lower-cost judge
profile:

- task CPU: `2048`
- task memory: `4096`
- expected worker parallelism: `2`
- expected CPU affinity: `0,1`

If the judge EC2 instance is still a 4 vCPU machine, lowering task CPU/memory
does not directly lower the bill. It only makes it safe to move the judge host
to a smaller instance.

## Secrets Manager

Container runtime configuration must be stored in Secrets Manager, not as plain
ECS task definition environment variables. The deploy script reads these values
from the `loj-prod-fastrunner-env` JSON secret.

Recommended lower-cost values:

```json
{
  "FAST_RUNNER_LISTEN_ADDR": ":4020",
  "FAST_RUNNER_EXECUTION_ENABLED": "true",
  "FAST_RUNNER_MAX_PARALLEL_JOBS": "2",
  "FAST_RUNNER_MAX_QUEUE_SIZE": "32",
  "FAST_RUNNER_JOB_RETENTION_SECONDS": "3600",
  "FAST_RUNNER_JOB_LEASE_SECONDS": "60",
  "FAST_RUNNER_JOB_MAX_ATTEMPTS": "3",
  "FAST_RUNNER_REDIS_URL": "redis://...",
  "FAST_RUNNER_REDIS_KEY_PREFIX": "loj:fastrunner:prod",
  "FAST_RUNNER_CACHE_DIR": "/var/lib/loj/testcase-cache",
  "FAST_RUNNER_CACHE_MAX_MB": "4096",
  "FAST_RUNNER_CACHE_MAX_AGE_SECONDS": "604800",
  "FAST_RUNNER_CACHE_EVICT_MIN_AGE_SECONDS": "3600",
  "FAST_RUNNER_CACHE_CLEANUP_INTERVAL_SECONDS": "300",
  "FAST_RUNNER_WORK_DIR": "/run/loj-fastrunner",
  "FAST_RUNNER_CGROUP_ROOT": "/sys/fs/cgroup/loj-fastrunner",
  "FAST_RUNNER_SANDBOXD_SOCKET": "/run/loj-fastrunner/sandboxd.sock",
  "FAST_RUNNER_TASK_ISOLATION": "ecs-task",
  "FAST_RUNNER_RUN_UID": "50000",
  "FAST_RUNNER_RUN_GID": "50000",
  "FAST_RUNNER_MIN_FREE_DISK_MB": "4096",
  "FAST_RUNNER_NETWORK_DISABLED": "true",
  "FAST_RUNNER_REQUIRE_CGROUP_V2": "true",
  "FAST_RUNNER_REQUIRE_TMPFS_WORKDIR": "true",
  "FAST_RUNNER_CPU_AFFINITY": "0,1"
}
```

`FAST_RUNNER_REDIS_URL` should use the same Redis endpoint previously exposed as
`JUDGE_REDIS_URL`.

## Non-Secret Task Fields

ECS task-level `cpu` and `memory` cannot be injected from Secrets Manager. They
remain literal task definition fields and can be overridden at deploy time with:

```bash
npm run deploy:ecs -- --tag <tag> --services fastrunner --fastrunner-cpu 2048 --fastrunner-memory 4096
```
