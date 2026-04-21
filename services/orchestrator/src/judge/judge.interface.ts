export type ManifestStrategy = 'STANDARD' | 'SPECIAL' | 'INTERACTIVE';

export type ProblemManifestCase = {
  index: number;
  inputKey: string;
  outputKey?: string;
  score: number;
  timeLimitMs?: number;
  memoryLimitKb?: number;
};

export type ProblemManifestSubtask = {
  index: number;
  title?: string;
  score: number;
  caseIndexes: number[];
};

export type ProblemManifestChecker = {
  languageKey: string;
  sourceCode?: string;
  sourceKey?: string;
};

export type ProblemManifest = {
  version: number;
  strategy: ManifestStrategy;
  cases: ProblemManifestCase[];
  subtasks?: ProblemManifestSubtask[];
  checker?: ProblemManifestChecker;
};
