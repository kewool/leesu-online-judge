import { Injectable } from '@nestjs/common';
import JSZip from 'jszip';
import { orchestratorConfig } from './config';

type Judge0SubmissionRequest = {
  language_id: number;
  source_code: string;
  stdin?: string;
  expected_output?: string;
  additional_files?: string;
  cpu_time_limit?: number;
  wall_time_limit?: number;
  memory_limit?: number;
  redirect_stderr_to_stdout?: boolean;
  enable_network?: boolean;
};

type Judge0SubmissionResult = {
  token: string;
  status?: {
    id: number;
    description: string;
  };
  status_id?: number;
  stdout?: string | null;
  stderr?: string | null;
  compile_output?: string | null;
  message?: string | null;
  time?: string | number | null;
  memory?: number | null;
  exit_code?: number | null;
  exit_signal?: number | null;
};

const SERVICE_CONNECT_NAMESPACE = 'loj-internal';

@Injectable()
export class Judge0Client {
  async submitBatch(submissions: Judge0SubmissionRequest[]) {
    const response = await fetchWithServiceConnectFallback(
      `/submissions/batch?base64_encoded=${orchestratorConfig.judge0.enableBase64}`,
      {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({ submissions }),
      },
    );

    if (!response.ok) {
      throw new Error(`Judge0 batch submission failed: ${response.status}`);
    }

    const payload = (await response.json()) as
      | Array<{ token: string }>
      | { submissions?: Array<{ token: string }> };

    if (Array.isArray(payload)) {
      return payload;
    }

    if (Array.isArray(payload.submissions)) {
      return payload.submissions;
    }

    throw new Error('Judge0 batch submission returned an unexpected payload.');
  }

  async fetchBatch(tokens: string[]): Promise<Judge0SubmissionResult[]> {
    const params = new URLSearchParams({
      tokens: tokens.join(','),
      base64_encoded: String(orchestratorConfig.judge0.enableBase64),
      fields:
        'token,status_id,status,stdout,stderr,compile_output,message,time,memory,exit_code,exit_signal',
    });

    const response = await fetchWithServiceConnectFallback(
      `/submissions/batch?${params.toString()}`,
      {
        headers: buildHeaders(),
      },
    );

    if (!response.ok) {
      throw new Error(`Judge0 batch fetch failed: ${response.status}`);
    }

    const payload = (await response.json()) as
      | Judge0SubmissionResult[]
      | { submissions?: Judge0SubmissionResult[] };

    if (Array.isArray(payload)) {
      return payload;
    }

    if (Array.isArray(payload.submissions)) {
      return payload.submissions;
    }

    throw new Error('Judge0 batch fetch returned an unexpected payload.');
  }

  encodeText(value: string | undefined): string | undefined {
    if (value === undefined) {
      return undefined;
    }

    return orchestratorConfig.judge0.enableBase64
      ? Buffer.from(value, 'utf-8').toString('base64')
      : value;
  }

  decodeText(value: string | null | undefined): string | undefined {
    if (!value) {
      return undefined;
    }

    return orchestratorConfig.judge0.enableBase64
      ? Buffer.from(value, 'base64').toString('utf-8')
      : value;
  }

  async buildAdditionalFiles(files: Record<string, string>): Promise<string> {
    const zip = new JSZip();

    Object.entries(files).forEach(([path, content]) => {
      zip.file(path, content);
    });

    return zip.generateAsync({ type: 'base64' });
  }
}

function buildHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(orchestratorConfig.judge0.authToken
      ? { 'X-Auth-Token': orchestratorConfig.judge0.authToken }
      : {}),
  };
}

async function fetchWithServiceConnectFallback(
  path: string,
  init?: RequestInit,
) {
  let lastError: unknown = null;

  for (const baseUrl of buildServiceConnectBaseUrls(
    orchestratorConfig.judge0.baseUrl,
  )) {
    try {
      return await fetch(`${baseUrl}${path}`, init);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError ?? new Error('Judge0 request failed.');
}

function buildServiceConnectBaseUrls(baseUrl: string) {
  const urls = [stripTrailingSlash(baseUrl)];

  try {
    const parsed = new URL(baseUrl);
    if (!parsed.hostname.includes('.')) {
      const fallback = new URL(baseUrl);
      fallback.hostname = `${parsed.hostname}.${SERVICE_CONNECT_NAMESPACE}`;
      const fallbackUrl = stripTrailingSlash(fallback.toString());
      if (!urls.includes(fallbackUrl)) {
        urls.push(fallbackUrl);
      }
    }
  } catch {
    return urls;
  }

  return urls;
}

function stripTrailingSlash(value: string) {
  return value.replace(/\/+$/, '');
}
