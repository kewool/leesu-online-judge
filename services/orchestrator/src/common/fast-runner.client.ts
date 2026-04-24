import { Injectable } from '@nestjs/common';
import { orchestratorConfig } from './config';

export type FastRunnerSourceRef = {
  storageKey?: string;
  downloadUrl?: string;
  contentBase64?: string;
  sha256: string;
};

export type FastRunnerBundleRef = {
  storageKey?: string;
  downloadUrl?: string;
  contentBase64?: string;
  format: 'zip';
};

export type FastRunnerCase = {
  index: number;
  score: number;
  inputKey?: string;
  inputDownloadUrl?: string;
  inputContentBase64?: string;
  inputSha256?: string;
  outputKey?: string;
  outputDownloadUrl?: string;
  outputContentBase64?: string;
  outputSha256?: string;
  timeLimitMs: number;
  memoryLimitKb: number;
};

export type FastRunnerJobRequest = {
  submissionId: string;
  strategy: 'STANDARD' | 'SPECIAL';
  languageKey: string;
  source: FastRunnerSourceRef;
  limits: {
    timeLimitMs: number;
    memoryLimitKb: number;
    outputLimitKb: number;
    wallTimeMultiplier: number;
  };
  checker:
    | {
        type: 'default';
        policy: 'loj-default-v1';
      }
    | {
        type: 'numeric';
        policy: 'loj-numeric-v1';
        absEps: number;
        relEps: number;
      }
    | {
        type: 'custom';
        policy: 'loj-special-v1';
        languageKey: string;
        checkerBuildId?: string;
        artifact: FastRunnerSourceRef;
      };
  testcaseBundle?: FastRunnerBundleRef;
  cases: FastRunnerCase[];
};

export type FastRunnerCaseResult = {
  caseIndex: number;
  verdict: string;
  runtimeMs: number;
  wallTimeMs: number;
  memoryKb: number;
  exitCode?: number | null;
  signal?: number | null;
  checkerMessage?: string;
  stdoutPreview?: string;
  stderrPreview?: string;
};

export type FastRunnerJobResponse = {
  runnerVersion: string;
  verdict: string;
  runtimeMs: number;
  memoryKb: number;
  message?: string;
  compileOutput?: string;
  cases?: FastRunnerCaseResult[];
};

export type FastRunnerJobSnapshot = {
  jobId: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELED';
  phase?:
    | 'QUEUED'
    | 'COMPILING_SUBMISSION'
    | 'PREPARING_CHECKER'
    | 'RUNNING_CASES'
    | 'COMPLETED';
  response?: FastRunnerJobResponse;
  error?: string;
  cases: Array<{
    caseIndex: number;
    status: 'PENDING' | 'RUNNING' | 'COMPLETED';
    result?: FastRunnerCaseResult;
  }>;
};

export type FastRunnerCheckerToolchain = {
  languageKey: string;
  toolchainFingerprint: string;
};

export type FastRunnerCheckerBuildRequest = {
  languageKey: string;
  source: FastRunnerSourceRef;
};

export type FastRunnerCheckerBuildResponse = {
  languageKey: string;
  toolchainFingerprint: string;
  artifactSchemaVersion: string;
  artifactBase64: string;
  artifactSha256: string;
  artifactSizeBytes: number;
  compileOutput?: string;
};

type FastRunnerCapacity = {
  executionEnabled: boolean;
  maxParallelJobs: number;
  maxQueueSize: number;
  jobs: {
    activeJobs: number;
    queuedJobs: number;
  };
};

export class FastRunnerHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly responseBody?: string,
  ) {
    super(message);
    this.name = 'FastRunnerHttpError';
  }
}

@Injectable()
export class FastRunnerClient {
  private nextRunnerIndex = 0;
  private readonly jobRunnerUrls = new Map<string, string>();

  async submitJob(
    request: FastRunnerJobRequest,
  ): Promise<FastRunnerJobSnapshot> {
    const runnerUrls = await this.orderedRunnerUrls();
    let lastError: unknown = null;

    for (const runnerUrl of runnerUrls) {
      try {
        const snapshot = await this.requestJsonFrom<FastRunnerJobSnapshot>(
          runnerUrl,
          '/v1/jobs',
          {
            method: 'POST',
            body: JSON.stringify(request),
          },
        );
        this.jobRunnerUrls.set(snapshot.jobId, runnerUrl);
        return snapshot;
      } catch (error) {
        lastError = error;
        if (!isRetryableRunnerSubmitError(error)) {
          throw error;
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error('Fast runner submission failed on every configured runner.');
  }

  async getJob(jobId: string): Promise<FastRunnerJobSnapshot> {
    return this.requestJobSnapshot(jobId, { method: 'GET' });
  }

  async cancelJob(jobId: string): Promise<FastRunnerJobSnapshot> {
    return this.requestJobSnapshot(jobId, {
      method: 'POST',
      pathSuffix: ':cancel',
    });
  }

  async runJob(request: FastRunnerJobRequest): Promise<FastRunnerJobResponse> {
    const runnerUrl = await this.selectRunnerUrl();
    return this.requestJsonFrom<FastRunnerJobResponse>(
      runnerUrl,
      '/v1/jobs:run',
      {
        method: 'POST',
        body: JSON.stringify(request),
      },
    );
  }

  async getCheckerToolchain(
    languageKey: string,
  ): Promise<FastRunnerCheckerToolchain> {
    const runnerUrl = await this.selectRunnerUrl();
    return this.requestJsonFrom<FastRunnerCheckerToolchain>(
      runnerUrl,
      `/v1/checkers/toolchains/${encodeURIComponent(languageKey)}`,
      { method: 'GET' },
    );
  }

  async buildCheckerArtifact(
    request: FastRunnerCheckerBuildRequest,
  ): Promise<FastRunnerCheckerBuildResponse> {
    const runnerUrl = await this.selectRunnerUrl();
    return this.requestJsonFrom<FastRunnerCheckerBuildResponse>(
      runnerUrl,
      '/v1/checkers:build',
      {
        method: 'POST',
        body: JSON.stringify(request),
      },
      Math.max(orchestratorConfig.fastRunner.requestTimeoutMs, 60000),
    );
  }

  private async requestJobSnapshot(
    jobId: string,
    init: RequestInit & { pathSuffix?: string },
  ) {
    const path = `/v1/jobs/${encodeURIComponent(jobId)}${init.pathSuffix ?? ''}`;
    const { pathSuffix: _pathSuffix, ...requestInit } = init;
    const knownRunnerUrl = this.jobRunnerUrls.get(jobId);
    if (knownRunnerUrl) {
      try {
        return await this.requestJsonFrom<FastRunnerJobSnapshot>(
          knownRunnerUrl,
          path,
          requestInit,
        );
      } catch (error) {
        if (!shouldTryAnotherRunnerForJobLookup(error)) {
          throw error;
        }
        this.jobRunnerUrls.delete(jobId);
      }
    }

    let lastError: unknown = null;
    for (const runnerUrl of this.runnerUrls()) {
      try {
        const snapshot = await this.requestJsonFrom<FastRunnerJobSnapshot>(
          runnerUrl,
          path,
          requestInit,
        );
        this.jobRunnerUrls.set(jobId, runnerUrl);
        return snapshot;
      } catch (error) {
        lastError = error;
        if (!(error instanceof FastRunnerHttpError && error.status === 404)) {
          throw error;
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(`Fast runner job ${jobId} was not found on any runner.`);
  }

  private async orderedRunnerUrls() {
    const runnerUrls = this.runnerUrls();
    if (runnerUrls.length <= 1) {
      return runnerUrls;
    }

    const capacities = await Promise.all(
      runnerUrls.map(async (runnerUrl) => ({
        runnerUrl,
        capacity: await this.fetchCapacity(runnerUrl).catch(() => null),
      })),
    );
    const available = capacities
      .filter((item) => {
        const capacity = item.capacity;
        if (!capacity?.executionEnabled) {
          return false;
        }
        const queued = capacity.jobs.queuedJobs;
        return capacity.maxQueueSize <= 0 || queued < capacity.maxQueueSize;
      })
      .sort((left, right) => {
        const leftJobs =
          left.capacity!.jobs.activeJobs + left.capacity!.jobs.queuedJobs;
        const rightJobs =
          right.capacity!.jobs.activeJobs + right.capacity!.jobs.queuedJobs;
        if (leftJobs !== rightJobs) {
          return leftJobs - rightJobs;
        }
        return left.runnerUrl.localeCompare(right.runnerUrl);
      })
      .map((item) => item.runnerUrl);

    if (available.length > 0) {
      return available;
    }

    return rotate(runnerUrls, this.nextIndex(runnerUrls.length));
  }

  private async selectRunnerUrl() {
    const [runnerUrl] = await this.orderedRunnerUrls();
    if (!runnerUrl) {
      throw new Error('FAST_RUNNER_URL or FAST_RUNNER_URLS is not configured.');
    }
    return runnerUrl;
  }

  private async fetchCapacity(runnerUrl: string) {
    return this.requestJsonFrom<FastRunnerCapacity>(
      runnerUrl,
      '/v1/capacity',
      { method: 'GET' },
      Math.min(orchestratorConfig.fastRunner.requestTimeoutMs, 3000),
    );
  }

  private runnerUrls() {
    const urls = orchestratorConfig.fastRunner.urls;
    if (urls.length === 0) {
      throw new Error('FAST_RUNNER_URL or FAST_RUNNER_URLS is not configured.');
    }
    return urls;
  }

  private nextIndex(length: number) {
    const index = this.nextRunnerIndex % length;
    this.nextRunnerIndex = (this.nextRunnerIndex + 1) % length;
    return index;
  }

  private async requestJsonFrom<T>(
    baseUrl: string,
    path: string,
    init: RequestInit,
    timeoutMs = orchestratorConfig.fastRunner.requestTimeoutMs,
  ): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${stripTrailingSlash(baseUrl)}${path}`, {
        ...init,
        signal: controller.signal,
        headers: buildHeaders(init.headers),
      });

      if (!response.ok) {
        const responseBody = await response.text();
        throw new FastRunnerHttpError(
          `Fast runner request failed at ${baseUrl}: ${response.status}${responseBody ? ` - ${responseBody}` : ''}`,
          response.status,
          responseBody || undefined,
        );
      }

      return (await response.json()) as T;
    } finally {
      clearTimeout(timeout);
    }
  }

}

function shouldTryAnotherRunnerForJobLookup(error: unknown) {
  return (
    (error instanceof FastRunnerHttpError && error.status === 404) ||
    isRetryableRunnerRequestError(error)
  );
}

function isRetryableRunnerSubmitError(error: unknown) {
  return isRetryableRunnerRequestError(error);
}

export function isRetryableRunnerRequestError(error: unknown) {
  if (error instanceof FastRunnerHttpError) {
    return [408, 429, 500, 502, 503, 504].includes(error.status);
  }

  if (!(error instanceof Error)) {
    return false;
  }

  return (
    error.name === 'AbortError' ||
    error.name === 'TimeoutError' ||
    error.message.includes('fetch failed') ||
    error.message.includes('ECONNREFUSED') ||
    error.message.includes('ECONNRESET') ||
    error.message.includes('ENOTFOUND') ||
    error.message.includes('ETIMEDOUT') ||
    error.message.includes('UND_ERR_CONNECT_TIMEOUT')
  );
}

function rotate<T>(items: T[], startIndex: number) {
  return [...items.slice(startIndex), ...items.slice(0, startIndex)];
}

function stripTrailingSlash(value: string) {
  return value.replace(/\/+$/, '');
}

function buildHeaders(input?: HeadersInit) {
  const headers = new Headers(input);
  headers.set('Content-Type', 'application/json');
  const token = orchestratorConfig.fastRunner.authToken;
  if (token) {
    headers.set('X-Fast-Runner-Token', token);
  }
  return headers;
}
