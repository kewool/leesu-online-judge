import {
  getDesiredCountForActiveService,
  getRepoRoot,
  hasFlag,
  printBlueGreenPlan,
  promoteOrchestratorServiceConnect,
  resolveConfig,
  resolveOrchestratorSlotContext,
  resolveSlotContext,
  ensureAlbContext,
  scaleService,
  switchTraffic,
  waitForService,
  waitForTargetGroup,
} from './ecs-blue-green-common.mjs'

getRepoRoot(import.meta.url)

if (hasFlag('--help')) {
  console.log(`Rollback ECS blue/green services.

Usage:
  npm run deploy:ecs:rollback -- -- --services api,web
  npm run deploy:ecs:rollback -- -- --services orchestrator,api
  npm run deploy:ecs:rollback -- -- --services orchestrator --no-wait
`)
  process.exit(0)
}

const config = resolveConfig()
const { region, cluster, albName, apiHost, serviceConnectNamespace, shouldWait } =
  config
const explicitlyRequestedServices = new Set(config.services)
const services = [...config.services]
if (explicitlyRequestedServices.has('orchestrator') && !services.includes('api')) {
  services.push('api')
}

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

if (services.includes('orchestrator')) {
  const context = serviceContexts.orchestrator
  const currentDesiredCount = getDesiredCountForActiveService(
    region,
    cluster,
    context.active.serviceName,
  )

  console.log(
    `Preparing orchestrator rollback: ${context.active.serviceName} -> ${context.inactive.serviceName}`,
  )
  scaleService(region, cluster, context.inactive.serviceName, currentDesiredCount)

  if (shouldWait) {
    waitForService(region, cluster, context.inactive.serviceName)
  }

  promoteOrchestratorServiceConnect(
    region,
    cluster,
    context,
    serviceConnectNamespace,
  )

  if (shouldWait) {
    waitForService(region, cluster, context.inactive.serviceName)
  }
}

if (services.includes('api')) {
  const context = serviceContexts.api
  const currentDesiredCount = getDesiredCountForActiveService(
    region,
    cluster,
    context.active.serviceName,
  )

  console.log(
    `Preparing rollback for api: ${context.active.serviceName} -> ${context.inactive.serviceName}`,
  )
  scaleService(region, cluster, context.inactive.serviceName, currentDesiredCount)

  if (shouldWait) {
    waitForService(region, cluster, context.inactive.serviceName)
    waitForTargetGroup(region, context.inactive.targetGroupArn, currentDesiredCount)
  }

  switchTraffic(region, 'api', albContext, context.inactive.targetGroupArn)
  console.log(`Rolled api traffic back to ${context.inactive.slot}.`)
}

if (services.includes('web')) {
  const context = serviceContexts.web
  const currentDesiredCount = getDesiredCountForActiveService(
    region,
    cluster,
    context.active.serviceName,
  )

  console.log(
    `Preparing rollback for web: ${context.active.serviceName} -> ${context.inactive.serviceName}`,
  )
  scaleService(region, cluster, context.inactive.serviceName, currentDesiredCount)

  if (shouldWait) {
    waitForService(region, cluster, context.inactive.serviceName)
    waitForTargetGroup(region, context.inactive.targetGroupArn, currentDesiredCount)
  }

  switchTraffic(region, 'web', albContext, context.inactive.targetGroupArn)
  console.log(`Rolled web traffic back to ${context.inactive.slot}.`)
}

console.log('Blue/green rollback completed.')
