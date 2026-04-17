# AWS ECS Deploy

Use a single command to build fresh images, push them to ECR, run Prisma migrations as a one-off ECS task when needed, and roll the selected ECS services forward.

## Default target

- region: `ap-northeast-2`
- app cluster: `loj-prod-app-cluster`
- judge cluster: `loj-prod-judge-cluster`
- migrate subnets: `loj-prod-app-a`, `loj-prod-app-b`
- migrate security group: `loj-prod-sg-orchestrator`

## Example

```bash
npm run deploy:ecs -- -- --services orchestrator,api --tag 20260417-2
npm run deploy:ecs -- -- --services judge0-server,judge0-worker --tag 20260417-2
```

The script does this in order:

1. Build the selected service images
2. Push the images to ECR
3. Register fresh ECS task definition revisions with the new image tag
4. Run `npm run db:migrate:deploy` as a one-off ECS task if `orchestrator` or `api` is selected and `--skip-migrate` is not set
5. Update the selected ECS services
6. Wait for each selected service to become stable

## Useful flags

```bash
npm run deploy:ecs -- -- --services web --tag 20260417-2
npm run deploy:ecs -- -- --services orchestrator,api --tag 20260417-2 --skip-build
npm run deploy:ecs -- -- --services orchestrator,api --tag 20260417-2 --skip-migrate
npm run deploy:ecs -- -- --services judge0-server,judge0-worker --tag 20260417-2 --no-wait
```

## Notes

- `--services` is required. There is no implicit deploy target anymore.
- This is an automated ECS rolling deploy. It is not CodeDeploy blue/green.
- If the migration changed, do not skip the migrate step.
- The command assumes AWS CLI and Docker are available locally.
