import { z } from 'zod';

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((value) => {
    if (typeof value === 'boolean') {
      return value;
    }

    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) {
      return true;
    }
    if (['false', '0', 'no', 'off'].includes(normalized)) {
      return false;
    }

    throw new Error(`Invalid boolean value: ${value}`);
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4010),
  INTERNAL_SERVICE_TOKEN: z.string().min(16),
  MAIN_DATABASE_URL: z.string().min(1),
  JUDGE_DATABASE_URL: z.string().min(1),
  APP_REDIS_URL: z.string().min(1),
  JUDGE_REDIS_URL: z.string().min(1),
  S3_ENDPOINT: z.string().url(),
  S3_REGION: z.string().min(1),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET_PROBLEMS: z.string().min(1),
  S3_BUCKET_SUBMISSIONS: z.string().min(1),
  S3_FORCE_PATH_STYLE: booleanFromEnv.default(true),
  JUDGE0_BASE_URL: z.string().url(),
  JUDGE0_AUTH_TOKEN: z.string().optional(),
  JUDGE0_ENABLE_BASE64: booleanFromEnv.default(true),
  JUDGE0_STANDARD_LANGUAGE_ID_CPP: z.coerce.number().default(54),
  JUDGE0_STANDARD_LANGUAGE_ID_PYTHON: z.coerce.number().default(71),
  JUDGE0_STANDARD_LANGUAGE_ID_JAVA: z.coerce.number().default(62),
  JUDGE0_MULTIFILE_LANGUAGE_ID: z.coerce.number().default(89),
  DEFAULT_TIME_LIMIT_MS: z.coerce.number().default(2000),
  DEFAULT_MEMORY_LIMIT_KB: z.coerce.number().default(262144),
  SUBMISSION_POLL_INTERVAL_MS: z.coerce.number().default(1500),
  SUBMISSION_POLL_TIMEOUT_MS: z.coerce.number().default(180000),
});

const parsed = envSchema.parse(process.env);

export const orchestratorConfig = {
  env: parsed.NODE_ENV,
  port: parsed.PORT,
  internalServiceToken: parsed.INTERNAL_SERVICE_TOKEN,
  mainDatabaseUrl: parsed.MAIN_DATABASE_URL,
  judgeDatabaseUrl: parsed.JUDGE_DATABASE_URL,
  redis: {
    app: parsed.APP_REDIS_URL,
    judge: parsed.JUDGE_REDIS_URL,
  },
  s3: {
    endpoint: parsed.S3_ENDPOINT,
    region: parsed.S3_REGION,
    accessKey: parsed.S3_ACCESS_KEY,
    secretKey: parsed.S3_SECRET_KEY,
    problemsBucket: parsed.S3_BUCKET_PROBLEMS,
    submissionsBucket: parsed.S3_BUCKET_SUBMISSIONS,
    forcePathStyle: parsed.S3_FORCE_PATH_STYLE,
  },
  judge0: {
    baseUrl: parsed.JUDGE0_BASE_URL,
    authToken: parsed.JUDGE0_AUTH_TOKEN,
    enableBase64: parsed.JUDGE0_ENABLE_BASE64,
    languageIds: {
      cpp17: parsed.JUDGE0_STANDARD_LANGUAGE_ID_CPP,
      python3: parsed.JUDGE0_STANDARD_LANGUAGE_ID_PYTHON,
      java17: parsed.JUDGE0_STANDARD_LANGUAGE_ID_JAVA,
      multifile: parsed.JUDGE0_MULTIFILE_LANGUAGE_ID,
    },
  },
  defaults: {
    timeLimitMs: parsed.DEFAULT_TIME_LIMIT_MS,
    memoryLimitKb: parsed.DEFAULT_MEMORY_LIMIT_KB,
    pollIntervalMs: parsed.SUBMISSION_POLL_INTERVAL_MS,
    pollTimeoutMs: parsed.SUBMISSION_POLL_TIMEOUT_MS,
  },
};
