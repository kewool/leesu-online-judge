import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import dotenv from 'dotenv';
import JSZip from 'jszip';

const PROGRAM_ARTIFACT_METADATA_FILE = '.oj-internal.json';
const PROGRAM_COMPILE_ARTIFACT_VERSION = 'compile-artifact-v1';
const PROGRAM_RUN_MANY_RESULTS_VERSION = 'run-many-v1';
const RUN_ONLY_SOURCE_PLACEHOLDER = '// compile artifact reuse';
const DEFAULT_BASE_URL = 'http://127.0.0.1:2358';
const DEFAULT_POLL_INTERVAL_MS = 1000;
const DEFAULT_TIMEOUT_MS = 120000;
const DEFAULT_SIGNED_URL_TTL_SECONDS = 900;
const DEFAULT_SLEEP_THRESHOLD_SECONDS = 0.05;
const DEFAULT_CPP_LANGUAGE_QUERY = 'C++ (GCC 9.2.0)';
const DEFAULT_PYTHON_LANGUAGE_QUERY = 'Python (3.8.1)';
const DEFAULT_JAVA_LANGUAGE_QUERY = 'Java (OpenJDK';
const STATUS = {
  inQueue: 1,
  processing: 2,
  accepted: 3,
  timeLimitExceeded: 5,
  compilationError: 6,
  nzec: 11,
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');
const DEFAULT_ENV_FILE = path.join(REPO_ROOT, 'infra/judge0/.env');

async function main() {
  const options = parseArgs(process.argv.slice(2));
  loadEnvFile(options.envFile);

  const config = buildConfig(options);
  const presignS3 = createS3Client(config.s3Presign);
  const hostS3 = createS3Client(config.s3Host);
  const languages = await fetchLanguages(config);
  const languageIds = {
    cpp: resolveLanguageId(languages, options.languageId, options.languageQuery),
    python: resolveLanguageId(languages, null, DEFAULT_PYTHON_LANGUAGE_QUERY),
    java: resolveLanguageId(languages, null, DEFAULT_JAVA_LANGUAGE_QUERY),
  };

  console.log(
    `Resolved languages: cpp=${languageIds.cpp}, python=${languageIds.python}, java=${languageIds.java}.`,
  );

  await runCompileArtifactSmoke(config, presignS3, hostS3, {
    label: 'C++ artifact flow',
    languageId: languageIds.cpp,
    source: `
#include <iostream>
int main() { std::cout << "OK\\n"; }
`,
    expectedOutput: 'OK\n',
  });

  await runCompileArtifactRunManySmoke(config, presignS3, hostS3, {
    label: 'C++ run_many artifact flow',
    languageId: languageIds.cpp,
    source: `
#include <iostream>
int main() {
  long long value;
  if (!(std::cin >> value)) {
    return 0;
  }
  std::cout << (value * 2) << "\\n";
}
`,
    cases: [
      { case_index: 0, stdin: '1\n', expected_output: '2\n' },
      { case_index: 1, stdin: '5\n', expected_output: '10\n' },
    ],
  });

  await runAcceptedSubmissionSmoke(config, {
    label: 'Python accepted',
    languageId: languageIds.python,
    source: `
print("OK")
`,
    expectedOutput: 'OK\n',
  });

  await runCompileArtifactSmoke(config, presignS3, hostS3, {
    label: 'Java artifact flow',
    languageId: languageIds.java,
    source: `
public class Main {
  public static void main(String[] args) {
    System.out.print("OK\\n");
  }
}
`,
    expectedOutput: 'OK\n',
  });

  await runExpectedStatusSmoke(config, {
    label: 'C++ compilation error',
    languageId: languageIds.cpp,
    source: `
#include <iostream>
int main( { std::cout << 1; }
`,
    expectedStatusId: STATUS.compilationError,
    assertResult(result) {
      assertDecodedIncludes(
        decodeText(result.compile_output),
        'error:',
        'compile_output',
      );
    },
  });

  await runExpectedStatusSmoke(config, {
    label: 'C++ runtime error',
    languageId: languageIds.cpp,
    source: `
#include <iostream>
int main() {
  volatile int x = 1;
  volatile int y = 0;
  std::cout << (x / y);
}
`,
    expectedStatusId: STATUS.nzec,
    assertResult(result) {
      if (result.exit_code !== 136) {
        throw new Error(`expected exit_code 136, got ${result.exit_code}`);
      }
      assertDecodedIncludes(
        decodeText(result.message),
        'Exited with error status 136',
        'message',
      );
    },
  });

  await runExpectedStatusSmoke(config, {
    label: 'C++ time limit exceeded',
    languageId: languageIds.cpp,
    source: `
int main() {
  for (;;) {
  }
}
`,
    expectedStatusId: STATUS.timeLimitExceeded,
    extraSubmissionFields: {
      cpu_time_limit: 1,
      wall_time_limit: 2,
      memory_limit: 262144,
    },
    assertResult(result) {
      assertDecodedIncludes(
        decodeText(result.message),
        'Time limit exceeded',
        'message',
      );
    },
  });

  await runExpectedStatusSmoke(config, {
    label: 'C++ low-memory kill',
    languageId: languageIds.cpp,
    source: `
#include <vector>
int main() {
  std::vector<int> values;
  while (true) {
    values.resize(values.size() + 1000000);
  }
}
`,
    expectedStatusId: STATUS.nzec,
    extraSubmissionFields: {
      cpu_time_limit: 2,
      wall_time_limit: 3,
      memory_limit: 16384,
    },
    assertResult(result) {
      if (result.exit_code !== 137) {
        throw new Error(`expected exit_code 137, got ${result.exit_code}`);
      }
      if (typeof result.memory !== 'number' || result.memory < 16384) {
        throw new Error(
          `expected reported memory >= 16384KB, got ${result.memory}`,
        );
      }
      assertDecodedIncludes(
        decodeText(result.message),
        'Exited with error status 137',
        'message',
      );
    },
  });

  if (!config.skipSleepCheck) {
    await runSleepCpuTimeSmoke(config, languageIds.cpp);
  }

  console.log('Judge0 smoke checks passed.');
}

async function runCompileArtifactSmoke(config, presignS3, hostS3, scenario) {
  const artifactKey = crypto.randomUUID();
  const objectKey = `${config.artifactPrefix}/${artifactKey}.tar.gz`;
  const [artifactUploadUrl, artifactDownloadUrl] = await Promise.all([
    getSignedUrl(
      presignS3,
      new PutObjectCommand({
        Bucket: config.artifactBucket,
        Key: objectKey,
        ContentType: 'application/gzip',
      }),
      { expiresIn: config.signedUrlTtlSeconds },
    ),
    getSignedUrl(
      presignS3,
      new GetObjectCommand({
        Bucket: config.artifactBucket,
        Key: objectKey,
      }),
      { expiresIn: config.signedUrlTtlSeconds },
    ),
  ]);

  try {
    const compileResult = await runSubmission(config, {
      language_id: scenario.languageId,
      source_code: encodeText(scenario.source),
      additional_files: await buildAdditionalFiles({
        version: PROGRAM_COMPILE_ARTIFACT_VERSION,
        mode: 'compile_only',
        artifact_key: artifactKey,
        artifact_object_key: objectKey,
        artifact_upload_url: artifactUploadUrl,
        artifact_download_url: artifactDownloadUrl,
      }),
      redirect_stderr_to_stdout: false,
      enable_network: false,
    });

    assertStatus(compileResult, STATUS.accepted, `${scenario.label} compile_only`);
    await assertObjectExists(hostS3, config.artifactBucket, objectKey);
    console.log(`[pass] ${scenario.label}: compile_only uploaded artifact.`);

    const runResult = await runSubmission(config, {
      language_id: scenario.languageId,
      source_code: encodeText(RUN_ONLY_SOURCE_PLACEHOLDER),
      stdin: encodeText(''),
      expected_output: encodeText(scenario.expectedOutput),
      additional_files: await buildAdditionalFiles({
        version: PROGRAM_COMPILE_ARTIFACT_VERSION,
        mode: 'run_only',
        artifact_key: artifactKey,
        artifact_object_key: objectKey,
        artifact_download_url: artifactDownloadUrl,
      }),
      redirect_stderr_to_stdout: false,
      enable_network: false,
    });

    assertAcceptedOutput(
      runResult,
      `${scenario.label} run_only`,
      scenario.expectedOutput,
    );
    console.log(
      `[pass] ${scenario.label}: run_only stdout=${JSON.stringify(
        decodeText(runResult.stdout),
      )}, time=${runResult.time}, memory=${runResult.memory}.`,
    );
  } finally {
    await hostS3.send(
      new DeleteObjectCommand({
        Bucket: config.artifactBucket,
        Key: objectKey,
      }),
    );
    await assertObjectMissing(hostS3, config.artifactBucket, objectKey);
    console.log(`[pass] ${scenario.label}: artifact cleanup verified.`);
  }
}

async function runAcceptedSubmissionSmoke(config, scenario) {
  const result = await runSubmission(config, {
    language_id: scenario.languageId,
    source_code: encodeText(scenario.source),
    stdin: encodeText(scenario.stdin ?? ''),
    expected_output: encodeText(scenario.expectedOutput),
    redirect_stderr_to_stdout: false,
    enable_network: false,
    ...(scenario.extraSubmissionFields ?? {}),
  });

  assertAcceptedOutput(result, scenario.label, scenario.expectedOutput);
  console.log(
    `[pass] ${scenario.label}: stdout=${JSON.stringify(
      decodeText(result.stdout),
    )}, time=${result.time}, memory=${result.memory}.`,
  );
}

async function runCompileArtifactRunManySmoke(
  config,
  presignS3,
  hostS3,
  scenario,
) {
  const artifactKey = crypto.randomUUID();
  const objectKey = `${config.artifactPrefix}/${artifactKey}.tar.gz`;
  const [artifactUploadUrl, artifactDownloadUrl] = await Promise.all([
    getSignedUrl(
      presignS3,
      new PutObjectCommand({
        Bucket: config.artifactBucket,
        Key: objectKey,
        ContentType: 'application/gzip',
      }),
      { expiresIn: config.signedUrlTtlSeconds },
    ),
    getSignedUrl(
      presignS3,
      new GetObjectCommand({
        Bucket: config.artifactBucket,
        Key: objectKey,
      }),
      { expiresIn: config.signedUrlTtlSeconds },
    ),
  ]);

  try {
    const compileResult = await runSubmission(config, {
      language_id: scenario.languageId,
      source_code: encodeText(scenario.source),
      additional_files: await buildAdditionalFiles({
        version: PROGRAM_COMPILE_ARTIFACT_VERSION,
        mode: 'compile_only',
        artifact_key: artifactKey,
        artifact_object_key: objectKey,
        artifact_upload_url: artifactUploadUrl,
        artifact_download_url: artifactDownloadUrl,
      }),
      redirect_stderr_to_stdout: false,
      enable_network: false,
    });

    assertStatus(compileResult, STATUS.accepted, `${scenario.label} compile_only`);
    await assertObjectExists(hostS3, config.artifactBucket, objectKey);
    console.log(`[pass] ${scenario.label}: compile_only uploaded artifact.`);

    const runManyResult = await runSubmission(config, {
      language_id: scenario.languageId,
      source_code: encodeText(RUN_ONLY_SOURCE_PLACEHOLDER),
      additional_files: await buildAdditionalFiles({
        version: PROGRAM_COMPILE_ARTIFACT_VERSION,
        mode: 'run_many',
        artifact_key: artifactKey,
        artifact_object_key: objectKey,
        artifact_download_url: artifactDownloadUrl,
        cases: scenario.cases.map((item) => ({
          ...item,
          cpu_time_limit: 1,
          wall_time_limit: 2,
          memory_limit: 262144,
        })),
      }),
      redirect_stderr_to_stdout: false,
      enable_network: false,
    });

    assertStatus(runManyResult, STATUS.accepted, `${scenario.label} run_many`);
    const payload = parseRunManyPayload(runManyResult.stdout);
    if (payload.cases.length !== scenario.cases.length) {
      throw new Error(
        `${scenario.label} expected ${scenario.cases.length} run_many cases, got ${payload.cases.length}.`,
      );
    }

    for (const expectedCase of scenario.cases) {
      const actual = payload.cases.find(
        (item) => item.case_index === expectedCase.case_index,
      );
      if (!actual) {
        throw new Error(
          `${scenario.label} missing case ${expectedCase.case_index} in run_many payload.`,
        );
      }
      if (actual.status_id !== STATUS.accepted) {
        throw new Error(
          `${scenario.label} case ${expectedCase.case_index} returned status ${actual.status_id}.`,
        );
      }
      if (actual.stdout !== expectedCase.expected_output) {
        throw new Error(
          `${scenario.label} case ${expectedCase.case_index} stdout mismatch: expected ${JSON.stringify(expectedCase.expected_output)}, got ${JSON.stringify(actual.stdout)}.`,
        );
      }
    }

    console.log(
      `[pass] ${scenario.label}: run_many returned ${payload.cases.length} aggregated case results.`,
    );
  } finally {
    await hostS3.send(
      new DeleteObjectCommand({
        Bucket: config.artifactBucket,
        Key: objectKey,
      }),
    );
    await assertObjectMissing(hostS3, config.artifactBucket, objectKey);
    console.log(`[pass] ${scenario.label}: artifact cleanup verified.`);
  }
}

async function runExpectedStatusSmoke(config, scenario) {
  const result = await runSubmission(config, {
    language_id: scenario.languageId,
    source_code: encodeText(scenario.source),
    redirect_stderr_to_stdout: false,
    enable_network: false,
    ...(scenario.extraSubmissionFields ?? {}),
  });

  assertStatus(result, scenario.expectedStatusId, scenario.label);
  scenario.assertResult?.(result);
  console.log(
    `[pass] ${scenario.label}: status=${result.status?.description ?? result.status_id}, exit_code=${result.exit_code}, time=${result.time}, memory=${result.memory}.`,
  );
}

async function runSleepCpuTimeSmoke(config, languageId) {
  const sleepResult = await runSubmission(config, {
    language_id: languageId,
    source_code: encodeText(`
#include <thread>
#include <chrono>
int main() {
  std::this_thread::sleep_for(std::chrono::seconds(1));
  return 0;
}
`),
    cpu_time_limit: 2,
    wall_time_limit: 3,
    memory_limit: 262144,
    redirect_stderr_to_stdout: false,
    enable_network: false,
  });

  assertStatus(sleepResult, STATUS.accepted, 'sleep(1)');

  const reportedTime = Number.parseFloat(String(sleepResult.time ?? 'NaN'));
  if (!Number.isFinite(reportedTime)) {
    throw new Error(`sleep(1) returned a non-numeric time: ${sleepResult.time}`);
  }
  if (reportedTime > config.sleepThresholdSeconds) {
    throw new Error(
      `sleep(1) reported ${reportedTime}s, expected <= ${config.sleepThresholdSeconds}s.`,
    );
  }

  console.log(`[pass] sleep(1): cpu-time sanity passed with ${reportedTime}s.`);
}

async function runSubmission(config, payload) {
  const created = await createSubmission(config, payload);
  return pollSubmission(config, created.token);
}

async function fetchLanguages(config) {
  const languages = await requestJson(config, '/languages/all');
  if (!Array.isArray(languages)) {
    throw new Error('Judge0 /languages/all returned an unexpected payload.');
  }

  return languages;
}

function resolveLanguageId(languages, explicitId, query) {
  if (explicitId !== null) {
    return explicitId;
  }

  const match = languages.find(
    (language) =>
      typeof language?.id === 'number' &&
      typeof language?.name === 'string' &&
      language.name.includes(query) &&
      language.is_archived !== true,
  );

  if (!match) {
    throw new Error(`Could not find a Judge0 language matching ${query}.`);
  }

  return match.id;
}

async function createSubmission(config, payload) {
  const response = await requestJson(config, '/submissions?base64_encoded=true', {
    method: 'POST',
    body: payload,
  });

  if (typeof response?.token !== 'string' || !response.token) {
    throw new Error('Judge0 submission response did not include a token.');
  }

  return response;
}

async function pollSubmission(config, token) {
  const startedAt = Date.now();
  while (Date.now() - startedAt <= config.timeoutMs) {
    const result = await requestJson(
      config,
      `/submissions/${token}?base64_encoded=true&fields=token,status_id,status,stdout,stderr,compile_output,message,time,memory,exit_code,exit_signal`,
    );

    const statusId = result?.status?.id ?? result?.status_id;
    if (statusId !== STATUS.inQueue && statusId !== STATUS.processing) {
      return result;
    }

    await sleep(config.pollIntervalMs);
  }

  throw new Error(`Judge0 submission ${token} did not finish within ${config.timeoutMs}ms.`);
}

async function buildAdditionalFiles(metadata) {
  const zip = new JSZip();
  zip.file(PROGRAM_ARTIFACT_METADATA_FILE, JSON.stringify(metadata));
  return zip.generateAsync({ type: 'base64' });
}

function assertStatus(result, expectedStatusId, label) {
  const actualStatusId = result?.status?.id ?? result?.status_id;
  if (actualStatusId === expectedStatusId) {
    return;
  }

  throw new Error(
    `${label} failed with status=${actualStatusId} stdout=${JSON.stringify(
      decodeText(result?.stdout),
    )} stderr=${JSON.stringify(
      decodeText(result?.stderr),
    )} compile_output=${JSON.stringify(
      decodeText(result?.compile_output),
    )} message=${JSON.stringify(decodeText(result?.message))}`,
  );
}

function assertAcceptedOutput(result, label, expectedOutput) {
  assertStatus(result, STATUS.accepted, label);
  const actualOutput = decodeText(result.stdout);
  if (actualOutput !== expectedOutput) {
    throw new Error(
      `${label} stdout mismatch: expected ${JSON.stringify(expectedOutput)}, got ${JSON.stringify(actualOutput)}`,
    );
  }
}

function assertDecodedIncludes(value, expectedSubstring, field) {
  if (!value?.includes(expectedSubstring)) {
    throw new Error(
      `expected ${field} to include ${JSON.stringify(expectedSubstring)}, got ${JSON.stringify(value)}`,
    );
  }
}

function parseRunManyPayload(encodedStdout) {
  const decoded = decodeText(encodedStdout);
  if (!decoded) {
    throw new Error('run_many stdout payload is empty.');
  }

  let payload;
  try {
    payload = JSON.parse(decoded);
  } catch (error) {
    throw new Error(
      `run_many stdout payload could not be parsed: ${formatError(error)}`,
    );
  }

  if (
    !payload ||
    payload.version !== PROGRAM_RUN_MANY_RESULTS_VERSION ||
    !Array.isArray(payload.cases)
  ) {
    throw new Error('run_many stdout payload has an unexpected structure.');
  }

  return payload;
}

async function assertObjectExists(s3, bucket, key) {
  try {
    await s3.send(
      new HeadObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
    );
  } catch (error) {
    throw new Error(`Expected artifact s3://${bucket}/${key} to exist: ${formatError(error)}`);
  }
}

async function assertObjectMissing(s3, bucket, key) {
  try {
    await s3.send(
      new HeadObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
    );
  } catch (error) {
    const status = error?.$metadata?.httpStatusCode;
    const code = error?.name ?? error?.Code;
    if (status === 404 || code === 'NotFound' || code === 'NoSuchKey') {
      return;
    }
    throw new Error(`Failed to verify artifact deletion: ${formatError(error)}`);
  }

  throw new Error(`Expected artifact s3://${bucket}/${key} to be deleted.`);
}

async function requestJson(config, pathname, options = {}) {
  const response = await fetch(`${config.baseUrl}${pathname}`, {
    method: options.method ?? 'GET',
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(config.authToken ? { [config.authHeader]: config.authToken } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const rawText = await response.text();
  const data = rawText ? safeJsonParse(rawText) : null;
  if (!response.ok) {
    throw new Error(
      `Judge0 request failed (${response.status} ${response.statusText}): ${
        extractErrorMessage(data) ?? rawText ?? 'Unknown error'
      }`,
    );
  }

  return data;
}

function createS3Client(config) {
  return new S3Client({
    region: config.s3Region,
    endpoint: config.s3Endpoint,
    forcePathStyle: config.s3ForcePathStyle,
    credentials:
      config.s3AccessKey && config.s3SecretKey
        ? {
            accessKeyId: config.s3AccessKey,
            secretAccessKey: config.s3SecretKey,
          }
        : undefined,
  });
}

function loadEnvFile(envFile) {
  if (!envFile || !fs.existsSync(envFile)) {
    return;
  }

  dotenv.config({ path: envFile });
}

function buildConfig(options) {
  const baseUrl = stripTrailingSlash(
    options.baseUrl ?? process.env.JUDGE0_BASE_URL ?? DEFAULT_BASE_URL,
  );
  const artifactBucket = options.artifactBucket ?? process.env.OJ_ARTIFACT_BUCKET;
  if (!artifactBucket) {
    throw new Error('Missing OJ_ARTIFACT_BUCKET for smoke test.');
  }

  return {
    baseUrl,
    authHeader: options.authHeader ?? process.env.AUTHN_HEADER ?? 'X-Auth-Token',
    authToken: options.authToken ?? process.env.AUTHN_TOKEN ?? '',
    artifactBucket,
    artifactPrefix:
      options.artifactPrefix ?? process.env.OJ_ARTIFACT_PREFIX ?? 'judge-artifacts',
    signedUrlTtlSeconds: options.signedUrlTtlSeconds,
    timeoutMs: options.timeoutMs,
    pollIntervalMs: options.pollIntervalMs,
    sleepThresholdSeconds: options.sleepThresholdSeconds,
    skipSleepCheck: options.skipSleepCheck,
    s3Presign: {
      s3Endpoint: options.s3Endpoint ?? process.env.OJ_ARTIFACT_S3_ENDPOINT ?? undefined,
      s3Region: options.s3Region ?? process.env.AWS_DEFAULT_REGION ?? 'ap-northeast-2',
      s3AccessKey: options.s3AccessKey ?? process.env.AWS_ACCESS_KEY_ID ?? undefined,
      s3SecretKey: options.s3SecretKey ?? process.env.AWS_SECRET_ACCESS_KEY ?? undefined,
      s3ForcePathStyle: options.s3ForcePathStyle,
    },
    s3Host: {
      s3Endpoint: normalizeHostAccessibleEndpoint(
        options.s3Endpoint ?? process.env.OJ_ARTIFACT_S3_ENDPOINT ?? undefined,
      ),
      s3Region: options.s3Region ?? process.env.AWS_DEFAULT_REGION ?? 'ap-northeast-2',
      s3AccessKey: options.s3AccessKey ?? process.env.AWS_ACCESS_KEY_ID ?? undefined,
      s3SecretKey: options.s3SecretKey ?? process.env.AWS_SECRET_ACCESS_KEY ?? undefined,
      s3ForcePathStyle: options.s3ForcePathStyle,
    },
  };
}

function encodeText(value) {
  return Buffer.from(value.replace(/^\n/, ''), 'utf8').toString('base64');
}

function decodeText(value) {
  if (typeof value !== 'string' || !value) {
    return undefined;
  }

  return Buffer.from(value, 'base64').toString('utf8');
}

function parseArgs(argv) {
  const options = {
    envFile: DEFAULT_ENV_FILE,
    baseUrl: null,
    authHeader: null,
    authToken: null,
    artifactBucket: null,
    artifactPrefix: null,
    signedUrlTtlSeconds: DEFAULT_SIGNED_URL_TTL_SECONDS,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    pollIntervalMs: DEFAULT_POLL_INTERVAL_MS,
    sleepThresholdSeconds: DEFAULT_SLEEP_THRESHOLD_SECONDS,
    skipSleepCheck: false,
    languageId: null,
    languageQuery: DEFAULT_CPP_LANGUAGE_QUERY,
    s3Endpoint: null,
    s3Region: null,
    s3AccessKey: null,
    s3SecretKey: null,
    s3ForcePathStyle: true,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    switch (arg) {
      case '--env-file':
        options.envFile = requireValue(arg, next);
        index += 1;
        break;
      case '--base-url':
        options.baseUrl = requireValue(arg, next);
        index += 1;
        break;
      case '--auth-header':
        options.authHeader = requireValue(arg, next);
        index += 1;
        break;
      case '--auth-token':
        options.authToken = requireValue(arg, next);
        index += 1;
        break;
      case '--artifact-bucket':
        options.artifactBucket = requireValue(arg, next);
        index += 1;
        break;
      case '--artifact-prefix':
        options.artifactPrefix = requireValue(arg, next);
        index += 1;
        break;
      case '--signed-url-ttl-seconds':
        options.signedUrlTtlSeconds = parsePositiveInteger(arg, next);
        index += 1;
        break;
      case '--timeout-ms':
        options.timeoutMs = parsePositiveInteger(arg, next);
        index += 1;
        break;
      case '--poll-interval-ms':
        options.pollIntervalMs = parsePositiveInteger(arg, next);
        index += 1;
        break;
      case '--sleep-threshold-seconds':
        options.sleepThresholdSeconds = parsePositiveFloat(arg, next);
        index += 1;
        break;
      case '--skip-sleep-check':
        options.skipSleepCheck = true;
        break;
      case '--language-id':
        options.languageId = parsePositiveInteger(arg, next);
        index += 1;
        break;
      case '--language-query':
        options.languageQuery = requireValue(arg, next);
        index += 1;
        break;
      case '--s3-endpoint':
        options.s3Endpoint = requireValue(arg, next);
        index += 1;
        break;
      case '--s3-region':
        options.s3Region = requireValue(arg, next);
        index += 1;
        break;
      case '--s3-access-key':
        options.s3AccessKey = requireValue(arg, next);
        index += 1;
        break;
      case '--s3-secret-key':
        options.s3SecretKey = requireValue(arg, next);
        index += 1;
        break;
      case '--s3-force-path-style':
        options.s3ForcePathStyle = true;
        break;
      case '--no-s3-force-path-style':
        options.s3ForcePathStyle = false;
        break;
      case '--help':
      case '-h':
        printHelp();
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }

  return options;
}

function requireValue(flag, value) {
  if (!value || value.startsWith('--')) {
    throw new Error(`${flag} requires a value.`);
  }

  return value;
}

function parsePositiveInteger(flag, value) {
  const parsed = Number.parseInt(requireValue(flag, value), 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${flag} must be a positive integer.`);
  }
  return parsed;
}

function parsePositiveFloat(flag, value) {
  const parsed = Number.parseFloat(requireValue(flag, value));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${flag} must be a positive number.`);
  }
  return parsed;
}

function safeJsonParse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function extractErrorMessage(data) {
  if (!data) {
    return null;
  }

  if (typeof data.message === 'string') {
    return data.message;
  }

  if (Array.isArray(data.message)) {
    return data.message.join('; ');
  }

  if (typeof data.error === 'string') {
    return data.error;
  }

  return null;
}

function stripTrailingSlash(value) {
  return value.replace(/\/+$/, '');
}

function normalizeHostAccessibleEndpoint(value) {
  if (!value) {
    return undefined;
  }

  try {
    const url = new URL(value);
    if (url.hostname === 'minio') {
      url.hostname = '127.0.0.1';
      return url.toString().replace(/\/$/, '');
    }
  } catch {
    return value;
  }

  return value;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatError(error) {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return String(error);
}

function printHelp() {
  console.log(`Run Judge0 regression smoke checks against a live local stack.

Default coverage:
  - C++ compile-only/run-only artifact flow
  - Python accepted submission
  - Java artifact flow
  - C++ compilation error, runtime error, TLE, and low-memory kill
  - C++ sleep(1) CPU-time sanity check

Usage:
  npm run smoke:judge0 --workspace orchestrator -- [options]

Options:
  --env-file <path>                Env file to preload. Default: infra/judge0/.env
  --base-url <url>                 Judge0 base URL. Default: ${DEFAULT_BASE_URL}
  --auth-header <name>             Judge0 auth header. Default: AUTHN_HEADER from env
  --auth-token <value>             Judge0 auth token. Default: AUTHN_TOKEN from env
  --artifact-bucket <name>         Artifact bucket name. Default: OJ_ARTIFACT_BUCKET from env
  --artifact-prefix <prefix>       Artifact object prefix. Default: OJ_ARTIFACT_PREFIX from env
  --signed-url-ttl-seconds <n>     Presigned URL lifetime. Default: ${DEFAULT_SIGNED_URL_TTL_SECONDS}
  --timeout-ms <n>                 Submission timeout. Default: ${DEFAULT_TIMEOUT_MS}
  --poll-interval-ms <n>           Poll interval. Default: ${DEFAULT_POLL_INTERVAL_MS}
  --language-id <id>               Override the C++ language id
  --language-query <text>          Override the C++ language name query. Default: ${DEFAULT_CPP_LANGUAGE_QUERY}
  --skip-sleep-check               Skip the CPU-time sanity submission
  --sleep-threshold-seconds <n>    Max allowed reported time for sleep(1). Default: ${DEFAULT_SLEEP_THRESHOLD_SECONDS}
  --s3-endpoint <url>              S3 endpoint override
  --s3-region <region>             S3 region override
  --s3-access-key <value>          S3 access key override
  --s3-secret-key <value>          S3 secret key override
  --s3-force-path-style            Force path-style S3 access
  --no-s3-force-path-style         Disable path-style S3 access
`);
}

main().catch((error) => {
  console.error(formatError(error));
  process.exitCode = 1;
});
