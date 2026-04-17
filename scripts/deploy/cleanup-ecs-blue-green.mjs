import {
  ensureAlbContext,
  getRepoRoot,
  hasFlag,
  resolveConfig,
  resolveSlotContext,
  scaleService,
} from './ecs-blue-green-common.mjs'

getRepoRoot(import.meta.url)

if (hasFlag('--help')) {
  console.log(`Scale the inactive ECS blue/green slot down to zero.

Usage:
  npm run deploy:ecs:cleanup -- -- --services api,web
  npm run deploy:ecs:cleanup -- -- --services web
`)
  process.exit(0)
}

const { region, cluster, albName, apiHost, services } = resolveConfig()
const albContext = ensureAlbContext(region, albName, apiHost)

for (const service of services) {
  const context = resolveSlotContext(region, cluster, service, albContext)
  console.log(
    `Stopping inactive ${service} slot ${context.inactive.slot} (${context.inactive.serviceName}).`,
  )
  scaleService(region, cluster, context.inactive.serviceName, 0)
}

console.log('Blue/green cleanup completed.')
