# Orchestrator Service

Internal NestJS service that owns judging workflow execution.

## Responsibilities

- Receive submission and rejudge dispatch requests from the API
- Load problem manifests and testcase assets from S3-compatible storage
- Submit sandbox executions to Judge0 CE
- Poll execution results and compute final verdicts
- Persist judge metadata and publish realtime submission updates

## Key modules

- `src/judge`: orchestration endpoints and core workflow
- `src/common`: config, Prisma clients, Redis, S3, Judge0 client
- `src/infra`: shared providers exported application-wide

## Further reading

- Judging stack and metric semantics: `docs/judging-infra.md`
