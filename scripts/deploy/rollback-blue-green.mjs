import {
  bringUpSlot,
  ensureProxy,
  ensureRuntimeFiles,
  getRepoRoot,
  otherSlot,
  readState,
  reloadProxy,
  writeActiveUpstreams,
  writeState,
} from './common.mjs'

const repoRoot = getRepoRoot(import.meta.url)
const state = readState(repoRoot)

if (!state.activeSlot) {
  console.error('No active slot is recorded. Deployment has not been initialized yet.')
  process.exit(1)
}

const targetSlot = state.previousSlot ?? otherSlot(state.activeSlot)

ensureRuntimeFiles(repoRoot)
ensureProxy(repoRoot)
bringUpSlot(repoRoot, targetSlot)
writeActiveUpstreams(repoRoot, targetSlot)
reloadProxy(repoRoot)

writeState(repoRoot, {
  activeSlot: targetSlot,
  previousSlot: state.activeSlot,
  updatedAt: new Date().toISOString(),
})

console.log(`Rolled traffic back to ${targetSlot}.`)
