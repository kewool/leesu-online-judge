import {
  describeService,
  ensureAlbContext,
  getRepoRoot,
  hasFlag,
  resolveConfig,
  resolveOrchestratorSlotContext,
  resolveSlotContext,
  scaleService,
  serviceHasServiceConnectAlias,
  SERVICE_CONFIG,
} from './ecs-blue-green-common.mjs'

getRepoRoot(import.meta.url)

if (hasFlag('--help')) {
  console.log(`Scale the inactive ECS blue/green slot down to zero.

Usage:
  npm run deploy:ecs:cleanup -- -- --services api,web
  npm run deploy:ecs:cleanup -- -- --services orchestrator,api
  npm run deploy:ecs:cleanup -- -- --services orchestrator
`)
  process.exit(0)
}

const config = resolveConfig()
const { region, cluster, albName, apiHost } = config
const explicitlyRequestedServices = new Set(config.services)
const services = [...config.services]
if (explicitlyRequestedServices.has('orchestrator') && !services.includes('api')) {
  services.push('api')
}

const albContext = ensureAlbContext(region, albName, apiHost)

let apiContext = null
if (services.includes('api')) {
  apiContext = resolveSlotContext(region, cluster, 'api', albContext)
  console.log(
    `Stopping inactive api slot ${apiContext.inactive.slot} (${apiContext.inactive.serviceName}).`,
  )
  scaleService(region, cluster, apiContext.inactive.serviceName, 0)
}

if (services.includes('web')) {
  const webContext = resolveSlotContext(region, cluster, 'web', albContext)
  console.log(
    `Stopping inactive web slot ${webContext.inactive.slot} (${webContext.inactive.serviceName}).`,
  )
  scaleService(region, cluster, webContext.inactive.serviceName, 0)
}

if (services.includes('orchestrator')) {
  const orchestratorContext = resolveOrchestratorSlotContext(
    region,
    cluster,
  )
  const inactiveService = describeService(
    region,
    cluster,
    orchestratorContext.inactive.serviceName,
  )
  const activeService = describeService(
    region,
    cluster,
    orchestratorContext.active.serviceName,
  )
  const stableAlias = SERVICE_CONFIG.orchestrator.serviceConnect.stableAlias
  if (!serviceHasServiceConnectAlias(activeService, stableAlias)) {
    throw new Error(
      `Refusing to clean up orchestrator slots because ${orchestratorContext.active.serviceName} does not own Service Connect alias ${stableAlias}.`,
    )
  }
  if (serviceHasServiceConnectAlias(inactiveService, stableAlias)) {
    throw new Error(
      `Refusing to stop ${orchestratorContext.inactive.serviceName} because it owns Service Connect alias ${stableAlias}.`,
    )
  }
  console.log(
    `Stopping inactive orchestrator slot ${orchestratorContext.inactive.slot} (${orchestratorContext.inactive.serviceName}).`,
  )
  scaleService(region, cluster, orchestratorContext.inactive.serviceName, 0)
}

console.log('Blue/green cleanup completed.')
