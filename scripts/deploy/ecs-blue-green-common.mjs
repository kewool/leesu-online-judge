import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const BLUE_GREEN_ORDER = ['orchestrator', 'api', 'web']
export const ACTIVE_SLOT = {
  blue: 'blue',
  green: 'green',
}

const DEFAULT_REGION = process.env.AWS_REGION ?? 'ap-northeast-2'
const DEFAULT_APP_CLUSTER =
  process.env.ECS_CLUSTER ?? process.env.ECS_APP_CLUSTER ?? 'loj-prod-app-cluster'
const DEFAULT_ALB_NAME = process.env.ECS_BG_ALB ?? 'loj-prod-alb'
const DEFAULT_API_HOST = process.env.ECS_BG_API_HOST ?? 'api.loj.kr'
const DEFAULT_SERVICE_CONNECT_NAMESPACE =
  process.env.ECS_BG_SERVICE_CONNECT_NAMESPACE ?? 'loj-internal'
const DEFAULT_SUBNET_NAMES = ['loj-prod-app-a', 'loj-prod-app-b']
const DEFAULT_MIGRATE_SECURITY_GROUP = 'loj-prod-sg-orchestrator'

export const SERVICE_CONFIG = {
  orchestrator: {
    dockerfile: 'services/orchestrator/Dockerfile',
    repository: 'loj/orchestrator',
    taskDefinition: 'loj-prod-orchestrator-task',
    container: 'orchestrator',
    defaultBlueService:
      process.env.ECS_BG_ORCHESTRATOR_BLUE_SERVICE ??
      'loj-prod-orchestrator-task-service-z6joq556',
    defaultGreenService:
      process.env.ECS_BG_ORCHESTRATOR_GREEN_SERVICE ?? 'orchestrator-green',
    slotHostNames: {
      blue: 'orchestrator-blue',
      green: 'orchestrator-green',
    },
    serviceConnect: {
      portName: 'orchestrator',
      port: 4010,
      stableAlias: 'orchestrator',
      previewAliases: {
        blue: 'orchestrator-blue',
        green: 'orchestrator-green',
      },
    },
    kind: 'internal',
  },
  api: {
    dockerfile: 'services/api/Dockerfile',
    repository: 'loj/api',
    taskDefinition: 'loj-prod-api-task',
    container: 'api',
    defaultBlueService: 'api',
    defaultGreenService: process.env.ECS_BG_API_GREEN_SERVICE ?? 'api-green',
    blueTargetGroupName: 'loj-prod-tg-api',
    greenTargetGroupName:
      process.env.ECS_BG_API_GREEN_TG ?? 'loj-prod-tg-api-green',
    listenerKind: 'rule',
    kind: 'alb',
  },
  web: {
    dockerfile: 'apps/web/Dockerfile',
    repository: 'loj/web',
    taskDefinition: 'loj-prod-web-task',
    container: 'web',
    defaultBlueService:
      process.env.ECS_BG_WEB_BLUE_SERVICE ??
      'loj-prod-web-task-service-6n9bwkm3',
    defaultGreenService:
      process.env.ECS_BG_WEB_GREEN_SERVICE ?? 'web-green',
    blueTargetGroupName: 'loj-prod-tg-web',
    greenTargetGroupName:
      process.env.ECS_BG_WEB_GREEN_TG ?? 'loj-prod-tg-web-green',
    listenerKind: 'default',
    kind: 'alb',
  },
}

export function getRepoRoot(importMetaUrl) {
  return path.resolve(path.dirname(fileURLToPath(importMetaUrl)), '..', '..')
}

export function normalizeEnvKey(value) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '_')
}

export function readArg(flag, fallback = undefined) {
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

export function hasFlag(flag) {
  if (process.argv.includes(flag)) {
    return true
  }

  const npmConfigKey = `npm_config_${flag.replace(/^-+/, '').replace(/-/g, '_')}`
  const npmConfigValue = process.env[npmConfigKey]
  if (npmConfigValue === undefined) {
    return false
  }

  return !['', '0', 'false', 'no'].includes(
    String(npmConfigValue).toLowerCase(),
  )
}

export function parseList(value) {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

export function parseServices(value) {
  const normalized = (value ?? '').trim()
  if (!normalized) {
    throw new Error(
      'Missing --services. Pass --services api,web or --services web.',
    )
  }

  const requested = parseList(normalized)
  const invalid = requested.filter((item) => !(item in SERVICE_CONFIG))
  if (invalid.length > 0) {
    throw new Error(
      `Unsupported blue/green service: ${invalid.join(
        ', ',
      )}. Supported services: ${Object.keys(SERVICE_CONFIG).join(', ')}`,
    )
  }

  return BLUE_GREEN_ORDER.filter((service) => requested.includes(service))
}

export function defaultTag() {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(
    now.getUTCDate(),
  )}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(
    now.getUTCSeconds(),
  )}`
}

export function resolveAwsCli() {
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
    'AWS CLI was not found. Install it, add it to PATH, or set AWS_CLI_PATH.',
  )
}

export function run(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: options.cwd,
    stdio: options.stdio ?? 'inherit',
    encoding: options.encoding ?? 'utf8',
    input: options.input,
    env: {
      ...process.env,
      AWS_PAGER: '',
    },
  })
}

export function awsJson(region, args) {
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

export function awsText(region, args) {
  return execFileSync(resolveAwsCli(), ['--region', region, ...args], {
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'inherit'],
    env: {
      ...process.env,
      AWS_PAGER: '',
    },
  }).trim()
}

export function tryAwsJson(region, args) {
  try {
    return awsJson(region, args)
  } catch {
    return null
  }
}

export function sleep(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds)
}

export function ensureDockerLogin(region, accountId) {
  const registry = `${accountId}.dkr.ecr.${region}.amazonaws.com`
  const password = awsText(region, ['ecr', 'get-login-password'])

  run('docker', ['login', '--username', 'AWS', '--password-stdin', registry], {
    input: password,
    stdio: ['pipe', 'inherit', 'inherit'],
  })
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

export function assertEcrImageTagExists(region, service, tag) {
  const repository = SERVICE_CONFIG[service].repository
  if (!ecrImageTagExists(region, repository, tag)) {
    throw new Error(
      `ECR image tag does not exist for ${service}: ${repository}:${tag}. ` +
        'Build and push it first, or use an existing tag.',
    )
  }
}

export function buildAndPushImage(region, accountId, service, tag, repoRoot) {
  const config = SERVICE_CONFIG[service]
  const image = `${accountId}.dkr.ecr.${region}.amazonaws.com/${config.repository}:${tag}`

  console.log(`Building ${service} -> ${image}`)
  run('docker', ['build', '-f', config.dockerfile, '-t', image, '.'], {
    cwd: repoRoot,
  })
  console.log(`Pushing ${service} -> ${image}`)
  run('docker', ['push', image], { cwd: repoRoot })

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

  return Object.fromEntries(
    Object.entries(sanitized).filter(([, value]) => value !== undefined),
  )
}

export function registerTaskDefinitionRevision(region, service, image) {
  return registerTaskDefinitionRevisionWithOverrides(region, service, image)
}

export function mergeContainerOverrides(...overrides) {
  return overrides.reduce(
    (merged, override) => {
      if (!override) {
        return merged
      }

      return {
        removeSecrets: [
          ...(merged.removeSecrets ?? []),
          ...(override.removeSecrets ?? []),
        ],
        environment: [
          ...(merged.environment ?? []),
          ...(override.environment ?? []),
        ],
        addSecrets: [
          ...(merged.addSecrets ?? []),
          ...(override.addSecrets ?? []),
        ],
      }
    },
    {},
  )
}

function applyContainerOverrides(container, overrides = {}) {
  const next = {
    ...container,
  }

  if (overrides.removeSecrets?.length) {
    const blocked = new Set(overrides.removeSecrets)
    next.secrets = (next.secrets ?? []).filter(
      (secret) => !blocked.has(secret.name),
    )
  }

  if (overrides.environment?.length) {
    const merged = new Map(
      (next.environment ?? []).map((item) => [item.name, item.value]),
    )
    for (const item of overrides.environment) {
      merged.set(item.name, item.value)
    }
    next.environment = Array.from(merged.entries()).map(([name, value]) => ({
      name,
      value,
    }))
  }

  if (overrides.addSecrets?.length) {
    const secretNames = new Set(overrides.addSecrets.map((item) => item.name))
    const merged = new Map(
      (next.secrets ?? [])
        .filter((secret) => !secretNames.has(secret.name))
        .map((secret) => [secret.name, secret]),
    )
    for (const secret of overrides.addSecrets) {
      merged.set(secret.name, secret)
    }
    next.secrets = Array.from(merged.values())
    next.environment = (next.environment ?? []).filter(
      (item) => !secretNames.has(item.name),
    )
  }

  return next
}

export function registerTaskDefinitionRevisionWithOverrides(
  region,
  service,
  image,
  containerOverrides = undefined,
) {
  const config = SERVICE_CONFIG[service]
  const described = awsJson(region, [
    'ecs',
    'describe-task-definition',
    '--task-definition',
    config.taskDefinition,
  ])
  const input = sanitizeTaskDefinition(described.taskDefinition)

  input.containerDefinitions = input.containerDefinitions.map((container) =>
    container.name === config.container
      ? applyContainerOverrides(
          {
            ...container,
            image,
          },
          containerOverrides,
        )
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

export function discoverSubnetIds(region, explicitSubnets) {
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

export function discoverSecurityGroups(region, explicitSecurityGroups) {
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
    throw new Error(
      'Unable to discover the orchestrator security group for the migrate task.',
    )
  }

  return ids
}

export function runMigrations(
  region,
  cluster,
  taskDefinition,
  container,
  subnets,
  securityGroups,
  repoRoot,
) {
  run(
    'node',
    [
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
    ],
    { cwd: repoRoot },
  )
}

export function parseServiceNameFromArn(serviceArn) {
  return serviceArn.split('/').at(-1) ?? serviceArn
}

function discoverServiceName(region, cluster, service) {
  const config = SERVICE_CONFIG[service]
  const listed = tryAwsJson(region, ['ecs', 'list-services', '--cluster', cluster])
  if (!listed?.serviceArns?.length) {
    return null
  }

  const serviceNames = listed.serviceArns.map(parseServiceNameFromArn)
  const exact = serviceNames.find((name) => name === config.defaultBlueService)
  if (exact) {
    return exact
  }

  const familyPrefix = `${config.taskDefinition}-service-`
  const familyMatch = serviceNames.find((name) => name.startsWith(familyPrefix))
  if (familyMatch) {
    return familyMatch
  }

  return null
}

export function resolveBlueServiceName(region, cluster, service) {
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

  return SERVICE_CONFIG[service].defaultBlueService
}

export function resolveGreenServiceName(service) {
  const cliOverride = readArg(`--${service}-green-service`)
  if (cliOverride) {
    return cliOverride
  }

  const envOverride =
    process.env[`ECS_SERVICE_${normalizeEnvKey(service)}_GREEN`]
  if (envOverride) {
    return envOverride
  }

  return SERVICE_CONFIG[service].defaultGreenService
}

export function resolveConfig() {
  return {
    region: readArg('--region', DEFAULT_REGION),
    cluster: readArg(
      '--app-cluster',
      readArg('--cluster', DEFAULT_APP_CLUSTER),
    ),
    albName: readArg('--alb', DEFAULT_ALB_NAME),
    apiHost: readArg('--api-host', DEFAULT_API_HOST),
    serviceConnectNamespace: readArg(
      '--service-connect-namespace',
      DEFAULT_SERVICE_CONNECT_NAMESPACE,
    ),
    tag: readArg('--tag', process.env.IMAGE_TAG ?? defaultTag()),
    services: parseServices(
      readArg('--services', process.env.ECS_DEPLOY_SERVICES),
    ),
    shouldBuild: !hasFlag('--skip-build'),
    shouldMigrate: !hasFlag('--skip-migrate'),
    shouldWait: !hasFlag('--no-wait'),
    explicitSubnets: parseList(
      readArg('--subnets', process.env.ECS_MIGRATE_SUBNETS),
    ),
    explicitSecurityGroups: parseList(
      readArg('--security-groups', process.env.ECS_MIGRATE_SECURITY_GROUPS),
    ),
  }
}

export function describeService(region, cluster, serviceName) {
  const described = awsJson(region, [
    'ecs',
    'describe-services',
    '--cluster',
    cluster,
    '--services',
    serviceName,
  ])

  return described.services?.[0] ?? null
}

export function ensureAlbContext(region, albName, apiHost) {
  const loadBalancer = awsJson(region, [
    'elbv2',
    'describe-load-balancers',
    '--names',
    albName,
  ]).LoadBalancers?.[0]

  if (!loadBalancer) {
    throw new Error(`ALB ${albName} was not found.`)
  }

  const listener =
    awsJson(region, [
      'elbv2',
      'describe-listeners',
      '--load-balancer-arn',
      loadBalancer.LoadBalancerArn,
    ]).Listeners?.find((item) => Number(item.Port) === 443) ?? null

  if (!listener) {
    throw new Error(`HTTPS listener for ${albName} was not found.`)
  }

  const rules = awsJson(region, [
    'elbv2',
    'describe-rules',
    '--listener-arn',
    listener.ListenerArn,
  ]).Rules

  const apiRule =
    rules.find((rule) =>
      rule.Conditions?.some(
        (condition) =>
          condition.Field === 'host-header' &&
          condition.Values?.includes(apiHost),
      ),
    ) ?? null

  if (!apiRule) {
    throw new Error(`Listener rule for host ${apiHost} was not found.`)
  }

  return {
    loadBalancerArn: loadBalancer.LoadBalancerArn,
    vpcId: loadBalancer.VpcId,
    listenerArn: listener.ListenerArn,
    listener,
    apiRuleArn: apiRule.RuleArn,
    apiRule,
  }
}

export function extractForwardTargetGroupArn(action) {
  return (
    action?.TargetGroupArn ??
    action?.ForwardConfig?.TargetGroups?.[0]?.TargetGroupArn ??
    null
  )
}

function getForwardTargetGroups(action) {
  if (action?.ForwardConfig?.TargetGroups?.length) {
    return action.ForwardConfig.TargetGroups
  }

  if (action?.TargetGroupArn) {
    return [
      {
        TargetGroupArn: action.TargetGroupArn,
        Weight: 1,
      },
    ]
  }

  return []
}

function buildForwardActions(primaryTargetGroupArn, secondaryTargetGroupArn) {
  return [
    {
      Type: 'forward',
      ForwardConfig: {
        TargetGroups: [
          {
            TargetGroupArn: primaryTargetGroupArn,
            Weight: 100,
          },
          {
            TargetGroupArn: secondaryTargetGroupArn,
            Weight: 0,
          },
        ],
        TargetGroupStickinessConfig: {
          Enabled: false,
        },
      },
    },
  ]
}

export function cloneTargetGroup(region, sourceTargetGroup, targetGroupName, vpcId) {
  const args = [
    'elbv2',
    'create-target-group',
    '--name',
    targetGroupName,
    '--protocol',
    sourceTargetGroup.Protocol,
    '--port',
    String(sourceTargetGroup.Port),
    '--vpc-id',
    vpcId,
    '--target-type',
    sourceTargetGroup.TargetType,
    '--health-check-protocol',
    sourceTargetGroup.HealthCheckProtocol,
    '--health-check-port',
    sourceTargetGroup.HealthCheckPort,
    '--health-check-interval-seconds',
    String(sourceTargetGroup.HealthCheckIntervalSeconds),
    '--health-check-timeout-seconds',
    String(sourceTargetGroup.HealthCheckTimeoutSeconds),
    '--healthy-threshold-count',
    String(sourceTargetGroup.HealthyThresholdCount),
    '--unhealthy-threshold-count',
    String(sourceTargetGroup.UnhealthyThresholdCount),
  ]

  args.push(
    sourceTargetGroup.HealthCheckEnabled
      ? '--health-check-enabled'
      : '--no-health-check-enabled',
  )

  if (sourceTargetGroup.HealthCheckPath) {
    args.push('--health-check-path', sourceTargetGroup.HealthCheckPath)
  }
  if (sourceTargetGroup.Matcher?.HttpCode) {
    args.push('--matcher', `HttpCode=${sourceTargetGroup.Matcher.HttpCode}`)
  } else if (sourceTargetGroup.Matcher?.GrpcCode) {
    args.push('--matcher', `GrpcCode=${sourceTargetGroup.Matcher.GrpcCode}`)
  }
  if (sourceTargetGroup.ProtocolVersion) {
    args.push('--protocol-version', sourceTargetGroup.ProtocolVersion)
  }
  if (sourceTargetGroup.IpAddressType) {
    args.push('--ip-address-type', sourceTargetGroup.IpAddressType)
  }

  const created = awsJson(region, args)
  return created.TargetGroups?.[0] ?? null
}

export function ensureTargetGroupPair(region, service, vpcId) {
  const config = SERVICE_CONFIG[service]
  const described = awsJson(region, [
    'elbv2',
    'describe-target-groups',
    '--names',
    config.blueTargetGroupName,
  ])
  const blueTargetGroup = described.TargetGroups?.[0] ?? null

  if (!blueTargetGroup) {
    throw new Error(
      `Blue target group ${config.blueTargetGroupName} was not found for ${service}.`,
    )
  }

  let greenTargetGroup = null
  const greenDescribed = tryAwsJson(region, [
    'elbv2',
    'describe-target-groups',
    '--names',
    config.greenTargetGroupName,
  ])

  if (greenDescribed?.TargetGroups?.length) {
    greenTargetGroup = greenDescribed.TargetGroups[0]
  } else {
    console.log(
      `Creating green target group ${config.greenTargetGroupName} for ${service}.`,
    )
    greenTargetGroup = cloneTargetGroup(
      region,
      blueTargetGroup,
      config.greenTargetGroupName,
      vpcId,
    )

    const attributes = awsJson(region, [
      'elbv2',
      'describe-target-group-attributes',
      '--target-group-arn',
      blueTargetGroup.TargetGroupArn,
    ]).Attributes

    if (attributes?.length) {
      run(resolveAwsCli(), [
        '--region',
        region,
        'elbv2',
        'modify-target-group-attributes',
        '--target-group-arn',
        greenTargetGroup.TargetGroupArn,
        '--attributes',
        JSON.stringify(attributes),
      ])
    }
  }

  return {
    blue: blueTargetGroup,
    green: greenTargetGroup,
  }
}

function ensureTargetGroupsAttachedToAlb(region, service, albContext, targetGroups) {
  const config = SERVICE_CONFIG[service]
  const currentAction =
    config.listenerKind === 'default'
      ? albContext.listener.DefaultActions?.[0]
      : albContext.apiRule.Actions?.[0]
  const currentTargetGroupArns = getForwardTargetGroups(currentAction).map(
    (targetGroup) => targetGroup.TargetGroupArn,
  )

  if (
    currentTargetGroupArns.includes(targetGroups.blue.TargetGroupArn) &&
    currentTargetGroupArns.includes(targetGroups.green.TargetGroupArn)
  ) {
    return
  }

  const actions = buildForwardActions(
    targetGroups.blue.TargetGroupArn,
    targetGroups.green.TargetGroupArn,
  )

  if (config.listenerKind === 'default') {
    run(resolveAwsCli(), [
      '--region',
      region,
      'elbv2',
      'modify-listener',
      '--listener-arn',
      albContext.listenerArn,
      '--default-actions',
      JSON.stringify(actions),
    ])
    return
  }

  run(resolveAwsCli(), [
    '--region',
    region,
    'elbv2',
    'modify-rule',
    '--rule-arn',
    albContext.apiRuleArn,
    '--actions',
    JSON.stringify(actions),
  ])
}

export function determineActiveSlot(service, albContext, targetGroups) {
  const config = SERVICE_CONFIG[service]
  const currentAction =
    config.listenerKind === 'default'
      ? albContext.listener.DefaultActions?.[0]
      : albContext.apiRule.Actions?.[0]
  const currentTargetGroups = getForwardTargetGroups(currentAction)
  const blueWeight =
    currentTargetGroups.find(
      (targetGroup) =>
        targetGroup.TargetGroupArn === targetGroups.blue.TargetGroupArn,
    )?.Weight ?? 0
  const greenWeight =
    currentTargetGroups.find(
      (targetGroup) =>
        targetGroup.TargetGroupArn === targetGroups.green.TargetGroupArn,
    )?.Weight ?? 0

  if (greenWeight > blueWeight) {
    return ACTIVE_SLOT.green
  }

  const currentTargetGroupArn = extractForwardTargetGroupArn(currentAction)

  if (currentTargetGroupArn === targetGroups.green.TargetGroupArn) {
    return ACTIVE_SLOT.green
  }

  return ACTIVE_SLOT.blue
}

function pickDeploymentConfiguration(config) {
  if (!config) {
    return undefined
  }

  const picked = {
    deploymentCircuitBreaker: config.deploymentCircuitBreaker,
    maximumPercent: config.maximumPercent,
    minimumHealthyPercent: config.minimumHealthyPercent,
  }

  return Object.fromEntries(
    Object.entries(picked).filter(([, value]) => value !== undefined),
  )
}

function pickLoadBalancers(templateService, targetGroupArn) {
  return (templateService.loadBalancers ?? []).map((loadBalancer) => ({
    targetGroupArn,
    containerName: loadBalancer.containerName,
    containerPort: loadBalancer.containerPort,
  }))
}

function sanitizeCreateServiceInput(
  cluster,
  serviceName,
  taskDefinitionArn,
  desiredCount,
  templateService,
  targetGroupArn,
  overrides = {},
) {
  const input = {
    cluster,
    serviceName,
    taskDefinition: taskDefinitionArn,
    desiredCount,
    enableExecuteCommand: templateService.enableExecuteCommand,
    deploymentConfiguration: pickDeploymentConfiguration(
      templateService.deploymentConfiguration,
    ),
    networkConfiguration: templateService.networkConfiguration,
    healthCheckGracePeriodSeconds:
      templateService.healthCheckGracePeriodSeconds,
    schedulingStrategy: templateService.schedulingStrategy,
    placementConstraints: templateService.placementConstraints,
    placementStrategy: templateService.placementStrategy,
    loadBalancers:
      overrides.loadBalancers ??
      (targetGroupArn
        ? pickLoadBalancers(templateService, targetGroupArn)
        : undefined),
    propagateTags: templateService.propagateTags,
    enableECSManagedTags: templateService.enableECSManagedTags,
    platformVersion: templateService.platformVersion,
    serviceRegistries:
      overrides.serviceRegistries ?? templateService.serviceRegistries,
    serviceConnectConfiguration:
      overrides.serviceConnectConfiguration ??
      (templateService.serviceConnectConfiguration?.enabled
        ? templateService.serviceConnectConfiguration
        : undefined),
  }

  if (templateService.capacityProviderStrategy?.length) {
    input.capacityProviderStrategy = templateService.capacityProviderStrategy
  } else if (templateService.launchType) {
    input.launchType = templateService.launchType
  }

  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  )
}

export function ensureServiceSlot(
  region,
  cluster,
  service,
  slotServiceName,
  templateServiceName,
  taskDefinitionArn,
  targetGroupArn,
  desiredCount,
  overrides = {},
) {
  const existingService = describeService(region, cluster, slotServiceName)
  const templateService = describeService(region, cluster, templateServiceName)

  if (!templateService) {
    throw new Error(
      `Template service ${templateServiceName} was not found for ${service}.`,
    )
  }

  if (!existingService) {
    console.log(`Creating ${slotServiceName} for ${service}.`)
    const input = sanitizeCreateServiceInput(
      cluster,
      slotServiceName,
      taskDefinitionArn,
      desiredCount,
      templateService,
      targetGroupArn,
      overrides,
    )

    awsJson(region, [
      'ecs',
      'create-service',
      '--cli-input-json',
      JSON.stringify(input),
    ])
    return
  }

  const currentTargetGroupArn =
    existingService.loadBalancers?.[0]?.targetGroupArn ?? null
  const args = [
    'ecs',
    'update-service',
    '--cluster',
    cluster,
    '--service',
    slotServiceName,
    '--task-definition',
    taskDefinitionArn,
    '--desired-count',
    String(desiredCount),
  ]

  if (Object.hasOwn(overrides, 'serviceConnectConfiguration')) {
    args.push(
      '--service-connect-configuration',
      JSON.stringify(overrides.serviceConnectConfiguration),
    )
  }

  if (
    Object.hasOwn(overrides, 'loadBalancers')
      ? true
      : currentTargetGroupArn !== targetGroupArn
  ) {
    args.push(
      '--load-balancers',
      JSON.stringify(
        overrides.loadBalancers ??
          (targetGroupArn
            ? pickLoadBalancers(templateService, targetGroupArn)
            : []),
      ),
    )
  }

  run(resolveAwsCli(), ['--region', region, ...args])
}

export function waitForService(region, cluster, serviceName) {
  console.log(`Waiting for ${serviceName} to reach a steady state...`)
  const startedAt = Date.now()
  const timeoutMs = 15 * 60 * 1000

  while (Date.now() - startedAt < timeoutMs) {
    const service = describeService(region, cluster, serviceName)
    if (!service) {
      throw new Error(`Service ${serviceName} was not found.`)
    }

    const primary =
      service.deployments?.find((deployment) => deployment.status === 'PRIMARY') ??
      null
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
        `Service ${serviceName} deployment failed: ${
          primary.rolloutStateReason ?? 'unknown reason'
        }`,
      )
    }

    const primaryHasDesiredCapacity =
      desiredCount === 0
        ? primaryDesiredCount === 0 && primaryRunningCount === 0
        : primaryDesiredCount >= desiredCount &&
          primaryRunningCount >= desiredCount

    if (
      primaryHasDesiredCapacity &&
      runningCount >= desiredCount &&
      pendingCount === 0
    ) {
      console.log(
        `  ${serviceName}: primary deployment ready; continuing without waiting for old target draining`,
      )
      return service
    }

    sleep(5000)
  }

  throw new Error(`Timed out waiting for ${serviceName} to stabilize.`)
}

export function waitForTargetGroup(region, targetGroupArn, desiredCount) {
  if (desiredCount <= 0) {
    return
  }

  console.log(`Waiting for ${targetGroupArn} to become healthy...`)
  const startedAt = Date.now()
  const timeoutMs = 15 * 60 * 1000

  while (Date.now() - startedAt < timeoutMs) {
    const described = awsJson(region, [
      'elbv2',
      'describe-target-health',
      '--target-group-arn',
      targetGroupArn,
    ])

    const targets = described.TargetHealthDescriptions ?? []
    const healthyCount = targets.filter(
      (target) => target.TargetHealth?.State === 'healthy',
    ).length

    console.log(
      `  targetGroup=${targetGroupArn}: healthy=${healthyCount}/${desiredCount} registered=${targets.length}`,
    )

    if (healthyCount >= desiredCount) {
      return
    }

    sleep(5000)
  }

  throw new Error(
    `Timed out waiting for target group ${targetGroupArn} to become healthy.`,
  )
}

export function switchTraffic(region, service, albContext, targetGroupArn) {
  const config = SERVICE_CONFIG[service]
  const targetGroups = ensureTargetGroupPair(region, service, albContext.vpcId)
  const otherTargetGroupArn =
    targetGroupArn === targetGroups.blue.TargetGroupArn
      ? targetGroups.green.TargetGroupArn
      : targetGroups.blue.TargetGroupArn
  const actions = buildForwardActions(targetGroupArn, otherTargetGroupArn)

  if (config.listenerKind === 'default') {
    run(resolveAwsCli(), [
      '--region',
      region,
      'elbv2',
      'modify-listener',
      '--listener-arn',
      albContext.listenerArn,
      '--default-actions',
      JSON.stringify(actions),
    ])
    return
  }

  run(resolveAwsCli(), [
    '--region',
    region,
    'elbv2',
    'modify-rule',
    '--rule-arn',
    albContext.apiRuleArn,
    '--actions',
    JSON.stringify(actions),
  ])
}

export function getActiveTaskDefinition(region, cluster, serviceName) {
  const service = describeService(region, cluster, serviceName)
  if (!service?.taskDefinition) {
    throw new Error(`Service ${serviceName} has no task definition.`)
  }

  return service.taskDefinition
}

export function getServiceContainerImage(region, cluster, serviceName, service) {
  const taskDefinitionArn = getActiveTaskDefinition(region, cluster, serviceName)
  const described = awsJson(region, [
    'ecs',
    'describe-task-definition',
    '--task-definition',
    taskDefinitionArn,
  ])
  const container = described.taskDefinition?.containerDefinitions?.find(
    (item) => item.name === SERVICE_CONFIG[service].container,
  )

  if (!container?.image) {
    throw new Error(
      `Unable to resolve container image for ${service} from ${taskDefinitionArn}.`,
    )
  }

  return container.image
}

export function buildApiClientServiceConnectConfiguration(namespace) {
  return {
    enabled: true,
    namespace,
  }
}

function buildOrchestratorServiceConnectConfiguration(namespace, alias) {
  const config = SERVICE_CONFIG.orchestrator.serviceConnect

  return {
    enabled: true,
    namespace,
    services: [
      {
        portName: config.portName,
        discoveryName: alias,
        clientAliases: [
          {
            port: config.port,
            dnsName: alias,
          },
        ],
      },
    ],
  }
}

export function buildOrchestratorPreviewServiceConnectConfiguration(
  namespace,
  slot,
) {
  const alias = SERVICE_CONFIG.orchestrator.serviceConnect.previewAliases[slot]
  if (!alias) {
    throw new Error(`Unknown orchestrator slot for Service Connect: ${slot}`)
  }

  return buildOrchestratorServiceConnectConfiguration(namespace, alias)
}

export function buildOrchestratorStableServiceConnectConfiguration(namespace) {
  return buildOrchestratorServiceConnectConfiguration(
    namespace,
    SERVICE_CONFIG.orchestrator.serviceConnect.stableAlias,
  )
}

export function scaleService(region, cluster, serviceName, desiredCount) {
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
  ])
}

export function updateServiceConnectConfiguration(
  region,
  cluster,
  serviceName,
  serviceConnectConfiguration,
) {
  run(resolveAwsCli(), [
    '--region',
    region,
    'ecs',
    'update-service',
    '--cluster',
    cluster,
    '--service',
    serviceName,
    '--service-connect-configuration',
    JSON.stringify(serviceConnectConfiguration),
  ])
}

function getPrimaryDeployment(service) {
  return (
    service?.deployments?.find((deployment) => deployment.status === 'PRIMARY') ??
    service?.deployments?.[0] ??
    null
  )
}

export function getServiceConnectAliases(service) {
  const deployment = getPrimaryDeployment(service)
  return (deployment?.serviceConnectConfiguration?.services ?? []).flatMap(
    (item) => [
      item.discoveryName,
      ...(item.clientAliases ?? []).map((alias) => alias.dnsName),
    ],
  )
}

export function serviceHasServiceConnectAlias(service, alias) {
  return getServiceConnectAliases(service).includes(alias)
}

function getAllServiceConnectAliases(service) {
  return (service?.deployments ?? []).flatMap((deployment) =>
    (deployment?.serviceConnectConfiguration?.services ?? []).flatMap(
      (item) => [
        item.discoveryName,
        ...(item.clientAliases ?? []).map((alias) => alias.dnsName),
      ],
    ),
  )
}

function waitForServiceConnectAliasRelease(
  region,
  cluster,
  serviceName,
  expectedAlias,
  releasedAlias,
) {
  console.log(
    `Waiting for ${serviceName} to release Service Connect alias ${releasedAlias}...`,
  )
  const startedAt = Date.now()
  const timeoutMs = 5 * 60 * 1000

  while (Date.now() - startedAt < timeoutMs) {
    const service = describeService(region, cluster, serviceName)
    if (!service) {
      throw new Error(`Service ${serviceName} was not found.`)
    }

    const primary = getPrimaryDeployment(service)
    if (!primary) {
      throw new Error(`Service ${serviceName} has no PRIMARY deployment.`)
    }

    const runningCount = Number(service.runningCount ?? 0)
    const desiredCount = Number(service.desiredCount ?? 0)
    const pendingCount = Number(service.pendingCount ?? 0)
    const primaryRunningCount = Number(primary.runningCount ?? 0)
    const primaryDesiredCount = Number(primary.desiredCount ?? 0)
    const rolloutState = primary.rolloutState ?? 'UNKNOWN'
    const primaryAliases = getServiceConnectAliases(service)
    const allAliases = getAllServiceConnectAliases(service)
    const hasExpectedAlias = primaryAliases.includes(expectedAlias)
    const hasReleasedAlias = allAliases.includes(releasedAlias)

    console.log(
      `  ${serviceName}: rollout=${rolloutState} primaryRunning=${primaryRunningCount}/${primaryDesiredCount} serviceRunning=${runningCount}/${desiredCount} pending=${pendingCount} aliases=${allAliases.join(',') || '-'}`,
    )

    if (rolloutState === 'FAILED') {
      throw new Error(
        `Service ${serviceName} Service Connect update failed: ${
          primary.rolloutStateReason ?? 'unknown reason'
        }`,
      )
    }

    if (
      hasExpectedAlias &&
      !hasReleasedAlias &&
      primaryDesiredCount >= desiredCount &&
      primaryRunningCount >= desiredCount &&
      runningCount >= desiredCount &&
      pendingCount === 0
    ) {
      return
    }

    sleep(5000)
  }

  throw new Error(
    `Timed out waiting for ${serviceName} to release Service Connect alias ${releasedAlias}.`,
  )
}

function retryStableOrchestratorServiceConnectPromotion(
  region,
  cluster,
  serviceName,
  namespace,
) {
  const stableAlias = SERVICE_CONFIG.orchestrator.serviceConnect.stableAlias
  const startedAt = Date.now()
  const timeoutMs = 5 * 60 * 1000
  let lastError = null

  while (Date.now() - startedAt < timeoutMs) {
    try {
      updateServiceConnectConfiguration(
        region,
        cluster,
        serviceName,
        buildOrchestratorStableServiceConnectConfiguration(namespace),
      )
      return
    } catch (error) {
      lastError = error
      console.warn(
        `Service Connect alias ${stableAlias} is not available yet. Retrying in 5 seconds...`,
      )
      sleep(5000)
    }
  }

  throw lastError
}

export function promoteOrchestratorServiceConnect(
  region,
  cluster,
  context,
  namespace,
) {
  const stableAlias = SERVICE_CONFIG.orchestrator.serviceConnect.stableAlias
  console.log(
    `Switching orchestrator Service Connect alias ${stableAlias} -> ${context.inactive.serviceName}.`,
  )
  try {
    updateServiceConnectConfiguration(
      region,
      cluster,
      context.inactive.serviceName,
      buildOrchestratorStableServiceConnectConfiguration(namespace),
    )
    return
  } catch (error) {
    console.warn(
      `Direct Service Connect alias promotion failed. Retrying after demoting ${context.active.serviceName} from ${stableAlias}.`,
    )
    demoteOrchestratorServiceConnect(
      region,
      cluster,
      context.active.serviceName,
      context.active.slot,
      namespace,
    )
    waitForService(region, cluster, context.active.serviceName)
    waitForServiceConnectAliasRelease(
      region,
      cluster,
      context.active.serviceName,
      SERVICE_CONFIG.orchestrator.serviceConnect.previewAliases[
        context.active.slot
      ],
      stableAlias,
    )
    retryStableOrchestratorServiceConnectPromotion(
      region,
      cluster,
      context.inactive.serviceName,
      namespace,
    )
  }
}

export function demoteOrchestratorServiceConnect(
  region,
  cluster,
  serviceName,
  slot,
  namespace,
) {
  const previewAlias =
    SERVICE_CONFIG.orchestrator.serviceConnect.previewAliases[slot]
  console.log(
    `Moving orchestrator slot ${slot} (${serviceName}) to preview alias ${previewAlias}.`,
  )
  updateServiceConnectConfiguration(
    region,
    cluster,
    serviceName,
    buildOrchestratorPreviewServiceConnectConfiguration(namespace, slot),
  )
}

export function resolveSlotContext(region, cluster, service, albContext) {
  const blueServiceName = resolveBlueServiceName(region, cluster, service)
  const greenServiceName = resolveGreenServiceName(service)
  const targetGroups = ensureTargetGroupPair(region, service, albContext.vpcId)
  ensureTargetGroupsAttachedToAlb(region, service, albContext, targetGroups)
  const activeSlot = determineActiveSlot(service, albContext, targetGroups)

  const slotByName = {
    blue: {
      slot: ACTIVE_SLOT.blue,
      serviceName: blueServiceName,
      targetGroupArn: targetGroups.blue.TargetGroupArn,
      targetGroupName: targetGroups.blue.TargetGroupName,
    },
    green: {
      slot: ACTIVE_SLOT.green,
      serviceName: greenServiceName,
      targetGroupArn: targetGroups.green.TargetGroupArn,
      targetGroupName: targetGroups.green.TargetGroupName,
    },
  }

  const inactiveSlot =
    activeSlot === ACTIVE_SLOT.blue ? ACTIVE_SLOT.green : ACTIVE_SLOT.blue
  const active = slotByName[activeSlot]
  const inactive = slotByName[inactiveSlot]

  return {
    blueServiceName,
    greenServiceName,
    targetGroups,
    activeSlot,
    active,
    inactive,
  }
}

export function resolveOrchestratorSlotContext(region, cluster) {
  const blueServiceName = resolveBlueServiceName(region, cluster, 'orchestrator')
  const greenServiceName = resolveGreenServiceName('orchestrator')
  const blueService = describeService(region, cluster, blueServiceName)
  const greenService = describeService(region, cluster, greenServiceName)
  const stableAlias = SERVICE_CONFIG.orchestrator.serviceConnect.stableAlias
  const blueHasStableAlias = serviceHasServiceConnectAlias(
    blueService,
    stableAlias,
  )
  const greenHasStableAlias = serviceHasServiceConnectAlias(
    greenService,
    stableAlias,
  )
  const blueRunning = Number(blueService?.runningCount ?? 0)
  const greenRunning = Number(greenService?.runningCount ?? 0)
  const blueDesired = Number(blueService?.desiredCount ?? 0)
  const greenDesired = Number(greenService?.desiredCount ?? 0)

  let activeSlot = ACTIVE_SLOT.blue
  if (greenHasStableAlias && (greenRunning > 0 || greenDesired > 0)) {
    activeSlot = ACTIVE_SLOT.green
  } else if (blueHasStableAlias && (blueRunning > 0 || blueDesired > 0)) {
    activeSlot = ACTIVE_SLOT.blue
  } else if (greenRunning > blueRunning || greenDesired > blueDesired) {
    activeSlot = ACTIVE_SLOT.green
  }

  const slotByName = {
    blue: {
      slot: ACTIVE_SLOT.blue,
      serviceName: blueServiceName,
      hostName:
        activeSlot === ACTIVE_SLOT.blue
          ? stableAlias
          : SERVICE_CONFIG.orchestrator.slotHostNames.blue,
    },
    green: {
      slot: ACTIVE_SLOT.green,
      serviceName: greenServiceName,
      hostName:
        activeSlot === ACTIVE_SLOT.green
          ? stableAlias
          : SERVICE_CONFIG.orchestrator.slotHostNames.green,
    },
  }

  const inactiveSlot =
    activeSlot === ACTIVE_SLOT.blue ? ACTIVE_SLOT.green : ACTIVE_SLOT.blue

  return {
    blueServiceName,
    greenServiceName,
    activeSlot,
    active: slotByName[activeSlot],
    inactive: slotByName[inactiveSlot],
  }
}

export function printBlueGreenPlan(serviceContexts) {
  console.log('Resolved blue/green slots:')
  for (const [service, context] of Object.entries(serviceContexts)) {
    if (service === 'orchestrator') {
      console.log(
        `  ${service}: active=${context.active.slot} (${context.active.serviceName} -> ${context.active.hostName}), inactive=${context.inactive.slot} (${context.inactive.serviceName} -> ${context.inactive.hostName})`,
      )
      continue
    }

    console.log(
      `  ${service}: active=${context.active.slot} (${context.active.serviceName} -> ${context.active.targetGroupName}), inactive=${context.inactive.slot} (${context.inactive.serviceName} -> ${context.inactive.targetGroupName})`,
    )
  }
}

export function getDesiredCountForActiveService(region, cluster, serviceName) {
  const service = describeService(region, cluster, serviceName)
  if (!service) {
    throw new Error(`Service ${serviceName} was not found.`)
  }

  return Number(service.desiredCount ?? 0)
}
