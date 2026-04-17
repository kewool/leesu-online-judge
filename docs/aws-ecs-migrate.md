# AWS ECS Migrate Task

Use a one-off ECS task to run Prisma migrations against the production databases.

This is the AWS-native equivalent of the local blue/green `migrate` service.

## Default target

The helper defaults to the current production app plane:

- cluster: `loj-prod-app-cluster`
- task definition: `loj-prod-orchestrator-task`
- container: `orchestrator`
- region: `ap-northeast-2`
- command: `npm run db:migrate:deploy`

Only subnets and security groups are required.

## Example

```bash
npm run deploy:ecs:migrate -- \
  --subnets subnet-app-a,subnet-app-b \
  --security-groups sg-orchestrator
```

You can also override the task definition or command if needed.

```bash
npm run deploy:ecs:migrate -- \
  --task-definition loj-prod-orchestrator-task:3 \
  --command "npm run db:migrate:deploy" \
  --subnets subnet-app-a,subnet-app-b \
  --security-groups sg-orchestrator
```

## Notes

- Build and push fresh images before running the task if migration files changed.
- The chosen task definition must already include both `MAIN_DATABASE_URL` and `JUDGE_DATABASE_URL`.
- Run the migrate task before updating `api` and `orchestrator` services to a new revision.
