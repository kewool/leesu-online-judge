import {
  ensureAlbContext,
  getDesiredCountForActiveService,
  getRepoRoot,
  hasFlag,
  printBlueGreenPlan,
  resolveConfig,
  resolveSlotContext,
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
  npm run deploy:ecs:rollback -- -- --services web --no-wait
`)
  process.exit(0)
}

const { region, cluster, albName, apiHost, services, shouldWait } = resolveConfig()
const albContext = ensureAlbContext(region, albName, apiHost)
const serviceContexts = Object.fromEntries(
  services.map((service) => [
    service,
    resolveSlotContext(region, cluster, service, albContext),
  ]),
)
printBlueGreenPlan(serviceContexts)

for (const service of services) {
  const context = serviceContexts[service]
  const rollbackServiceName = context.active.serviceName
  const currentServiceName = context.inactive.serviceName
  const currentDesiredCount = getDesiredCountForActiveService(
    region,
    cluster,
    currentServiceName,
  )

  console.log(
    `Preparing rollback for ${service}: ${currentServiceName} -> ${rollbackServiceName}`,
  )
  scaleService(region, cluster, rollbackServiceName, currentDesiredCount)

  if (shouldWait) {
    waitForService(region, cluster, rollbackServiceName)
    waitForTargetGroup(region, context.active.targetGroupArn, currentDesiredCount)
  }

  switchTraffic(region, service, albContext, context.active.targetGroupArn)
  console.log(`Rolled ${service} traffic back to ${context.active.slot}.`)
}

console.log('Blue/green rollback completed.')
