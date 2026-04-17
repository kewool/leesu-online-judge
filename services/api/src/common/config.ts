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

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().default(4000),
    APP_BASE_URL: z.string().url().default('http://localhost:3000'),
    API_BASE_URL: z.string().url().default('http://localhost:4000'),
    ORCHESTRATOR_BASE_URL: z.string().url().default('http://localhost:4010'),
    COOKIE_DOMAIN: z.string().default('localhost'),
    COOKIE_SECURE: booleanFromEnv.optional(),
    TRUST_PROXY: booleanFromEnv.default(false),
    JWT_ACCESS_SECRET: z.string().min(16),
    JWT_REFRESH_SECRET: z.string().min(16),
    INTERNAL_SERVICE_TOKEN: z.string().min(16),
    MAIN_DATABASE_URL: z.string().min(1),
    APP_REDIS_URL: z.string().min(1),
    S3_ENDPOINT: z.string().url().optional(),
    S3_REGION: z.string().min(1),
    S3_ACCESS_KEY: z.string().min(1).optional(),
    S3_SECRET_KEY: z.string().min(1).optional(),
    S3_BUCKET_PROBLEMS: z.string().min(1),
    S3_BUCKET_SUBMISSIONS: z.string().min(1),
    S3_FORCE_PATH_STYLE: booleanFromEnv.default(false),
    TURNSTILE_SITE_KEY: z.string().min(1).optional(),
    TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
    TURNSTILE_PASS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  })
  .superRefine((value, ctx) => {
    const hasAccessKey = !!value.S3_ACCESS_KEY;
    const hasSecretKey = !!value.S3_SECRET_KEY;

    if (hasAccessKey !== hasSecretKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'S3_ACCESS_KEY and S3_SECRET_KEY must be provided together.',
        path: hasAccessKey ? ['S3_SECRET_KEY'] : ['S3_ACCESS_KEY'],
      });
    }
  });

const parsed = envSchema.parse(process.env);

export const apiConfig = {
  env: parsed.NODE_ENV,
  port: parsed.PORT,
  urls: {
    app: parsed.APP_BASE_URL,
    api: parsed.API_BASE_URL,
    orchestrator: parsed.ORCHESTRATOR_BASE_URL,
  },
  cookie: {
    domain: parsed.COOKIE_DOMAIN,
    secure: parsed.COOKIE_SECURE ?? parsed.NODE_ENV === 'production',
  },
  trustProxy: parsed.TRUST_PROXY,
  jwt: {
    accessSecret: parsed.JWT_ACCESS_SECRET,
    refreshSecret: parsed.JWT_REFRESH_SECRET,
    accessTtlSeconds: 60 * 15,
    refreshTtlSeconds: 60 * 60 * 24 * 30,
  },
  internalServiceToken: parsed.INTERNAL_SERVICE_TOKEN,
  databaseUrl: parsed.MAIN_DATABASE_URL,
  redisUrl: parsed.APP_REDIS_URL,
  s3: {
    endpoint: parsed.S3_ENDPOINT ?? null,
    region: parsed.S3_REGION,
    accessKey: parsed.S3_ACCESS_KEY ?? null,
    secretKey: parsed.S3_SECRET_KEY ?? null,
    problemsBucket: parsed.S3_BUCKET_PROBLEMS,
    submissionsBucket: parsed.S3_BUCKET_SUBMISSIONS,
    forcePathStyle: parsed.S3_FORCE_PATH_STYLE,
  },
  turnstile: {
    siteKey: parsed.TURNSTILE_SITE_KEY ?? null,
    secretKey: parsed.TURNSTILE_SECRET_KEY ?? null,
    passTtlSeconds: parsed.TURNSTILE_PASS_TTL_SECONDS,
    enabled: !!parsed.TURNSTILE_SITE_KEY && !!parsed.TURNSTILE_SECRET_KEY,
  },
};

export type ApiConfig = typeof apiConfig;
