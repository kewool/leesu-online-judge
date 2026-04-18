# AWS ECS Blue/Green Deploy

This project now supports blue/green deploys for these ECS services:

- `orchestrator`
- `api`
- `web`

`judge0-server` and `judge0-worker` still use the rolling ECS deploy script.

`npm run deploy:ecs` now routes `orchestrator/api/web` here by default. Use this command when you want to invoke the blue/green path directly.

## What the script does

`npm run deploy:ecs:blue-green` performs these steps:

1. Build the selected service images
2. Push them to ECR
3. Register fresh ECS task definition revisions
4. Run the one-off Prisma migrate task if `api` or `orchestrator` is included and `--skip-migrate` is not set
5. If `orchestrator` is included, bring up the inactive orchestrator slot first
6. Bring up the inactive `api/web` slot services with the new task definitions
7. Wait for ECS steady state and ALB target group health
8. Switch ALB traffic to the inactive slot
9. Scale the previous slot down to zero by default

If you want to keep the previous slot running for rollback, pass `--keep-previous-slot`.

## Current slot layout

Blue slot uses the existing production infrastructure:

- `orchestrator` service: `loj-prod-orchestrator-task-service-z6joq556`
- `web` service: `loj-prod-web-task-service-6n9bwkm3`
- `api` service: `api`
- `web` target group: `loj-prod-tg-web`
- `api` target group: `loj-prod-tg-api`

Green slot defaults:

- `orchestrator` service: `orchestrator-green`
- `web` service: `web-green`
- `api` service: `api-green`
- `web` target group: `loj-prod-tg-web-green`
- `api` target group: `loj-prod-tg-api-green`

The green target groups are created automatically the first time the script runs.
The orchestrator green slot uses Service Connect name `orchestrator-green:4010`, and `api-green` is wired to that slot automatically.

## Examples

Deploy both public services:

```bash
npm run deploy:ecs:blue-green -- -- --services api,web --tag 20260418-8
```

Deploy and keep the previous slot around for rollback:

```bash
npm run deploy:ecs:blue-green -- -- --services api,web --tag 20260418-8 --keep-previous-slot
```

Deploy orchestrator only:

```bash
npm run deploy:ecs:blue-green -- -- --services orchestrator --tag 20260418-8
```

Deploy only web:

```bash
npm run deploy:ecs:blue-green -- -- --services web --tag 20260418-8
```

Skip image build:

```bash
npm run deploy:ecs:blue-green -- -- --services api,web --tag 20260418-8 --skip-build
```

Rollback traffic:

```bash
npm run deploy:ecs:rollback -- -- --services api,web
npm run deploy:ecs:rollback -- -- --services orchestrator,api
```

Scale the inactive slot down after smoke checks if you deployed with `--keep-previous-slot`:

```bash
npm run deploy:ecs:cleanup -- -- --services api,web
npm run deploy:ecs:cleanup -- -- --services orchestrator
```

## Useful flags

- `--services orchestrator,api,web`
- `--tag <image-tag>`
- `--skip-build`
- `--skip-migrate`
- `--no-wait`
- `--cleanup-after-switch` (compatibility alias; cleanup is already the default)
- `--keep-previous-slot`
- `--no-cleanup-after-switch` (compatibility alias for `--keep-previous-slot`)
- `--app-cluster loj-prod-app-cluster`
- `--alb loj-prod-alb`
- `--api-host api.loj.kr`
- `--service-connect-namespace loj-internal`
- `--migrate-task-definition loj-prod-orchestrator-task`
- `--orchestrator-service <blue-service-name>`
- `--web-service <blue-service-name>`
- `--api-service <blue-service-name>`
- `--orchestrator-green-service <green-service-name>`
- `--web-green-service <green-service-name>`
- `--api-green-service <green-service-name>`

## Notes

- Blue/green is driven by ALB target group switching, not CodeDeploy.
- `api` or `orchestrator` deploys still run the migrate task before traffic switches unless `--skip-migrate` is set.
- Orchestrator cutover is paired with the `api` slot. If you request `orchestrator` only, the script still refreshes the inactive `api` slot before switching traffic.
- Judge services still use:

```bash
npm run deploy:ecs -- -- --services judge0-server,judge0-worker --tag <image-tag>
```
