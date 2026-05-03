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
    APP_CORS_ORIGINS: z.string().optional(),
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
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_SECURE: booleanFromEnv.default(false),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASSWORD: z.string().min(1).optional(),
    MAIL_FROM: z.string().min(1).optional(),
    PASSWORD_RESET_TOKEN_TTL_MINUTES: z.coerce
      .number()
      .int()
      .positive()
      .default(30),
    SOLVED_AC_WEBHOOK_URL: z.string().url().optional(),
    SOLVED_AC_WEBHOOK_SECRET: z.string().min(16).optional(),
    SOLVED_AC_WEBHOOK_ENABLED: booleanFromEnv.default(false),
  })
  .superRefine((value, ctx) => {
    const hasAccessKey = !!value.S3_ACCESS_KEY;
    const hasSecretKey = !!value.S3_SECRET_KEY;
    const hasSmtpUser = !!value.SMTP_USER;
    const hasSmtpPassword = !!value.SMTP_PASSWORD;

    if (hasAccessKey !== hasSecretKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'S3_ACCESS_KEY and S3_SECRET_KEY must be provided together.',
        path: hasAccessKey ? ['S3_SECRET_KEY'] : ['S3_ACCESS_KEY'],
      });
    }

    if (hasSmtpUser !== hasSmtpPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'SMTP_USER and SMTP_PASSWORD must be provided together.',
        path: hasSmtpUser ? ['SMTP_PASSWORD'] : ['SMTP_USER'],
      });
    }
  });

const parsed = envSchema.parse(process.env);
const appCorsOrigins = buildCorsOrigins(parsed.APP_BASE_URL, parsed.APP_CORS_ORIGINS);

export const apiConfig = {
  env: parsed.NODE_ENV,
  port: parsed.PORT,
  urls: {
    app: parsed.APP_BASE_URL,
    corsOrigins: appCorsOrigins,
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
  mail: {
    smtpHost: parsed.SMTP_HOST ?? null,
    smtpPort: parsed.SMTP_PORT,
    smtpSecure: parsed.SMTP_SECURE,
    smtpUser: parsed.SMTP_USER ?? null,
    smtpPassword: parsed.SMTP_PASSWORD ?? null,
    from: parsed.MAIL_FROM ?? null,
    enabled: !!parsed.SMTP_HOST && !!parsed.MAIL_FROM,
  },
  passwordReset: {
    tokenTtlMinutes: parsed.PASSWORD_RESET_TOKEN_TTL_MINUTES,
  },
  solvedAc: {
    webhookUrl: parsed.SOLVED_AC_WEBHOOK_URL ?? null,
    webhookSecret: parsed.SOLVED_AC_WEBHOOK_SECRET ?? null,
    webhookEnabled:
      parsed.SOLVED_AC_WEBHOOK_ENABLED &&
      !!parsed.SOLVED_AC_WEBHOOK_URL &&
      !!parsed.SOLVED_AC_WEBHOOK_SECRET,
  },
};

export type ApiConfig = typeof apiConfig;

function buildCorsOrigins(appBaseUrl: string, configuredOrigins: string | undefined) {
  const origins = new Set<string>();
  addCorsOriginWithWwwPair(origins, appBaseUrl);

  for (const origin of configuredOrigins?.split(',') ?? []) {
    const trimmed = origin.trim();
    if (trimmed) {
      addCorsOriginWithWwwPair(origins, trimmed);
    }
  }

  const appUrl = new URL(appBaseUrl);
  if (appUrl.hostname === 'localhost' || appUrl.hostname === '127.0.0.1') {
    origins.add('http://localhost:3000');
    origins.add('http://127.0.0.1:3000');
  }

  return [...origins];
}

function addCorsOriginWithWwwPair(origins: Set<string>, origin: string) {
  origins.add(origin);

  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return;
  }

  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
    return;
  }

  const paired = new URL(url);
  if (url.hostname.startsWith('www.')) {
    paired.hostname = url.hostname.slice(4);
  } else {
    paired.hostname = `www.${url.hostname}`;
  }

  origins.add(paired.origin);
}
