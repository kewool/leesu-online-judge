import 'dotenv/config';

import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PrismaClient } from '@prisma/client';
import JSZip from 'jszip';

const dryRun = hasFlag('--dry-run');
const problemNumber = getNumberOption('--problem-number');
const skipIfUnconfigured = hasFlag('--skip-if-unconfigured');
const LANGUAGE_KEY_RENAMES = new Map([
  ['javascript', 'node22'],
  ['typescript', 'typescript-node22'],
]);
const CANONICAL_LANGUAGE_KEYS = [...new Set(LANGUAGE_KEY_RENAMES.values())];

const requiredEnv = ['MAIN_DATABASE_URL', 'S3_BUCKET_PROBLEMS', 'S3_REGION'];
const missingEnv = requiredEnv.filter((name) => !process.env[name]);
if (missingEnv.length > 0) {
  const message = `Skipping Node language key manifest migration because ${missingEnv.join(', ')} is not set.`;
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
  const artifactMigrations = await migrateCheckerArtifacts();
  const revisions = await prisma.problemJudgeRevision.findMany({
    where: {
      ...(problemNumber ? { problem: { number: problemNumber } } : {}),
    },
    select: {
      id: true,
      revisionNumber: true,
      storageManifestKey: true,
      storageBundleKey: true,
      problem: {
        select: {
          number: true,
          title: true,
        },
      },
    },
    orderBy: [{ problem: { number: 'asc' } }, { revisionNumber: 'asc' }],
  });

  const seenManifestKeys = new Set();
  const seenBundleKeys = new Set();
  let migratedManifests = 0;
  let migratedBundles = 0;
  let unchangedManifests = 0;
  let unchangedBundles = 0;

  for (const revision of revisions) {
    const label = `#${revision.problem.number} ${revision.problem.title} rev ${revision.revisionNumber}`;

    if (revision.storageManifestKey && !seenManifestKeys.has(revision.storageManifestKey)) {
      seenManifestKeys.add(revision.storageManifestKey);
      const changed = await migrateManifestObject(
        revision.storageManifestKey,
        label,
        artifactMigrations,
      );
      if (changed) {
        migratedManifests += 1;
      } else {
        unchangedManifests += 1;
      }
    }

    if (revision.storageBundleKey && !seenBundleKeys.has(revision.storageBundleKey)) {
      seenBundleKeys.add(revision.storageBundleKey);
      const changed = await migrateBundleManifest(
        revision.storageBundleKey,
        label,
        artifactMigrations,
      );
      if (changed) {
        migratedBundles += 1;
      } else {
        unchangedBundles += 1;
      }
    }
  }

  console.log(
    [
      'Node language key S3 manifest migration complete.',
      `manifestChanged=${migratedManifests}`,
      `manifestUnchanged=${unchangedManifests}`,
      `bundleChanged=${migratedBundles}`,
      `bundleUnchanged=${unchangedBundles}`,
      `checkerArtifactsChanged=${artifactMigrations.size}`,
      `revisions=${revisions.length}`,
      dryRun ? 'dryRun=true' : null,
    ]
      .filter(Boolean)
      .join(' '),
  );
} finally {
  await prisma.$disconnect();
}

async function migrateCheckerArtifacts() {
  const builds = await prisma.checkerBuild.findMany({
    where: {
      languageKey: { in: CANONICAL_LANGUAGE_KEYS },
      artifactKey: { not: null },
      artifactSha256: { not: null },
    },
    select: {
      id: true,
      checkerSpecHash: true,
      languageKey: true,
      toolchainFingerprint: true,
      artifactKey: true,
      artifactSha256: true,
    },
    orderBy: { id: 'asc' },
  });

  const migrations = new Map();
  const toolchainFingerprints = new Map();

  for (const build of builds) {
    if (!build.artifactKey) {
      continue;
    }

    const artifactBuffer = await getObjectBuffer(build.artifactKey);
    const archive = readCheckerArtifactArchive(artifactBuffer);
    const nextLanguageKey = renameLanguageKey(archive.metadata?.languageKey);
    if (!nextLanguageKey) {
      continue;
    }

    const toolchainFingerprint = await fetchToolchainFingerprintCached(
      nextLanguageKey,
      toolchainFingerprints,
    );
    const nextMetadata = {
      ...archive.metadata,
      languageKey: nextLanguageKey,
      toolchainFingerprint,
    };
    const nextArtifactBuffer = writeCheckerArtifactArchive(archive.entries, nextMetadata);
    const nextArtifactSha256 = sha256Hex(nextArtifactBuffer);
    const nextArtifactKey = [
      'judge-checkers',
      build.checkerSpecHash,
      `${toolchainFingerprint}.tar.gz`,
    ].join('/');

    if (dryRun) {
      migrations.set(build.artifactKey, {
        checkerBuildId: build.id,
        artifactKey: nextArtifactKey,
        artifactSha256: nextArtifactSha256,
      });
      console.log(
        `checker build ${build.id}: would migrate ${archive.metadata.languageKey} artifact ${build.artifactKey}`,
      );
      continue;
    }

    const existing = await prisma.checkerBuild.findUnique({
      where: {
        checkerSpecHash_toolchainFingerprint: {
          checkerSpecHash: build.checkerSpecHash,
          toolchainFingerprint,
        },
      },
      select: {
        id: true,
        artifactKey: true,
        artifactSha256: true,
      },
    });

    if (existing && existing.id !== build.id) {
      if (!existing.artifactKey || !existing.artifactSha256) {
        await putObjectBuffer(nextArtifactKey, nextArtifactBuffer, 'application/gzip');
        await prisma.checkerBuild.update({
          where: { id: existing.id },
          data: {
            languageKey: nextLanguageKey,
            artifactKey: nextArtifactKey,
            artifactSha256: nextArtifactSha256,
            artifactSizeBytes: nextArtifactBuffer.length,
          },
        });
      }
      await prisma.problemJudgeRevision.updateMany({
        where: { checkerBuildId: build.id },
        data: { checkerBuildId: existing.id },
      });
      migrations.set(build.artifactKey, {
        checkerBuildId: existing.id,
        artifactKey: existing.artifactKey || nextArtifactKey,
        artifactSha256: existing.artifactSha256 || nextArtifactSha256,
      });
      console.log(`checker build ${build.id}: reused migrated artifact from ${existing.id}`);
      continue;
    }

    await putObjectBuffer(nextArtifactKey, nextArtifactBuffer, 'application/gzip');
    await prisma.checkerBuild.update({
      where: { id: build.id },
      data: {
        toolchainFingerprint,
        languageKey: nextLanguageKey,
        artifactKey: nextArtifactKey,
        artifactSha256: nextArtifactSha256,
        artifactSizeBytes: nextArtifactBuffer.length,
      },
    });
    migrations.set(build.artifactKey, {
      checkerBuildId: build.id,
      artifactKey: nextArtifactKey,
      artifactSha256: nextArtifactSha256,
    });
    console.log(`checker build ${build.id}: migrated artifact ${build.artifactKey}`);
  }

  return migrations;
}

async function migrateManifestObject(key, label, artifactMigrations) {
  const manifestText = await getObjectText(key);
  const manifest = parseManifest(manifestText, `${label} manifest`);
  const nextManifest = migrateManifest(manifest, artifactMigrations);
  if (jsonEquivalent(manifest, nextManifest)) {
    console.log(`${label}: manifest already uses canonical language keys`);
    return false;
  }

  if (dryRun) {
    console.log(`${label}: would migrate manifest ${key}`);
    return true;
  }

  await putObjectText(key, JSON.stringify(nextManifest, null, 2), 'application/json; charset=utf-8');
  console.log(`${label}: migrated manifest ${key}`);
  return true;
}

async function migrateBundleManifest(key, label, artifactMigrations) {
  const bundle = await getObjectBuffer(key);
  const zip = await JSZip.loadAsync(bundle);
  const manifestEntry = zip.file('manifest.json');
  if (!manifestEntry) {
    throw new Error(`${label}: bundle ${key} does not contain manifest.json.`);
  }

  const manifestText = await manifestEntry.async('string');
  const manifest = parseManifest(manifestText, `${label} bundle manifest`);
  const nextManifest = migrateManifest(manifest, artifactMigrations);
  if (jsonEquivalent(manifest, nextManifest)) {
    console.log(`${label}: bundle already uses canonical language keys`);
    return false;
  }

  if (dryRun) {
    console.log(`${label}: would migrate bundle ${key}`);
    return true;
  }

  zip.file('manifest.json', JSON.stringify(nextManifest, null, 2));
  const nextBundle = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });
  await putObjectBuffer(key, nextBundle, 'application/zip');
  console.log(`${label}: migrated bundle ${key}`);
  return true;
}

function migrateManifest(manifest, artifactMigrations) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return manifest;
  }

  const nextManifest = { ...manifest };
  const checker = manifest.checker;
  if (checker && typeof checker === 'object' && !Array.isArray(checker)) {
    const nextChecker = { ...checker };
    nextChecker.languageKey = renameLanguageKey(nextChecker.languageKey) ?? nextChecker.languageKey;
    nextChecker.language = renameLanguageKey(nextChecker.language) ?? nextChecker.language;
    const artifactMigration =
      typeof nextChecker.artifactKey === 'string'
        ? artifactMigrations.get(nextChecker.artifactKey)
        : null;
    if (artifactMigration) {
      nextChecker.checkerBuildId = artifactMigration.checkerBuildId;
      nextChecker.artifactKey = artifactMigration.artifactKey;
      nextChecker.artifactSha256 = artifactMigration.artifactSha256;
    }
    nextManifest.checker = nextChecker;
  }
  return nextManifest;
}

function renameLanguageKey(languageKey) {
  if (typeof languageKey !== 'string') {
    return null;
  }
  return LANGUAGE_KEY_RENAMES.get(languageKey) ?? null;
}

async function fetchToolchainFingerprintCached(languageKey, cache) {
  let fingerprint = cache.get(languageKey);
  if (!fingerprint) {
    fingerprint = await fetchToolchainFingerprint(languageKey);
    cache.set(languageKey, fingerprint);
  }
  return fingerprint;
}

async function fetchToolchainFingerprint(languageKey) {
  const baseUrl = firstFastRunnerUrl();
  if (!baseUrl) {
    throw new Error(
      'FAST_RUNNER_URL or FAST_RUNNER_URLS is required to migrate existing checker artifacts.',
    );
  }

  const response = await fetch(
    `${stripTrailingSlash(baseUrl)}/v1/checkers/toolchains/${encodeURIComponent(languageKey)}`,
    {
      headers: {
        Accept: 'application/json',
        ...(process.env.FAST_RUNNER_AUTH_TOKEN
          ? { 'X-Fast-Runner-Token': process.env.FAST_RUNNER_AUTH_TOKEN }
          : {}),
      },
    },
  );
  if (!response.ok) {
    throw new Error(
      `Failed to read ${languageKey} checker toolchain from fast runner: ${response.status} ${await response.text()}`,
    );
  }
  const body = await response.json();
  if (!body || typeof body.toolchainFingerprint !== 'string') {
    throw new Error(`Fast runner ${languageKey} checker toolchain response is missing toolchainFingerprint.`);
  }
  return body.toolchainFingerprint;
}

function readCheckerArtifactArchive(buffer) {
  const tarBuffer = gunzipSync(buffer);
  const entries = [];
  let metadata = null;
  let offset = 0;

  while (offset + 512 <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + 512);
    if (isZeroBlock(header)) {
      break;
    }

    const size = parseTarOctal(header, 124, 12);
    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const path = prefix ? `${prefix}/${name}` : name;
    const typeflag = header[156] || 48;
    const contentStart = offset + 512;
    const contentEnd = contentStart + size;
    const content = Buffer.from(tarBuffer.subarray(contentStart, contentEnd));
    entries.push({
      header: Buffer.from(header),
      path,
      typeflag,
      content,
    });

    if (path === 'metadata.json') {
      metadata = JSON.parse(content.toString('utf8'));
    }

    offset = contentStart + Math.ceil(size / 512) * 512;
  }

  return { entries, metadata };
}

function writeCheckerArtifactArchive(entries, metadata) {
  const chunks = [];
  for (const entry of entries) {
    const content =
      entry.path === 'metadata.json'
        ? Buffer.from(`${JSON.stringify(metadata)}\n`, 'utf8')
        : entry.content;
    const header = Buffer.from(entry.header);
    writeTarOctal(header, 124, 12, content.length);
    writeTarChecksum(header);
    chunks.push(header, content, Buffer.alloc(paddedTarSize(content.length) - content.length));
  }
  chunks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(chunks));
}

function readTarString(header, offset, length) {
  const slice = header.subarray(offset, offset + length);
  const end = slice.indexOf(0);
  return slice.subarray(0, end === -1 ? slice.length : end).toString('utf8');
}

function parseTarOctal(header, offset, length) {
  const value = readTarString(header, offset, length).trim();
  return value ? Number.parseInt(value, 8) : 0;
}

function writeTarOctal(header, offset, length, value) {
  const text = value.toString(8).padStart(length - 1, '0');
  header.fill(0, offset, offset + length);
  header.write(text.slice(-(length - 1)), offset, length - 1, 'ascii');
}

function writeTarChecksum(header) {
  header.fill(32, 148, 156);
  let sum = 0;
  for (const byte of header) {
    sum += byte;
  }
  const text = sum.toString(8).padStart(6, '0');
  header.write(text, 148, 6, 'ascii');
  header[154] = 0;
  header[155] = 32;
}

function paddedTarSize(size) {
  return Math.ceil(size / 512) * 512;
}

function isZeroBlock(block) {
  return block.every((byte) => byte === 0);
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
    throw new Error(`${label}: JSON parse failed: ${error.message}`);
  }
}

function jsonEquivalent(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

function firstFastRunnerUrl() {
  const urls = [
    ...(process.env.FAST_RUNNER_URLS ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
    process.env.FAST_RUNNER_URL,
  ].filter(Boolean);
  return urls[0] ?? null;
}

function stripTrailingSlash(value) {
  return value.replace(/\/+$/, '');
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
