import {
  buildAndPushImage,
  describeService,
  discoverSecurityGroups,
  discoverSubnetIds,
  ensureAlbContext,
  ensureDockerLogin,
  ensureServiceSlot,
  getDesiredCountForActiveService,
  getRepoRoot,
  parseServices,
  printBlueGreenPlan,
  readArg,
  registerTaskDefinitionRevision,
  resolveAwsCli,
  resolveConfig,
  resolveSlotContext,
  runMigrations,
  SERVICE_CONFIG,
  switchTraffic,
  waitForService,
  waitForTargetGroup,
  awsText,
  hasFlag,
} from './ecs-blue-green-common.mjs'

const repoRoot = getRepoRoot(import.meta.url)
const defaultMigrateTaskDefinition =
  process.env.ECS_MIGRATE_TASK_DEFINITION ?? 'loj-prod-orchestrator-task'

if (hasFlag('--help')) {
  console.log(`Blue/green deploy for ALB-routed ECS services.

Usage:
  npm run deploy:ecs:blue-green -- -- --services api,web --tag 20260418-8
  npm run deploy:ecs:blue-green -- -- --services web --tag 20260418-8 --skip-build

Options:
  --services            Required comma-separated subset: api,web
  --tag                 Docker/ECR image tag (default: UTC timestamp)
  --region              AWS region (default: ap-northeast-2)
  --app-cluster         App ECS cluster name (default: loj-prod-app-cluster)
  --alb                 ALB name (default: loj-prod-alb)
  --api-host            API host rule to switch (default: api.loj.kr)
  --migrate-task-definition Task definition used for the one-off migrate task (default: loj-prod-orchestrator-task)
  --subnets             Optional comma-separated migrate subnet ids
  --security-groups     Optional comma-separated migrate security group ids
  --api-service         Override the blue api service name
  --web-service         Override the blue web service name
  --api-green-service   Override the green api service name
  --web-green-service   Override the green web service name
  --skip-build          Skip docker build/push
  --skip-migrate        Skip ECS migration task
  --no-wait             Do not wait for ECS or target group health
`)
  process.exit(0)
}

const config = resolveConfig()
const {
  region,
  cluster,
  albName,
  apiHost,
  tag,
  services,
  shouldBuild,
  shouldMigrate,
  shouldWait,
  explicitSubnets,
  explicitSecurityGroups,
} = config

const albContext = ensureAlbContext(region, albName, apiHost)
const serviceContexts = Object.fromEntries(
  services.map((service) => [
    service,
    resolveSlotContext(region, cluster, service, albContext),
  ]),
)
printBlueGreenPlan(serviceContexts)

const accountId = awsText(region, [
  'sts',
  'get-caller-identity',
  '--query',
  'Account',
  '--output',
  'text',
])

if (shouldBuild) {
  ensureDockerLogin(region, accountId)
}

const taskDefinitions = {}
for (const service of services) {
  const image = shouldBuild
    ? buildAndPushImage(region, accountId, service, tag, repoRoot)
    : `${accountId}.dkr.ecr.${region}.amazonaws.com/${SERVICE_CONFIG[service].repository}:${tag}`

  taskDefinitions[service] = registerTaskDefinitionRevision(region, service, image)
}

if (shouldMigrate && services.includes('api')) {
  const subnets = discoverSubnetIds(region, explicitSubnets)
  const securityGroups = discoverSecurityGroups(region, explicitSecurityGroups)
  runMigrations(
    region,
    cluster,
    readArg('--migrate-task-definition', defaultMigrateTaskDefinition),
    subnets,
    securityGroups,
    repoRoot,
  )
}

for (const service of services) {
  const context = serviceContexts[service]
  const desiredCount = getDesiredCountForActiveService(
    region,
    cluster,
    context.active.serviceName,
  )

  ensureServiceSlot(
    region,
    cluster,
    service,
    context.inactive.serviceName,
    context.active.serviceName,
    taskDefinitions[service],
    context.inactive.targetGroupArn,
    desiredCount,
  )

  if (shouldWait) {
    waitForService(region, cluster, context.inactive.serviceName)
    waitForTargetGroup(region, context.inactive.targetGroupArn, desiredCount)
  }

  console.log(
    `Switching ${service} traffic ${context.active.slot} -> ${context.inactive.slot}.`,
  )
  switchTraffic(region, service, albContext, context.inactive.targetGroupArn)

  const activeService = describeService(region, cluster, context.active.serviceName)
  const inactiveService = describeService(region, cluster, context.inactive.serviceName)

  console.log(
    `  ${service}: active service ${context.inactive.serviceName} now serves traffic. Previous slot ${context.active.serviceName} is still running for rollback.`,
  )
  if (activeService && inactiveService) {
    console.log(
      `  desired counts -> active:${inactiveService.desiredCount ?? 0} previous:${activeService.desiredCount ?? 0}`,
    )
  }
}

console.log(`Blue/green deployment completed with tag ${tag}.`)
