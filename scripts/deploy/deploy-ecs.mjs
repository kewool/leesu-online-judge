import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const DEFAULT_REGION = process.env.AWS_REGION ?? 'ap-northeast-2'
const DEFAULT_APP_CLUSTER = process.env.ECS_CLUSTER ?? process.env.ECS_APP_CLUSTER ?? 'loj-prod-app-cluster'
const DEFAULT_JUDGE_CLUSTER = process.env.ECS_JUDGE_CLUSTER ?? 'loj-prod-judge-cluster'
const DEFAULT_SUBNET_NAMES = ['loj-prod-app-a', 'loj-prod-app-b']
const DEFAULT_MIGRATE_SECURITY_GROUP = 'loj-prod-sg-orchestrator'
const DOMJUDGE_SECRET_NAME = process.env.DOMJUDGE_SECRET_NAME ?? 'loj-prod-domjudge-env'
const DOMJUDGE_SERVER_BASE_URL =
  process.env.DOMJUDGE_SERVER_BASE_URL ?? 'http://domjudge-server/'
const DEFAULT_DOMJUDGE_JUDGEHOST_DAEMON_COUNT = 4
const DEFAULT_DOMJUDGE_JUDGEHOST_MEMORY = '7168'
const DEFAULT_WAIT_TIMEOUT_MS = 30 * 60 * 1000
const DEPLOY_ORDER = [
  'orchestrator',
  'api',
  'web',
  'judge0-server',
  'judge0-worker',
  'domjudge-server',
  'domjudge-judgehost',
]

const SERVICE_CONFIG = {
  orchestrator: {
    dockerfile: 'services/orchestrator/Dockerfile',
    repository: 'loj/orchestrator',
    taskDefinition: 'loj-prod-orchestrator-task',
    container: 'orchestrator',
    service: 'orchestrator',
    clusterKey: 'app',
  },
  api: {
    dockerfile: 'services/api/Dockerfile',
    repository: 'loj/api',
    taskDefinition: 'loj-prod-api-task',
    container: 'api',
    service: 'api',
    clusterKey: 'app',
  },
  web: {
    dockerfile: 'apps/web/Dockerfile',
    repository: 'loj/web',
    taskDefinition: 'loj-prod-web-task',
    container: 'web',
    service: 'web',
    clusterKey: 'app',
  },
  'judge0-server': {
    dockerfile: 'infra/judge0/Dockerfile',
    repository: 'loj/judge0-server',
    taskDefinition: 'loj-prod-judge0-server-task',
    container: 'judge0-server',
    service: 'judge0-server',
    clusterKey: 'judge',
  },
  'judge0-worker': {
    dockerfile: 'infra/judge0/Dockerfile',
    repository: 'loj/judge0-worker',
    taskDefinition: 'loj-prod-judge0-worker-task',
    container: 'judge0-worker',
    service: 'judge0-worker',
    clusterKey: 'judge',
  },
  'domjudge-server': {
    repository: 'loj/domjudge-server',
    taskDefinition: 'loj-prod-domjudge-server-task',
    container: 'domjudge-server',
    service: 'domjudge-server',
    clusterKey: 'judge',
    domjudgeImage: 'domserver',
    logGroup: '/ecs/loj-prod-domjudge-server',
  },
  'domjudge-judgehost': {
    repository: 'loj/domjudge-judgehost',
    taskDefinition: 'loj-prod-domjudge-judgehost-task',
    container: 'domjudge-judgehost',
    service: 'domjudge-judgehost',
    clusterKey: 'judge',
    domjudgeImage: 'judgehost',
    logGroup: '/ecs/loj-prod-domjudge-judgehost',
  },
}

function normalizeEnvKey(value) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '_')
}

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

function parsePositiveInteger(value, label) {
  const parsed = Number.parseInt(String(value), 10)
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${label} must be a positive integer.`)
  }
  return parsed
}

function parseServices(value) {
  const normalized = (value ?? '').trim()
  if (!normalized) {
    throw new Error(
      'Missing --services. Pass a comma-separated list like --services orchestrator,api or --services domjudge-server,domjudge-judgehost.',
    )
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
    env: {
      ...process.env,
      AWS_PAGER: '',
    },
  })
}

function awsJson(region, args) {
  const stdout = execFileSync(resolveAwsCli(), ['--region', region, ...args], {
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'inherit'],
    env: {
      ...process.env,
      AWS_PAGER: '',
    },
  })

  return JSON.parse(stdout)
}

function awsText(region, args) {
  return execFileSync(resolveAwsCli(), ['--region', region, ...args], {
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'inherit'],
    env: {
      ...process.env,
      AWS_PAGER: '',
    },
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

function ensureEcrRepository(region, repository) {
  const existing = tryAwsJson(region, ['ecr', 'describe-repositories', '--repository-names', repository])
  if (existing?.repositories?.length) {
    return
  }

  awsJson(region, ['ecr', 'create-repository', '--repository-name', repository])
}

function buildAndPushImage(region, accountId, service, tag) {
  const config = SERVICE_CONFIG[service]
  const image = `${accountId}.dkr.ecr.${region}.amazonaws.com/${config.repository}:${tag}`

  ensureEcrRepository(region, config.repository)

  if (config.domjudgeImage) {
    const buildNamespace = `${accountId}.dkr.ecr.${region}.amazonaws.com/loj/domjudge-build`
    const buildArgs = [
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      'infra/domjudge/build.ps1',
      '-Version',
      tag,
      '-Namespace',
      buildNamespace,
      config.domjudgeImage === 'domserver' ? '-DomserverOnly' : '-JudgehostOnly',
    ]

    console.log(`Building ${service} -> ${image}`)
    run('powershell', buildArgs)
    run('docker', ['tag', `${buildNamespace}/${config.domjudgeImage}:${tag}`, image])
    console.log(`Pushing ${service} -> ${image}`)
    run('docker', ['push', image])

    return image
  }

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

function secretEntries(secretArn, names) {
  return names.map((name) => ({
    name,
    valueFrom: `${secretArn}:${name}::`,
  }))
}

function resolveSecretArn(region, secretName) {
  return awsText(region, [
    'secretsmanager',
    'describe-secret',
    '--secret-id',
    secretName,
    '--query',
    'ARN',
    '--output',
    'text',
  ])
}

function domjudgeLogConfiguration(region, logGroup) {
  return {
    logDriver: 'awslogs',
    options: {
      'awslogs-group': logGroup,
      'awslogs-region': region,
      'awslogs-stream-prefix': 'ecs',
    },
    secretOptions: [],
  }
}

function domjudgeServerDefinition(region, container, image) {
  const secretArn = resolveSecretArn(region, DOMJUDGE_SECRET_NAME)
  return {
    ...container,
    image,
    command: undefined,
    entryPoint: undefined,
    portMappings: [
      {
        containerPort: 80,
        hostPort: 80,
        protocol: 'tcp',
        name: 'domjudge-server',
        appProtocol: 'http',
      },
    ],
    environment: [
      { name: 'CONTAINER_TIMEZONE', value: 'Asia/Seoul' },
      { name: 'DJ_DB_INSTALL_BARE', value: '0' },
    ],
    secrets: secretEntries(secretArn, [
      'MYSQL_HOST',
      'MYSQL_PORT',
      'MYSQL_DATABASE',
      'MYSQL_USER',
      'MYSQL_PASSWORD',
      'MYSQL_ROOT_USER',
      'MYSQL_ROOT_PASSWORD',
      'INITIAL_ADMIN_PASSWORD',
      'JUDGEDAEMON_USERNAME',
      'JUDGEDAEMON_PASSWORD',
    ]),
    mountPoints: [],
    volumesFrom: [],
    privileged: false,
    healthCheck: {
      command: ['CMD-SHELL', 'curl -fsS http://localhost/api/v4/contests >/dev/null || exit 1'],
      interval: 30,
      timeout: 5,
      retries: 5,
      startPeriod: 120,
    },
    logConfiguration: domjudgeLogConfiguration(region, SERVICE_CONFIG['domjudge-server'].logGroup),
  }
}

function domjudgeJudgehostDaemonCount() {
  return parsePositiveInteger(
    readArg(
      '--domjudge-judgehost-daemons',
      process.env.DOMJUDGE_JUDGEHOST_DAEMONS ?? String(DEFAULT_DOMJUDGE_JUDGEHOST_DAEMON_COUNT),
    ),
    '--domjudge-judgehost-daemons',
  )
}

function domjudgeJudgehostTaskCpu(daemonCount) {
  return String(
    parsePositiveInteger(
      readArg(
        '--domjudge-judgehost-cpu',
        process.env.DOMJUDGE_JUDGEHOST_TASK_CPU ?? String(daemonCount * 1024),
      ),
      '--domjudge-judgehost-cpu',
    ),
  )
}

function domjudgeJudgehostTaskMemory() {
  return String(
    parsePositiveInteger(
      readArg(
        '--domjudge-judgehost-memory',
        process.env.DOMJUDGE_JUDGEHOST_TASK_MEMORY ?? DEFAULT_DOMJUDGE_JUDGEHOST_MEMORY,
      ),
      '--domjudge-judgehost-memory',
    ),
  )
}

function domjudgeJudgehostDefinition(region, container, image, daemonId) {
  const secretArn = resolveSecretArn(region, DOMJUDGE_SECRET_NAME)

  return {
    ...container,
    name: `domjudge-judgehost-${daemonId}`,
    image,
    command: [
      '/bin/bash',
      '-lc',
      `hostname judgedaemon-${daemonId} && echo "127.0.1.1 judgedaemon-${daemonId}" >> /etc/hosts && exec /scripts/start.sh`,
    ],
    entryPoint: undefined,
    portMappings: [],
    environment: [
      { name: 'CONTAINER_TIMEZONE', value: 'Asia/Seoul' },
      { name: 'DOMSERVER_BASEURL', value: DOMJUDGE_SERVER_BASE_URL },
      { name: 'DAEMON_ID', value: String(daemonId) },
      { name: 'DOMJUDGE_CREATE_WRITABLE_TEMP_DIR', value: '1' },
    ],
    secrets: secretEntries(secretArn, ['JUDGEDAEMON_USERNAME', 'JUDGEDAEMON_PASSWORD']),
    mountPoints: [
      {
        sourceVolume: 'domjudge-cgroup',
        containerPath: '/sys/fs/cgroup',
        readOnly: false,
      },
    ],
    volumesFrom: [],
    privileged: true,
    healthCheck: undefined,
    logConfiguration: domjudgeLogConfiguration(region, SERVICE_CONFIG['domjudge-judgehost'].logGroup),
  }
}

function domjudgeJudgehostDefinitions(region, container, image, daemonCount) {
  return Array.from({ length: daemonCount }, (_, daemonId) =>
    domjudgeJudgehostDefinition(region, container, image, daemonId),
  )
}

function applyServiceTaskOverrides(region, service, input, image) {
  if (service === 'domjudge-server') {
    input.containerDefinitions = input.containerDefinitions.map((container) =>
      container.name === SERVICE_CONFIG[service].container
        ? domjudgeServerDefinition(region, container, image)
        : container,
    )
    input.volumes = []
    return input
  }

  if (service === 'domjudge-judgehost') {
    const templateContainer =
      input.containerDefinitions.find((container) => container.name === SERVICE_CONFIG[service].container) ??
      input.containerDefinitions.find((container) =>
        container.name.startsWith(`${SERVICE_CONFIG[service].container}-`),
      )

    if (!templateContainer) {
      throw new Error(`Unable to find a template container for ${service}.`)
    }

    const daemonCount = domjudgeJudgehostDaemonCount()
    input.cpu = domjudgeJudgehostTaskCpu(daemonCount)
    input.memory = domjudgeJudgehostTaskMemory()
    input.containerDefinitions = domjudgeJudgehostDefinitions(
      region,
      templateContainer,
      image,
      daemonCount,
    )
    input.volumes = [
      {
        name: 'domjudge-cgroup',
        host: {
          sourcePath: '/sys/fs/cgroup',
        },
      },
    ]
    return input
  }

  input.containerDefinitions = input.containerDefinitions.map((container) =>
    container.name === SERVICE_CONFIG[service].container
      ? {
          ...container,
          image,
        }
      : container,
  )
  return input
}

function registerTaskDefinitionRevision(region, service, image) {
  const config = SERVICE_CONFIG[service]
  const described = awsJson(region, ['ecs', 'describe-task-definition', '--task-definition', config.taskDefinition])
  const input = sanitizeTaskDefinition(described.taskDefinition)

  applyServiceTaskOverrides(region, service, input, image)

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

function tryAwsJson(region, args) {
  try {
    return awsJson(region, args)
  } catch (error) {
    return null
  }
}

function parseServiceNameFromArn(serviceArn) {
  return serviceArn.split('/').at(-1) ?? serviceArn
}

function discoverServiceName(region, cluster, service) {
  const config = SERVICE_CONFIG[service]
  const listed = tryAwsJson(region, ['ecs', 'list-services', '--cluster', cluster])
  if (!listed?.serviceArns?.length) {
    return null
  }

  const serviceNames = listed.serviceArns.map(parseServiceNameFromArn)
  const exact = serviceNames.find((name) => name === config.service)
  if (exact) {
    return exact
  }

  const familyPrefix = `${config.taskDefinition}-service-`
  const familyMatch = serviceNames.find((name) => name.startsWith(familyPrefix))
  if (familyMatch) {
    return familyMatch
  }

  const containerPrefix = `${config.container}-service-`
  const containerMatch = serviceNames.find((name) => name.startsWith(containerPrefix))
  if (containerMatch) {
    return containerMatch
  }

  return null
}

function resolveServiceName(region, cluster, service) {
  const cliOverride = readArg(`--${service}-service`)
  if (cliOverride) {
    return cliOverride
  }

  const envOverride = process.env[`ECS_SERVICE_${normalizeEnvKey(service)}`]
  if (envOverride) {
    return envOverride
  }

  const discovered = discoverServiceName(region, cluster, service)
  if (discovered) {
    return discovered
  }

  return SERVICE_CONFIG[service].service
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
    ...(hasFlag('--allow-contract') ? ['--allow-contract'] : []),
  ])
}

function updateService(region, cluster, serviceName, taskDefinitionArn) {
  console.log(`Updating service ${serviceName} -> ${taskDefinitionArn}`)
  run(resolveAwsCli(), [
    '--region',
    region,
    'ecs',
    'update-service',
    '--cluster',
    cluster,
    '--service',
    serviceName,
    '--task-definition',
    taskDefinitionArn,
    '--query',
    'service.serviceName',
    '--output',
    'text',
  ])
}

function sleep(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds)
}

function deployWaitTimeoutMs() {
  return parsePositiveInteger(
    readArg('--wait-timeout-ms', process.env.ECS_DEPLOY_WAIT_TIMEOUT_MS ?? String(DEFAULT_WAIT_TIMEOUT_MS)),
    '--wait-timeout-ms',
  )
}

function waitForServices(region, cluster, serviceNames) {
  console.log(`Waiting for primary deployments to become ready...`)
  const startedAt = Date.now()
  const timeoutMs = deployWaitTimeoutMs()
  const pending = new Set(serviceNames)
  const printedReady = new Set()

  while (pending.size > 0 && Date.now() - startedAt < timeoutMs) {
    const described = awsJson(region, [
      'ecs',
      'describe-services',
      '--cluster',
      cluster,
      '--services',
      ...serviceNames,
    ])

    for (const serviceName of serviceNames) {
      if (!pending.has(serviceName)) {
        continue
      }

      const service = described.services?.find((item) => item.serviceName === serviceName)
      if (!service) {
        throw new Error(`Service ${serviceName} was not found while waiting for deployment.`)
      }

      const primary = service.deployments?.find((deployment) => deployment.status === 'PRIMARY')
      if (!primary) {
        throw new Error(`Service ${serviceName} has no PRIMARY deployment.`)
      }

      const runningCount = Number(service.runningCount ?? 0)
      const desiredCount = Number(service.desiredCount ?? 0)
      const pendingCount = Number(service.pendingCount ?? 0)
      const primaryRunningCount = Number(primary.runningCount ?? 0)
      const primaryDesiredCount = Number(primary.desiredCount ?? 0)
      const rolloutState = primary.rolloutState ?? 'UNKNOWN'

      console.log(
        `  ${serviceName}: rollout=${rolloutState} primaryRunning=${primaryRunningCount}/${primaryDesiredCount} serviceRunning=${runningCount}/${desiredCount} pending=${pendingCount}`,
      )

      if (rolloutState === 'FAILED') {
        throw new Error(
          `Service ${serviceName} deployment failed: ${primary.rolloutStateReason ?? 'unknown reason'}`,
        )
      }

      if (
        rolloutState === 'COMPLETED' &&
        primaryDesiredCount > 0 &&
        primaryRunningCount >= primaryDesiredCount &&
        runningCount === desiredCount &&
        pendingCount === 0
      ) {
        pending.delete(serviceName)

        if (!printedReady.has(serviceName)) {
          console.log(`  ${serviceName}: primary deployment ready`)
          printedReady.add(serviceName)
        }
      }
    }

    if (pending.size === 0) {
      return
    }

    sleep(5000)
  }

  throw new Error(
    `Timed out waiting for services: ${Array.from(pending).join(', ')}`,
  )
}

function collectServiceNames(region, cluster, services) {
  return Object.fromEntries(
    services.map((service) => {
      const resolved = resolveServiceName(region, cluster, service)
      return [service, resolved]
    }),
  )
}

function printResolvedServices(serviceNames, clusterNames) {
  console.log('Resolved ECS service names:')
  for (const [service, name] of Object.entries(serviceNames)) {
    console.log(`  ${service}: ${name} (${clusterNames[service]})`)
  }
}

function groupServicesByCluster(services, clusterNames, serviceNames) {
  const grouped = new Map()

  for (const service of services) {
    const clusterName = clusterNames[service]
    if (!grouped.has(clusterName)) {
      grouped.set(clusterName, [])
    }

    grouped.get(clusterName).push(serviceNames[service])
  }

  return grouped
}

if (hasFlag('--help')) {
  console.log(`Build, push, migrate, and roll out the current ECS app plane.

Usage:
  npm run deploy:ecs -- -- --services orchestrator,api --tag 20260417-2
  npm run deploy:ecs -- -- --services judge0-server,judge0-worker --tag 20260417-2

Options:
  --tag                 Docker/ECR image tag (default: UTC timestamp)
  --region              AWS region (default: ap-northeast-2)
  --cluster             App ECS cluster name (default: loj-prod-app-cluster)
  --judge-cluster       Judge ECS cluster name (default: loj-prod-judge-cluster)
  --services            Required comma-separated subset: orchestrator,api,web,judge0-server,judge0-worker
                        DOMjudge cutover services: domjudge-server,domjudge-judgehost
  --subnets             Optional comma-separated migrate subnet ids
  --security-groups     Optional comma-separated migrate security group ids
  --orchestrator-service Override ECS service name for orchestrator
  --api-service         Override ECS service name for api
  --web-service         Override ECS service name for web
  --judge0-server-service Override ECS service name for judge0-server
  --judge0-worker-service Override ECS service name for judge0-worker
  --domjudge-server-service Override ECS service name for domjudge-server
  --domjudge-judgehost-service Override ECS service name for domjudge-judgehost
  --domjudge-judgehost-daemons Number of judgedaemons in one judgehost task (default: 4)
  --domjudge-judgehost-cpu Task CPU units for domjudge-judgehost (default: daemons * 1024)
  --domjudge-judgehost-memory Task memory MiB for domjudge-judgehost (default: 7168)
  --skip-build          Skip docker build/push
  --skip-migrate        Skip ECS migration task
  --allow-contract      Allow unapplied contract migrations after safety check
  --no-wait             Do not wait for services to become stable
  --wait-timeout-ms     ECS service wait timeout in milliseconds (default: 1800000)
`)
  process.exit(0)
}

const region = readArg('--region', DEFAULT_REGION)
const appCluster = readArg('--app-cluster', readArg('--cluster', DEFAULT_APP_CLUSTER))
const judgeCluster = readArg('--judge-cluster', DEFAULT_JUDGE_CLUSTER)
const tag = readArg('--tag', process.env.IMAGE_TAG ?? defaultTag())
const services = parseServices(readArg('--services', process.env.ECS_DEPLOY_SERVICES))
const shouldBuild = !hasFlag('--skip-build')
const shouldMigrate = !hasFlag('--skip-migrate')
const shouldWait = !hasFlag('--no-wait')
const explicitSubnets = parseList(readArg('--subnets', process.env.ECS_MIGRATE_SUBNETS))
const explicitSecurityGroups = parseList(
  readArg('--security-groups', process.env.ECS_MIGRATE_SECURITY_GROUPS),
)

const clusterNames = Object.fromEntries(
  services.map((service) => [
    service,
    SERVICE_CONFIG[service].clusterKey === 'judge' ? judgeCluster : appCluster,
  ]),
)
const serviceNames = Object.fromEntries(
  services.map((service) => [
    service,
    resolveServiceName(region, clusterNames[service], service),
  ]),
)
printResolvedServices(serviceNames, clusterNames)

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
    appCluster,
    taskDefinitions.orchestrator ?? SERVICE_CONFIG.orchestrator.taskDefinition,
    subnets,
    securityGroups,
  )
}

for (const service of services) {
  updateService(region, clusterNames[service], serviceNames[service], taskDefinitions[service])
}

if (shouldWait) {
  const groupedServices = groupServicesByCluster(services, clusterNames, serviceNames)
  for (const [clusterName, names] of groupedServices.entries()) {
    waitForServices(region, clusterName, names)
  }
}

console.log(`Deployment completed with tag ${tag}.`)
