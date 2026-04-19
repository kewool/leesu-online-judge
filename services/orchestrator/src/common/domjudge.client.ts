import { Injectable } from '@nestjs/common';
import { orchestratorConfig } from './config';

export type DomjudgeContest = {
  id: string;
  name?: string;
  shortname?: string;
};

export type DomjudgeSubmission = {
  id: string;
  language_id?: string;
  problem_id?: string;
  team_id?: string;
  time?: string;
};

export type DomjudgeProblem = {
  id: string;
  probid?: number | string | null;
  ordinal?: number | string | null;
  label?: string | null;
  short_name?: string | null;
  name?: string | null;
};

export type DomjudgeJudgement = {
  id: string;
  submission_id: string;
  judgement_type_id?: string | null;
  max_run_time?: string | number | null;
  start_time?: string | null;
  end_time?: string | null;
  valid?: boolean;
};

export type DomjudgeRun = {
  id: string;
  judgement_id: string;
  ordinal?: number;
  judgement_type_id?: string | null;
  run_time?: string | number | null;
  time?: string | null;
};

export type DomjudgeSubmitSourceInput = {
  contestId?: string;
  problemId: string;
  languageId: string;
  teamId?: string;
  userId?: string;
  sourceCode: string;
  filename: string;
  entryPoint?: string;
};

export type DomjudgeImportProblemInput = {
  contestId?: string;
  problemId: string;
  packageZip: Buffer;
  updateExisting: boolean;
};

export type DomjudgeImportProblemResult = {
  problem_id?: string;
  messages?: Record<string, string[]>;
};

export type DomjudgeListJudgementsInput = {
  contestId?: string;
  submissionId?: string;
  result?: string;
};

export type DomjudgeListRunsInput = {
  contestId?: string;
  judgementId?: string;
  firstId?: string;
  lastId?: string;
  limit?: number;
};

export class DomjudgeHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly responseBody?: string,
  ) {
    super(message);
    this.name = 'DomjudgeHttpError';
  }
}

@Injectable()
export class DomjudgeClient {
  async listContests(): Promise<DomjudgeContest[]> {
    return this.request<DomjudgeContest[]>('/contests');
  }

  async submitSource(input: DomjudgeSubmitSourceInput): Promise<DomjudgeSubmission> {
    const config = requireDomjudgeConfig();
    const form = new FormData();
    form.append('problem', input.problemId);
    form.append('language', input.languageId);
    form.append('team_id', input.teamId ?? config.teamId);
    form.append('user_id', input.userId ?? config.userId);
    if (input.entryPoint) {
      form.append('entry_point', input.entryPoint);
    }
    form.append(
      'code',
      new Blob([input.sourceCode], { type: 'text/plain' }),
      input.filename,
    );

    return this.request<DomjudgeSubmission>(
      `/contests/${encodeURIComponent(input.contestId ?? config.contestId)}/submissions`,
      {
        method: 'POST',
        body: form,
      },
    );
  }

  async listSubmissions(contestId = requireDomjudgeConfig().contestId) {
    return this.request<DomjudgeSubmission[]>(
      `/contests/${encodeURIComponent(contestId)}/submissions`,
    );
  }

  async listProblems(contestId = requireDomjudgeConfig().contestId) {
    return this.request<DomjudgeProblem[]>(
      `/contests/${encodeURIComponent(contestId)}/problems`,
    );
  }

  async importProblemPackage(
    input: DomjudgeImportProblemInput,
  ): Promise<DomjudgeImportProblemResult> {
    const config = requireDomjudgeConfig();
    const form = new FormData();
    form.append(
      'zip',
      new Blob([new Uint8Array(input.packageZip)], { type: 'application/zip' }),
      `${input.problemId}.zip`,
    );
    if (input.updateExisting) {
      form.append('problem', input.problemId);
    }

    return this.request<DomjudgeImportProblemResult>(
      `/contests/${encodeURIComponent(input.contestId ?? config.contestId)}/problems`,
      {
        method: 'POST',
        body: form,
      },
    );
  }

  async listJudgements(input: DomjudgeListJudgementsInput = {}) {
    const config = requireDomjudgeConfig();
    const contestId = input.contestId ?? config.contestId;
    const params = new URLSearchParams();
    if (input.submissionId) {
      params.set('submission_id', input.submissionId);
    }
    if (input.result) {
      params.set('result', input.result);
    }

    return this.request<DomjudgeJudgement[]>(
      withQuery(
        `/contests/${encodeURIComponent(contestId)}/judgements`,
        params,
      ),
    );
  }

  async listRuns(input: DomjudgeListRunsInput = {}) {
    const config = requireDomjudgeConfig();
    const contestId = input.contestId ?? config.contestId;
    const params = new URLSearchParams();
    if (input.judgementId) {
      params.set('judging_id', input.judgementId);
    }
    if (input.firstId) {
      params.set('first_id', input.firstId);
    }
    if (input.lastId) {
      params.set('last_id', input.lastId);
    }
    if (input.limit !== undefined) {
      params.set('limit', String(input.limit));
    }

    return this.request<DomjudgeRun[]>(
      withQuery(`/contests/${encodeURIComponent(contestId)}/runs`, params),
    );
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const config = requireDomjudgeConfig();
    const response = await fetch(`${config.apiBaseUrl}${normalizePath(path)}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        Authorization: buildBasicAuthHeader(config.username, config.password),
        ...init.headers,
      },
    });

    if (!response.ok) {
      const responseBody = await response.text();
      throw new DomjudgeHttpError(
        `DOMjudge request failed: ${response.status}${responseBody ? ` - ${responseBody}` : ''}`,
        response.status,
        responseBody || undefined,
      );
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  }
}

function requireDomjudgeConfig() {
  const { baseUrl, username, password, contestId, teamId, userId } =
    orchestratorConfig.domjudge;
  if (!baseUrl || !username || !password || !contestId || !teamId || !userId) {
    throw new Error(
      'DOMjudge client is not configured. Set DOMJUDGE_BASE_URL, DOMJUDGE_USERNAME, DOMJUDGE_PASSWORD, DOMJUDGE_CONTEST_ID, DOMJUDGE_TEAM_ID, and DOMJUDGE_USER_ID.',
    );
  }

  return {
    apiBaseUrl: `${stripTrailingSlash(baseUrl)}/api/v4`,
    username,
    password,
    contestId,
    teamId,
    userId,
  };
}

function buildBasicAuthHeader(username: string, password: string) {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf-8').toString('base64')}`;
}

function normalizePath(path: string) {
  return path.startsWith('/') ? path : `/${path}`;
}

function withQuery(path: string, params: URLSearchParams) {
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

function stripTrailingSlash(value: string) {
  return value.replace(/\/+$/, '');
}
