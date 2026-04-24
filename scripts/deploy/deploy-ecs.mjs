import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const DEFAULT_REGION = process.env.AWS_REGION ?? 'ap-northeast-2'
const DEFAULT_APP_CLUSTER = process.env.ECS_CLUSTER ?? process.env.ECS_APP_CLUSTER ?? 'loj-prod-app-cluster'
const DEFAULT_JUDGE_CLUSTER = process.env.ECS_JUDGE_CLUSTER ?? 'loj-prod-judge-cluster'
const DEFAULT_SERVICE_CONNECT_NAMESPACE =
  process.env.ECS_SERVICE_CONNECT_NAMESPACE ?? 'loj-internal'
const DEFAULT_SUBNET_NAMES = ['loj-prod-app-a', 'loj-prod-app-b']
const DEFAULT_MIGRATE_SECURITY_GROUP = 'loj-prod-sg-orchestrator'
const DOMJUDGE_SECRET_NAME = process.env.DOMJUDGE_SECRET_NAME ?? 'loj-prod-domjudge-env'
const ORCHESTRATOR_SECRET_NAME =
  process.env.ORCHESTRATOR_SECRET_NAME ?? 'loj-prod-orchestrator-env'
const DOMJUDGE_SERVER_BASE_URL =
  process.env.DOMJUDGE_SERVER_BASE_URL ?? 'http://domjudge-server/'
const DEFAULT_DOMJUDGE_JUDGEHOST_DAEMON_COUNT = 4
const DEFAULT_DOMJUDGE_JUDGEHOST_MEMORY = '7168'
const DEFAULT_FASTRUNNER_CPU = '4096'
const DEFAULT_FASTRUNNER_MEMORY = '7168'
const DEFAULT_FASTRUNNER_MAX_PARALLEL_JOBS = '4'
const DEFAULT_FASTRUNNER_MAX_QUEUE_SIZE = '64'
const DEFAULT_FASTRUNNER_CACHE_MAX_MB = '8192'
const DEFAULT_FASTRUNNER_CPU_AFFINITY = '0,1,2,3'
const DEFAULT_FASTRUNNER_HOST_CHECK_INTERVAL_MS = 30 * 1000
const DEFAULT_WAIT_TIMEOUT_MS = 30 * 60 * 1000
const FASTRUNNER_HOST_CHECK_GO_IMAGE =
  process.env.FASTRUNNER_HOST_CHECK_GO_IMAGE ?? 'public.ecr.aws/docker/library/golang:1.25-bookworm'
const FASTRUNNER_HOST_WORK_DIR = '/run/loj/fastrunner-work'
const FASTRUNNER_HOST_CGROUP_ROOT = '/sys/fs/cgroup/loj-fastrunner'
const SSM_TERMINAL_STATUSES = new Set([
  'Success',
  'Cancelled',
  'TimedOut',
  'Failed',
  'Delivery Timed Out',
  'Execution Timed Out',
  'Undeliverable',
  'Terminated',
  'Invalid Platform',
  'AccessDenied',
])
const DEPLOY_ORDER = [
  'orchestrator',
  'api',
  'web',
  'judge0-server',
  'judge0-worker',
  'domjudge-server',
  'domjudge-judgehost',
  'fastrunner',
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
  fastrunner: {
    dockerfile: 'infra/loj-fastrunner/Dockerfile',
    context: 'infra/loj-fastrunner',
    repository: 'loj/fastrunner',
    taskDefinition: 'loj-prod-fastrunner-task',
    container: 'fastrunner',
    service: 'fastrunner',
    clusterKey: 'judge',
    logGroup: '/ecs/loj-prod-fastrunner',
    serviceConnect: {
      namespace: DEFAULT_SERVICE_CONNECT_NAMESPACE,
      portName: 'fastrunner',
      discoveryName: 'fastrunner',
      dnsName: 'fastrunner',
      port: 4020,
    },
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
      'Missing --services. Pass a comma-separated list like --services orchestrator,api or --services fastrunner.',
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

function awsIgnoreFailure(region, args) {
  try {
    execFileSync(resolveAwsCli(), ['--region', region, ...args], {
      stdio: ['ignore', 'ignore', 'ignore'],
      env: {
        ...process.env,
        AWS_PAGER: '',
      },
    })
    return true
  } catch {
    return false
  }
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

function ecrImageTagExists(region, repository, tag) {
  try {
    const stdout = execFileSync(resolveAwsCli(), [
      '--region',
      region,
      'ecr',
      'describe-images',
      '--repository-name',
      repository,
      '--image-ids',
      `imageTag=${tag}`,
    ], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      env: {
        ...process.env,
        AWS_PAGER: '',
      },
    })
    const result = JSON.parse(stdout)
    return !!result?.imageDetails?.length
  } catch {
    return false
  }
}

function assertEcrImageTagExists(region, service, tag) {
  const repository = SERVICE_CONFIG[service].repository
  if (!ecrImageTagExists(region, repository, tag)) {
    throw new Error(
      `ECR image tag does not exist for ${service}: ${repository}:${tag}. ` +
        'Build and push it first, or use an existing tag.',
    )
  }
}

function assertEcrImageTagDoesNotExist(region, service, tag) {
  const repository = SERVICE_CONFIG[service].repository
  if (ecrImageTagExists(region, repository, tag)) {
    throw new Error(
      `ECR image tag already exists for ${service}: ${repository}:${tag}. ` +
        'Use a new tag, pass --skip-build to deploy the existing image, or pass --allow-image-tag-overwrite intentionally.',
    )
  }
}

function buildAndPushImage(region, accountId, service, tag, options = {}) {
  const config = SERVICE_CONFIG[service]
  const image = `${accountId}.dkr.ecr.${region}.amazonaws.com/${config.repository}:${tag}`

  ensureEcrRepository(region, config.repository)
  if (!options.allowImageTagOverwrite) {
    assertEcrImageTagDoesNotExist(region, service, tag)
  }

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
  run('docker', ['build', '-f', config.dockerfile, '-t', image, config.context ?? '.'])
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

function secretEntry(secretArn, name, jsonKey = name) {
  return {
    name,
    valueFrom: `${secretArn}:${jsonKey}::`,
  }
}

function secretEntries(secretArn, names) {
  return names.map((name) => secretEntry(secretArn, name))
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

function ensureCloudWatchLogGroup(region, logGroup) {
  awsIgnoreFailure(region, ['logs', 'create-log-group', '--log-group-name', logGroup])
  awsIgnoreFailure(region, [
    'logs',
    'put-retention-policy',
    '--log-group-name',
    logGroup,
    '--retention-in-days',
    '14',
  ])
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

function readConfigValue(flag, envName, fallback) {
  return readArg(flag, process.env[envName] ?? fallback)
}

function fastrunnerTaskCpu() {
  return String(
    parsePositiveInteger(
      readConfigValue('--fastrunner-cpu', 'FASTRUNNER_TASK_CPU', DEFAULT_FASTRUNNER_CPU),
      '--fastrunner-cpu',
    ),
  )
}

function fastrunnerTaskMemory() {
  return String(
    parsePositiveInteger(
      readConfigValue('--fastrunner-memory', 'FASTRUNNER_TASK_MEMORY', DEFAULT_FASTRUNNER_MEMORY),
      '--fastrunner-memory',
    ),
  )
}

function fastrunnerEnvValue(flag, envName, fallback) {
  const value = readConfigValue(flag, envName, fallback)
  return String(value)
}

function fastrunnerLogConfiguration(region) {
  return domjudgeLogConfiguration(region, SERVICE_CONFIG.fastrunner.logGroup)
}

function fastrunnerDefinition(region, image) {
  const orchestratorSecretArn = resolveSecretArn(region, ORCHESTRATOR_SECRET_NAME)
  return {
    name: SERVICE_CONFIG.fastrunner.container,
    image,
    cpu: 0,
    dependsOn: [
      {
        containerName: 'fastrunner-sandboxd',
        condition: 'HEALTHY',
      },
    ],
    portMappings: [
      {
        containerPort: 4020,
        hostPort: 4020,
        protocol: 'tcp',
        name: SERVICE_CONFIG.fastrunner.serviceConnect.portName,
        appProtocol: 'http',
      },
    ],
    essential: true,
    environment: [
      { name: 'FAST_RUNNER_LISTEN_ADDR', value: ':4020' },
      { name: 'FAST_RUNNER_EXECUTION_ENABLED', value: 'true' },
      {
        name: 'FAST_RUNNER_MAX_PARALLEL_JOBS',
        value: fastrunnerEnvValue(
          '--fastrunner-max-parallel-jobs',
          'FAST_RUNNER_MAX_PARALLEL_JOBS',
          DEFAULT_FASTRUNNER_MAX_PARALLEL_JOBS,
        ),
      },
      {
        name: 'FAST_RUNNER_MAX_QUEUE_SIZE',
        value: fastrunnerEnvValue(
          '--fastrunner-max-queue-size',
          'FAST_RUNNER_MAX_QUEUE_SIZE',
          DEFAULT_FASTRUNNER_MAX_QUEUE_SIZE,
        ),
      },
      { name: 'FAST_RUNNER_JOB_RETENTION_SECONDS', value: '3600' },
      { name: 'FAST_RUNNER_JOB_LEASE_SECONDS', value: '60' },
      { name: 'FAST_RUNNER_JOB_MAX_ATTEMPTS', value: '3' },
      { name: 'FAST_RUNNER_REDIS_KEY_PREFIX', value: 'loj:fastrunner:prod' },
      { name: 'FAST_RUNNER_CACHE_DIR', value: '/var/lib/loj/testcase-cache' },
      {
        name: 'FAST_RUNNER_CACHE_MAX_MB',
        value: fastrunnerEnvValue(
          '--fastrunner-cache-max-mb',
          'FAST_RUNNER_CACHE_MAX_MB',
          DEFAULT_FASTRUNNER_CACHE_MAX_MB,
        ),
      },
      { name: 'FAST_RUNNER_CACHE_MAX_AGE_SECONDS', value: '604800' },
      { name: 'FAST_RUNNER_CACHE_EVICT_MIN_AGE_SECONDS', value: '3600' },
      { name: 'FAST_RUNNER_CACHE_CLEANUP_INTERVAL_SECONDS', value: '300' },
      { name: 'FAST_RUNNER_WORK_DIR', value: '/run/loj-fastrunner' },
      { name: 'FAST_RUNNER_CGROUP_ROOT', value: '/sys/fs/cgroup/loj-fastrunner' },
      { name: 'FAST_RUNNER_SANDBOXD_SOCKET', value: '/run/loj-fastrunner/sandboxd.sock' },
      { name: 'FAST_RUNNER_TASK_ISOLATION', value: 'ecs-task' },
      { name: 'FAST_RUNNER_RUN_UID', value: '50000' },
      { name: 'FAST_RUNNER_RUN_GID', value: '50000' },
      { name: 'FAST_RUNNER_MIN_FREE_DISK_MB', value: '4096' },
      { name: 'FAST_RUNNER_NETWORK_DISABLED', value: 'true' },
      { name: 'FAST_RUNNER_REQUIRE_CGROUP_V2', value: 'true' },
      { name: 'FAST_RUNNER_REQUIRE_TMPFS_WORKDIR', value: 'true' },
      {
        name: 'FAST_RUNNER_CPU_AFFINITY',
        value: fastrunnerEnvValue(
          '--fastrunner-cpu-affinity',
          'FAST_RUNNER_CPU_AFFINITY',
          DEFAULT_FASTRUNNER_CPU_AFFINITY,
        ),
      },
    ],
    secrets: [
      secretEntry(orchestratorSecretArn, 'FAST_RUNNER_REDIS_URL', 'JUDGE_REDIS_URL'),
    ],
    mountPoints: [
      {
        sourceVolume: 'fastrunner-work',
        containerPath: '/run/loj-fastrunner',
        readOnly: false,
      },
      {
        sourceVolume: 'fastrunner-cache',
        containerPath: '/var/lib/loj/testcase-cache',
        readOnly: false,
      },
    ],
    volumesFrom: [],
    privileged: false,
    linuxParameters: {
      capabilities: {
        drop: ['ALL'],
        add: ['CHOWN', 'DAC_OVERRIDE', 'FOWNER'],
      },
    },
    healthCheck: {
      command: ['CMD-SHELL', 'curl -fsS http://localhost:4020/readyz >/dev/null || exit 1'],
      interval: 15,
      timeout: 5,
      retries: 10,
      startPeriod: 120,
    },
    logConfiguration: fastrunnerLogConfiguration(region),
    systemControls: [],
  }
}

function fastrunnerSandboxdDefinition(region, image) {
  return {
    name: 'fastrunner-sandboxd',
    image,
    cpu: 0,
    essential: true,
    entryPoint: ['/usr/local/bin/loj-sandboxd'],
    environment: [
      {
        name: 'FAST_RUNNER_MAX_PARALLEL_JOBS',
        value: fastrunnerEnvValue(
          '--fastrunner-max-parallel-jobs',
          'FAST_RUNNER_MAX_PARALLEL_JOBS',
          DEFAULT_FASTRUNNER_MAX_PARALLEL_JOBS,
        ),
      },
      { name: 'FAST_RUNNER_WORK_DIR', value: '/run/loj-fastrunner' },
      { name: 'FAST_RUNNER_CGROUP_ROOT', value: '/sys/fs/cgroup/loj-fastrunner' },
      { name: 'FAST_RUNNER_SANDBOXD_SOCKET', value: '/run/loj-fastrunner/sandboxd.sock' },
      { name: 'FAST_RUNNER_TASK_ISOLATION', value: 'ecs-task' },
      { name: 'FAST_RUNNER_RUN_UID', value: '50000' },
      { name: 'FAST_RUNNER_RUN_GID', value: '50000' },
      { name: 'FAST_RUNNER_MIN_FREE_DISK_MB', value: '4096' },
      { name: 'FAST_RUNNER_NETWORK_DISABLED', value: 'true' },
      { name: 'FAST_RUNNER_REQUIRE_CGROUP_V2', value: 'true' },
      { name: 'FAST_RUNNER_REQUIRE_TMPFS_WORKDIR', value: 'true' },
      {
        name: 'FAST_RUNNER_CPU_AFFINITY',
        value: fastrunnerEnvValue(
          '--fastrunner-cpu-affinity',
          'FAST_RUNNER_CPU_AFFINITY',
          DEFAULT_FASTRUNNER_CPU_AFFINITY,
        ),
      },
    ],
    mountPoints: [
      {
        sourceVolume: 'fastrunner-cgroup',
        containerPath: '/sys/fs/cgroup',
        readOnly: false,
      },
      {
        sourceVolume: 'fastrunner-work',
        containerPath: '/run/loj-fastrunner',
        readOnly: false,
      },
    ],
    volumesFrom: [],
    privileged: true,
    healthCheck: {
      command: ['CMD-SHELL', '/usr/local/bin/loj-sandboxd health'],
      interval: 5,
      timeout: 3,
      retries: 10,
      startPeriod: 10,
    },
    logConfiguration: fastrunnerLogConfiguration(region),
    systemControls: [],
  }
}

function accountIdFromImage(image) {
  const match = /^(\d+)\.dkr\.ecr\./.exec(image)
  if (!match) {
    throw new Error(`Unable to resolve AWS account id from image: ${image}`)
  }
  return match[1]
}

function fastrunnerTaskDefinitionInput(region, image) {
  const accountId = accountIdFromImage(image)
  return {
    family: SERVICE_CONFIG.fastrunner.taskDefinition,
    executionRoleArn: `arn:aws:iam::${accountId}:role/loj-prod-ecs-task-execution-role`,
    networkMode: 'awsvpc',
    containerDefinitions: [fastrunnerSandboxdDefinition(region, image), fastrunnerDefinition(region, image)],
    volumes: [
      {
        name: 'fastrunner-cgroup',
        host: {
          sourcePath: '/sys/fs/cgroup',
        },
      },
      {
        name: 'fastrunner-work',
        host: {
          sourcePath: '/run/loj/fastrunner-work',
        },
      },
      {
        name: 'fastrunner-cache',
        host: {
          sourcePath: '/var/lib/loj/fastrunner/testcase-cache',
        },
      },
    ],
    placementConstraints: [],
    requiresCompatibilities: ['EC2'],
    cpu: fastrunnerTaskCpu(),
    memory: fastrunnerTaskMemory(),
    runtimePlatform: {
      cpuArchitecture: 'X86_64',
      operatingSystemFamily: 'LINUX',
    },
    enableFaultInjection: false,
  }
}

function applyServiceTaskOverrides(region, service, input, image) {
  if (service === 'api' || service === 'orchestrator') {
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

  if (service === 'fastrunner') {
    input.containerDefinitions = [fastrunnerSandboxdDefinition(region, image), fastrunnerDefinition(region, image)]
    input.volumes = fastrunnerTaskDefinitionInput(region, image).volumes
    input.requiresCompatibilities = ['EC2']
    input.cpu = fastrunnerTaskCpu()
    input.memory = fastrunnerTaskMemory()
    input.runtimePlatform = {
      cpuArchitecture: 'X86_64',
      operatingSystemFamily: 'LINUX',
    }
    return input
  }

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
  if (service === 'fastrunner') {
    ensureCloudWatchLogGroup(region, config.logGroup)
  }
  const described = tryAwsJson(region, [
    'ecs',
    'describe-task-definition',
    '--task-definition',
    config.taskDefinition,
  ])

  if (!described?.taskDefinition && service !== 'fastrunner') {
    throw new Error(`Task definition ${config.taskDefinition} does not exist.`)
  }

  const input = described?.taskDefinition
    ? sanitizeTaskDefinition(described.taskDefinition)
    : fastrunnerTaskDefinitionInput(region, image)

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

function runMigrations(region, cluster, taskDefinition, container, subnets, securityGroups) {
  run('node', [
    'scripts/deploy/run-ecs-migrate.mjs',
    '--region',
    region,
    '--cluster',
    cluster,
    '--task-definition',
    taskDefinition,
    '--container',
    container,
    '--subnets',
    subnets.join(','),
    '--security-groups',
    securityGroups.join(','),
    ...(hasFlag('--allow-contract') ? ['--allow-contract'] : []),
  ])
}

function fastrunnerHostCheckIntervalMs() {
  return parsePositiveInteger(
    readArg(
      '--fastrunner-host-check-interval-ms',
      process.env.FASTRUNNER_HOST_CHECK_INTERVAL_MS ?? String(DEFAULT_FASTRUNNER_HOST_CHECK_INTERVAL_MS),
    ),
    '--fastrunner-host-check-interval-ms',
  )
}

function shouldValidateFastrunnerHosts() {
  return !hasFlag('--skip-fastrunner-host-validation')
}

function createFastrunnerHostValidationState() {
  return {
    passedInstanceIds: new Set(),
    failedInstanceIds: new Set(),
    drainedContainerInstances: new Set(),
    terminatedInstanceIds: new Set(),
    lastCheckedAt: new Map(),
    nextCheckAt: 0,
    intervalMs: fastrunnerHostCheckIntervalMs(),
  }
}

function fastrunnerDeploymentConfiguration(validatedHealthyHostCount = 2) {
  if (validatedHealthyHostCount <= 1) {
    return {
      deploymentCircuitBreaker: {
        enable: true,
        rollback: true,
      },
      maximumPercent: 200,
      minimumHealthyPercent: 0,
    }
  }

  return {
    deploymentCircuitBreaker: {
      enable: true,
      rollback: true,
    },
    maximumPercent: 200,
    minimumHealthyPercent: 100,
  }
}

function listContainerInstanceArns(region, cluster, status) {
  const described = tryAwsJson(region, [
    'ecs',
    'list-container-instances',
    '--cluster',
    cluster,
    '--status',
    status,
  ])
  return described?.containerInstanceArns ?? []
}

function describeContainerInstances(region, cluster, containerInstanceArns) {
  if (containerInstanceArns.length === 0) {
    return []
  }

  const instances = []
  for (let index = 0; index < containerInstanceArns.length; index += 100) {
    const chunk = containerInstanceArns.slice(index, index + 100)
    const described = awsJson(region, [
      'ecs',
      'describe-container-instances',
      '--cluster',
      cluster,
      '--container-instances',
      ...chunk,
    ])
    instances.push(...(described.containerInstances ?? []))
  }

  return instances
}

function listJudgeContainerInstances(region, cluster) {
  const arns = [...new Set([
    ...listContainerInstanceArns(region, cluster, 'ACTIVE'),
    ...listContainerInstanceArns(region, cluster, 'DRAINING'),
  ])]

  return describeContainerInstances(region, cluster, arns).map((instance) => ({
    containerInstanceArn: instance.containerInstanceArn,
    ec2InstanceId: instance.ec2InstanceId,
    status: instance.status,
    agentConnected: Boolean(instance.agentConnected),
    runningTasksCount: Number(instance.runningTasksCount ?? 0),
    pendingTasksCount: Number(instance.pendingTasksCount ?? 0),
  }))
}

function fastrunnerHostCheckCommands() {
  return [
    'set -euo pipefail',
    `workdir_fs=$(stat -f -c %T ${FASTRUNNER_HOST_WORK_DIR} 2>/dev/null || echo missing)`,
    'if [ "$workdir_fs" != "tmpfs" ]; then',
    '  echo "fastrunner_workdir_fs=$workdir_fs"',
    '  exit 21',
    'fi',
    "cat >/tmp/fastrunner-host-check.go <<'EOF'",
    'package main',
    'import (',
    '  "fmt"',
    '  "os"',
    '  "os/exec"',
    '  "syscall"',
    ')',
    'func main() {',
    `  root := "${FASTRUNNER_HOST_CGROUP_ROOT}"`,
    '  if err := os.MkdirAll(root, 0o755); err != nil {',
    '    fmt.Fprintln(os.Stderr, "mkdir root:", err)',
    '    os.Exit(10)',
    '  }',
    '  dir, err := os.MkdirTemp(root, ".deploy-smoke-")',
    '  if err != nil {',
    '    fmt.Fprintln(os.Stderr, "mkdir temp:", err)',
    '    os.Exit(11)',
    '  }',
    '  defer os.RemoveAll(dir)',
    '  fd, err := os.Open(dir)',
    '  if err != nil {',
    '    fmt.Fprintln(os.Stderr, "open cgroup:", err)',
    '    os.Exit(12)',
    '  }',
    '  defer fd.Close()',
    '  cmd := exec.Command("/bin/true")',
    '  cmd.SysProcAttr = &syscall.SysProcAttr{',
    '    UseCgroupFD: true,',
    '    CgroupFD:    int(fd.Fd()),',
    '  }',
    '  if err := cmd.Run(); err != nil {',
    '    fmt.Fprintln(os.Stderr, err)',
    '    os.Exit(13)',
    '  }',
    '  fmt.Println("fastrunner_host_canary=ok")',
    '}',
    'EOF',
    `docker run --rm --privileged --env CGO_ENABLED=0 --env GO111MODULE=off --mount type=bind,src=/sys/fs/cgroup,dst=/sys/fs/cgroup --mount type=bind,src=/tmp/fastrunner-host-check.go,dst=/tmp/check.go,ro ${FASTRUNNER_HOST_CHECK_GO_IMAGE} go run /tmp/check.go`,
    'rm -f /tmp/fastrunner-host-check.go',
  ]
}

function sendSsmShellCommand(region, instanceIds, commands, comment, timeoutSeconds = 90) {
  const input = {
    DocumentName: 'AWS-RunShellScript',
    InstanceIds: instanceIds,
    Comment: comment,
    TimeoutSeconds: timeoutSeconds,
    Parameters: {
      commands,
    },
  }

  const response = awsJson(region, ['ssm', 'send-command', '--cli-input-json', JSON.stringify(input)])
  return response.Command?.CommandId
}

function waitForSsmCommand(region, commandId, instanceIds, timeoutMs = 2 * 60 * 1000) {
  const startedAt = Date.now()
  const remaining = new Set(instanceIds)
  const results = new Map()

  while (remaining.size > 0 && Date.now() - startedAt < timeoutMs) {
    const described = awsJson(region, [
      'ssm',
      'list-command-invocations',
      '--command-id',
      commandId,
      '--details',
    ])

    for (const invocation of described.CommandInvocations ?? []) {
      const instanceId = invocation.InstanceId
      if (!remaining.has(instanceId)) {
        continue
      }
      const status = invocation.StatusDetails ?? invocation.Status ?? 'Unknown'
      if (!SSM_TERMINAL_STATUSES.has(status)) {
        continue
      }

      const plugins = invocation.CommandPlugins ?? []
      remaining.delete(instanceId)
      results.set(instanceId, {
        instanceId,
        status,
        responseCode:
          plugins.length > 0
            ? Math.max(...plugins.map((item) => Number(item.ResponseCode ?? 0)))
            : Number(invocation.ResponseCode ?? -1),
        stdout:
          plugins.map((item) => item.StandardOutputContent ?? item.Output ?? '').join('\n') ?? '',
        stderr: plugins.map((item) => item.StandardErrorContent ?? '').join('\n') ?? '',
      })
    }

    if (remaining.size === 0) {
      break
    }

    sleep(3000)
  }

  for (const instanceId of remaining) {
    results.set(instanceId, {
      instanceId,
      status: 'TimedOut',
      responseCode: -1,
      stdout: '',
      stderr: 'Timed out waiting for SSM host validation command.',
    })
  }

  return instanceIds.map((instanceId) => results.get(instanceId))
}

function setContainerInstanceDraining(region, cluster, containerInstanceArn) {
  awsJson(region, [
    'ecs',
    'update-container-instances-state',
    '--cluster',
    cluster,
    '--container-instances',
    containerInstanceArn,
    '--status',
    'DRAINING',
  ])
}

function setContainerInstanceActive(region, cluster, containerInstanceArn) {
  awsJson(region, [
    'ecs',
    'update-container-instances-state',
    '--cluster',
    cluster,
    '--container-instances',
    containerInstanceArn,
    '--status',
    'ACTIVE',
  ])
}

function terminateInstance(region, instanceId) {
  awsJson(region, ['ec2', 'terminate-instances', '--instance-ids', instanceId])
}

function summarizeHostResult(result) {
  return [result.stderr, result.stdout].map((item) => item.trim()).filter(Boolean).join(' | ')
}

function validateFastrunnerJudgeHosts(region, cluster, state, options = {}) {
  const knownInstances = listJudgeContainerInstances(region, cluster).filter((instance) => instance.ec2InstanceId)
  const now = Date.now()
  const candidates = knownInstances.filter(
    (instance) => !state.lastCheckedAt.has(instance.ec2InstanceId),
  )

  if (candidates.length > 0) {
    const instanceIds = candidates.map((instance) => instance.ec2InstanceId)
    console.log(`  fastrunner: validating judge hosts ${instanceIds.join(', ')}`)
    const commandId = sendSsmShellCommand(
      region,
      instanceIds,
      fastrunnerHostCheckCommands(),
      'loj fastrunner host validation',
    )
    const results = waitForSsmCommand(region, commandId, instanceIds)
    for (const result of results) {
      const passed =
        result.status === 'Success' &&
        result.responseCode === 0 &&
        result.stdout.includes('fastrunner_host_canary=ok')
      state.lastCheckedAt.set(result.instanceId, now)
      if (passed) {
        state.passedInstanceIds.add(result.instanceId)
        state.failedInstanceIds.delete(result.instanceId)
        console.log(`  fastrunner: host ${result.instanceId} validation ok`)
      } else {
        state.failedInstanceIds.add(result.instanceId)
        state.passedInstanceIds.delete(result.instanceId)
        console.warn(`  fastrunner: host ${result.instanceId} validation failed: ${summarizeHostResult(result)}`)
      }
    }
  }

  const healthyInstances = knownInstances.filter((instance) => state.passedInstanceIds.has(instance.ec2InstanceId))
  const healthyActiveInstances = healthyInstances.filter((instance) => instance.status === 'ACTIVE')
  const healthyDrainingInstances = healthyInstances.filter((instance) => instance.status === 'DRAINING')
  const failedInstances = knownInstances.filter((instance) => state.failedInstanceIds.has(instance.ec2InstanceId))

  if (healthyInstances.length === 0) {
    if (!options.allowZeroHealthy) {
      throw new Error(
        'No validated judge hosts are available for fastrunner rollout. Refusing to quarantine every host.',
      )
    }
    console.warn('  fastrunner: no validated judge hosts yet; skipping bad-host quarantine')
    return { knownInstances, healthyInstances, healthyActiveInstances, failedInstances }
  }

  if (healthyActiveInstances.length === 0 && healthyDrainingInstances.length > 0) {
    for (const instance of healthyDrainingInstances) {
      console.warn(
        `  fastrunner: re-activating validated host ${instance.ec2InstanceId} (${instance.containerInstanceArn})`,
      )
      setContainerInstanceActive(region, cluster, instance.containerInstanceArn)
    }
    return validateFastrunnerJudgeHosts(region, cluster, state, options)
  }

  for (const instance of failedInstances) {
    if (instance.status === 'ACTIVE' && !state.drainedContainerInstances.has(instance.containerInstanceArn)) {
      console.warn(
        `  fastrunner: draining bad host ${instance.ec2InstanceId} (${instance.containerInstanceArn})`,
      )
      setContainerInstanceDraining(region, cluster, instance.containerInstanceArn)
      state.drainedContainerInstances.add(instance.containerInstanceArn)
    }

    if (instance.runningTasksCount === 0 && !state.terminatedInstanceIds.has(instance.ec2InstanceId)) {
      console.warn(`  fastrunner: terminating bad host ${instance.ec2InstanceId}`)
      terminateInstance(region, instance.ec2InstanceId)
      state.terminatedInstanceIds.add(instance.ec2InstanceId)
    }
  }

  return { knownInstances, healthyInstances, healthyActiveInstances, failedInstances }
}

function prepareFastrunnerRollout(region, cluster) {
  const hostState = createFastrunnerHostValidationState()
  let validatedHealthyHostCount = 2

  if (shouldValidateFastrunnerHosts()) {
    const assessment = validateFastrunnerJudgeHosts(region, cluster, hostState)
    validatedHealthyHostCount = assessment.healthyActiveInstances.length
    hostState.nextCheckAt = Date.now() + hostState.intervalMs
  }

  if (validatedHealthyHostCount <= 1) {
    console.warn(
      `  fastrunner: only ${validatedHealthyHostCount} validated judge host(s) available; using in-place rollout`,
    )
  }

  return {
    hostState,
    deploymentConfiguration: fastrunnerDeploymentConfiguration(validatedHealthyHostCount),
  }
}

function updateService(region, cluster, service, serviceName, taskDefinitionArn, options = {}) {
  console.log(`Updating service ${serviceName} -> ${taskDefinitionArn}`)
  const args = [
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
  ]

  if (service === 'fastrunner') {
    args.push(
      '--deployment-configuration',
      JSON.stringify(options.deploymentConfiguration ?? fastrunnerDeploymentConfiguration()),
    )
  }

  args.push(
    '--query',
    'service.serviceName',
    '--output',
    'text',
  )

  run(resolveAwsCli(), args)
}

function describeService(region, cluster, serviceName) {
  const described = tryAwsJson(region, [
    'ecs',
    'describe-services',
    '--cluster',
    cluster,
    '--services',
    serviceName,
  ])
  const service = described?.services?.[0]
  if (!service || service.status === 'INACTIVE') {
    return null
  }
  return service
}

function getPrimaryDeployment(service) {
  return (
    service?.deployments?.find((deployment) => deployment.status === 'PRIMARY') ??
    service?.deployments?.[0] ??
    null
  )
}

function getServiceConnectAliases(service) {
  const deployment = getPrimaryDeployment(service)
  return (deployment?.serviceConnectConfiguration?.services ?? []).flatMap(
    (item) => [
      item.discoveryName,
      ...(item.clientAliases ?? []).map((alias) => alias.dnsName),
    ],
  )
}

function assertOrchestratorServiceConnect(region, cluster, serviceName) {
  const service = describeService(region, cluster, serviceName)
  const aliases = getServiceConnectAliases(service)
  if (aliases.includes('orchestrator')) {
    return
  }

  throw new Error(
    `Orchestrator service ${serviceName} is missing Service Connect alias orchestrator. Fix the ECS service configuration in AWS before treating this deploy as healthy.`,
  )
}

function fastrunnerServiceConnectConfiguration() {
  const config = SERVICE_CONFIG.fastrunner.serviceConnect
  return {
    enabled: true,
    namespace: readArg('--service-connect-namespace', config.namespace),
    services: [
      {
        portName: config.portName,
        discoveryName: config.discoveryName,
        clientAliases: [
          {
            port: config.port,
            dnsName: config.dnsName,
          },
        ],
      },
    ],
  }
}

function createFastrunnerService(region, cluster, serviceName, taskDefinitionArn, options = {}) {
  const template =
    describeService(region, cluster, 'domjudge-judgehost') ??
    describeService(region, cluster, 'domjudge-server')

  if (!template) {
    throw new Error(
      'Unable to create fastrunner service because no DOMjudge template service exists in the judge cluster.',
    )
  }

  const input = {
    cluster,
    serviceName,
    taskDefinition: taskDefinitionArn,
    desiredCount: 1,
    deploymentConfiguration: options.deploymentConfiguration ?? fastrunnerDeploymentConfiguration(),
    networkConfiguration: template.networkConfiguration,
    healthCheckGracePeriodSeconds: 0,
    schedulingStrategy: 'REPLICA',
    placementConstraints: template.placementConstraints ?? [],
    placementStrategy: template.placementStrategy ?? [],
    propagateTags: template.propagateTags ?? 'NONE',
    enableECSManagedTags: template.enableECSManagedTags ?? true,
    enableExecuteCommand: false,
    serviceConnectConfiguration: fastrunnerServiceConnectConfiguration(),
  }

  if (template.capacityProviderStrategy?.length) {
    input.capacityProviderStrategy = template.capacityProviderStrategy
  } else if (template.launchType) {
    input.launchType = template.launchType
  }

  console.log(`Creating service ${serviceName} -> ${taskDefinitionArn}`)
  awsJson(region, ['ecs', 'create-service', '--cli-input-json', JSON.stringify(input)])
}

function deployService(region, cluster, service, serviceName, taskDefinitionArn, options = {}) {
  if (describeService(region, cluster, serviceName)) {
    updateService(region, cluster, service, serviceName, taskDefinitionArn, options)
    return
  }

  if (service === 'fastrunner') {
    createFastrunnerService(region, cluster, serviceName, taskDefinitionArn, options)
    return
  }

  updateService(region, cluster, service, serviceName, taskDefinitionArn, options)
}

function scaleServiceDesired(region, cluster, serviceName, desiredCount) {
  if (!describeService(region, cluster, serviceName)) {
    return
  }

  console.log(`Scaling service ${serviceName} -> desiredCount ${desiredCount}`)
  run(resolveAwsCli(), [
    '--region',
    region,
    'ecs',
    'update-service',
    '--cluster',
    cluster,
    '--service',
    serviceName,
    '--desired-count',
    String(desiredCount),
    '--query',
    'service.serviceName',
    '--output',
    'text',
  ])
}

function retireDomjudgeServices(region, cluster) {
  for (const serviceName of ['domjudge-judgehost', 'domjudge-server']) {
    scaleServiceDesired(region, cluster, serviceName, 0)
  }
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

function waitForServices(region, cluster, serviceNames, options = {}) {
  console.log(`Waiting for primary deployments to become ready...`)
  const startedAt = Date.now()
  const timeoutMs = deployWaitTimeoutMs()
  const pending = new Set(serviceNames)
  const printedReady = new Set()

  while (pending.size > 0 && Date.now() - startedAt < timeoutMs) {
    if (
      options.fastrunnerHostState &&
      shouldValidateFastrunnerHosts() &&
      Date.now() >= options.fastrunnerHostState.nextCheckAt
    ) {
      validateFastrunnerJudgeHosts(region, cluster, options.fastrunnerHostState, {
        allowZeroHealthy: true,
      })
      options.fastrunnerHostState.nextCheckAt = Date.now() + options.fastrunnerHostState.intervalMs
    }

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
  npm run deploy:ecs -- -- --services fastrunner --tag 20260417-2

Options:
  --tag                 Docker/ECR image tag (default: UTC timestamp)
  --region              AWS region (default: ap-northeast-2)
  --cluster             App ECS cluster name (default: loj-prod-app-cluster)
  --judge-cluster       Judge ECS cluster name (default: loj-prod-judge-cluster)
  --service-connect-namespace Service Connect namespace for fastrunner (default: loj-internal)
  --services            Required comma-separated subset: orchestrator,api,web,judge0-server,judge0-worker
                        DOMjudge services: domjudge-server,domjudge-judgehost
                        FastRunner service: fastrunner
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
  --fastrunner-cpu      Task CPU units for fastrunner (default: 4096)
  --fastrunner-memory   Task memory MiB for fastrunner (default: 7168)
  --fastrunner-max-parallel-jobs Max parallel jobs inside one fastrunner task (default: 4)
  --fastrunner-max-queue-size Max queued jobs inside one fastrunner task (default: 64)
  --fastrunner-cpu-affinity CPU affinity list passed to fastrunner (default: 0,1,2,3)
  --fastrunner-host-check-interval-ms Judge host validation interval during fastrunner rollout (default: 30000)
  --skip-fastrunner-host-validation Disable judge host validation/quarantine before fastrunner rollout
  --retire-domjudge     Scale domjudge-server and domjudge-judgehost to 0 before fastrunner rollout
  --skip-build          Skip docker build/push
  --allow-image-tag-overwrite Allow docker push to overwrite an existing ECR tag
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
const allowImageTagOverwrite = hasFlag('--allow-image-tag-overwrite')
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
const deployOptions = {}

if (shouldBuild) {
  ensureDockerLogin(region, accountId)
}

for (const service of services) {
  images[service] = shouldBuild
    ? buildAndPushImage(region, accountId, service, tag, { allowImageTagOverwrite })
    : `${accountId}.dkr.ecr.${region}.amazonaws.com/${SERVICE_CONFIG[service].repository}:${tag}`
  if (!shouldBuild) {
    assertEcrImageTagExists(region, service, tag)
  }
  taskDefinitions[service] = registerTaskDefinitionRevision(region, service, images[service])
}

if (shouldMigrate && (services.includes('orchestrator') || services.includes('api'))) {
  const subnets = discoverSubnetIds(region, explicitSubnets)
  const securityGroups = discoverSecurityGroups(region, explicitSecurityGroups)
  const migrateService = services.includes('orchestrator') ? 'orchestrator' : 'api'
  runMigrations(
    region,
    appCluster,
    taskDefinitions[migrateService] ?? SERVICE_CONFIG[migrateService].taskDefinition,
    migrateService,
    subnets,
    securityGroups,
  )
}

if (services.includes('fastrunner')) {
  deployOptions.fastrunner = prepareFastrunnerRollout(region, judgeCluster)
}

for (const service of services) {
  deployService(
    region,
    clusterNames[service],
    service,
    serviceNames[service],
    taskDefinitions[service],
    deployOptions[service] ?? {},
  )
}

if (shouldWait) {
  const groupedServices = groupServicesByCluster(services, clusterNames, serviceNames)
  for (const [clusterName, names] of groupedServices.entries()) {
    waitForServices(region, clusterName, names, {
      fastrunnerHostState:
        clusterName === judgeCluster && names.includes(serviceNames.fastrunner)
          ? deployOptions.fastrunner?.hostState
          : undefined,
    })
  }
}

if (services.includes('orchestrator')) {
  assertOrchestratorServiceConnect(
    region,
    clusterNames.orchestrator,
    serviceNames.orchestrator,
  )
}

if (services.includes('fastrunner') && hasFlag('--retire-domjudge')) {
  if (shouldWait) {
    retireDomjudgeServices(region, judgeCluster)
  } else {
    console.warn('--retire-domjudge was skipped because --no-wait was set.')
  }
}

console.log(`Deployment completed with tag ${tag}.`)
