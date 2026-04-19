import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const ROLLING_SERVICES = [
  'judge0-server',
  'judge0-worker',
  'domjudge-server',
  'domjudge-judgehost',
  'fastrunner',
]
const BLUE_GREEN_SERVICES = ['orchestrator', 'api', 'web']
const ALL_SERVICES = [...ROLLING_SERVICES, ...BLUE_GREEN_SERVICES]

function readArg(flag, fallback = undefined) {
  const index = process.argv.findIndex((value) => value === flag)
  if (index >= 0 && index + 1 < process.argv.length) {
    return process.argv[index + 1]
  }

  const npmConfigKey = `npm_config_${flag.replace(/^-+/, '').replace(/-/g, '_')}`
  const npmConfigValue = process.env[npmConfigKey]
  if (npmConfigValue !== undefined && npmConfigValue !== '') {
    return npmConfigValue
  }

  return fallback
}

function hasFlag(flag) {
  if (process.argv.includes(flag)) {
    return true
  }

  const npmConfigKey = `npm_config_${flag.replace(/^-+/, '').replace(/-/g, '_')}`
  const npmConfigValue = process.env[npmConfigKey]
  if (npmConfigValue === undefined) {
    return false
  }

  return !['', '0', 'false', 'no'].includes(String(npmConfigValue).toLowerCase())
}

function parseList(value) {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function parseServices(value) {
  const normalized = (value ?? '').trim()
  if (!normalized) {
    throw new Error(
        'Missing --services. Pass a comma-separated list like --services orchestrator,api or --services fastrunner.',
    )
  }

  const requested = parseList(normalized)
  const invalid = requested.filter((service) => !ALL_SERVICES.includes(service))
  if (invalid.length > 0) {
    throw new Error(`Unsupported service: ${invalid.join(', ')}`)
  }

  return requested
}

function stripNpmSeparators(args) {
  return args.filter((arg) => arg !== '--')
}

function replaceArg(args, flag, value) {
  const next = []
  for (let index = 0; index < args.length; index += 1) {
    const current = args[index]
    if (current === flag) {
      index += 1
      continue
    }
    next.push(current)
  }

  if (value !== undefined && value !== '') {
    next.push(flag, value)
  }

  return next
}

function ensureFlag(args, flag) {
  if (!args.includes(flag)) {
    args.push(flag)
  }
  return args
}

function runScript(scriptName, args) {
  execFileSync(process.execPath, [path.join('scripts', 'deploy', scriptName), ...args], {
    cwd: repoRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      AWS_PAGER: '',
    },
  })
}

if (hasFlag('--help')) {
  console.log(`Default ECS deploy entrypoint.

Behavior:
  - orchestrator/api/web -> blue/green by default
  - judge0-server/judge0-worker/domjudge-server/domjudge-judgehost/fastrunner -> rolling deploy
  - mixed requests run rolling services first, then blue/green services

Usage:
  npm run deploy:ecs -- -- --services api,web --tag 20260418-8
  npm run deploy:ecs -- -- --services orchestrator,api,web --tag 20260418-8
  npm run deploy:ecs -- -- --services orchestrator --tag 20260418-8
  npm run deploy:ecs -- -- --services judge0-server,judge0-worker --tag 20260418-8
  npm run deploy:ecs -- -- --services domjudge-server,domjudge-judgehost --tag 20260418-8
  npm run deploy:ecs -- -- --services fastrunner --tag 20260418-8

Notes:
  - --services is required
  - use --allow-contract when unapplied migrations intentionally contain contract changes
  - use npm run deploy:ecs:rolling for direct rolling deploys
  - use npm run deploy:ecs:blue-green for direct blue/green deploys
  - blue/green deploys now clean up the previous slot automatically
  - use --keep-previous-slot if you want to keep the old slot for rollback
`)
  process.exit(0)
}

const requestedServices = parseServices(readArg('--services', process.env.ECS_DEPLOY_SERVICES))
const rollingServices = requestedServices.filter((service) => ROLLING_SERVICES.includes(service))
const blueGreenServices = requestedServices.filter((service) => BLUE_GREEN_SERVICES.includes(service))
const baseArgs = stripNpmSeparators(process.argv.slice(2))

console.log('Resolved deploy strategy:')
if (rollingServices.length > 0) {
  console.log(`  rolling: ${rollingServices.join(', ')}`)
}
if (blueGreenServices.length > 0) {
  console.log(`  blue-green: ${blueGreenServices.join(', ')}`)
}

if (rollingServices.length > 0) {
  let rollingArgs = replaceArg(baseArgs, '--services', rollingServices.join(','))

  if (blueGreenServices.includes('api')) {
    rollingArgs = ensureFlag(rollingArgs, '--skip-migrate')
  }

  runScript('deploy-ecs.mjs', rollingArgs)
}

if (blueGreenServices.length > 0) {
  const blueGreenArgs = replaceArg(baseArgs, '--services', blueGreenServices.join(','))
  runScript('deploy-ecs-blue-green.mjs', blueGreenArgs)
}
