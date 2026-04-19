import { Injectable } from '@nestjs/common';
import { orchestratorConfig } from './config';

export type FastRunnerSourceRef = {
  storageKey?: string;
  downloadUrl?: string;
  contentBase64?: string;
  sha256: string;
};

export type FastRunnerCase = {
  index: number;
  score: number;
  inputKey?: string;
  inputDownloadUrl?: string;
  inputContentBase64?: string;
  inputSha256: string;
  outputKey?: string;
  outputDownloadUrl?: string;
  outputContentBase64?: string;
  outputSha256: string;
  timeLimitMs: number;
  memoryLimitKb: number;
};

export type FastRunnerJobRequest = {
  submissionId: string;
  languageKey: string;
  source: FastRunnerSourceRef;
  limits: {
    timeLimitMs: number;
    memoryLimitKb: number;
    outputLimitKb: number;
    wallTimeMultiplier: number;
  };
  checker: {
    type: 'default';
    policy: string;
  };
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
  response?: FastRunnerJobResponse;
  error?: string;
  cases: Array<{
    caseIndex: number;
    status: 'PENDING' | 'RUNNING' | 'COMPLETED';
    result?: FastRunnerCaseResult;
  }>;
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
  async submitJob(
    request: FastRunnerJobRequest,
  ): Promise<FastRunnerJobSnapshot> {
    return this.requestJson<FastRunnerJobSnapshot>('/v1/jobs', {
      method: 'POST',
      body: JSON.stringify(request),
    });
  }

  async getJob(jobId: string): Promise<FastRunnerJobSnapshot> {
    return this.requestJson<FastRunnerJobSnapshot>(
      `/v1/jobs/${encodeURIComponent(jobId)}`,
      { method: 'GET' },
    );
  }

  async cancelJob(jobId: string): Promise<FastRunnerJobSnapshot> {
    return this.requestJson<FastRunnerJobSnapshot>(
      `/v1/jobs/${encodeURIComponent(jobId)}:cancel`,
      { method: 'POST' },
    );
  }

  async runJob(request: FastRunnerJobRequest): Promise<FastRunnerJobResponse> {
    return this.requestJson<FastRunnerJobResponse>('/v1/jobs:run', {
      method: 'POST',
      body: JSON.stringify(request),
    });
  }

  private async requestJson<T>(path: string, init: RequestInit): Promise<T> {
    const baseUrl = orchestratorConfig.fastRunner.url;
    if (!baseUrl) {
      throw new Error('FAST_RUNNER_URL is not configured.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      orchestratorConfig.fastRunner.requestTimeoutMs,
    );

    try {
      const response = await fetch(`${stripTrailingSlash(baseUrl)}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
      });

      if (!response.ok) {
        const responseBody = await response.text();
        throw new FastRunnerHttpError(
          `Fast runner request failed: ${response.status}${responseBody ? ` - ${responseBody}` : ''}`,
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

function stripTrailingSlash(value: string) {
  return value.replace(/\/+$/, '');
}
