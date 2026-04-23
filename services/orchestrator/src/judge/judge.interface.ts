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

export type ProblemManifestDefaultChecker = {
  type?: 'default';
  policy?: 'loj-default-v1';
};

export type ProblemManifestNumericChecker = {
  type: 'numeric';
  policy?: 'loj-numeric-v1';
  absEps?: number;
  relEps?: number;
};

export type ProblemManifestExecutableChecker = {
  type?: 'custom';
  policy?: 'loj-special-v1';
  languageKey: string;
  sourceCode?: string;
  sourceKey?: string;
  checkerBuildId?: string;
  checkerSpecHash?: string;
  artifactKey?: string;
  artifactSha256?: string;
};

export type ProblemManifestChecker =
  | ProblemManifestDefaultChecker
  | ProblemManifestNumericChecker
  | ProblemManifestExecutableChecker;

export type ProblemManifest = {
  version: number;
  strategy: ManifestStrategy;
  cases: ProblemManifestCase[];
  subtasks?: ProblemManifestSubtask[];
  checker?: ProblemManifestChecker;
};
