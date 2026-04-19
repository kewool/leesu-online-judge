# AWS ECS Deploy

Use a single command to build fresh images, push them to ECR, run Prisma migrations as a one-off ECS task when needed, and deploy the selected ECS services.

`npm run deploy:ecs` is now the default entrypoint:

- `orchestrator`, `api`, `web` -> blue/green by default
- `fastrunner`, `judge0-server`, `judge0-worker`, `domjudge-server`, `domjudge-judgehost` -> rolling deploy
- mixed requests run rolling services first, then blue/green services

## Default target

- region: `ap-northeast-2`
- app cluster: `loj-prod-app-cluster`
- judge cluster: `loj-prod-judge-cluster`
- migrate subnets: `loj-prod-app-a`, `loj-prod-app-b`
- migrate security group: `loj-prod-sg-orchestrator`

## Example

```bash
npm run deploy:ecs -- -- --services orchestrator,api --tag 20260417-2
npm run deploy:ecs -- -- --services orchestrator --tag 20260417-2
npm run deploy:ecs -- -- --services fastrunner --tag 20260417-2
npm run deploy:ecs -- -- --services judge0-server,judge0-worker --tag 20260417-2
npm run deploy:ecs -- -- --services api,web --tag 20260417-2
```

The default command does this in order:

1. Build the selected service images
2. Push the images to ECR
3. Register fresh ECS task definition revisions with the new image tag
4. For rolling services:
   - run `npm run db:migrate:deploy` as a one-off ECS task if needed
   - update the selected ECS services
5. For blue/green services:
   - if `orchestrator` is included, prepare the inactive orchestrator slot first
   - bring up the inactive slot
   - wait for ECS and target group health
   - switch ALB traffic

## Useful flags

```bash
npm run deploy:ecs -- -- --services web --tag 20260417-2
npm run deploy:ecs -- -- --services orchestrator,api --tag 20260417-2 --skip-build
npm run deploy:ecs -- -- --services orchestrator,api --tag 20260417-2 --skip-migrate
npm run deploy:ecs -- -- --services api,web --tag 20260417-2
npm run deploy:ecs -- -- --services api,web --tag 20260417-2 --keep-previous-slot
npm run deploy:ecs -- -- --services fastrunner --tag 20260417-2 --retire-domjudge
npm run deploy:ecs -- -- --services judge0-server,judge0-worker --tag 20260417-2 --no-wait
npm run deploy:ecs:rolling -- -- --services orchestrator,judge0-server --tag 20260417-2
npm run deploy:ecs:blue-green -- -- --services api,web --tag 20260417-2
```

## Notes

- `--services` is required. There is no implicit deploy target anymore.
- `npm run deploy:ecs` uses blue/green for `orchestrator/api/web` automatically.
- Blue/green deploys now scale the previous slot down automatically after traffic switches.
- Use `--keep-previous-slot` if you want to keep the old slot around for rollback.
- Use `npm run deploy:ecs:rolling` if you explicitly want the old rolling-only path.
- `--retire-domjudge` scales `domjudge-server` and `domjudge-judgehost` to 0 before `fastrunner` rollout so the single judge instance has room for the new runner.
- If the migration changed, do not skip the migrate step.
- The command assumes AWS CLI and Docker are available locally.
