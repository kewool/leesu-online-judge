# Orchestrator Service

Internal NestJS service that owns judging workflow execution.

## Responsibilities

- Receive submission and rejudge dispatch requests from the API
- Load problem manifests and testcase assets from S3-compatible storage
- Submit sandbox executions to the configured judge backend
- Route eligible `STANDARD` submissions to `loj-fastrunner` when `JUDGE_BACKEND=fast-runner`
- Run optional `STANDARD` fast-runner shadow checks when another backend is official
- Retry transient judge backend failures before finalizing a submission as `SYSTEM_ERROR`
- Track rejudge tasks until the target submissions actually finish
- Poll execution results and compute final verdicts
- Persist judge metadata and publish realtime submission updates

## Key modules

- `src/judge`: orchestration endpoints and core workflow
- `src/common`: config, Prisma clients, Redis, S3, judge backend clients
- `src/infra`: shared providers exported application-wide

## Further reading

- Judging stack and metric semantics: `docs/judging-infra.md`
