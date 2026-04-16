import {
  DEPLOY_ALL_ORDER,
  getRepoRoot,
  readState,
  resolveServices,
  stopService,
  writeState,
} from './common.mjs'

const repoRoot = getRepoRoot(import.meta.url)
const serviceArgIndex = process.argv.findIndex((value) => value === '--service')
const requestedService =
  serviceArgIndex >= 0 ? process.argv[serviceArgIndex + 1] : 'all'
const state = readState(repoRoot)
const targetServices = DEPLOY_ALL_ORDER.filter((service) =>
  resolveServices(requestedService).includes(service),
)

for (const service of targetServices) {
  const current = state.services[service]
  if (!current.activeSlot) {
    console.error(`No active ${service} slot is recorded. Nothing to clean up.`)
    process.exit(1)
  }

  if (!current.previousSlot) {
    console.log(`No inactive ${service} slot is recorded. Nothing to clean up.`)
    continue
  }

  stopService(repoRoot, service, current.previousSlot)

  state.services[service] = {
    activeSlot: current.activeSlot,
    previousSlot: null,
    updatedAt: new Date().toISOString(),
  }

  console.log(`Stopped inactive ${service} slot ${current.previousSlot}.`)
}

state.updatedAt = new Date().toISOString()
writeState(repoRoot, state)
