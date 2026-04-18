import {
  DEPLOY_ALL_ORDER,
  bringUpService,
  ensureProxy,
  ensureRuntimeFiles,
  getActiveUpstreamSlots,
  getRepoRoot,
  otherSlot,
  readState,
  reloadProxy,
  resolveServices,
  runMigrations,
  run,
  writeActiveUpstreams,
  writeState,
} from './common.mjs'

const repoRoot = getRepoRoot(import.meta.url)
const allowContract = process.argv.includes('--allow-contract')
const serviceArgIndex = process.argv.findIndex((value) => value === '--service')
const requestedService =
  serviceArgIndex >= 0 ? process.argv[serviceArgIndex + 1] : 'all'
const state = readState(repoRoot)
const targetServices = DEPLOY_ALL_ORDER.filter((service) =>
  resolveServices(requestedService).includes(service),
)

ensureRuntimeFiles(repoRoot)

if (targetServices.includes('api')) {
  run(
    'node',
    [
      'scripts/deploy/check-migration-safety.mjs',
      ...(allowContract ? ['--allow-contract'] : []),
    ],
    { cwd: repoRoot },
  )
}

ensureProxy(repoRoot)

if (targetServices.includes('api')) {
  runMigrations(repoRoot, { allowContract })
}

for (const service of targetServices) {
  const current = state.services[service]
  const nextSlot = current.activeSlot ? otherSlot(current.activeSlot) : 'blue'

  bringUpService(repoRoot, service, nextSlot)

  const upstreamSlots = getActiveUpstreamSlots(state)
  upstreamSlots[service] = nextSlot
  writeActiveUpstreams(repoRoot, upstreamSlots)
  reloadProxy(repoRoot)

  state.services[service] = {
    activeSlot: nextSlot,
    previousSlot: current.activeSlot,
    updatedAt: new Date().toISOString(),
  }

  console.log(`Switched ${service} to ${nextSlot}.`)
  if (current.activeSlot) {
    console.log(
      `Previous ${service} slot ${current.activeSlot} is still running for rollback. Run the matching cleanup command after smoke checks.`,
    )
  }
}

state.updatedAt = new Date().toISOString()
writeState(repoRoot, state)
