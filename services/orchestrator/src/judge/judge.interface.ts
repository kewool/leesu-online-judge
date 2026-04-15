export type ManifestStrategy = 'STANDARD' | 'SPECIAL' | 'INTERACTIVE';

export type ProblemManifestCase = {
  index: number;
  inputKey: string;
  outputKey?: string;
  score: number;
  timeLimitMs?: number;
  memoryLimitKb?: number;
};

export type ProblemManifestChecker = {
  languageKey: 'cpp17' | 'python3' | 'java17';
  sourceCode?: string;
  sourceKey?: string;
};

export type ProblemManifest = {
  version: number;
  strategy: ManifestStrategy;
  cases: ProblemManifestCase[];
  checker?: ProblemManifestChecker;
};
