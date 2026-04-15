import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { getRepoRoot } from './common.mjs'

const repoRoot = getRepoRoot(import.meta.url)
const allowContract = process.argv.includes('--allow-contract')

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

const schemaRoots = [
  path.join(repoRoot, 'prisma', 'main', 'migrations'),
  path.join(repoRoot, 'prisma', 'judge', 'migrations'),
]

const findings = []

for (const schemaRoot of schemaRoots) {
  if (!existsSync(schemaRoot)) {
    continue
  }

  const migrations = readdirSync(schemaRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(schemaRoot, entry.name, 'migration.sql'))
    .filter((filePath) => existsSync(filePath))

  for (const migrationPath of migrations) {
    const sql = readFileSync(migrationPath, 'utf8')
    const lines = sql.split(/\r?\n/)

    lines.forEach((line, index) => {
      if (riskyPatterns.some((pattern) => pattern.test(line))) {
        findings.push({
          migrationPath: path.relative(repoRoot, migrationPath),
          lineNumber: index + 1,
          line: line.trim(),
        })
      }
    })
  }
}

if (findings.length === 0) {
  console.log('No contract migration patterns were detected.')
  process.exit(0)
}

console.error('Contract migration patterns detected:')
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
