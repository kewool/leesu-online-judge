import { execFileSync } from 'node:child_process'

const allowContract = hasFlag('--allow-contract')

run(process.execPath, [
  'scripts/deploy/check-migration-safety.mjs',
  ...(allowContract ? ['--allow-contract'] : []),
])

const migratedSchemas = [
  migrateIfConfigured('main', 'MAIN_DATABASE_URL', 'prisma/main/schema.prisma'),
  migrateIfConfigured('judge', 'JUDGE_DATABASE_URL', 'prisma/judge/schema.prisma'),
].filter(Boolean)

if (migratedSchemas.length === 0) {
  throw new Error('No database URL was configured for migrations.')
}

migrateProblemManifestsIfConfigured()
migrateLanguageKeyProblemManifestsIfConfigured()
migrateDeletedProblemIdentifiersIfConfigured()
migrateProblemSourcesIfConfigured()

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

function resolveNpx() {
  return process.platform === 'win32' ? 'npx.cmd' : 'npx'
}

function migrateIfConfigured(name, envVar, schemaPath) {
  if (!process.env[envVar]) {
    console.log(`[${name}] Skipping Prisma migrate deploy because ${envVar} is not set.`)
    return false
  }

  run(resolveNpx(), ['prisma', 'migrate', 'deploy', '--schema', schemaPath])
  return true
}

function migrateProblemManifestsIfConfigured() {
  const requiredEnv = ['MAIN_DATABASE_URL', 'S3_BUCKET_PROBLEMS', 'S3_REGION']
  const missing = requiredEnv.filter((name) => !process.env[name])
  if (missing.length > 0) {
    console.log(
      `[problem-manifests] Skipping subtask manifest migration because ${missing.join(', ')} is not set.`,
    )
    return false
  }

  run(process.execPath, ['scripts/migrate-problem-manifests-to-subtasks.mjs'])
  return true
}

function migrateLanguageKeyProblemManifestsIfConfigured() {
  const requiredEnv = ['MAIN_DATABASE_URL', 'S3_BUCKET_PROBLEMS', 'S3_REGION']
  const missing = requiredEnv.filter((name) => !process.env[name])
  if (missing.length > 0) {
    console.log(
      `[problem-manifests-language-keys] Skipping Node language key manifest migration because ${missing.join(', ')} is not set.`,
    )
    return false
  }

  run(process.execPath, ['scripts/migrate-language-keys-in-problem-manifests.mjs'])
  return true
}

function migrateDeletedProblemIdentifiersIfConfigured() {
  if (!process.env.MAIN_DATABASE_URL) {
    console.log('[deleted-problem-identifiers] Skipping migration because MAIN_DATABASE_URL is not set.')
    return false
  }

  run(process.execPath, ['scripts/migrate-deleted-problem-identifiers.mjs'])
  return true
}

function migrateProblemSourcesIfConfigured() {
  if (!process.env.MAIN_DATABASE_URL) {
    console.log('[problem-sources] Skipping migration because MAIN_DATABASE_URL is not set.')
    return false
  }

  run(process.execPath, ['scripts/migrate-problem-sources.mjs'])
  return true
}

function run(command, args) {
  execFileSync(command, args, {
    stdio: 'inherit',
    env: {
      ...process.env,
      PRISMA_HIDE_UPDATE_MESSAGE: '1',
    },
  })
}
