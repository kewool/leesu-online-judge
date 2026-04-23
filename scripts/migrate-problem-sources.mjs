import 'dotenv/config'

import { Prisma, PrismaClient } from '@prisma/client'

const PLACEHOLDER_SOURCES = ['LOJ Original', 'LOJ Special Judge', 'LOJ AI/ML']

const dryRun = hasFlag('--dry-run')
const skipIfUnconfigured = hasFlag('--skip-if-unconfigured')

if (!process.env.MAIN_DATABASE_URL) {
  const message = 'Skipping problem source migration because MAIN_DATABASE_URL is not set.'
  if (skipIfUnconfigured) {
    console.log(message)
    process.exit(0)
  }
  throw new Error(message)
}

const prisma = new PrismaClient()

try {
  const candidates = await prisma.problem.findMany({
    where: {
      OR: [
        { source: { in: PLACEHOLDER_SOURCES } },
        { source: '' },
      ],
    },
    select: {
      number: true,
      title: true,
      source: true,
    },
    orderBy: { number: 'asc' },
  })

  const whitespaceOnlyCountResult = await prisma.$queryRaw`
    SELECT COUNT(*)::bigint AS count
      FROM "Problem"
     WHERE "source" IS NOT NULL
       AND BTRIM("source") = ''
       AND "source" <> ''
  `
  const whitespaceOnlyCount = Number(whitespaceOnlyCountResult[0]?.count ?? 0)
  const targetCount = candidates.length + whitespaceOnlyCount

  if (targetCount === 0) {
    console.log('Problem source migration: nothing to update.')
    process.exit(0)
  }

  console.log(`Problem source migration target count: ${targetCount}`)
  for (const problem of candidates) {
    console.log(`#${problem.number} ${problem.title}: ${JSON.stringify(problem.source)}`)
  }
  if (whitespaceOnlyCount > 0) {
    console.log(`Whitespace-only source rows: ${whitespaceOnlyCount}`)
  }

  if (dryRun) {
    console.log('Problem source migration dry-run complete.')
    process.exit(0)
  }

  const updated = await prisma.$executeRaw(
    Prisma.sql`UPDATE "Problem"
               SET "source" = NULL
               WHERE "source" IN (${Prisma.join(PLACEHOLDER_SOURCES)})
                  OR ("source" IS NOT NULL AND BTRIM("source") = '')`,
  )

  console.log(`Problem source migration complete. updated=${updated}`)
} finally {
  await prisma.$disconnect()
}

function hasFlag(flag) {
  return process.argv.includes(flag)
}
