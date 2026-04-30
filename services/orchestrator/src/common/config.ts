import { z } from 'zod';

const booleanFromEnv = z.union([z.boolean(), z.string()]).transform((value) => {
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
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().default(4010),
    INTERNAL_SERVICE_TOKEN: z.string().min(16),
    MAIN_DATABASE_URL: z.string().min(1),
    JUDGE_DATABASE_URL: z.string().min(1),
    APP_REDIS_URL: z.string().min(1),
    JUDGE_REDIS_URL: z.string().min(1),
    S3_ENDPOINT: z.string().url().optional(),
    S3_REGION: z.string().min(1),
    S3_ACCESS_KEY: z.string().min(1).optional(),
    S3_SECRET_KEY: z.string().min(1).optional(),
    S3_BUCKET_PROBLEMS: z.string().min(1),
    S3_BUCKET_SUBMISSIONS: z.string().min(1),
    S3_FORCE_PATH_STYLE: booleanFromEnv.default(false),
    JUDGE_BACKEND: z
      .enum(['judge0', 'domjudge', 'fast-runner'])
      .default('fast-runner'),
    JUDGE0_BASE_URL: z.string().url().optional(),
    JUDGE0_AUTH_TOKEN: z.string().optional(),
    JUDGE0_ENABLE_BASE64: booleanFromEnv.default(true),
    JUDGE0_STANDARD_LANGUAGE_ID_C: z.coerce.number().default(49),
    JUDGE0_STANDARD_LANGUAGE_ID_CPP: z.coerce.number().default(54),
    JUDGE0_STANDARD_LANGUAGE_ID_CSHARP: z.coerce.number().default(51),
    JUDGE0_STANDARD_LANGUAGE_ID_GO: z.coerce.number().default(60),
    JUDGE0_STANDARD_LANGUAGE_ID_PYPY: z.coerce.number().default(90),
    JUDGE0_STANDARD_LANGUAGE_ID_PYTHON: z.coerce.number().default(71),
    JUDGE0_STANDARD_LANGUAGE_ID_JAVA: z.coerce.number().default(62),
    JUDGE0_STANDARD_LANGUAGE_ID_JAVASCRIPT: z.coerce.number().default(63),
    JUDGE0_STANDARD_LANGUAGE_ID_KOTLIN: z.coerce.number().default(78),
    JUDGE0_STANDARD_LANGUAGE_ID_PHP: z.coerce.number().default(68),
    JUDGE0_STANDARD_LANGUAGE_ID_RUBY: z.coerce.number().default(72),
    JUDGE0_STANDARD_LANGUAGE_ID_RUST: z.coerce.number().default(73),
    JUDGE0_STANDARD_LANGUAGE_ID_SWIFT: z.coerce.number().default(83),
    JUDGE0_STANDARD_LANGUAGE_ID_TYPESCRIPT: z.coerce.number().default(74),
    JUDGE0_MULTIFILE_LANGUAGE_ID: z.coerce.number().default(89),
    DOMJUDGE_BASE_URL: z.string().url().optional(),
    DOMJUDGE_USERNAME: z.string().min(1).optional(),
    DOMJUDGE_PASSWORD: z.string().min(1).optional(),
    DOMJUDGE_CONTEST_ID: z.string().min(1).optional(),
    DOMJUDGE_TEAM_ID: z.string().min(1).optional(),
    DOMJUDGE_USER_ID: z.string().min(1).optional(),
    DOMJUDGE_PROBLEM_ID_TEMPLATE: z.string().min(1).default('p{number}'),
    DOMJUDGE_DATABASE_URL: z.string().min(1).optional(),
    FAST_RUNNER_URL: z.string().url().optional(),
    FAST_RUNNER_URLS: z.string().min(1).optional(),
    FAST_RUNNER_AUTH_TOKEN: z.string().min(1).optional(),
    FAST_RUNNER_SHADOW_MODE: booleanFromEnv.default(false),
    FAST_RUNNER_DEFAULT_CHECKER_POLICY: z
      .string()
      .min(1)
      .default('loj-default-v1'),
    FAST_RUNNER_REQUEST_TIMEOUT_MS: z.coerce.number().default(300000),
    JUDGE_WORKER_CONCURRENCY: z.coerce.number().int().positive().default(4),
    DEFAULT_TIME_LIMIT_MS: z.coerce.number().default(2000),
    DEFAULT_MEMORY_LIMIT_KB: z.coerce.number().default(262144),
    SUBMISSION_POLL_INTERVAL_MS: z.coerce.number().default(500),
    SUBMISSION_POLL_TIMEOUT_MS: z.coerce.number().default(180000),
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

    if (value.JUDGE_BACKEND === 'judge0' && !value.JUDGE0_BASE_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'JUDGE0_BASE_URL is required when JUDGE_BACKEND=judge0.',
        path: ['JUDGE0_BASE_URL'],
      });
    }

    if (value.JUDGE_BACKEND === 'domjudge') {
      const requiredDomjudgeEnv = [
        ['DOMJUDGE_BASE_URL', value.DOMJUDGE_BASE_URL],
        ['DOMJUDGE_USERNAME', value.DOMJUDGE_USERNAME],
        ['DOMJUDGE_PASSWORD', value.DOMJUDGE_PASSWORD],
        ['DOMJUDGE_CONTEST_ID', value.DOMJUDGE_CONTEST_ID],
        ['DOMJUDGE_TEAM_ID', value.DOMJUDGE_TEAM_ID],
        ['DOMJUDGE_USER_ID', value.DOMJUDGE_USER_ID],
        ['DOMJUDGE_DATABASE_URL', value.DOMJUDGE_DATABASE_URL],
      ] as const;

      for (const [name, envValue] of requiredDomjudgeEnv) {
        if (!envValue) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${name} is required when JUDGE_BACKEND=domjudge.`,
            path: [name],
          });
        }
      }
    }

    const fastRunnerUrls = parseFastRunnerUrls(
      value.FAST_RUNNER_URL,
      value.FAST_RUNNER_URLS,
    );
    for (const fastRunnerUrl of fastRunnerUrls) {
      if (!URL.canParse(fastRunnerUrl)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Invalid fast runner URL: ${fastRunnerUrl}`,
          path: ['FAST_RUNNER_URLS'],
        });
      }
    }

    if (value.FAST_RUNNER_SHADOW_MODE && fastRunnerUrls.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'FAST_RUNNER_URL or FAST_RUNNER_URLS is required when FAST_RUNNER_SHADOW_MODE=true.',
        path: ['FAST_RUNNER_URLS'],
      });
    }

    if (value.JUDGE_BACKEND === 'fast-runner' && fastRunnerUrls.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'FAST_RUNNER_URL or FAST_RUNNER_URLS is required when JUDGE_BACKEND=fast-runner.',
        path: ['FAST_RUNNER_URLS'],
      });
    }
  });

const parsed = envSchema.parse(process.env);
const fastRunnerUrls = parseFastRunnerUrls(
  parsed.FAST_RUNNER_URL,
  parsed.FAST_RUNNER_URLS,
);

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
    endpoint: parsed.S3_ENDPOINT ?? null,
    region: parsed.S3_REGION,
    accessKey: parsed.S3_ACCESS_KEY ?? null,
    secretKey: parsed.S3_SECRET_KEY ?? null,
    problemsBucket: parsed.S3_BUCKET_PROBLEMS,
    submissionsBucket: parsed.S3_BUCKET_SUBMISSIONS,
    forcePathStyle: parsed.S3_FORCE_PATH_STYLE,
  },
  judgeBackend: parsed.JUDGE_BACKEND,
  judge0: {
    baseUrl: parsed.JUDGE0_BASE_URL ?? '',
    authToken: parsed.JUDGE0_AUTH_TOKEN,
    enableBase64: parsed.JUDGE0_ENABLE_BASE64,
    languageIds: {
      c17: parsed.JUDGE0_STANDARD_LANGUAGE_ID_C,
      cpp17: parsed.JUDGE0_STANDARD_LANGUAGE_ID_CPP,
      csharp: parsed.JUDGE0_STANDARD_LANGUAGE_ID_CSHARP,
      go: parsed.JUDGE0_STANDARD_LANGUAGE_ID_GO,
      pypy3: parsed.JUDGE0_STANDARD_LANGUAGE_ID_PYPY,
      python3: parsed.JUDGE0_STANDARD_LANGUAGE_ID_PYTHON,
      java17: parsed.JUDGE0_STANDARD_LANGUAGE_ID_JAVA,
      node22: parsed.JUDGE0_STANDARD_LANGUAGE_ID_JAVASCRIPT,
      kotlin: parsed.JUDGE0_STANDARD_LANGUAGE_ID_KOTLIN,
      php: parsed.JUDGE0_STANDARD_LANGUAGE_ID_PHP,
      ruby: parsed.JUDGE0_STANDARD_LANGUAGE_ID_RUBY,
      rust: parsed.JUDGE0_STANDARD_LANGUAGE_ID_RUST,
      swift: parsed.JUDGE0_STANDARD_LANGUAGE_ID_SWIFT,
      'typescript-node22': parsed.JUDGE0_STANDARD_LANGUAGE_ID_TYPESCRIPT,
      multifile: parsed.JUDGE0_MULTIFILE_LANGUAGE_ID,
    },
  },
  domjudge: {
    baseUrl: parsed.DOMJUDGE_BASE_URL ?? null,
    username: parsed.DOMJUDGE_USERNAME ?? null,
    password: parsed.DOMJUDGE_PASSWORD ?? null,
    contestId: parsed.DOMJUDGE_CONTEST_ID ?? null,
    teamId: parsed.DOMJUDGE_TEAM_ID ?? null,
    userId: parsed.DOMJUDGE_USER_ID ?? null,
    problemIdTemplate: parsed.DOMJUDGE_PROBLEM_ID_TEMPLATE,
    databaseUrl: parsed.DOMJUDGE_DATABASE_URL ?? null,
  },
  fastRunner: {
    url: fastRunnerUrls[0] ?? null,
    urls: fastRunnerUrls,
    authToken: parsed.FAST_RUNNER_AUTH_TOKEN ?? null,
    shadowMode: parsed.FAST_RUNNER_SHADOW_MODE,
    defaultCheckerPolicy: parsed.FAST_RUNNER_DEFAULT_CHECKER_POLICY,
    requestTimeoutMs: parsed.FAST_RUNNER_REQUEST_TIMEOUT_MS,
  },
  judgeWorker: {
    concurrency: parsed.JUDGE_WORKER_CONCURRENCY,
  },
  defaults: {
    timeLimitMs: parsed.DEFAULT_TIME_LIMIT_MS,
    memoryLimitKb: parsed.DEFAULT_MEMORY_LIMIT_KB,
    pollIntervalMs: parsed.SUBMISSION_POLL_INTERVAL_MS,
    pollTimeoutMs: parsed.SUBMISSION_POLL_TIMEOUT_MS,
  },
};

function parseFastRunnerUrls(singleUrl?: string, list?: string) {
  const urls = [...(list?.split(',') ?? []), singleUrl ?? '']
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return Array.from(new Set(urls));
}
