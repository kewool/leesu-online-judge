import {
  demoteOrchestratorServiceConnect,
  ensureAlbContext,
  getRepoRoot,
  hasFlag,
  resolveConfig,
  resolveOrchestratorSlotContext,
  resolveSlotContext,
  scaleService,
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
const { region, cluster, albName, apiHost, serviceConnectNamespace } = config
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
  console.log(
    `Stopping inactive orchestrator slot ${orchestratorContext.inactive.slot} (${orchestratorContext.inactive.serviceName}).`,
  )
  scaleService(region, cluster, orchestratorContext.inactive.serviceName, 0)
  demoteOrchestratorServiceConnect(
    region,
    cluster,
    orchestratorContext.inactive.serviceName,
    orchestratorContext.inactive.slot,
    serviceConnectNamespace,
  )
}

console.log('Blue/green cleanup completed.')
