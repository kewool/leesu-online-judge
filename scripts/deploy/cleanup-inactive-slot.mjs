import {
  getRepoRoot,
  otherSlot,
  readState,
  stopSlot,
  writeState,
} from './common.mjs'

const repoRoot = getRepoRoot(import.meta.url)
const state = readState(repoRoot)

if (!state.activeSlot) {
  console.error('No active slot is recorded. Nothing to clean up.')
  process.exit(1)
}

const inactiveSlot = otherSlot(state.activeSlot)
stopSlot(repoRoot, inactiveSlot)

writeState(repoRoot, {
  activeSlot: state.activeSlot,
  previousSlot: null,
  updatedAt: new Date().toISOString(),
})

console.log(`Stopped inactive slot ${inactiveSlot}.`)
