# AWS ECS Deploy

Use a single command to build fresh images, push them to ECR, run Prisma migrations as a one-off ECS task, and roll the app services forward.

## Default target

- region: `ap-northeast-2`
- cluster: `loj-prod-app-cluster`
- services: `orchestrator`, `api`, `web`
- migrate subnets: `loj-prod-app-a`, `loj-prod-app-b`
- migrate security group: `loj-prod-sg-orchestrator`

## Example

```bash
npm run deploy:ecs -- --tag 20260417-2
```

The script does this in order:

1. Build `web`, `api`, and `orchestrator`
2. Push the images to ECR
3. Register fresh ECS task definition revisions with the new image tag
4. Run `npm run db:migrate:deploy` as a one-off ECS task
5. Update `orchestrator`, `api`, and `web` services
6. Wait for each service to become stable

## Useful flags

```bash
npm run deploy:ecs -- --services web --tag 20260417-2
npm run deploy:ecs -- --skip-build --tag 20260417-2
npm run deploy:ecs -- --skip-migrate --tag 20260417-2
npm run deploy:ecs -- --no-wait --tag 20260417-2
```

## Notes

- This is an automated ECS rolling deploy. It is not CodeDeploy blue/green.
- If the migration changed, do not skip the migrate step.
- The command assumes AWS CLI and Docker are available locally.
