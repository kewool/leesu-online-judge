import 'dotenv/config';

import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PrismaClient, ProblemJudgeDataStatus } from '@prisma/client';
import JSZip from 'jszip';

const dryRun = hasFlag('--dry-run');
const problemNumber = getNumberOption('--problem-number');
const skipIfUnconfigured = hasFlag('--skip-if-unconfigured');

const requiredEnv = ['MAIN_DATABASE_URL', 'S3_BUCKET_PROBLEMS', 'S3_REGION'];
const missingEnv = requiredEnv.filter((name) => !process.env[name]);
if (missingEnv.length > 0) {
  const message = `Skipping problem manifest subtask migration because ${missingEnv.join(', ')} is not set.`;
  if (skipIfUnconfigured) {
    console.log(message);
    process.exit(0);
  }
  throw new Error(message);
}

const prisma = new PrismaClient();
const s3 = new S3Client({
  region: process.env.S3_REGION,
  endpoint: process.env.S3_ENDPOINT || undefined,
  forcePathStyle: parseBoolean(process.env.S3_FORCE_PATH_STYLE, false),
  ...(process.env.S3_ACCESS_KEY && process.env.S3_SECRET_KEY
    ? {
        credentials: {
          accessKeyId: process.env.S3_ACCESS_KEY,
          secretAccessKey: process.env.S3_SECRET_KEY,
        },
      }
    : {}),
});

const bucket = process.env.S3_BUCKET_PROBLEMS;

try {
  const problems = await prisma.problem.findMany({
    where: {
      judgeDataStatus: ProblemJudgeDataStatus.READY,
      ...(problemNumber ? { number: problemNumber } : {}),
    },
    select: {
      number: true,
      title: true,
      bundleManifestKey: true,
      testcaseBundleKey: true,
    },
    orderBy: { number: 'asc' },
  });

  let migrated = 0;
  let unchanged = 0;

  for (const problem of problems) {
    const label = `#${problem.number} ${problem.title}`;
    const manifestText = await getObjectText(problem.bundleManifestKey);
    const manifest = parseManifest(manifestText, label);
    const nextManifest = migrateManifest(manifest, label);
    const nextManifestText = JSON.stringify(nextManifest, null, 2);

    if (jsonEquivalent(manifest, nextManifest)) {
      unchanged += 1;
      console.log(`${label}: already migrated`);
      continue;
    }

    if (dryRun) {
      migrated += 1;
      console.log(`${label}: would migrate`);
      continue;
    }

    await putObjectText(
      problem.bundleManifestKey,
      nextManifestText,
      'application/json; charset=utf-8',
    );
    await rewriteBundleManifest(problem.testcaseBundleKey, nextManifestText, label);
    migrated += 1;
    console.log(`${label}: migrated`);
  }

  console.log(
    `Problem manifest subtask migration complete. migrated=${migrated}, unchanged=${unchanged}, total=${problems.length}${dryRun ? ', dryRun=true' : ''}`,
  );
} finally {
  await prisma.$disconnect();
}

function migrateManifest(manifest, label) {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error(`${label}: manifest must be an object.`);
  }
  if (!Array.isArray(manifest.cases) || manifest.cases.length === 0) {
    throw new Error(`${label}: manifest must contain at least one case.`);
  }

  const cases = manifest.cases.map((testcase, index) => {
    if (!testcase || typeof testcase !== 'object') {
      throw new Error(`${label}: case ${index + 1} must be an object.`);
    }
    const caseIndex = testcase.index;
    if (!Number.isSafeInteger(caseIndex)) {
      throw new Error(`${label}: case ${index + 1} index must be an integer.`);
    }
    return testcase;
  });
  const caseIndexes = cases.map((testcase) => testcase.index);
  const uniqueCaseIndexes = new Set(caseIndexes);
  if (uniqueCaseIndexes.size !== caseIndexes.length) {
    throw new Error(`${label}: manifest contains duplicate case indexes.`);
  }

  const subtasks = normalizeManifestSubtasks(manifest, caseIndexes, label);
  const representativeScores = buildRepresentativeCaseScores(subtasks, uniqueCaseIndexes);

  return {
    ...manifest,
    version: 2,
    cases: cases.map((testcase) => ({
      ...testcase,
      score: representativeScores.get(testcase.index) ?? 0,
    })),
    subtasks,
  };
}

function normalizeManifestSubtasks(manifest, caseIndexes, label) {
  if (manifest.subtasks === undefined || manifest.subtasks === null) {
    return [
      {
        index: 1,
        title: '전체',
        score: 100,
        caseIndexes: [...caseIndexes],
      },
    ];
  }

  if (!Array.isArray(manifest.subtasks) || manifest.subtasks.length === 0) {
    throw new Error(`${label}: subtasks must be a non-empty array.`);
  }

  const validCaseIndexes = new Set(caseIndexes);
  const seen = new Map();

  return manifest.subtasks.map((subtask, index) => {
    if (!subtask || typeof subtask !== 'object') {
      throw new Error(`${label}: subtask ${index + 1} must be an object.`);
    }
    if (!Number.isSafeInteger(subtask.score) || subtask.score < 1) {
      throw new Error(`${label}: subtask ${index + 1} score must be a positive integer.`);
    }
    if (!Array.isArray(subtask.caseIndexes) || subtask.caseIndexes.length === 0) {
      throw new Error(`${label}: subtask ${index + 1} must contain caseIndexes.`);
    }

    const normalizedCaseIndexes = subtask.caseIndexes.map((caseIndex) => {
      if (!Number.isSafeInteger(caseIndex) || !validCaseIndexes.has(caseIndex)) {
        throw new Error(`${label}: subtask ${index + 1} references missing case ${caseIndex}.`);
      }
      const previous = seen.get(caseIndex);
      if (previous !== undefined) {
        throw new Error(
          `${label}: case ${caseIndex} is assigned to both subtask ${previous} and subtask ${index + 1}.`,
        );
      }
      seen.set(caseIndex, index + 1);
      return caseIndex;
    });

    return {
      index: Number.isSafeInteger(subtask.index) ? subtask.index : index + 1,
      ...(typeof subtask.title === 'string' && subtask.title.trim()
        ? { title: subtask.title.trim() }
        : {}),
      score: subtask.score,
      caseIndexes: normalizedCaseIndexes,
    };
  }).map((subtask, index, subtasks) => {
    if (index !== subtasks.length - 1) {
      return subtask;
    }

    const missing = caseIndexes.find((caseIndex) => !seen.has(caseIndex));
    if (missing !== undefined) {
      throw new Error(`${label}: case ${missing} is not assigned to any subtask.`);
    }
    return subtask;
  });
}

function buildRepresentativeCaseScores(subtasks, validCaseIndexes) {
  const scores = new Map();
  for (const subtask of subtasks) {
    const representativeCaseIndex = [...subtask.caseIndexes]
      .filter((caseIndex) => validCaseIndexes.has(caseIndex))
      .sort((left, right) => left - right)
      .at(-1);
    if (representativeCaseIndex !== undefined) {
      scores.set(
        representativeCaseIndex,
        (scores.get(representativeCaseIndex) ?? 0) + subtask.score,
      );
    }
  }
  return scores;
}

async function rewriteBundleManifest(key, manifestText, label) {
  const bundle = await getObjectBuffer(key);
  const zip = await JSZip.loadAsync(bundle);
  zip.file('manifest.json', manifestText);
  const nextBundle = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });
  await putObjectBuffer(key, nextBundle, 'application/zip');
  console.log(`${label}: bundle manifest updated`);
}

async function getObjectText(key) {
  const response = await s3.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
    }),
  );
  if (!response.Body) {
    throw new Error(`S3 object has no body: ${key}`);
  }
  return response.Body.transformToString();
}

async function getObjectBuffer(key) {
  const response = await s3.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
    }),
  );
  if (!response.Body) {
    throw new Error(`S3 object has no body: ${key}`);
  }
  return Buffer.from(await response.Body.transformToByteArray());
}

async function putObjectText(key, body, contentType) {
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
}

async function putObjectBuffer(key, body, contentType) {
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
}

function parseManifest(text, label) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label}: manifest JSON parse failed: ${error.message}`);
  }
}

function jsonEquivalent(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function hasFlag(flag) {
  return process.argv.includes(flag);
}

function getNumberOption(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) {
    return null;
  }
  const value = Number(process.argv[index + 1]);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}

function parseBoolean(value, defaultValue) {
  if (value === undefined || value === null || value === '') {
    return defaultValue;
  }
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}
