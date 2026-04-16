import {
  ROLLBACK_ALL_ORDER,
  bringUpService,
  ensureProxy,
  ensureRuntimeFiles,
  getActiveUpstreamSlots,
  getRepoRoot,
  otherSlot,
  readState,
  reloadProxy,
  resolveServices,
  writeActiveUpstreams,
  writeState,
} from './common.mjs'

const repoRoot = getRepoRoot(import.meta.url)
const serviceArgIndex = process.argv.findIndex((value) => value === '--service')
const requestedService =
  serviceArgIndex >= 0 ? process.argv[serviceArgIndex + 1] : 'all'
const state = readState(repoRoot)
const targetServices = ROLLBACK_ALL_ORDER.filter((service) =>
  resolveServices(requestedService).includes(service),
)

ensureRuntimeFiles(repoRoot)
ensureProxy(repoRoot)

for (const service of targetServices) {
  const current = state.services[service]
  if (!current.activeSlot) {
    console.error(`No active ${service} slot is recorded. Deployment has not been initialized yet.`)
    process.exit(1)
  }

  const targetSlot = current.previousSlot ?? otherSlot(current.activeSlot)

  bringUpService(repoRoot, service, targetSlot)
  const upstreamSlots = getActiveUpstreamSlots(state)
  upstreamSlots[service] = targetSlot
  writeActiveUpstreams(repoRoot, upstreamSlots)
  reloadProxy(repoRoot)

  state.services[service] = {
    activeSlot: targetSlot,
    previousSlot: current.activeSlot,
    updatedAt: new Date().toISOString(),
  }

  console.log(`Rolled ${service} traffic back to ${targetSlot}.`)
}

state.updatedAt = new Date().toISOString()
writeState(repoRoot, state)
