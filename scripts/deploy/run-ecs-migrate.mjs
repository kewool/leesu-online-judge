import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'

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

function parseCommand(value) {
  const normalized = value?.trim()
  if (!normalized) {
    return ['npm', 'run', 'db:migrate:deploy']
  }

  if (normalized.includes(',')) {
    return normalized
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
  }

  return normalized.split(/\s+/).filter(Boolean)
}

function printHelp() {
  console.log(`Run one-off Prisma migrations on ECS.

Usage:
  npm run deploy:ecs:migrate -- --subnets subnet-a,subnet-b --security-groups sg-123

Options:
  --cluster           ECS cluster name (default: loj-prod-app-cluster)
  --task-definition   ECS task definition family or revision (default: loj-prod-orchestrator-task)
  --container         Container name to override (default: orchestrator)
  --region            AWS region (default: AWS_REGION or ap-northeast-2)
  --subnets           Comma-separated subnet ids (required)
  --security-groups   Comma-separated security group ids (required)
  --command           Command override. Space or comma separated. Default: npm run db:migrate:deploy
  --allow-contract    Allow unapplied contract migrations after safety check
  --assign-public-ip  ENABLED or DISABLED (default: DISABLED)
  --platform-version  Fargate platform version (default: LATEST)
  --help              Show this message
`)
}

function awsJson(args) {
  const stdout = execFileSync(resolveAwsCli(), args, {
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'inherit'],
  })

  return JSON.parse(stdout)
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

if (process.argv.includes('--help')) {
  printHelp()
  process.exit(0)
}

const region = readArg('--region', process.env.AWS_REGION ?? 'ap-northeast-2')
const cluster = readArg('--cluster', process.env.ECS_MIGRATE_CLUSTER ?? 'loj-prod-app-cluster')
const taskDefinition = readArg(
  '--task-definition',
  process.env.ECS_MIGRATE_TASK_DEFINITION ?? 'loj-prod-orchestrator-task',
)
const container = readArg('--container', process.env.ECS_MIGRATE_CONTAINER ?? 'orchestrator')
const subnets = parseList(readArg('--subnets', process.env.ECS_MIGRATE_SUBNETS))
const securityGroups = parseList(
  readArg('--security-groups', process.env.ECS_MIGRATE_SECURITY_GROUPS),
)
const allowContract = hasFlag('--allow-contract')
const command = parseCommand(
  readArg(
    '--command',
    process.env.ECS_MIGRATE_COMMAND ??
      `npm run db:migrate:deploy${allowContract ? ' -- --allow-contract' : ''}`,
  ),
)
const assignPublicIp = readArg(
  '--assign-public-ip',
  process.env.ECS_MIGRATE_ASSIGN_PUBLIC_IP ?? 'DISABLED',
)
const platformVersion = readArg(
  '--platform-version',
  process.env.ECS_MIGRATE_PLATFORM_VERSION ?? 'LATEST',
)

if (subnets.length === 0) {
  throw new Error('Missing subnets. Pass --subnets subnet-a,subnet-b or set ECS_MIGRATE_SUBNETS.')
}

if (securityGroups.length === 0) {
  throw new Error(
    'Missing security groups. Pass --security-groups sg-123 or set ECS_MIGRATE_SECURITY_GROUPS.',
  )
}

const networkConfiguration = `awsvpcConfiguration={subnets=[${subnets
  .map((item) => `"${item}"`)
  .join(',')}],securityGroups=[${securityGroups
  .map((item) => `"${item}"`)
  .join(',')}],assignPublicIp=${assignPublicIp}}`

const overrides = JSON.stringify({
  containerOverrides: [
    {
      name: container,
      command,
    },
  ],
})

console.log(`Starting migrate task on cluster ${cluster} using ${taskDefinition}...`)

const runTaskResult = awsJson([
  'ecs',
  'run-task',
  '--region',
  region,
  '--cluster',
  cluster,
  '--task-definition',
  taskDefinition,
  '--launch-type',
  'FARGATE',
  '--platform-version',
  platformVersion,
  '--network-configuration',
  networkConfiguration,
  '--overrides',
  overrides,
])

if ((runTaskResult.failures ?? []).length > 0) {
  throw new Error(`ECS run-task failed: ${JSON.stringify(runTaskResult.failures, null, 2)}`)
}

const taskArn = runTaskResult.tasks?.[0]?.taskArn

if (!taskArn) {
  throw new Error('ECS run-task did not return a task ARN.')
}

console.log(`Task started: ${taskArn}`)
console.log('Waiting for migration task to stop...')

execFileSync(
  resolveAwsCli(),
  ['ecs', 'wait', 'tasks-stopped', '--region', region, '--cluster', cluster, '--tasks', taskArn],
  { stdio: 'inherit' },
)

const describeResult = awsJson([
  'ecs',
  'describe-tasks',
  '--region',
  region,
  '--cluster',
  cluster,
  '--tasks',
  taskArn,
])

const task = describeResult.tasks?.[0]
const containerStatus = task?.containers?.find((item) => item.name === container) ?? task?.containers?.[0]

if (!task || !containerStatus) {
  throw new Error('Unable to inspect migration task result.')
}

if (containerStatus.exitCode !== 0) {
  throw new Error(
    [
      `Migration task failed.`,
      `taskArn: ${taskArn}`,
      `stopCode: ${task.stopCode ?? 'unknown'}`,
      `stoppedReason: ${task.stoppedReason ?? 'unknown'}`,
      `container: ${containerStatus.name}`,
      `exitCode: ${containerStatus.exitCode ?? 'unknown'}`,
      `reason: ${containerStatus.reason ?? 'unknown'}`,
    ].join('\n'),
  )
}

console.log('Migration task completed successfully.')
