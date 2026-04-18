import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const DEPLOYABLE_SERVICES = ['orchestrator', 'api', 'web']
export const DEPLOY_ALL_ORDER = ['orchestrator', 'api', 'web']
export const ROLLBACK_ALL_ORDER = ['web', 'api', 'orchestrator']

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

export function createEmptyState() {
  return {
    services: Object.fromEntries(
      DEPLOYABLE_SERVICES.map((service) => [
        service,
        {
          activeSlot: null,
          previousSlot: null,
          updatedAt: null,
        },
      ]),
    ),
    updatedAt: null,
  }
}

export function ensureRuntimeFiles(repoRoot) {
  const runtimeDir = getRuntimeDir(repoRoot)
  mkdirSync(runtimeDir, { recursive: true })

  const statePath = getStatePath(repoRoot)
  if (!existsSync(statePath)) {
    writeState(repoRoot, createEmptyState())
  }

  const upstreamPath = getUpstreamPath(repoRoot)
  if (!existsSync(upstreamPath)) {
    writeActiveUpstreams(repoRoot, {
      web: 'blue',
      api: 'blue',
      orchestrator: 'blue',
    })
  }
}

export function readState(repoRoot) {
  const statePath = getStatePath(repoRoot)
  if (!existsSync(statePath)) {
    return createEmptyState()
  }

  const parsed = JSON.parse(readFileSync(statePath, 'utf8'))

  return {
    ...createEmptyState(),
    ...parsed,
    services: {
      ...createEmptyState().services,
      ...(parsed.services ?? {}),
    },
  }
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

export function resolveServices(serviceArg) {
  if (!serviceArg || serviceArg === 'all') {
    return [...DEPLOYABLE_SERVICES]
  }

  if (!DEPLOYABLE_SERVICES.includes(serviceArg)) {
    throw new Error(
      `Unsupported service "${serviceArg}". Expected one of: all, ${DEPLOYABLE_SERVICES.join(', ')}.`,
    )
  }

  return [serviceArg]
}

export function getServiceSlotName(service, slot) {
  return `${service}-${slot}`
}

export function getActiveUpstreamSlots(state) {
  return {
    web: state.services.web.activeSlot ?? 'blue',
    api: state.services.api.activeSlot ?? 'blue',
    orchestrator: state.services.orchestrator.activeSlot ?? 'blue',
  }
}

export function writeActiveUpstreams(repoRoot, slots) {
  const content = [
    `map "" $web_upstream { default ${getServiceSlotName('web', slots.web)}:3000; }`,
    `map "" $api_upstream { default ${getServiceSlotName('api', slots.api)}:4000; }`,
    `map "" $orchestrator_upstream { default ${getServiceSlotName('orchestrator', slots.orchestrator)}:4010; }`,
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

export function bringUpService(repoRoot, service, slot) {
  run(
    'docker',
    [
      ...getComposeArgs(repoRoot),
      'up',
      '-d',
      '--build',
      '--wait',
      getServiceSlotName(service, slot),
    ],
    { cwd: repoRoot },
  )
}

export function stopService(repoRoot, service, slot) {
  run('docker', [...getComposeArgs(repoRoot), 'stop', getServiceSlotName(service, slot)], {
    cwd: repoRoot,
  })
}

export function runMigrations(repoRoot, options = {}) {
  run(
    'docker',
    [
      ...getComposeArgs(repoRoot),
      'run',
      '--rm',
      'migrate',
      ...(options.allowContract
        ? ['npm', 'run', 'db:migrate:deploy', '--', '--allow-contract']
        : []),
    ],
    { cwd: repoRoot },
  )
}
