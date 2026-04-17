# AWS ECS Blue/Green Deploy

This project now supports ALB-based blue/green deploys for the public ECS services:

- `api`
- `web`

It does not blue/green `orchestrator`, `judge0-server`, or `judge0-worker`. Those still use the rolling ECS deploy script.

`npm run deploy:ecs` now routes `api/web` here by default. Use this command when you want to invoke the blue/green path directly.

## What the script does

`npm run deploy:ecs:blue-green` performs these steps:

1. Build the selected service images
2. Push them to ECR
3. Register fresh ECS task definition revisions
4. Run the one-off Prisma migrate task if `api` is included and `--skip-migrate` is not set
5. Bring up the inactive slot service with the new task definition
6. Wait for ECS steady state and ALB target group health
7. Switch ALB traffic to the inactive slot
8. Leave the previous slot running for rollback

After smoke checks, run cleanup to scale the old slot down to zero.

## Current slot layout

Blue slot uses the existing production infrastructure:

- `web` service: `loj-prod-web-task-service-6n9bwkm3`
- `api` service: `api`
- `web` target group: `loj-prod-tg-web`
- `api` target group: `loj-prod-tg-api`

Green slot defaults:

- `web` service: `web-green`
- `api` service: `api-green`
- `web` target group: `loj-prod-tg-web-green`
- `api` target group: `loj-prod-tg-api-green`

The green target groups are created automatically the first time the script runs.

## Examples

Deploy both public services:

```bash
npm run deploy:ecs:blue-green -- -- --services api,web --tag 20260418-8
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
```

Scale the inactive slot down after smoke checks:

```bash
npm run deploy:ecs:cleanup -- -- --services api,web
```

## Useful flags

- `--services api,web`
- `--tag <image-tag>`
- `--skip-build`
- `--skip-migrate`
- `--no-wait`
- `--app-cluster loj-prod-app-cluster`
- `--alb loj-prod-alb`
- `--api-host api.loj.kr`
- `--migrate-task-definition loj-prod-orchestrator-task`
- `--web-service <blue-service-name>`
- `--api-service <blue-service-name>`
- `--web-green-service <green-service-name>`
- `--api-green-service <green-service-name>`

## Notes

- Blue/green is driven by ALB target group switching, not CodeDeploy.
- `api` deploys still run the migrate task before traffic switches unless `--skip-migrate` is set.
- `orchestrator` and judge services still use:

```bash
npm run deploy:ecs -- -- --services orchestrator,judge0-server,judge0-worker --tag <image-tag>
```
