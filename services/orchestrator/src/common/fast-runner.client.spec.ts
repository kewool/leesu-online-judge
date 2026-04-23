import type { FastRunnerJobRequest } from './fast-runner.client';

const baseEnv = {
  NODE_ENV: 'test',
  PORT: '4010',
  INTERNAL_SERVICE_TOKEN: 'test-internal-token',
  MAIN_DATABASE_URL: 'postgresql://user:pass@localhost:5432/main',
  JUDGE_DATABASE_URL: 'postgresql://user:pass@localhost:5432/judge',
  APP_REDIS_URL: 'redis://localhost:6379/0',
  JUDGE_REDIS_URL: 'redis://localhost:6379/1',
  S3_REGION: 'ap-northeast-2',
  S3_BUCKET_PROBLEMS: 'problems',
  S3_BUCKET_SUBMISSIONS: 'submissions',
  JUDGE_BACKEND: 'fast-runner',
  FAST_RUNNER_URLS: 'http://runner-a:4020,http://runner-b:4020',
};

const request: FastRunnerJobRequest = {
  submissionId: 'submission-1',
  strategy: 'STANDARD',
  languageKey: 'cpp17',
  source: {
    contentBase64: Buffer.from('int main() { return 0; }').toString('base64'),
    sha256: 'source-hash',
  },
  limits: {
    timeLimitMs: 1000,
    memoryLimitKb: 262144,
    outputLimitKb: 1024,
    wallTimeMultiplier: 2,
  },
  checker: {
    type: 'default',
    policy: 'loj-default-v1',
  },
  cases: [
    {
      index: 0,
      score: 1,
      inputContentBase64: Buffer.from('1\n').toString('base64'),
      inputSha256: 'input-hash',
      outputContentBase64: Buffer.from('1\n').toString('base64'),
      outputSha256: 'output-hash',
      timeLimitMs: 1000,
      memoryLimitKb: 262144,
    },
  ],
};

describe('FastRunnerClient', () => {
  const originalEnv = process.env;
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.resetModules();
    process.env = {
      ...originalEnv,
      ...baseEnv,
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('submits to the least loaded runner and keeps polling sticky to that runner', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === 'http://runner-a:4020/v1/capacity') {
        return jsonResponse({
          executionEnabled: true,
          maxParallelJobs: 4,
          maxQueueSize: 64,
          jobs: { activeJobs: 4, queuedJobs: 8 },
        });
      }
      if (url === 'http://runner-b:4020/v1/capacity') {
        return jsonResponse({
          executionEnabled: true,
          maxParallelJobs: 4,
          maxQueueSize: 64,
          jobs: { activeJobs: 1, queuedJobs: 0 },
        });
      }
      if (url === 'http://runner-b:4020/v1/jobs') {
        return jsonResponse({
          jobId: 'job-on-b',
          status: 'QUEUED',
          cases: [],
        });
      }
      if (url === 'http://runner-b:4020/v1/jobs/job-on-b') {
        return jsonResponse({
          jobId: 'job-on-b',
          status: 'COMPLETED',
          cases: [],
          response: {
            runnerVersion: 'test',
            verdict: 'ACCEPTED',
            runtimeMs: 0,
            memoryKb: 0,
            cases: [],
          },
        });
      }
      return jsonResponse({ error: 'unexpected' }, 404);
    }) as jest.MockedFunction<typeof fetch>;
    global.fetch = fetchMock;

    const { FastRunnerClient } = await import('./fast-runner.client');
    const client = new FastRunnerClient();

    const submitted = await client.submitJob(request);
    const completed = await client.getJob(submitted.jobId);

    expect(submitted.jobId).toBe('job-on-b');
    expect(completed.status).toBe('COMPLETED');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://runner-b:4020/v1/jobs',
      expect.any(Object),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'http://runner-b:4020/v1/jobs/job-on-b',
      expect.any(Object),
    );
  });

  it('falls back to another runner when sticky job lookup is unavailable', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/v1/capacity')) {
        return jsonResponse({
          executionEnabled: true,
          maxParallelJobs: 4,
          maxQueueSize: 64,
          jobs: { activeJobs: 0, queuedJobs: 0 },
        });
      }
      if (url === 'http://runner-a:4020/v1/jobs') {
        return jsonResponse({
          jobId: 'redis-backed-job',
          status: 'QUEUED',
          cases: [],
        });
      }
      if (url === 'http://runner-a:4020/v1/jobs/redis-backed-job') {
        return jsonResponse({ error: 'job_not_found' }, 404);
      }
      if (url === 'http://runner-b:4020/v1/jobs/redis-backed-job') {
        return jsonResponse({
          jobId: 'redis-backed-job',
          status: 'COMPLETED',
          cases: [],
          response: {
            runnerVersion: 'test',
            verdict: 'ACCEPTED',
            runtimeMs: 0,
            memoryKb: 0,
            cases: [],
          },
        });
      }
      return jsonResponse({ error: 'unexpected' }, 404);
    }) as jest.MockedFunction<typeof fetch>;
    global.fetch = fetchMock;

    const { FastRunnerClient } = await import('./fast-runner.client');
    const client = new FastRunnerClient();

    const submitted = await client.submitJob(request);
    const completed = await client.getJob(submitted.jobId);

    expect(submitted.jobId).toBe('redis-backed-job');
    expect(completed.status).toBe('COMPLETED');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://runner-a:4020/v1/jobs/redis-backed-job',
      expect.any(Object),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'http://runner-b:4020/v1/jobs/redis-backed-job',
      expect.any(Object),
    );
  });
});

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}
