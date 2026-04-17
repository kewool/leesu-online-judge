import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const DEFAULT_REGION = process.env.AWS_REGION ?? 'ap-northeast-2'
const DEFAULT_CLUSTER = process.env.ECS_CLUSTER ?? 'loj-prod-app-cluster'
const DEFAULT_SUBNET_NAMES = ['loj-prod-app-a', 'loj-prod-app-b']
const DEFAULT_MIGRATE_SECURITY_GROUP = 'loj-prod-sg-orchestrator'
const DEPLOY_ORDER = ['orchestrator', 'api', 'web']

const SERVICE_CONFIG = {
  orchestrator: {
    dockerfile: 'services/orchestrator/Dockerfile',
    repository: 'loj/orchestrator',
    taskDefinition: 'loj-prod-orchestrator-task',
    container: 'orchestrator',
    service: 'orchestrator',
  },
  api: {
    dockerfile: 'services/api/Dockerfile',
    repository: 'loj/api',
    taskDefinition: 'loj-prod-api-task',
    container: 'api',
    service: 'api',
  },
  web: {
    dockerfile: 'apps/web/Dockerfile',
    repository: 'loj/web',
    taskDefinition: 'loj-prod-web-task',
    container: 'web',
    service: 'web',
  },
}

function readArg(flag, fallback = undefined) {
  const index = process.argv.findIndex((value) => value === flag)
  if (index >= 0 && index + 1 < process.argv.length) {
    return process.argv[index + 1]
  }

  return fallback
}

function hasFlag(flag) {
  return process.argv.includes(flag)
}

function parseList(value) {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function parseServices(value) {
  const normalized = (value ?? 'all').trim()
  if (!normalized || normalized === 'all') {
    return [...DEPLOY_ORDER]
  }

  const requested = parseList(normalized)
  const invalid = requested.filter((item) => !(item in SERVICE_CONFIG))
  if (invalid.length > 0) {
    throw new Error(`Unsupported service: ${invalid.join(', ')}`)
  }

  return DEPLOY_ORDER.filter((service) => requested.includes(service))
}

function defaultTag() {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-${pad(
    now.getUTCHours(),
  )}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`
}

function resolveAwsCli() {
  const candidates = [
    process.env.AWS_CLI_PATH,
    'aws',
    'C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe',
  ].filter(Boolean)

  for (const candidate of candidates) {
    if (candidate === 'aws') {
      try {
        execFileSync(candidate, ['--version'], {
          stdio: ['ignore', 'ignore', 'ignore'],
        })
        return candidate
      } catch {
        continue
      }
    }

    if (existsSync(candidate)) {
      return candidate
    }
  }

  throw new Error(
    'AWS CLI was not found. Install it, add it to PATH, or set AWS_CLI_PATH to the aws executable path.',
  )
}

function run(command, args, options = {}) {
  execFileSync(command, args, {
    cwd: options.cwd ?? repoRoot,
    stdio: options.stdio ?? 'inherit',
    encoding: options.encoding ?? 'utf8',
    input: options.input,
  })
}

function awsJson(region, args) {
  const stdout = execFileSync(resolveAwsCli(), ['--region', region, ...args], {
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'inherit'],
  })

  return JSON.parse(stdout)
}

function awsText(region, args) {
  return execFileSync(resolveAwsCli(), ['--region', region, ...args], {
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'inherit'],
  }).trim()
}

function ensureDockerLogin(region, accountId) {
  const registry = `${accountId}.dkr.ecr.${region}.amazonaws.com`
  const password = awsText(region, ['ecr', 'get-login-password'])
  run('docker', ['login', '--username', 'AWS', '--password-stdin', registry], {
    input: password,
    stdio: ['pipe', 'inherit', 'inherit'],
  })
}

function buildAndPushImage(region, accountId, service, tag) {
  const config = SERVICE_CONFIG[service]
  const image = `${accountId}.dkr.ecr.${region}.amazonaws.com/${config.repository}:${tag}`

  console.log(`Building ${service} -> ${image}`)
  run('docker', ['build', '-f', config.dockerfile, '-t', image, '.'])
  console.log(`Pushing ${service} -> ${image}`)
  run('docker', ['push', image])

  return image
}

function sanitizeTaskDefinition(taskDefinition) {
  const sanitized = {
    family: taskDefinition.family,
    taskRoleArn: taskDefinition.taskRoleArn,
    executionRoleArn: taskDefinition.executionRoleArn,
    networkMode: taskDefinition.networkMode,
    containerDefinitions: taskDefinition.containerDefinitions,
    volumes: taskDefinition.volumes,
    placementConstraints: taskDefinition.placementConstraints,
    requiresCompatibilities: taskDefinition.requiresCompatibilities,
    cpu: taskDefinition.cpu,
    memory: taskDefinition.memory,
    runtimePlatform: taskDefinition.runtimePlatform,
    proxyConfiguration: taskDefinition.proxyConfiguration,
    pidMode: taskDefinition.pidMode,
    ipcMode: taskDefinition.ipcMode,
    inferenceAccelerators: taskDefinition.inferenceAccelerators,
    ephemeralStorage: taskDefinition.ephemeralStorage,
    enableFaultInjection: taskDefinition.enableFaultInjection,
  }

  return Object.fromEntries(Object.entries(sanitized).filter(([, value]) => value !== undefined))
}

function registerTaskDefinitionRevision(region, service, image) {
  const config = SERVICE_CONFIG[service]
  const described = awsJson(region, ['ecs', 'describe-task-definition', '--task-definition', config.taskDefinition])
  const input = sanitizeTaskDefinition(described.taskDefinition)

  input.containerDefinitions = input.containerDefinitions.map((container) =>
    container.name === config.container
      ? {
          ...container,
          image,
        }
      : container,
  )

  const registered = awsJson(region, [
    'ecs',
    'register-task-definition',
    '--cli-input-json',
    JSON.stringify(input),
  ])

  return registered.taskDefinition.taskDefinitionArn
}

function discoverSubnetIds(region, explicitSubnets) {
  if (explicitSubnets.length > 0) {
    return explicitSubnets
  }

  const described = awsJson(region, [
    'ec2',
    'describe-subnets',
    '--filters',
    `Name=tag:Name,Values=${DEFAULT_SUBNET_NAMES.join(',')}`,
  ])

  const ids = described.Subnets.map((subnet) => ({
    id: subnet.SubnetId,
    name:
      subnet.Tags.find((tag) => tag.Key === 'Name')?.Value ??
      subnet.SubnetId,
  }))
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((item) => item.id)

  if (ids.length === 0) {
    throw new Error('Unable to discover app subnets for the migrate task.')
  }

  return ids
}

function discoverSecurityGroups(region, explicitSecurityGroups) {
  if (explicitSecurityGroups.length > 0) {
    return explicitSecurityGroups
  }

  const described = awsJson(region, [
    'ec2',
    'describe-security-groups',
    '--filters',
    `Name=group-name,Values=${DEFAULT_MIGRATE_SECURITY_GROUP}`,
  ])

  const ids = described.SecurityGroups.map((group) => group.GroupId)
  if (ids.length === 0) {
    throw new Error('Unable to discover the orchestrator security group for the migrate task.')
  }

  return ids
}

function runMigrations(region, cluster, orchestratorTaskDefinition, subnets, securityGroups) {
  run('node', [
    'scripts/deploy/run-ecs-migrate.mjs',
    '--region',
    region,
    '--cluster',
    cluster,
    '--task-definition',
    orchestratorTaskDefinition,
    '--subnets',
    subnets.join(','),
    '--security-groups',
    securityGroups.join(','),
  ])
}

function updateService(region, cluster, service, taskDefinitionArn) {
  const config = SERVICE_CONFIG[service]
  console.log(`Updating service ${config.service} -> ${taskDefinitionArn}`)
  run(resolveAwsCli(), [
    '--region',
    region,
    'ecs',
    'update-service',
    '--cluster',
    cluster,
    '--service',
    config.service,
    '--task-definition',
    taskDefinitionArn,
  ])
}

function waitForService(region, cluster, service) {
  const config = SERVICE_CONFIG[service]
  console.log(`Waiting for ${config.service} to reach a steady state...`)
  run(resolveAwsCli(), [
    '--region',
    region,
    'ecs',
    'wait',
    'services-stable',
    '--cluster',
    cluster,
    '--services',
    config.service,
  ])
}

if (hasFlag('--help')) {
  console.log(`Build, push, migrate, and roll out the current ECS app plane.

Usage:
  npm run deploy:ecs -- --tag 20260417-2

Options:
  --tag               Docker/ECR image tag (default: UTC timestamp)
  --region            AWS region (default: ap-northeast-2)
  --cluster           ECS cluster name (default: loj-prod-app-cluster)
  --services          all or comma-separated subset: orchestrator,api,web
  --subnets           Optional comma-separated migrate subnet ids
  --security-groups   Optional comma-separated migrate security group ids
  --skip-build        Skip docker build/push
  --skip-migrate      Skip ECS migration task
  --no-wait           Do not wait for services to become stable
`)
  process.exit(0)
}

const region = readArg('--region', DEFAULT_REGION)
const cluster = readArg('--cluster', DEFAULT_CLUSTER)
const tag = readArg('--tag', process.env.IMAGE_TAG ?? defaultTag())
const services = parseServices(readArg('--services', 'all'))
const shouldBuild = !hasFlag('--skip-build')
const shouldMigrate = !hasFlag('--skip-migrate')
const shouldWait = !hasFlag('--no-wait')
const explicitSubnets = parseList(readArg('--subnets', process.env.ECS_MIGRATE_SUBNETS))
const explicitSecurityGroups = parseList(
  readArg('--security-groups', process.env.ECS_MIGRATE_SECURITY_GROUPS),
)

const accountId = awsText(region, ['sts', 'get-caller-identity', '--query', 'Account', '--output', 'text'])
const images = {}
const taskDefinitions = {}

if (shouldBuild) {
  ensureDockerLogin(region, accountId)
}

for (const service of services) {
  images[service] = shouldBuild
    ? buildAndPushImage(region, accountId, service, tag)
    : `${accountId}.dkr.ecr.${region}.amazonaws.com/${SERVICE_CONFIG[service].repository}:${tag}`
  taskDefinitions[service] = registerTaskDefinitionRevision(region, service, images[service])
}

if (shouldMigrate && (services.includes('orchestrator') || services.includes('api'))) {
  const subnets = discoverSubnetIds(region, explicitSubnets)
  const securityGroups = discoverSecurityGroups(region, explicitSecurityGroups)
  runMigrations(
    region,
    cluster,
    taskDefinitions.orchestrator ?? SERVICE_CONFIG.orchestrator.taskDefinition,
    subnets,
    securityGroups,
  )
}

for (const service of services) {
  updateService(region, cluster, service, taskDefinitions[service])
  if (shouldWait) {
    waitForService(region, cluster, service)
  }
}

console.log(`Deployment completed with tag ${tag}.`)
