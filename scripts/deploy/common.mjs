import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export function getRepoRoot(importMetaUrl) {
  return path.resolve(path.dirname(fileURLToPath(importMetaUrl)), '..', '..')
}

export function run(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: options.cwd,
    stdio: options.stdio ?? 'inherit',
    encoding: options.encoding ?? 'utf8',
  })
}

export function getComposeArgs(repoRoot) {
  return ['compose', '-f', path.join(repoRoot, 'infra', 'deploy', 'docker-compose.blue-green.yml')]
}

export function getRuntimeDir(repoRoot) {
  return path.join(repoRoot, 'infra', 'deploy', 'runtime')
}

export function getStatePath(repoRoot) {
  return path.join(getRuntimeDir(repoRoot), 'deploy-state.json')
}

export function getUpstreamPath(repoRoot) {
  return path.join(getRuntimeDir(repoRoot), 'active-upstreams.conf')
}

export function ensureRuntimeFiles(repoRoot) {
  const runtimeDir = getRuntimeDir(repoRoot)
  mkdirSync(runtimeDir, { recursive: true })

  const upstreamPath = getUpstreamPath(repoRoot)
  if (!existsSync(upstreamPath)) {
    writeActiveUpstreams(repoRoot, 'blue')
  }
}

export function readState(repoRoot) {
  const statePath = getStatePath(repoRoot)
  if (!existsSync(statePath)) {
    return {
      activeSlot: null,
      previousSlot: null,
      updatedAt: null,
    }
  }

  return JSON.parse(readFileSync(statePath, 'utf8'))
}

export function writeState(repoRoot, state) {
  writeFileSync(
    getStatePath(repoRoot),
    JSON.stringify(state, null, 2) + '\n',
    'utf8',
  )
}

export function otherSlot(slot) {
  return slot === 'blue' ? 'green' : 'blue'
}

export function getSlotServices(slot) {
  return [`orchestrator-${slot}`, `api-${slot}`, `web-${slot}`]
}

export function writeActiveUpstreams(repoRoot, slot) {
  const content = [
    `map "" $web_upstream { default web-${slot}:3000; }`,
    `map "" $api_upstream { default api-${slot}:4000; }`,
    '',
  ].join('\n')

  writeFileSync(getUpstreamPath(repoRoot), content, 'utf8')
}

export function ensureProxy(repoRoot) {
  run('docker', [...getComposeArgs(repoRoot), 'up', '-d', 'proxy'], { cwd: repoRoot })
}

export function reloadProxy(repoRoot) {
  run('docker', [...getComposeArgs(repoRoot), 'exec', '-T', 'proxy', 'nginx', '-s', 'reload'], {
    cwd: repoRoot,
  })
}

export function bringUpSlot(repoRoot, slot) {
  run(
    'docker',
    [...getComposeArgs(repoRoot), 'up', '-d', '--build', '--wait', ...getSlotServices(slot)],
    { cwd: repoRoot },
  )
}

export function stopSlot(repoRoot, slot) {
  run('docker', [...getComposeArgs(repoRoot), 'stop', ...getSlotServices(slot)], {
    cwd: repoRoot,
  })
}

export function runMigrations(repoRoot) {
  run('docker', [...getComposeArgs(repoRoot), 'run', '--rm', 'migrate'], { cwd: repoRoot })
}
