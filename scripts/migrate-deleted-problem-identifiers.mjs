import 'dotenv/config';

import { PrismaClient } from '@prisma/client';

const dryRun = hasFlag('--dry-run');
const skipIfUnconfigured = hasFlag('--skip-if-unconfigured');

if (!process.env.MAIN_DATABASE_URL) {
  const message =
    'Skipping deleted problem identifier migration because MAIN_DATABASE_URL is not set.';
  if (skipIfUnconfigured) {
    console.log(message);
    process.exit(0);
  }
  throw new Error(message);
}

const prisma = new PrismaClient();

try {
  const deletedProblems = await prisma.problem.findMany({
    where: {
      deletedAt: {
        not: null,
      },
      OR: [
        {
          number: {
            gt: 0,
          },
        },
        {
          trackNumber: {
            gt: 0,
          },
        },
        {
          NOT: {
            title: {
              startsWith: '__deleted_problem_',
            },
          },
        },
      ],
    },
    select: {
      id: true,
      number: true,
      track: true,
      trackNumber: true,
      title: true,
    },
    orderBy: [{ track: 'asc' }, { number: 'asc' }, { createdAt: 'asc' }],
  });

  if (deletedProblems.length === 0) {
    console.log('Deleted problem identifier migration complete. changed=0');
  } else {
    const usedNumbers = new Set(
      (
        await prisma.problem.findMany({
          where: {
            number: {
              lt: 0,
            },
          },
          select: {
            number: true,
          },
        })
      ).map((problem) => problem.number),
    );
    const usedTrackNumbersByTrack = new Map();

    for (const row of await prisma.problem.findMany({
      where: {
        trackNumber: {
          lt: 0,
        },
      },
      select: {
        track: true,
        trackNumber: true,
      },
    })) {
      const set = usedTrackNumbersByTrack.get(row.track) ?? new Set();
      set.add(row.trackNumber);
      usedTrackNumbersByTrack.set(row.track, set);
    }

    let changed = 0;

    for (const problem of deletedProblems) {
      const nextNumber =
        problem.number > 0 ? takeNextNegative(usedNumbers) : problem.number;
      const trackNumbers =
        usedTrackNumbersByTrack.get(problem.track) ?? new Set();
      usedTrackNumbersByTrack.set(problem.track, trackNumbers);
      const nextTrackNumber =
        problem.trackNumber > 0
          ? takeNextNegative(trackNumbers)
          : problem.trackNumber;
      const nextTitle = problem.title.startsWith('__deleted_problem_')
        ? problem.title
        : `__deleted_problem_${Math.abs(problem.number)}_${problem.id}`;

      if (
        nextNumber === problem.number &&
        nextTrackNumber === problem.trackNumber &&
        nextTitle === problem.title
      ) {
        continue;
      }

      changed += 1;
      const label = `${problem.id} number=${problem.number}->${nextNumber} trackNumber=${problem.trackNumber}->${nextTrackNumber}`;
      if (dryRun) {
        console.log(`would migrate deleted problem ${label}`);
        continue;
      }

      await prisma.problem.update({
        where: {
          id: problem.id,
        },
        data: {
          number: nextNumber,
          trackNumber: nextTrackNumber,
          title: nextTitle,
        },
      });
      console.log(`migrated deleted problem ${label}`);
    }

    console.log(
      `Deleted problem identifier migration complete. changed=${changed}${dryRun ? ', dryRun=true' : ''}`,
    );
  }
} finally {
  await prisma.$disconnect();
}

function takeNextNegative(used) {
  let next = -1;
  while (used.has(next)) {
    next -= 1;
  }
  used.add(next);
  return next;
}

function hasFlag(flag) {
  return process.argv.includes(flag);
}
