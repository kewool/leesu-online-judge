import {
  assertEcrImageTagExists,
  awsText,
  buildAndPushImage,
  buildApiClientServiceConnectConfiguration,
  buildOrchestratorPreviewServiceConnectConfiguration,
  describeService,
  discoverSecurityGroups,
  discoverSubnetIds,
  ensureAlbContext,
  ensureDockerLogin,
  ensureServiceSlot,
  getActiveTaskDefinition,
  getDesiredCountForActiveService,
  getRepoRoot,
  getServiceContainerImage,
  hasFlag,
  printBlueGreenPlan,
  promoteOrchestratorServiceConnect,
  readArg,
  registerTaskDefinitionRevision,
  registerTaskDefinitionRevisionWithOverrides,
  resolveConfig,
  resolveOrchestratorSlotContext,
  resolveSlotContext,
  scaleService,
  serviceHasServiceConnectAlias,
  runMigrations,
  SERVICE_CONFIG,
  sleep,
  switchTraffic,
  waitForService,
  waitForTargetGroup,
} from './ecs-blue-green-common.mjs'

const repoRoot = getRepoRoot(import.meta.url)
const defaultMigrateTaskDefinition =
  process.env.ECS_MIGRATE_TASK_DEFINITION ?? 'loj-prod-api-task'
const keepPreviousSlot =
  hasFlag('--keep-previous-slot') || hasFlag('--no-cleanup-after-switch')
const cleanupAfterSwitch = !keepPreviousSlot
const postSwitchStabilizeSeconds = Math.max(
  0,
  Number(readArg('--post-switch-stabilize-seconds', '5')),
)

if (hasFlag('--help')) {
  console.log(`Blue/green deploy for ECS services.

Behavior:
  - api/web use ALB target-group switching
  - orchestrator uses Service Connect alias switching and does not require api redeploy

Usage:
  npm run deploy:ecs:blue-green -- -- --services api,web --tag 20260418-8
  npm run deploy:ecs:blue-green -- -- --services orchestrator --tag 20260418-8
  npm run deploy:ecs:blue-green -- -- --services orchestrator,api,web --tag 20260418-8

Options:
  --services            Required comma-separated subset: orchestrator,api,web
  --tag                 Docker/ECR image tag (default: UTC timestamp)
  --region              AWS region (default: ap-northeast-2)
  --app-cluster         App ECS cluster name (default: loj-prod-app-cluster)
  --alb                 ALB name (default: loj-prod-alb)
  --api-host            API host rule to switch (default: api.loj.kr)
  --service-connect-namespace Service Connect namespace for orchestrator/api client routing (default: loj-internal)
  --migrate-task-definition Task definition used for the one-off migrate task when no fresh api/orchestrator task exists (default: loj-prod-api-task)
  --subnets             Optional comma-separated migrate subnet ids
  --security-groups     Optional comma-separated migrate security group ids
  --orchestrator-service Override the blue orchestrator service name
  --orchestrator-green-service Override the green orchestrator service name
  --api-service         Override the blue api service name
  --web-service         Override the blue web service name
  --api-green-service   Override the green api service name
  --web-green-service   Override the green web service name
  --skip-build          Skip docker build/push
  --skip-migrate        Skip ECS migration task
  --allow-contract      Allow unapplied contract migrations after safety check
  --no-wait             Do not wait for ECS or target group health
  --cleanup-after-switch Compatibility alias. Previous slot cleanup is now the default.
  --keep-previous-slot Keep the previous slot running for rollback instead of cleaning it up
  --no-cleanup-after-switch Compatibility alias for --keep-previous-slot
  --post-switch-stabilize-seconds Seconds to wait after traffic switch before cleanup (default: 5)
`)
  process.exit(0)
}

const config = resolveConfig()
const {
  region,
  cluster,
  albName,
  apiHost,
  serviceConnectNamespace,
  tag,
  shouldBuild,
  shouldMigrate,
  shouldWait,
  explicitSubnets,
  explicitSecurityGroups,
} = config

const explicitlyRequestedServices = new Set(config.services)
const services = [...config.services]

const albContext = ensureAlbContext(region, albName, apiHost)
const serviceContexts = {}

if (services.includes('api')) {
  serviceContexts.api = resolveSlotContext(region, cluster, 'api', albContext)
}
if (services.includes('web')) {
  serviceContexts.web = resolveSlotContext(region, cluster, 'web', albContext)
}
if (services.includes('orchestrator')) {
  serviceContexts.orchestrator = resolveOrchestratorSlotContext(
    region,
    cluster,
  )
}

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

const builtImages = {}
for (const service of config.services) {
  builtImages[service] = shouldBuild
    ? buildAndPushImage(region, accountId, service, tag, repoRoot)
    : `${accountId}.dkr.ecr.${region}.amazonaws.com/${SERVICE_CONFIG[service].repository}:${tag}`
  if (!shouldBuild) {
    assertEcrImageTagExists(region, service, tag)
  }
}

const taskDefinitions = {}

if (services.includes('orchestrator')) {
  const orchestratorImage =
    builtImages.orchestrator ??
    getServiceContainerImage(
      region,
      cluster,
      serviceContexts.orchestrator.active.serviceName,
      'orchestrator',
    )

  taskDefinitions.orchestrator = explicitlyRequestedServices.has('orchestrator')
    ? registerTaskDefinitionRevisionWithOverrides(
        region,
        'orchestrator',
        orchestratorImage,
      )
    : getActiveTaskDefinition(
        region,
        cluster,
        serviceContexts.orchestrator.active.serviceName,
      )
}

if (services.includes('api')) {
  const apiImage =
    builtImages.api ??
    getServiceContainerImage(
      region,
      cluster,
      serviceContexts.api.active.serviceName,
      'api',
    )

  taskDefinitions.api =
    explicitlyRequestedServices.has('api')
      ? registerTaskDefinitionRevisionWithOverrides(
          region,
          'api',
          apiImage,
        )
      : getActiveTaskDefinition(region, cluster, serviceContexts.api.active.serviceName)
}

if (services.includes('web')) {
  const webImage =
    builtImages.web ??
    getServiceContainerImage(
      region,
      cluster,
      serviceContexts.web.active.serviceName,
      'web',
    )

  taskDefinitions.web = explicitlyRequestedServices.has('web')
    ? registerTaskDefinitionRevision(region, 'web', webImage)
    : getActiveTaskDefinition(region, cluster, serviceContexts.web.active.serviceName)
}

if (
  shouldMigrate &&
  (explicitlyRequestedServices.has('api') ||
    explicitlyRequestedServices.has('orchestrator'))
) {
  const subnets = discoverSubnetIds(region, explicitSubnets)
  const securityGroups = discoverSecurityGroups(region, explicitSecurityGroups)
  const migrateService = explicitlyRequestedServices.has('orchestrator')
    ? 'orchestrator'
    : 'api'
  const migrateTaskDefinition =
    taskDefinitions[migrateService] ??
    readArg('--migrate-task-definition', defaultMigrateTaskDefinition)

  runMigrations(
    region,
    cluster,
    migrateTaskDefinition,
    migrateService,
    subnets,
    securityGroups,
    repoRoot,
  )
}

function cleanupServiceSlot(serviceName, context) {
  if (!cleanupAfterSwitch || !context) {
    return
  }

  if (serviceName === 'orchestrator') {
    const activeService = describeService(region, cluster, context.active.serviceName)
    const inactiveService = describeService(region, cluster, context.inactive.serviceName)
    const stableAlias = SERVICE_CONFIG.orchestrator.serviceConnect.stableAlias
    if (serviceHasServiceConnectAlias(activeService, stableAlias)) {
      throw new Error(
        `Refusing to scale down ${context.active.serviceName} because it still owns Service Connect alias ${stableAlias}.`,
      )
    }
    if (!serviceHasServiceConnectAlias(inactiveService, stableAlias)) {
      throw new Error(
        `Refusing to scale down ${context.active.serviceName} because ${context.inactive.serviceName} does not own Service Connect alias ${stableAlias} yet.`,
      )
    }
  }

  console.log(
    `Cleaning up previous ${serviceName} slot ${context.active.slot} (${context.active.serviceName}) by scaling it to 0.`,
  )
  scaleService(region, cluster, context.active.serviceName, 0)
}

function waitPostSwitchBeforeCleanup(serviceName, context, desiredCount) {
  if (!cleanupAfterSwitch || !shouldWait || !context) {
    return
  }

  console.log(
    `Waiting for switched ${serviceName} slot ${context.inactive.slot} (${context.inactive.serviceName}) before cleanup...`,
  )
  waitForService(region, cluster, context.inactive.serviceName)

  if (context.inactive.targetGroupArn) {
    waitForTargetGroup(region, context.inactive.targetGroupArn, desiredCount)
  }

  if (postSwitchStabilizeSeconds > 0) {
    console.log(
      `  ${serviceName}: waiting ${postSwitchStabilizeSeconds}s for ALB/client cutover to settle before cleanup`,
    )
    sleep(postSwitchStabilizeSeconds * 1000)
  }
}

if (services.includes('orchestrator')) {
  const context = serviceContexts.orchestrator
  const desiredCount = Math.max(
    Number(
      describeService(region, cluster, context.active.serviceName)?.desiredCount ??
        0,
    ),
    Number(
      describeService(region, cluster, context.inactive.serviceName)?.desiredCount ??
        0,
    ),
    1,
  )

  ensureServiceSlot(
    region,
    cluster,
    'orchestrator',
    context.inactive.serviceName,
    context.active.serviceName,
    taskDefinitions.orchestrator,
    null,
    desiredCount,
    {
      loadBalancers: [],
      serviceRegistries: [],
      serviceConnectConfiguration:
        buildOrchestratorPreviewServiceConnectConfiguration(
          serviceConnectNamespace,
          context.inactive.slot,
        ),
    },
  )

  if (shouldWait) {
    waitForService(region, cluster, context.inactive.serviceName)
  }

  console.log(
    `Prepared orchestrator ${context.inactive.slot} slot (${context.inactive.serviceName} -> ${context.inactive.hostName}).`,
  )

  if (!services.includes('api')) {
    promoteOrchestratorServiceConnect(
      region,
      cluster,
      serviceContexts.orchestrator,
      serviceConnectNamespace,
    )
    if (shouldWait) {
      waitForService(region, cluster, context.inactive.serviceName)
    }

    waitPostSwitchBeforeCleanup('orchestrator', context, desiredCount)
    cleanupServiceSlot('orchestrator', context)
  }
}

if (services.includes('api')) {
  const context = serviceContexts.api
  const desiredCount = getDesiredCountForActiveService(
    region,
    cluster,
    context.active.serviceName,
  )

  ensureServiceSlot(
    region,
    cluster,
    'api',
    context.inactive.serviceName,
    context.active.serviceName,
    taskDefinitions.api,
    context.inactive.targetGroupArn,
    desiredCount,
    services.includes('orchestrator')
      ? {
          serviceConnectConfiguration:
            buildApiClientServiceConnectConfiguration(serviceConnectNamespace),
        }
      : {},
  )

  if (shouldWait) {
    waitForService(region, cluster, context.inactive.serviceName)
    waitForTargetGroup(region, context.inactive.targetGroupArn, desiredCount)
  }

  console.log(
    `Switching api traffic ${context.active.slot} -> ${context.inactive.slot}.`,
  )
  switchTraffic(region, 'api', albContext, context.inactive.targetGroupArn)
  if (services.includes('orchestrator')) {
    promoteOrchestratorServiceConnect(
      region,
      cluster,
      serviceContexts.orchestrator,
      serviceConnectNamespace,
    )
    if (shouldWait) {
      waitForService(
        region,
        cluster,
        serviceContexts.orchestrator.inactive.serviceName,
      )
    }
  }

  const activeService = describeService(region, cluster, context.active.serviceName)
  const inactiveService = describeService(
    region,
    cluster,
    context.inactive.serviceName,
  )

  console.log(
    cleanupAfterSwitch
      ? `  api: active service ${context.inactive.serviceName} now serves traffic. Previous slot ${context.active.serviceName} will be scaled to 0.`
      : `  api: active service ${context.inactive.serviceName} now serves traffic. Previous slot ${context.active.serviceName} is still running for rollback.`,
  )
  if (activeService && inactiveService) {
    console.log(
      `  desired counts -> active:${inactiveService.desiredCount ?? 0} previous:${activeService.desiredCount ?? 0}`,
    )
  }

  waitPostSwitchBeforeCleanup('api', context, desiredCount)
  if (services.includes('orchestrator')) {
    waitPostSwitchBeforeCleanup(
      'orchestrator',
      serviceContexts.orchestrator,
      desiredCount,
    )
  }

  cleanupServiceSlot('api', context)
  if (services.includes('orchestrator')) {
    cleanupServiceSlot('orchestrator', serviceContexts.orchestrator)
  }
}

if (services.includes('web')) {
  const context = serviceContexts.web
  const desiredCount = getDesiredCountForActiveService(
    region,
    cluster,
    context.active.serviceName,
  )

  ensureServiceSlot(
    region,
    cluster,
    'web',
    context.inactive.serviceName,
    context.active.serviceName,
    taskDefinitions.web,
    context.inactive.targetGroupArn,
    desiredCount,
  )

  if (shouldWait) {
    waitForService(region, cluster, context.inactive.serviceName)
    waitForTargetGroup(region, context.inactive.targetGroupArn, desiredCount)
  }

  console.log(
    `Switching web traffic ${context.active.slot} -> ${context.inactive.slot}.`,
  )
  switchTraffic(region, 'web', albContext, context.inactive.targetGroupArn)

  const activeService = describeService(region, cluster, context.active.serviceName)
  const inactiveService = describeService(
    region,
    cluster,
    context.inactive.serviceName,
  )

  console.log(
    cleanupAfterSwitch
      ? `  web: active service ${context.inactive.serviceName} now serves traffic. Previous slot ${context.active.serviceName} will be scaled to 0.`
      : `  web: active service ${context.inactive.serviceName} now serves traffic. Previous slot ${context.active.serviceName} is still running for rollback.`,
  )
  if (activeService && inactiveService) {
    console.log(
      `  desired counts -> active:${inactiveService.desiredCount ?? 0} previous:${activeService.desiredCount ?? 0}`,
    )
  }

  waitPostSwitchBeforeCleanup('web', context, desiredCount)

  cleanupServiceSlot('web', context)
}

console.log(
  `Blue/green deployment completed with tag ${tag}${cleanupAfterSwitch ? ' and cleaned up previous slots' : '. Previous slots are still running for rollback.'}`,
)
