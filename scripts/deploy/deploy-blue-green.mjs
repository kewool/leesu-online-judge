import {
  bringUpSlot,
  ensureProxy,
  ensureRuntimeFiles,
  getRepoRoot,
  otherSlot,
  readState,
  reloadProxy,
  run,
  runMigrations,
  writeActiveUpstreams,
  writeState,
} from './common.mjs'

const repoRoot = getRepoRoot(import.meta.url)
const allowContract = process.argv.includes('--allow-contract')
const state = readState(repoRoot)
const nextSlot = state.activeSlot ? otherSlot(state.activeSlot) : 'blue'

ensureRuntimeFiles(repoRoot)

run(
  'node',
  [
    'scripts/deploy/check-migration-safety.mjs',
    ...(allowContract ? ['--allow-contract'] : []),
  ],
  { cwd: repoRoot },
)

ensureProxy(repoRoot)
runMigrations(repoRoot)
bringUpSlot(repoRoot, nextSlot)
writeActiveUpstreams(repoRoot, nextSlot)
reloadProxy(repoRoot)

writeState(repoRoot, {
  activeSlot: nextSlot,
  previousSlot: state.activeSlot,
  updatedAt: new Date().toISOString(),
})

console.log(`Switched active slot to ${nextSlot}.`)
if (state.activeSlot) {
  console.log(
    `Previous slot ${state.activeSlot} is still running for rollback. Run "npm run deploy:cleanup" after smoke checks.`,
  )
}
