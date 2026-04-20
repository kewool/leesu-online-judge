import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { PrismaClient as MainPrismaClient } from '@prisma/client'
import { getRepoRoot } from './common.mjs'

const repoRoot = getRepoRoot(import.meta.url)
const allowContract = hasFlag('--allow-contract')

const riskyPatterns = [
  /drop\s+table/i,
  /drop\s+column/i,
  /drop\s+index/i,
  /drop\s+constraint/i,
  /drop\s+type/i,
  /rename\s+column/i,
  /rename\s+to/i,
  /alter\s+column[\s\S]*set\s+not\s+null/i,
  /alter\s+column[\s\S]*type\s+/i,
]

const schemas = [
  {
    name: 'main',
    envVar: 'MAIN_DATABASE_URL',
    migrationsRoot: path.join(repoRoot, 'prisma', 'main', 'migrations'),
    createClient: () =>
      new MainPrismaClient({
        datasources: {
          db: {
            url: process.env.MAIN_DATABASE_URL,
          },
        },
      }),
  },
  {
    name: 'judge',
    envVar: 'JUDGE_DATABASE_URL',
    migrationsRoot: path.join(repoRoot, 'prisma', 'judge', 'migrations'),
    createClient: async () => {
      const { PrismaClient } = await import('../../packages/generated/judge-client/index.js')
      return new PrismaClient({
        datasources: {
          db: {
            url: process.env.JUDGE_DATABASE_URL,
          },
        },
      })
    },
  },
]

const findings = []

for (const schema of schemas) {
  if (!existsSync(schema.migrationsRoot)) {
    continue
  }

  if (!process.env[schema.envVar]) {
    console.log(`[${schema.name}] Skipping migration safety check because ${schema.envVar} is not set.`)
    continue
  }

  const appliedMigrations = await getAppliedMigrationNames(schema)
  const migrations = readdirSync(schema.migrationsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      name: entry.name,
      migrationPath: path.join(schema.migrationsRoot, entry.name, 'migration.sql'),
    }))
    .filter((migration) => existsSync(migration.migrationPath))
    .filter((migration) => !appliedMigrations.has(migration.name))

  console.log(`[${schema.name}] Checking ${migrations.length} unapplied migration(s).`)

  for (const migration of migrations) {
    const sql = readFileSync(migration.migrationPath, 'utf8')
    const lines = sql.split(/\r?\n/)

    lines.forEach((line, index) => {
      if (riskyPatterns.some((pattern) => pattern.test(line))) {
        findings.push({
          migrationPath: path.relative(repoRoot, migration.migrationPath),
          lineNumber: index + 1,
          line: line.trim(),
        })
      }
    })
  }
}

if (findings.length === 0) {
  console.log('No contract migration patterns were detected in unapplied migrations.')
  process.exit(0)
}

console.error('Contract migration patterns detected in unapplied migrations:')
for (const finding of findings) {
  console.error(`- ${finding.migrationPath}:${finding.lineNumber} ${finding.line}`)
}

if (allowContract) {
  console.error('Continuing because --allow-contract was provided.')
  process.exit(0)
}

console.error(
  'Automatic zero-downtime rollout only allows expand migrations. Split destructive changes into a later contract deploy or rerun with --allow-contract.',
)
process.exit(1)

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

async function getAppliedMigrationNames(schema) {
  const databaseUrl = process.env[schema.envVar]
  if (!databaseUrl) {
    return new Set()
  }

  const client = await schema.createClient()

  try {
    const rows = await client.$queryRawUnsafe(
      'SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
    )
    return new Set(rows.map((row) => String(row.migration_name)))
  } catch (error) {
    if (isMissingMigrationsTableError(error)) {
      return new Set()
    }
    throw error
  } finally {
    await client.$disconnect()
  }
}

function isMissingMigrationsTableError(error) {
  const code = error?.code ?? error?.meta?.code
  const message = String(error?.message ?? '')
  return code === '42P01' || message.includes('_prisma_migrations')
}
