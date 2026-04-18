import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import {
  DuelMatchStatus,
  Prisma,
  ProblemJudgeDataStatus,
  ProblemVerificationStatus,
  SubmissionStatus,
  SubmissionKind,
  SubmissionVerdict,
  UserRole,
} from '@prisma/client';
import {
  JudgeBatchState,
  JudgeExecutionStage,
  JudgeExecutionState,
} from '../../../../packages/generated/judge-client';
import { Job, Queue, Worker } from 'bullmq';
import type Redis from 'ioredis';
import { orchestratorConfig } from '../common/config';
import { Judge0Client, Judge0HttpError } from '../common/judge0.client';
import { JudgePrismaService } from '../common/judge-prisma.service';
import { MainPrismaService } from '../common/main-prisma.service';
import { OrchestratorRedisService } from '../common/redis.service';
import { StorageService } from '../common/storage.service';
import type { ProblemManifest } from './judge.interface';
import {
  MAX_SIMILARITY_REVIEWS_PER_SUBMISSION,
  SUBMISSION_SIMILARITY_DETECTOR_VERSION,
  buildSubmissionSimilarityProfile,
  compareSubmissionSimilarityProfiles,
  isSubmissionSimilaritySuspicious,
  shouldAnalyzeSubmissionSimilarity,
  type SubmissionSimilarityProfile,
} from './code-similarity';

const DUEL_RATING_K = 32;
const JUDGE0_BATCH_LIMIT = 20;
const PROGRAM_CASE_BATCH_CONCURRENCY = 4;
const PROGRAM_RUN_MANY_CHUNK_SIZE = 16;
const PROGRAM_RUN_MANY_CHUNK_CONCURRENCY = PROGRAM_CASE_BATCH_CONCURRENCY;
const PROGRAM_ARTIFACT_METADATA_FILE = '.oj-internal.json';
const PROGRAM_COMPILE_ARTIFACT_VERSION = 'compile-artifact-v1';
const PROGRAM_COMPILE_ARTIFACT_PREFIX = 'judge-artifacts';
const PROGRAM_COMPILE_ARTIFACT_URL_TTL_SECONDS = 3600;
const PROGRAM_RUN_MANY_RESULTS_VERSION = 'run-many-v1';
const SUBMISSION_PROCESSING_LOCK_TTL_MS = 6 * 60 * 60 * 1000;
const RUN_ONLY_SOURCE_PLACEHOLDER = '// compile artifact reuse';
const COMPILE_ARTIFACT_ENABLED_LANGUAGE_KEYS = new Set([
  'c',
  'cpp17',
  'csharp',
  'go',
  'java17',
  'kotlin',
  'rust',
  'swift',
  'typescript',
]);

type SubmissionJobData = {
  submissionId: string;
  rejudgeTaskId?: string;
};

type FinalizedCase = {
  caseIndex: number;
  verdict: SubmissionVerdict;
  runtimeMs: number | null;
  memoryKb: number | null;
  score: number;
  stdoutPreview?: string;
  stderrPreview?: string;
  checkerMessage?: string;
  compilerOutput?: string;
};

type LoadedProgramCase = {
  testcase: ProblemManifest['cases'][number];
  stdin: string;
  expectedOutput?: string;
};

type RunManyJudge0CaseResult = {
  case_index: number;
  status_id: number;
  status_description?: string;
  time?: string | number | null;
  wall_time?: string | number | null;
  memory?: number | null;
  stdout?: string | null;
  stderr?: string | null;
  compile_output?: string | null;
  message?: string | null;
  exit_code?: number | null;
  exit_signal?: number | null;
};

type LoadedSubmission = {
  id: string;
  userId: string;
  problemId: string;
  contestId: string | null;
  kind: SubmissionKind;
  sourceHash: string | null;
  judgeFingerprint: string | null;
  sourceStorageKey: string;
  languageKey: string;
  submittedAt: Date;
  user: {
    id: string;
    role: UserRole;
  };
  problem: {
    id: string;
    number: number;
    createdById: string;
    bundleManifestKey: string;
    timeLimitMs: number;
    memoryLimitKb: number;
  };
  sourceCode: string;
};

@Injectable()
export class JudgeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JudgeService.name);
  private queue!: Queue<SubmissionJobData>;
  private worker!: Worker<SubmissionJobData>;
  private workerConnection!: Redis;

  constructor(
    private readonly mainPrisma: MainPrismaService,
    private readonly judgePrisma: JudgePrismaService,
    private readonly redis: OrchestratorRedisService,
    private readonly storage: StorageService,
    private readonly judge0: Judge0Client,
  ) {}

  async onModuleInit(): Promise<void> {
    this.queue = new Queue<SubmissionJobData>('submission-evaluation', {
      connection: this.redis.judgeConnection,
    });
    this.workerConnection = this.redis.judgeConnection.duplicate();
    this.worker = new Worker<SubmissionJobData>(
      'submission-evaluation',
      async (job) => this.processSubmissionJob(job),
      {
        connection: this.workerConnection,
        concurrency: 4,
      },
    );
    this.worker.on('failed', (job, error) => {
      this.logger.error(
        `Submission job failed: ${job?.data.submissionId ?? 'unknown'}`,
        error.stack,
      );
    });
    await this.updateQueueMetrics();
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([
      this.worker?.close(),
      this.queue?.close(),
      this.workerConnection?.quit(),
    ]);
  }

  async enqueueSubmission(submissionId: string, rejudgeTaskId?: string) {
    const submission = await this.mainPrisma.submission.findUnique({
      where: { id: submissionId },
      select: { id: true },
    });

    if (!submission) {
      throw new NotFoundException('Submission does not exist.');
    }

    await this.queue.add(
      'evaluate',
      {
        submissionId,
        rejudgeTaskId,
      },
      {
        jobId: buildSubmissionQueueJobId(submissionId),
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
    await this.updateQueueMetrics();

    return { queued: true, submissionId };
  }

  async enqueueRejudge(taskId: string) {
    const task = await this.mainPrisma.rejudgeTask.findUnique({
      where: { id: taskId },
    });
    if (!task) {
      throw new NotFoundException('Rejudge task does not exist.');
    }

    const submissions = task.submissionId
      ? await this.mainPrisma.submission.findMany({
          where: { id: task.submissionId },
          select: { id: true },
        })
      : await this.mainPrisma.submission.findMany({
          where: task.problemId ? { problemId: task.problemId } : undefined,
          select: { id: true },
        });

    await this.mainPrisma.rejudgeTask.update({
      where: { id: task.id },
      data: {
        status: 'RUNNING',
        startedAt: new Date(),
      },
    });

    for (const submission of submissions) {
      await this.enqueueSubmission(submission.id, task.id);
    }

    await this.mainPrisma.rejudgeTask.update({
      where: { id: task.id },
      data: {
        status: 'COMPLETED',
        finishedAt: new Date(),
      },
    });

    return {
      queued: submissions.length,
      taskId,
    };
  }

  async getSubmissionProgress(submissionId: string) {
    const submission = await this.mainPrisma.submission.findUnique({
      where: { id: submissionId },
      select: {
        id: true,
        status: true,
      },
    });

    if (!submission) {
      throw new NotFoundException('Submission does not exist.');
    }

    const judgeBatch = await this.judgePrisma.judgeBatch.findUnique({
      where: { submissionId },
      include: {
        executions: {
          where: {
            stage: JudgeExecutionStage.PROGRAM,
          },
          select: {
            caseIndex: true,
            state: true,
            statusDescription: true,
          },
          orderBy: {
            caseIndex: 'asc',
          },
        },
      },
    });

    const [queueDepthRaw, avgWaitMsRaw] = await Promise.all([
      this.redis.appPublisher.get('oj:judge:queueDepth'),
      this.redis.appPublisher.get('oj:judge:avgWaitMs'),
    ]);

    const totalCases = Array.isArray(judgeBatch?.manifestSnapshot)
      ? 0
      : Array.isArray((judgeBatch?.manifestSnapshot as { cases?: unknown[] } | null)?.cases)
        ? ((judgeBatch?.manifestSnapshot as { cases: unknown[] }).cases.length ?? 0)
        : judgeBatch?.executions.length ?? 0;

    const completedCases =
      judgeBatch?.executions.filter((execution) => isExecutionTerminal(execution.state))
        .length ?? 0;

    const currentExecution =
      judgeBatch?.executions.find(
        (execution) => execution.state === JudgeExecutionState.PROCESSING,
      ) ??
      judgeBatch?.executions.find(
        (execution) =>
          execution.state === JudgeExecutionState.SENT ||
          execution.state === JudgeExecutionState.PENDING,
      ) ??
      null;
    const visibleProgressCases =
      completedCases +
      (submission.status === SubmissionStatus.RUNNING && currentExecution ? 1 : 0);

    const percent =
      submission.status === SubmissionStatus.COMPLETED ||
      submission.status === SubmissionStatus.FAILED
        ? 100
        : totalCases > 0
          ? Math.max(
              visibleProgressCases > 0 ? 1 : 0,
              Math.min(99, Math.floor((visibleProgressCases / totalCases) * 100)),
            )
          : 0;

    return {
      progress: {
        state: submission.status,
        batchState: judgeBatch?.state ?? null,
        percent,
        totalCases,
        completedCases,
        processingCases:
          currentExecution?.state === JudgeExecutionState.PROCESSING ? 1 : 0,
        currentCase:
          currentExecution && Number.isInteger(currentExecution.caseIndex)
            ? currentExecution.caseIndex + 1
            : null,
        currentStatusDescription: currentExecution?.statusDescription ?? null,
        pollAttempts: judgeBatch?.pollAttempts ?? 0,
        queueDepth:
          submission.status !== SubmissionStatus.QUEUED ||
          queueDepthRaw === null || Number.isNaN(Number(queueDepthRaw))
            ? null
            : Number(queueDepthRaw),
        estimatedWaitMs:
          submission.status !== SubmissionStatus.QUEUED ||
          avgWaitMsRaw === null || Number.isNaN(Number(avgWaitMsRaw))
            ? null
            : Number(avgWaitMsRaw),
      },
    };
  }

  private async processSubmissionJob(job: Job<SubmissionJobData>) {
    const lockKey = buildSubmissionProcessingLockKey(job.data.submissionId);
    const lockToken = randomUUID();
    const lockAcquired = await this.acquireSubmissionProcessingLock(
      lockKey,
      lockToken,
    );

    if (!lockAcquired) {
      this.logger.warn(
        `Skipping duplicate submission judge job for ${job.data.submissionId}.`,
      );
      await this.updateQueueMetrics();
      return;
    }

    try {
      const storedSubmission = await this.mainPrisma.submission.findUnique({
        where: { id: job.data.submissionId },
        include: {
          user: true,
          problem: true,
          contest: {
            select: {
              id: true,
              startAt: true,
            },
          },
        },
      });

      if (!storedSubmission) {
        throw new NotFoundException('Submission does not exist.');
      }

      if (
        !job.data.rejudgeTaskId &&
        storedSubmission.status !== SubmissionStatus.QUEUED
      ) {
        this.logger.warn(
          `Skipping stale submission judge job for ${storedSubmission.id} with status ${storedSubmission.status}.`,
        );
        return;
      }

      const sourceCode = await this.getSubmissionSource(
        storedSubmission.sourceStorageKey!,
      );
      const submission: LoadedSubmission = {
        ...storedSubmission,
        sourceStorageKey: storedSubmission.sourceStorageKey!,
        sourceCode,
      };

      if (!job.data.rejudgeTaskId) {
        const cachedSubmission = await this.findReusableSubmission(submission);
        if (cachedSubmission) {
          await this.applyCachedResult(submission, cachedSubmission);
          return;
        }
      }

      const manifest = await this.storage.getProblemJson<ProblemManifest>(
        submission.problem.bundleManifestKey,
      );

      if (manifest.strategy === 'INTERACTIVE') {
        throw new InternalServerErrorException(
          'Interactive judge manifests are not supported by the current runner.',
        );
      }

      await this.mainPrisma.submission.update({
        where: { id: submission.id },
        data: {
          status: SubmissionStatus.RUNNING,
          verdict: SubmissionVerdict.RUNNING,
          startedAt: new Date(),
        },
      });

      const judgeBatch = await this.judgePrisma.judgeBatch.upsert({
        where: { submissionId: submission.id },
        create: {
          submissionId: submission.id,
          problemNumber: submission.problem.number,
          strategy: manifest.strategy,
          state: JudgeBatchState.DISPATCHING,
          manifestSnapshot: manifest as Prisma.JsonObject,
        },
        update: {
          strategy: manifest.strategy,
          state: JudgeBatchState.DISPATCHING,
          manifestSnapshot: manifest as Prisma.JsonObject,
          errorMessage: null,
          executions: {
            deleteMany: {},
          },
        },
      });

      try {
        const finalizedCases = await this.runCases(submission, manifest, judgeBatch.id);
        await this.finalizeSubmission(submission, judgeBatch.id, finalizedCases);
        await this.judgePrisma.judgeBatch.update({
          where: { id: judgeBatch.id },
          data: {
            state: JudgeBatchState.COMPLETED,
          },
        });
      } catch (error) {
        await this.judgePrisma.judgeBatch.update({
          where: { id: judgeBatch.id },
          data: {
            state: JudgeBatchState.FAILED,
            errorMessage:
              error instanceof Error ? error.message : 'Unknown judge failure',
          },
        });
        await this.mainPrisma.submission.update({
          where: { id: submission.id },
          data: {
            status: SubmissionStatus.FAILED,
            verdict: SubmissionVerdict.SYSTEM_ERROR,
            compilerOutput:
              error instanceof Error ? error.message : 'Unknown judge failure',
            finishedAt: new Date(),
          },
        });
        throw error;
      }
    } finally {
      await Promise.all([
        this.releaseSubmissionProcessingLock(lockKey, lockToken),
        this.updateQueueMetrics(),
      ]);
    }
  }

  private async acquireSubmissionProcessingLock(
    key: string,
    token: string,
  ): Promise<boolean> {
    const result = await this.redis.judgeConnection.set(
      key,
      token,
      'PX',
      SUBMISSION_PROCESSING_LOCK_TTL_MS,
      'NX',
    );
    return result === 'OK';
  }

  private async releaseSubmissionProcessingLock(
    key: string,
    token: string,
  ): Promise<void> {
    await this.redis.judgeConnection.eval(
      `
      if redis.call("get", KEYS[1]) == ARGV[1] then
        return redis.call("del", KEYS[1])
      end
      return 0
      `,
      1,
      key,
      token,
    );
  }

  private async findReusableSubmission(submission: {
    id: string;
    problemId: string;
    kind: SubmissionKind;
    languageKey: string;
    sourceHash: string | null;
    judgeFingerprint: string | null;
  }) {
    if (!submission.sourceHash || !submission.judgeFingerprint) {
      return null;
    }

    return this.mainPrisma.submission.findFirst({
      where: {
        id: {
          not: submission.id,
        },
        problemId: submission.problemId,
        kind: submission.kind,
        languageKey: submission.languageKey,
        sourceHash: submission.sourceHash,
        judgeFingerprint: submission.judgeFingerprint,
        finishedAt: {
          not: null,
        },
        NOT: {
          verdict: SubmissionVerdict.SYSTEM_ERROR,
        },
      },
      include: {
        testcaseResults: {
          orderBy: {
            caseIndex: 'asc',
          },
        },
      },
      orderBy: {
        finishedAt: 'desc',
      },
    });
  }

  private async runCases(
    submission: LoadedSubmission,
    manifest: ProblemManifest,
    judgeBatchId: string,
  ): Promise<FinalizedCase[]> {
    if (!this.shouldUseCompileArtifact(submission.languageKey)) {
      return this.runProgramCaseBatches(
        submission,
        manifest,
        judgeBatchId,
        this.judge0.encodeText(submission.sourceCode)!,
      );
    }

    const artifactKey = this.buildCompileArtifactKey(submission);
    try {
      const compileResult = await this.compileProgramArtifact(submission, artifactKey);

      if (
        mapJudgeVerdict(
          compileResult.status?.id ?? compileResult.status_id,
          compileResult.status?.description,
          compileResult.stderr,
          compileResult.compile_output,
        ) !== SubmissionVerdict.ACCEPTED
      ) {
        return [this.toFinalizedCase(0, 0, compileResult)];
      }

      if (manifest.strategy !== 'STANDARD') {
        const runOnlyAdditionalFiles =
          await this.buildProgramArtifactAdditionalFiles({
            mode: 'run_only',
            artifactKey,
          });

        return this.runProgramCaseBatches(
          submission,
          manifest,
          judgeBatchId,
          this.judge0.encodeText(RUN_ONLY_SOURCE_PLACEHOLDER)!,
          runOnlyAdditionalFiles,
        );
      }

      return this.runProgramCasesRunMany(
        submission,
        manifest,
        judgeBatchId,
        artifactKey,
      );
    } finally {
      try {
        await this.cleanupProgramArtifact(artifactKey);
      } catch (error) {
        this.logger.warn(
          `Failed to clean temporary compile artifact for submission ${submission.id}: ${
            error instanceof Error ? error.message : 'Unknown cleanup failure'
          }`,
        );
      }
    }
  }

  private async runProgramCaseBatches(
    submission: LoadedSubmission,
    manifest: ProblemManifest,
    judgeBatchId: string,
    encodedSourceCode: string,
    additionalFiles?: string,
  ): Promise<FinalizedCase[]> {
    const finalizedCases: FinalizedCase[] = [];

    for (const testcaseBatch of chunkArray(
      manifest.cases,
      PROGRAM_CASE_BATCH_CONCURRENCY,
    )) {
      const loadedBatch = await this.loadProgramCases(testcaseBatch);

      const tokens = await this.submitProgramRequests(
        loadedBatch.map(({ testcase, stdin, expectedOutput }) => ({
          language_id: this.resolveLanguageId(submission.languageKey),
          source_code: encodedSourceCode,
          stdin: this.judge0.encodeText(stdin),
          expected_output:
            manifest.strategy === 'STANDARD'
              ? this.judge0.encodeText(expectedOutput)
              : undefined,
          additional_files: additionalFiles,
          cpu_time_limit:
            (testcase.timeLimitMs ?? submission.problem.timeLimitMs) / 1000,
          wall_time_limit:
            ((testcase.timeLimitMs ?? submission.problem.timeLimitMs) * 2) / 1000,
          memory_limit: testcase.memoryLimitKb ?? submission.problem.memoryLimitKb,
          redirect_stderr_to_stdout: false,
          enable_network: false,
        })),
      );

      if (tokens.length !== loadedBatch.length || tokens.some((token) => !token?.token)) {
        throw new InternalServerErrorException(
          `Judge0 did not return tokens for all cases in batch starting at case ${loadedBatch[0]?.testcase.index + 1}.`,
        );
      }

      await Promise.all(
        loadedBatch.map(({ testcase }, index) =>
          this.judgePrisma.judgeExecution.create({
            data: {
              batchId: judgeBatchId,
              caseIndex: testcase.index,
              stage: JudgeExecutionStage.PROGRAM,
              state: JudgeExecutionState.SENT,
              languageKey: submission.languageKey,
              token: tokens[index]!.token,
              stdinKey: testcase.inputKey,
              expectedKey: testcase.outputKey,
              sourceHash: hashSource(submission.sourceCode),
            },
          }),
        ),
      );

      const programResults = await this.pollForResults(
        tokens.map((token) => token.token),
      );
      const resultByToken = new Map(
        programResults.map((result) => [result.token, result] as const),
      );

      let shouldStop = false;
      for (let index = 0; index < loadedBatch.length; index += 1) {
        const { testcase, stdin, expectedOutput } = loadedBatch[index]!;
        const token = tokens[index]!.token;
        const programResult = resultByToken.get(token);

        if (!programResult) {
          throw new InternalServerErrorException(
            `Judge0 did not return a result for case ${testcase.index + 1}.`,
          );
        }

        await this.updateExecutionRecord(
          judgeBatchId,
          testcase.index,
          JudgeExecutionStage.PROGRAM,
          submission.languageKey,
          programResult,
        );

        const finalizedCase =
          manifest.strategy === 'SPECIAL'
            ? await this.runSpecialChecker(
                submission,
                manifest,
                judgeBatchId,
                testcase.index,
                stdin,
                expectedOutput,
                testcase.score,
                programResult,
              )
            : this.toFinalizedCase(testcase.index, testcase.score, programResult);

        finalizedCases.push(finalizedCase);

        if (finalizedCase.verdict !== SubmissionVerdict.ACCEPTED) {
          shouldStop = true;
        }
      }

      if (shouldStop) {
        break;
      }
    }

    return finalizedCases;
  }

  private async runProgramCasesRunMany(
    submission: LoadedSubmission,
    manifest: ProblemManifest,
    judgeBatchId: string,
    artifactKey: string,
  ): Promise<FinalizedCase[]> {
    const loadedCases = await this.loadProgramCases(manifest.cases);

    await this.judgePrisma.judgeExecution.createMany({
      data: loadedCases.map(({ testcase }) => ({
        batchId: judgeBatchId,
        caseIndex: testcase.index,
        stage: JudgeExecutionStage.PROGRAM,
        state: JudgeExecutionState.SENT,
        languageKey: submission.languageKey,
        token: null,
        stdinKey: testcase.inputKey,
        expectedKey: testcase.outputKey,
        sourceHash: hashSource(submission.sourceCode),
      })),
    });

    const loadedCaseByIndex = new Map(
      loadedCases.map((loadedCase) => [loadedCase.testcase.index, loadedCase] as const),
    );
    const finalizedCases: FinalizedCase[] = [];

    const runManyChunks = chunkArray(loadedCases, PROGRAM_RUN_MANY_CHUNK_SIZE);
    for (const chunkGroup of chunkArray(
      runManyChunks,
      PROGRAM_RUN_MANY_CHUNK_CONCURRENCY,
    )) {
      const additionalFilesList = await Promise.all(
        chunkGroup.map((chunk) =>
          this.buildProgramArtifactAdditionalFiles({
            mode: 'run_many',
            artifactKey,
            cases: chunk.map(({ testcase, stdin, expectedOutput }) => ({
              case_index: testcase.index,
              stdin,
              expected_output: expectedOutput,
              cpu_time_limit:
                (testcase.timeLimitMs ?? submission.problem.timeLimitMs) / 1000,
              wall_time_limit:
                ((testcase.timeLimitMs ?? submission.problem.timeLimitMs) * 2) /
                1000,
              memory_limit:
                testcase.memoryLimitKb ?? submission.problem.memoryLimitKb,
            })),
          }),
        ),
      );

      const tokens = await this.submitProgramRequests(
        additionalFilesList.map((additionalFiles) => ({
          language_id: this.resolveLanguageId(submission.languageKey),
          source_code: this.judge0.encodeText(RUN_ONLY_SOURCE_PLACEHOLDER)!,
          additional_files: additionalFiles,
          redirect_stderr_to_stdout: false,
          enable_network: false,
        })),
      );

      if (
        tokens.length !== chunkGroup.length ||
        tokens.some((token) => !token?.token)
      ) {
        throw new InternalServerErrorException(
          `Judge0 did not return run_many tokens for submission ${submission.id}.`,
        );
      }

      await Promise.all(
        chunkGroup.map((chunk, index) =>
          this.judgePrisma.judgeExecution.update({
            where: {
              batchId_caseIndex_stage: {
                batchId: judgeBatchId,
                caseIndex: chunk[0]!.testcase.index,
                stage: JudgeExecutionStage.PROGRAM,
              },
            },
            data: {
              token: tokens[index]!.token,
            },
          }),
        ),
      );

      const programResults = await this.pollForResults(
        tokens.map((token) => token.token),
      );

      const tokenByCaseIndex = new Map(
        chunkGroup.map((chunk, index) => [
          chunk[0]!.testcase.index,
          tokens[index]!.token,
        ] as const),
      );
      const caseResults = programResults
        .flatMap((programResult) => {
          if (!programResult) {
            throw new InternalServerErrorException(
              `Judge0 did not return a run_many result for submission ${submission.id}.`,
            );
          }
          return this.parseRunManyResult(programResult).map((caseResult) => ({
            caseResult,
            token: programResult.token,
          }));
        })
        .sort((left, right) => left.caseResult.case_index - right.caseResult.case_index);

      for (const { caseResult, token } of caseResults) {
        const loadedCase = loadedCaseByIndex.get(caseResult.case_index);
        if (!loadedCase) {
          throw new InternalServerErrorException(
            `Judge0 returned run_many result for unknown case ${caseResult.case_index + 1}.`,
          );
        }

        const normalizedResult = this.toJudge0CaseResult(
          token ?? tokenByCaseIndex.get(loadedCase.testcase.index) ?? '',
          caseResult,
        );
        await this.updateExecutionRecord(
          judgeBatchId,
          loadedCase.testcase.index,
          JudgeExecutionStage.PROGRAM,
          submission.languageKey,
          normalizedResult,
        );
        const finalizedCase = this.toFinalizedCase(
          loadedCase.testcase.index,
          loadedCase.testcase.score,
          normalizedResult,
        );
        finalizedCases.push(finalizedCase);

        if (finalizedCase.verdict !== SubmissionVerdict.ACCEPTED) {
          await this.markRunManySkippedCases(
            judgeBatchId,
            loadedCases,
            finalizedCase.caseIndex,
          );
          return finalizedCases;
        }
      }
    }

    return finalizedCases;
  }

  private async markRunManySkippedCases(
    judgeBatchId: string,
    loadedCases: LoadedProgramCase[],
    afterCaseIndex: number,
  ) {
    const skippedCaseIndexes = loadedCases
      .map((item) => item.testcase.index)
      .filter((caseIndex) => caseIndex > afterCaseIndex);

    if (skippedCaseIndexes.length === 0) {
      return;
    }

    await this.judgePrisma.judgeExecution.updateMany({
      where: {
        batchId: judgeBatchId,
        caseIndex: {
          in: skippedCaseIndexes,
        },
        stage: JudgeExecutionStage.PROGRAM,
      },
      data: {
        state: JudgeExecutionState.COMPLETED,
        statusDescription: 'Skipped after first failing case',
      },
    });
  }

  private async loadProgramCases(
    cases: ProblemManifest['cases'],
  ): Promise<LoadedProgramCase[]> {
    return Promise.all(
      cases.map(async (testcase) => {
        const [stdin, expectedOutput] = await Promise.all([
          this.storage.getProblemText(testcase.inputKey),
          testcase.outputKey
            ? this.storage.getProblemText(testcase.outputKey)
            : Promise.resolve(undefined),
        ]);

        return {
          testcase,
          stdin,
          expectedOutput,
        };
      }),
    );
  }

  private async compileProgramArtifact(
    submission: LoadedSubmission,
    artifactKey: string,
  ) {
    const additionalFiles = await this.buildProgramArtifactAdditionalFiles({
      mode: 'compile_only',
      artifactKey,
    });

    const [token] = await this.submitProgramRequests([
      {
        language_id: this.resolveLanguageId(submission.languageKey),
        source_code: this.judge0.encodeText(submission.sourceCode)!,
        additional_files: additionalFiles,
        redirect_stderr_to_stdout: false,
        enable_network: false,
      },
    ]);

    if (!token?.token) {
      throw new InternalServerErrorException(
        `Judge0 did not return a compile token for submission ${submission.id}.`,
      );
    }

    const [result] = await this.pollForResults([token.token]);
    if (!result) {
      throw new InternalServerErrorException(
        `Judge0 did not return a compile result for submission ${submission.id}.`,
      );
    }

    return result;
  }

  private async buildProgramArtifactAdditionalFiles(metadata: {
    mode: 'compile_only' | 'run_only' | 'run_many';
    artifactKey: string;
    cases?: Array<{
      case_index: number;
      stdin: string;
      expected_output?: string;
      cpu_time_limit: number;
      wall_time_limit: number;
      memory_limit: number;
    }>;
  }) {
    const artifactObjectKey = this.buildCompileArtifactObjectKey(
      metadata.artifactKey,
    );
    const [downloadUrl, uploadUrl] = await Promise.all([
      this.storage.getSubmissionArtifactDownloadUrl(
        artifactObjectKey,
        PROGRAM_COMPILE_ARTIFACT_URL_TTL_SECONDS,
      ),
      metadata.mode === 'compile_only'
        ? this.storage.getSubmissionArtifactUploadUrl(
            artifactObjectKey,
            PROGRAM_COMPILE_ARTIFACT_URL_TTL_SECONDS,
          )
        : Promise.resolve(undefined),
    ]);

    return this.judge0.buildAdditionalFiles({
      [PROGRAM_ARTIFACT_METADATA_FILE]: JSON.stringify({
        version: PROGRAM_COMPILE_ARTIFACT_VERSION,
        mode: metadata.mode,
        artifact_key: metadata.artifactKey,
        artifact_object_key: artifactObjectKey,
        artifact_download_url: downloadUrl,
        ...(metadata.cases ? { cases: metadata.cases } : {}),
        ...(uploadUrl ? { artifact_upload_url: uploadUrl } : {}),
      }),
    });
  }

  private buildCompileArtifactKey(submission: LoadedSubmission) {
    return createHash('sha256')
      .update(`${PROGRAM_COMPILE_ARTIFACT_VERSION}:${submission.id}`)
      .digest('hex');
  }

  private buildCompileArtifactObjectKey(artifactKey: string) {
    return `${PROGRAM_COMPILE_ARTIFACT_PREFIX}/${artifactKey}.tar.gz`;
  }

  private shouldUseCompileArtifact(languageKey: string) {
    return COMPILE_ARTIFACT_ENABLED_LANGUAGE_KEYS.has(languageKey);
  }

  private async cleanupProgramArtifact(
    artifactKey: string,
  ) {
    await this.storage.deleteSubmissionArtifact(
      this.buildCompileArtifactObjectKey(artifactKey),
    );
  }

  private async runSpecialChecker(
    submission: {
      languageKey: string;
      sourceCode: string;
    },
    manifest: ProblemManifest,
    judgeBatchId: string,
    caseIndex: number,
    stdin: string,
    expectedOutput: string | undefined,
    score: number,
    programResult: Awaited<ReturnType<JudgeService['pollForResults']>>[number],
  ): Promise<FinalizedCase> {
    const preliminary = this.toFinalizedCase(caseIndex, score, programResult);
    if (preliminary.verdict !== SubmissionVerdict.ACCEPTED) {
      return preliminary;
    }

    const checker = manifest.checker;
    if (!checker) {
      throw new InternalServerErrorException(
        'Special judge manifest is missing checker configuration.',
      );
    }

    const checkerSource = checker.sourceCode
      ? checker.sourceCode
      : await this.storage.getProblemText(checker.sourceKey!);
    const additionalFiles = await this.judge0.buildAdditionalFiles({
      'input.txt': stdin,
      'expected.txt': expectedOutput ?? '',
      'actual.txt': programResult.stdout ?? '',
    });

    const checkerTokens = await this.judge0.submitBatch([
      {
        language_id: this.resolveLanguageId(checker.languageKey),
        source_code: this.judge0.encodeText(checkerSource)!,
        additional_files: additionalFiles,
        cpu_time_limit: 2,
        wall_time_limit: 4,
        memory_limit: 65536,
        enable_network: false,
      },
    ]);

    await this.judgePrisma.judgeExecution.create({
      data: {
        batchId: judgeBatchId,
        caseIndex,
        stage: JudgeExecutionStage.CHECKER,
        state: JudgeExecutionState.SENT,
        languageKey: checker.languageKey,
        token: checkerTokens[0]?.token,
      },
    });

    const checkerResult = (await this.pollForResults([checkerTokens[0]!.token]))[0]!;
    await this.updateExecutionRecord(
      judgeBatchId,
      caseIndex,
      JudgeExecutionStage.CHECKER,
      checker.languageKey,
      checkerResult,
    );

    const checkerVerdict = this.toFinalizedCase(caseIndex, score, checkerResult);
    return {
      ...preliminary,
      verdict: checkerVerdict.verdict,
      score:
        checkerVerdict.verdict === SubmissionVerdict.ACCEPTED ? score : 0,
      checkerMessage: checkerResult.stdout?.trim(),
    };
  }

  private async pollForResults(tokens: string[]) {
    const startedAt = Date.now();
    let results = await this.fetchBatchResults(tokens);
    await this.syncExecutionProgress(results);

    while (results.some((result) => isPendingStatus(result.status_id, result.status?.id))) {
      if (Date.now() - startedAt > orchestratorConfig.defaults.pollTimeoutMs) {
        throw new InternalServerErrorException('Judge0 polling timed out.');
      }

      await wait(orchestratorConfig.defaults.pollIntervalMs);
      results = await this.fetchBatchResults(tokens);
      await this.syncExecutionProgress(results);
      await this.judgePrisma.judgeBatch.updateMany({
        where: {
          executions: {
            some: {
              token: {
                in: tokens,
              },
            },
          },
        },
        data: {
          state: JudgeBatchState.RUNNING,
          pollAttempts: {
            increment: 1,
          },
        },
      });
    }

    return results.map((result) => ({
      ...result,
      stdout: this.judge0.decodeText(result.stdout),
      stderr: this.judge0.decodeText(result.stderr),
      compile_output: this.judge0.decodeText(result.compile_output),
      message: this.judge0.decodeText(result.message),
    }));
  }

  private async submitProgramRequests(programRequests: Array<{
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
  }>): Promise<Array<{ token: string }>> {
    if (programRequests.length > JUDGE0_BATCH_LIMIT) {
      const midpoint = Math.ceil(programRequests.length / 2);
      return [
        ...(await this.submitProgramRequests(programRequests.slice(0, midpoint))),
        ...(await this.submitProgramRequests(programRequests.slice(midpoint))),
      ];
    }

    try {
      return await this.judge0.submitBatch(programRequests);
    } catch (error) {
      if (
        error instanceof Judge0HttpError &&
        (error.status === 400 || error.status === 422) &&
        programRequests.length > 1
      ) {
        const midpoint = Math.ceil(programRequests.length / 2);
        this.logger.warn(
          `Judge0 rejected batch of ${programRequests.length}; retrying in smaller chunks.`,
        );
        const left = await this.submitProgramRequests(
          programRequests.slice(0, midpoint),
        );
        const right = await this.submitProgramRequests(
          programRequests.slice(midpoint),
        );
        return [...left, ...right];
      }

      throw error;
    }
  }

  private async fetchBatchResults(tokens: string[]) {
    if (tokens.length <= JUDGE0_BATCH_LIMIT) {
      return this.judge0.fetchBatch(tokens);
    }

    const chunkedResults = await Promise.all(
      chunkArray(tokens, JUDGE0_BATCH_LIMIT).map((chunk) =>
        this.judge0.fetchBatch(chunk),
      ),
    );

    return chunkedResults.flat();
  }

  private async syncExecutionProgress(
    results: Awaited<ReturnType<JudgeService['fetchBatchResults']>>,
  ) {
    await Promise.all(
      results
        .filter((result) => typeof result.token === 'string' && result.token.length > 0)
        .map((result) => {
          const statusId = result.status?.id ?? result.status_id;
          return this.judgePrisma.judgeExecution.updateMany({
            where: {
              token: result.token,
            },
            data: {
              state: mapExecutionState(statusId),
              statusId: statusId ?? null,
              statusDescription: result.status?.description ?? null,
            },
          });
        }),
    );
  }

  private async updateExecutionRecord(
    batchId: string,
    caseIndex: number,
    stage: JudgeExecutionStage,
    languageKey: string,
    result: Awaited<ReturnType<JudgeService['pollForResults']>>[number],
  ) {
    await this.judgePrisma.judgeExecution.update({
      where: {
        batchId_caseIndex_stage: {
          batchId,
          caseIndex,
          stage,
        },
      },
      data: {
        languageKey,
        state: JudgeExecutionState.COMPLETED,
        statusId: result.status?.id ?? result.status_id,
        statusDescription: result.status?.description,
        stdout: result.stdout,
        stderr: result.stderr,
        compileOutput: result.compile_output ?? result.message,
        timeSeconds:
          result.time === null || result.time === undefined
            ? null
            : Number(result.time),
        memoryKb: result.memory,
        exitCode: result.exit_code,
        exitSignal: result.exit_signal,
      },
    });
  }

  private parseRunManyResult(
    result: Awaited<ReturnType<JudgeService['pollForResults']>>[number],
  ): RunManyJudge0CaseResult[] {
    if (!result.stdout) {
      throw new InternalServerErrorException(
        'Judge0 run_many submission did not return aggregated case results.',
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(result.stdout);
    } catch (error) {
      throw new InternalServerErrorException(
        `Judge0 run_many result could not be parsed: ${
          error instanceof Error ? error.message : 'Unknown JSON parse failure'
        }`,
      );
    }

    if (
      !parsed ||
      typeof parsed !== 'object' ||
      (parsed as { version?: unknown }).version !== PROGRAM_RUN_MANY_RESULTS_VERSION ||
      !Array.isArray((parsed as { cases?: unknown[] }).cases)
    ) {
      throw new InternalServerErrorException(
        'Judge0 run_many result is missing the expected versioned case payload.',
      );
    }

    return (parsed as { cases: unknown[] }).cases.map((item, index) => {
      if (!item || typeof item !== 'object') {
        throw new InternalServerErrorException(
          `Judge0 run_many case payload #${index + 1} is invalid.`,
        );
      }

      const candidate = item as Record<string, unknown>;
      const caseIndex = Number(candidate.case_index);
      const statusId = Number(candidate.status_id);

      if (!Number.isInteger(caseIndex) || !Number.isInteger(statusId)) {
        throw new InternalServerErrorException(
          `Judge0 run_many case payload #${index + 1} is missing case_index or status_id.`,
        );
      }

      return {
        case_index: caseIndex,
        status_id: statusId,
        status_description:
          typeof candidate.status_description === 'string'
            ? candidate.status_description
            : undefined,
        time:
          candidate.time === null ||
          candidate.time === undefined ||
          typeof candidate.time === 'string' ||
          typeof candidate.time === 'number'
            ? (candidate.time as string | number | null | undefined)
            : undefined,
        wall_time:
          candidate.wall_time === null ||
          candidate.wall_time === undefined ||
          typeof candidate.wall_time === 'string' ||
          typeof candidate.wall_time === 'number'
            ? (candidate.wall_time as string | number | null | undefined)
            : undefined,
        memory:
          candidate.memory === null || candidate.memory === undefined
            ? null
            : Number(candidate.memory),
        stdout:
          typeof candidate.stdout === 'string' ? candidate.stdout : null,
        stderr:
          typeof candidate.stderr === 'string' ? candidate.stderr : null,
        compile_output:
          typeof candidate.compile_output === 'string'
            ? candidate.compile_output
            : null,
        message:
          typeof candidate.message === 'string' ? candidate.message : null,
        exit_code:
          candidate.exit_code === null || candidate.exit_code === undefined
            ? null
            : Number(candidate.exit_code),
        exit_signal:
          candidate.exit_signal === null || candidate.exit_signal === undefined
            ? null
            : Number(candidate.exit_signal),
      };
    });
  }

  private toJudge0CaseResult(
    token: string,
    caseResult: RunManyJudge0CaseResult,
  ): Awaited<ReturnType<JudgeService['pollForResults']>>[number] {
    return {
      token,
      status_id: caseResult.status_id,
      status: {
        id: caseResult.status_id,
        description:
          caseResult.status_description ??
          `Run-many status ${caseResult.status_id}`,
      },
      stdout: caseResult.stdout ?? undefined,
      stderr: caseResult.stderr ?? undefined,
      compile_output: caseResult.compile_output ?? undefined,
      message: caseResult.message ?? undefined,
      time: caseResult.time ?? null,
      memory: caseResult.memory ?? null,
      exit_code: caseResult.exit_code ?? null,
      exit_signal: caseResult.exit_signal ?? null,
    };
  }

  private toFinalizedCase(
    caseIndex: number,
    score: number,
    result: Awaited<ReturnType<JudgeService['pollForResults']>>[number],
  ): FinalizedCase {
    const verdict = mapJudgeVerdict(
      result.status?.id ?? result.status_id,
      result.status?.description,
      result.stderr,
      result.compile_output,
    );

    return {
      caseIndex,
      verdict,
      runtimeMs:
        result.time === null || result.time === undefined
          ? null
          : Math.round(Number(result.time) * 1000),
      memoryKb: result.memory ?? null,
      score: verdict === SubmissionVerdict.ACCEPTED ? score : 0,
      stdoutPreview: result.stdout ?? undefined,
      stderrPreview: result.stderr ?? undefined,
      compilerOutput: result.compile_output ?? result.message ?? undefined,
    };
  }

  private async finalizeSubmission(
    submission: {
      id: string;
      userId: string;
      problemId: string;
      contestId: string | null;
      kind: SubmissionKind;
      submittedAt: Date;
      problem: {
        createdById: string;
      };
      user: {
        role: UserRole;
      };
    },
    judgeBatchId: string,
    cases: FinalizedCase[],
  ) {
    const aggregate = aggregateVerdict(cases);
    const finishedAt = new Date();

    await this.mainPrisma.$transaction(async (tx) => {
      await tx.submissionCaseResult.deleteMany({
        where: { submissionId: submission.id },
      });

      if (cases.length > 0) {
        await tx.submissionCaseResult.createMany({
          data: cases.map((item) => ({
            submissionId: submission.id,
            caseIndex: item.caseIndex,
            verdict: item.verdict,
            runtimeMs: item.runtimeMs,
            memoryKb: item.memoryKb,
            score: item.score,
            stdoutPreview: trimPreview(item.stdoutPreview),
            stderrPreview: trimPreview(item.stderrPreview),
            checkerMessage: trimPreview(item.checkerMessage),
          })),
        });
      }

      await tx.submission.update({
        where: { id: submission.id },
        data: {
          judgeBatchId,
          status:
            aggregate.verdict === SubmissionVerdict.SYSTEM_ERROR
              ? SubmissionStatus.FAILED
              : SubmissionStatus.COMPLETED,
          verdict: aggregate.verdict,
          score: aggregate.score,
          runtimeMs: aggregate.runtimeMs,
          memoryKb: aggregate.memoryKb,
          compilerOutput: trimPreview(aggregate.compilerOutput),
          stdoutPreview: trimPreview(aggregate.stdoutPreview),
          stderrPreview: trimPreview(aggregate.stderrPreview),
          finishedAt,
        },
      });

      await syncUserAndProblemStats(tx, submission.userId, submission.problemId);
      if (
        submission.kind === SubmissionKind.NORMAL &&
        submission.contestId
      ) {
        await syncContestStats(tx, submission.contestId);
      }
      if (
        submission.kind === SubmissionKind.NORMAL &&
        aggregate.verdict === SubmissionVerdict.ACCEPTED
      ) {
        await finalizeAcceptedDuelMatches(
          tx,
          submission.problemId,
          submission.userId,
        );
      }

      if (
        aggregate.verdict === SubmissionVerdict.ACCEPTED &&
        (submission.userId === submission.problem.createdById ||
          submission.user.role === UserRole.ADMIN ||
          submission.user.role === UserRole.MODERATOR)
      ) {
        const currentProblem = await tx.problem.findUnique({
          where: { id: submission.problemId },
          select: {
            judgeDataStatus: true,
            verificationRequiredAt: true,
          },
        });

        if (
          currentProblem &&
          currentProblem.judgeDataStatus === ProblemJudgeDataStatus.READY &&
          submission.submittedAt >= currentProblem.verificationRequiredAt
        ) {
          await tx.problem.update({
            where: { id: submission.problemId },
            data: {
              verificationStatus: ProblemVerificationStatus.VERIFIED,
              verifiedAt: finishedAt,
              verifiedSubmissionId: submission.id,
            },
          });
        }
      }

      await this.redis.publishEvent({
        type: 'submission.updated',
        userId: submission.userId,
        payload: {
          submissionId: submission.id,
          verdict: aggregate.verdict,
          score: aggregate.score,
          runtimeMs: aggregate.runtimeMs,
          memoryKb: aggregate.memoryKb,
        },
      });
      if (
        submission.kind === SubmissionKind.NORMAL &&
        aggregate.verdict !== SubmissionVerdict.SYSTEM_ERROR
      ) {
        const notification = await tx.notification.create({
          data: {
            userId: submission.userId,
            type: 'SUBMISSION',
            title: '채점이 완료되었습니다.',
            body: `제출 ${submission.id}의 결과는 ${aggregate.verdict} 입니다.`,
            href: `/submissions/${submission.id}`,
          },
        });

        await this.redis.publishEvent({
          type: 'notification.created',
          userId: submission.userId,
          payload: notification,
        });
      }
    });

    await this.refreshSubmissionSimilarity(submission.id);
  }

  private async applyCachedResult(
    submission: {
      id: string;
      userId: string;
      problemId: string;
      contestId: string | null;
      kind: SubmissionKind;
      submittedAt: Date;
      problem: {
        createdById: string;
      };
      user: {
        role: UserRole;
      };
    },
    cachedSubmission: {
      verdict: SubmissionVerdict;
      score: number;
      runtimeMs: number | null;
      memoryKb: number | null;
      compilerOutput: string | null;
      stdoutPreview: string | null;
      stderrPreview: string | null;
      testcaseResults: Array<{
        caseIndex: number;
        verdict: SubmissionVerdict;
        runtimeMs: number | null;
        memoryKb: number | null;
        score: number;
        stdoutPreview: string | null;
        stderrPreview: string | null;
        checkerMessage: string | null;
      }>;
    },
  ) {
    const finishedAt = new Date();

    await this.mainPrisma.$transaction(async (tx) => {
      await tx.submissionCaseResult.deleteMany({
        where: { submissionId: submission.id },
      });

      if (cachedSubmission.testcaseResults.length > 0) {
        await tx.submissionCaseResult.createMany({
          data: cachedSubmission.testcaseResults.map((item) => ({
            submissionId: submission.id,
            caseIndex: item.caseIndex,
            verdict: item.verdict,
            runtimeMs: item.runtimeMs,
            memoryKb: item.memoryKb,
            score: item.score,
            stdoutPreview: item.stdoutPreview,
            stderrPreview: item.stderrPreview,
            checkerMessage: item.checkerMessage,
          })),
        });
      }

      await tx.submission.update({
        where: { id: submission.id },
        data: {
          status: SubmissionStatus.COMPLETED,
          verdict: cachedSubmission.verdict,
          score: cachedSubmission.score,
          runtimeMs: cachedSubmission.runtimeMs,
          memoryKb: cachedSubmission.memoryKb,
          compilerOutput: cachedSubmission.compilerOutput,
          stdoutPreview: cachedSubmission.stdoutPreview,
          stderrPreview: cachedSubmission.stderrPreview,
          cacheHit: true,
          startedAt: finishedAt,
          finishedAt,
        },
      });

      await syncUserAndProblemStats(tx, submission.userId, submission.problemId);
      if (
        submission.kind === SubmissionKind.NORMAL &&
        submission.contestId
      ) {
        await syncContestStats(tx, submission.contestId);
      }
      if (
        submission.kind === SubmissionKind.NORMAL &&
        cachedSubmission.verdict === SubmissionVerdict.ACCEPTED
      ) {
        await finalizeAcceptedDuelMatches(
          tx,
          submission.problemId,
          submission.userId,
        );
      }

      if (
        cachedSubmission.verdict === SubmissionVerdict.ACCEPTED &&
        (submission.userId === submission.problem.createdById ||
          submission.user.role === UserRole.ADMIN ||
          submission.user.role === UserRole.MODERATOR)
      ) {
        const currentProblem = await tx.problem.findUnique({
          where: { id: submission.problemId },
          select: {
            judgeDataStatus: true,
            verificationRequiredAt: true,
          },
        });

        if (
          currentProblem &&
          currentProblem.judgeDataStatus === ProblemJudgeDataStatus.READY &&
          submission.submittedAt >= currentProblem.verificationRequiredAt
        ) {
          await tx.problem.update({
            where: { id: submission.problemId },
            data: {
              verificationStatus: ProblemVerificationStatus.VERIFIED,
              verifiedAt: finishedAt,
              verifiedSubmissionId: submission.id,
            },
          });
        }
      }

      await this.redis.publishEvent({
        type: 'submission.updated',
        userId: submission.userId,
        payload: {
          submissionId: submission.id,
          verdict: cachedSubmission.verdict,
          score: cachedSubmission.score,
          runtimeMs: cachedSubmission.runtimeMs,
          memoryKb: cachedSubmission.memoryKb,
        },
      });
      if (
        submission.kind === SubmissionKind.NORMAL &&
        cachedSubmission.verdict !== SubmissionVerdict.SYSTEM_ERROR
      ) {
        const notification = await tx.notification.create({
          data: {
            userId: submission.userId,
            type: 'SUBMISSION',
            title: '채점이 완료되었습니다.',
            body: `제출 ${submission.id}의 결과는 ${cachedSubmission.verdict} 입니다.`,
            href: `/submissions/${submission.id}`,
          },
        });

        await this.redis.publishEvent({
          type: 'notification.created',
          userId: submission.userId,
          payload: notification,
        });
      }
    });

    await this.refreshSubmissionSimilarity(submission.id);
  }

  private resolveLanguageId(languageKey: string) {
    const value =
      orchestratorConfig.judge0.languageIds[
        languageKey as keyof typeof orchestratorConfig.judge0.languageIds
      ];
    if (!value) {
      throw new InternalServerErrorException(`Unsupported language: ${languageKey}`);
    }
    return value;
  }

  private async updateQueueMetrics() {
    if (!this.queue) {
      return;
    }

    const [waiting, active] = await Promise.all([
      this.queue.getWaitingCount(),
      this.queue.getActiveCount(),
    ]);
    await Promise.all([
      this.redis.setMetric('oj:judge:queueDepth', waiting + active),
      this.redis.setMetric(
        'oj:judge:avgWaitMs',
        Math.round((waiting / Math.max(active || 1, 1)) * 1000),
      ),
    ]);
  }

  private async getSubmissionSource(sourceStorageKey: string) {
    return this.storage.getSubmissionText(sourceStorageKey);
  }

  private async refreshSubmissionSimilarity(submissionId: string) {
    const submission = await this.mainPrisma.submission.findUnique({
      where: { id: submissionId },
      select: {
        id: true,
        userId: true,
        problemId: true,
        kind: true,
        sourceStorageKey: true,
        sourceHash: true,
        languageKey: true,
        verdict: true,
        submittedAt: true,
        problem: {
          select: {
            difficulty: true,
          },
        },
      },
    });

    if (!submission) {
      return;
    }

    if (submission.kind !== SubmissionKind.NORMAL) {
      await this.clearSubmissionSimilarity(submission.id);
      return;
    }

    if (
      !shouldAnalyzeSubmissionSimilarity({
        difficulty: submission.problem.difficulty,
        verdict: submission.verdict,
      })
    ) {
      await this.clearSubmissionSimilarity(submission.id);
      return;
    }

    const sourceCode = await this.getSubmissionSource(submission.sourceStorageKey);
    const currentProfile = buildSubmissionSimilarityProfile(
      sourceCode,
      submission.languageKey,
    );

    if (!currentProfile) {
      await this.clearSubmissionSimilarity(submission.id);
      return;
    }

    await this.mainPrisma.submissionSimilarityProfile.upsert({
      where: { submissionId: submission.id },
      create: {
        submissionId: submission.id,
        detectorVersion: currentProfile.detectorVersion,
        tokenCount: currentProfile.tokenCount,
        normalizedLength: currentProfile.normalizedLength,
        normalizedHash: currentProfile.normalizedHash,
        shingleHashes: currentProfile.shingleHashes,
      },
      update: {
        detectorVersion: currentProfile.detectorVersion,
        tokenCount: currentProfile.tokenCount,
        normalizedLength: currentProfile.normalizedLength,
        normalizedHash: currentProfile.normalizedHash,
        shingleHashes: currentProfile.shingleHashes,
      },
    });

    const candidateSubmissions = await this.mainPrisma.submission.findMany({
      where: {
        problemId: submission.problemId,
        kind: SubmissionKind.NORMAL,
        languageKey: submission.languageKey,
        verdict: SubmissionVerdict.ACCEPTED,
        userId: { not: submission.userId },
        id: { not: submission.id },
      },
      orderBy: {
        submittedAt: 'desc',
      },
      select: {
        id: true,
        userId: true,
        sourceStorageKey: true,
        similarityProfile: true,
      },
    });

    const suspiciousMatches: Array<{
      baselineSubmissionId: string;
      baselineUserId: string;
      profile: SubmissionSimilarityProfile;
      similarityScore: number;
      overlapScore: number;
      sharedFingerprintCount: number;
    }> = [];

    for (const candidate of candidateSubmissions) {
      const candidateProfile = await this.ensureSubmissionSimilarityProfile({
        id: candidate.id,
        sourceStorageKey: candidate.sourceStorageKey,
        existingProfile: candidate.similarityProfile,
        languageKey: submission.languageKey,
      });

      if (!candidateProfile) {
        continue;
      }

      const match = compareSubmissionSimilarityProfiles(
        candidateProfile,
        currentProfile,
      );

      if (
        !isSubmissionSimilaritySuspicious(candidateProfile, currentProfile, match)
      ) {
        continue;
      }

      suspiciousMatches.push({
        baselineSubmissionId: candidate.id,
        baselineUserId: candidate.userId,
        profile: candidateProfile,
        similarityScore: match.similarityScore,
        overlapScore: match.overlapScore,
        sharedFingerprintCount: match.sharedFingerprintCount,
      });
    }

    suspiciousMatches.sort((left, right) => {
      if (right.similarityScore !== left.similarityScore) {
        return right.similarityScore - left.similarityScore;
      }

      if (right.overlapScore !== left.overlapScore) {
        return right.overlapScore - left.overlapScore;
      }

      return right.sharedFingerprintCount - left.sharedFingerprintCount;
    });

    const topMatches = suspiciousMatches.slice(
      0,
      MAX_SIMILARITY_REVIEWS_PER_SUBMISSION,
    );

    const matchedBaselineIds = new Set(
      topMatches.map((item) => item.baselineSubmissionId),
    );

    await this.mainPrisma.submissionSimilarityReview.deleteMany({
      where: {
        candidateSubmissionId: submission.id,
        detectorVersion: SUBMISSION_SIMILARITY_DETECTOR_VERSION,
        baselineSubmissionId: {
          notIn: Array.from(matchedBaselineIds),
        },
      },
    });

    for (const item of topMatches) {
      await this.mainPrisma.submissionSimilarityReview.upsert({
        where: {
          baselineSubmissionId_candidateSubmissionId_detectorVersion: {
            baselineSubmissionId: item.baselineSubmissionId,
            candidateSubmissionId: submission.id,
            detectorVersion: SUBMISSION_SIMILARITY_DETECTOR_VERSION,
          },
        },
        create: {
          detectorVersion: SUBMISSION_SIMILARITY_DETECTOR_VERSION,
          problemId: submission.problemId,
          languageKey: submission.languageKey,
          baselineSubmissionId: item.baselineSubmissionId,
          candidateSubmissionId: submission.id,
          baselineUserId: item.baselineUserId,
          candidateUserId: submission.userId,
          similarityScore: item.similarityScore,
          overlapScore: item.overlapScore,
          sharedFingerprintCount: item.sharedFingerprintCount,
          baselineTokenCount: item.profile.tokenCount,
          candidateTokenCount: currentProfile.tokenCount,
          baselineNormalizedHash: item.profile.normalizedHash,
          candidateNormalizedHash: currentProfile.normalizedHash,
        },
        update: {
          problemId: submission.problemId,
          languageKey: submission.languageKey,
          baselineUserId: item.baselineUserId,
          candidateUserId: submission.userId,
          similarityScore: item.similarityScore,
          overlapScore: item.overlapScore,
          sharedFingerprintCount: item.sharedFingerprintCount,
          baselineTokenCount: item.profile.tokenCount,
          candidateTokenCount: currentProfile.tokenCount,
          baselineNormalizedHash: item.profile.normalizedHash,
          candidateNormalizedHash: currentProfile.normalizedHash,
        },
      });
    }
  }

  private async ensureSubmissionSimilarityProfile(input: {
    id: string;
    sourceStorageKey: string;
    existingProfile:
      | {
          detectorVersion: number;
          tokenCount: number;
          normalizedLength: number;
          normalizedHash: string;
          shingleHashes: string[];
        }
      | null;
    languageKey: string;
  }): Promise<SubmissionSimilarityProfile | null> {
    if (
      input.existingProfile &&
      input.existingProfile.detectorVersion ===
        SUBMISSION_SIMILARITY_DETECTOR_VERSION
    ) {
      return {
        detectorVersion: input.existingProfile.detectorVersion,
        tokenCount: input.existingProfile.tokenCount,
        normalizedLength: input.existingProfile.normalizedLength,
        normalizedHash: input.existingProfile.normalizedHash,
        shingleHashes: input.existingProfile.shingleHashes,
      };
    }

    const sourceCode = await this.getSubmissionSource(input.sourceStorageKey);
    const profile = buildSubmissionSimilarityProfile(sourceCode, input.languageKey);

    if (!profile) {
      return null;
    }

    await this.mainPrisma.submissionSimilarityProfile.upsert({
      where: { submissionId: input.id },
      create: {
        submissionId: input.id,
        detectorVersion: profile.detectorVersion,
        tokenCount: profile.tokenCount,
        normalizedLength: profile.normalizedLength,
        normalizedHash: profile.normalizedHash,
        shingleHashes: profile.shingleHashes,
      },
      update: {
        detectorVersion: profile.detectorVersion,
        tokenCount: profile.tokenCount,
        normalizedLength: profile.normalizedLength,
        normalizedHash: profile.normalizedHash,
        shingleHashes: profile.shingleHashes,
      },
    });

    return profile;
  }

  private async clearSubmissionSimilarity(submissionId: string) {
    await this.mainPrisma.$transaction([
      this.mainPrisma.submissionSimilarityReview.deleteMany({
        where: {
          OR: [
            { baselineSubmissionId: submissionId },
            { candidateSubmissionId: submissionId },
          ],
        },
      }),
      this.mainPrisma.submissionSimilarityProfile.deleteMany({
        where: { submissionId },
      }),
    ]);
  }
}

function mapJudgeVerdict(
  statusId: number | undefined,
  description: string | undefined,
  stderr?: string | null,
  compileOutput?: string | null,
): SubmissionVerdict {
  if (statusId === 3) {
    return SubmissionVerdict.ACCEPTED;
  }
  if (statusId === 4) {
    return SubmissionVerdict.WRONG_ANSWER;
  }
  if (statusId === 5) {
    return SubmissionVerdict.TIME_LIMIT_EXCEEDED;
  }
  if (statusId === 6 || compileOutput) {
    return SubmissionVerdict.COMPILATION_ERROR;
  }
  if (statusId && [7, 8, 9, 10, 11, 12].includes(statusId)) {
    if (description?.toLowerCase().includes('memory')) {
      return SubmissionVerdict.MEMORY_LIMIT_EXCEEDED;
    }
    return SubmissionVerdict.RUNTIME_ERROR;
  }
  if (stderr?.toLowerCase().includes('memory')) {
    return SubmissionVerdict.MEMORY_LIMIT_EXCEEDED;
  }
  return SubmissionVerdict.SYSTEM_ERROR;
}

function aggregateVerdict(cases: FinalizedCase[]) {
  const firstNonAccepted = cases.find(
    (item) => item.verdict !== SubmissionVerdict.ACCEPTED,
  );
  const score = cases.reduce((total, item) => total + item.score, 0);
  const runtimeMs = Math.max(...cases.map((item) => item.runtimeMs ?? 0), 0);
  const memoryKb = Math.max(...cases.map((item) => item.memoryKb ?? 0), 0);
  const compilerOutput = cases.find((item) => item.compilerOutput)?.compilerOutput;
  const stdoutPreview = cases.find((item) => item.stdoutPreview)?.stdoutPreview;
  const stderrPreview = cases.find((item) => item.stderrPreview)?.stderrPreview;

  let verdict: SubmissionVerdict = SubmissionVerdict.ACCEPTED;
  if (firstNonAccepted) {
    verdict =
      score > 0 && firstNonAccepted.verdict !== SubmissionVerdict.SYSTEM_ERROR
        ? SubmissionVerdict.PARTIAL
        : firstNonAccepted.verdict;
  }

  return {
    verdict,
    score,
    runtimeMs: runtimeMs || null,
    memoryKb: memoryKb || null,
    compilerOutput,
    stdoutPreview,
    stderrPreview,
  };
}

async function syncUserAndProblemStats(
  tx: Prisma.TransactionClient,
  userId: string,
  problemId: string,
) {
  const problem = await tx.problem.findUnique({
    where: { id: problemId },
    select: { createdById: true },
  });

  if (!problem) {
    return;
  }

  const [
    submissionCount,
    acceptedSubmissions,
    solvedProblems,
    problemSubmissionCount,
    problemAcceptedCount,
  ] = await Promise.all([
      tx.submission.count({
        where: {
          userId,
          kind: SubmissionKind.NORMAL,
          verdict: {
            not: SubmissionVerdict.SYSTEM_ERROR,
          },
          problem: {
            createdById: {
              not: userId,
            },
          },
        },
      }),
      tx.submission.count({
        where: {
          userId,
          kind: SubmissionKind.NORMAL,
          verdict: SubmissionVerdict.ACCEPTED,
          problem: {
            createdById: {
              not: userId,
            },
          },
        },
      }),
      tx.submission.findMany({
        where: {
          userId,
          kind: SubmissionKind.NORMAL,
          verdict: SubmissionVerdict.ACCEPTED,
          problem: {
            createdById: {
              not: userId,
            },
          },
        },
        distinct: ['problemId'],
        select: {
          problemId: true,
        },
      }),
      tx.submission.count({
        where: {
          problemId,
          kind: SubmissionKind.NORMAL,
          verdict: {
            not: SubmissionVerdict.SYSTEM_ERROR,
          },
          userId: {
            not: problem.createdById,
          },
        },
      }),
      tx.submission.count({
        where: {
          problemId,
          kind: SubmissionKind.NORMAL,
          verdict: SubmissionVerdict.ACCEPTED,
          userId: {
            not: problem.createdById,
          },
        },
      }),
    ]);

  await Promise.all([
    tx.user.update({
      where: { id: userId },
      data: {
        submissionCount,
        acceptedCount: acceptedSubmissions,
        solvedCount: solvedProblems.length,
      },
    }),
    tx.problem.update({
      where: { id: problemId },
      data: {
        submissionCount: problemSubmissionCount,
        acceptedCount: problemAcceptedCount,
      },
    }),
  ]);
}

async function syncContestStats(
  tx: Prisma.TransactionClient,
  contestId: string,
) {
  const participants = await tx.contestParticipant.findMany({
    where: { contestId },
    select: {
      userId: true,
    },
  });

  for (const participant of participants) {
    const submissions = await tx.submission.findMany({
      where: {
        contestId,
        userId: participant.userId,
        kind: SubmissionKind.NORMAL,
        verdict: {
          not: SubmissionVerdict.SYSTEM_ERROR,
        },
      },
      select: {
        problemId: true,
        score: true,
      },
    });

    const bestByProblem = new Map<string, number>();
    submissions.forEach((item) => {
      const current = bestByProblem.get(item.problemId) ?? 0;
      if (item.score > current) {
        bestByProblem.set(item.problemId, item.score);
      }
    });

    await tx.contestParticipant.update({
      where: {
        contestId_userId: {
          contestId,
          userId: participant.userId,
        },
      },
      data: {
        totalScore: Array.from(bestByProblem.values()).reduce(
          (total, value) => total + value,
          0,
        ),
      },
    });
  }

  const ranked = await tx.contestParticipant.findMany({
    where: { contestId },
    orderBy: [{ totalScore: 'desc' }, { penalty: 'asc' }, { joinedAt: 'asc' }],
    select: {
      userId: true,
    },
  });

  for (const [index, participant] of ranked.entries()) {
    await tx.contestParticipant.update({
      where: {
        contestId_userId: {
          contestId,
          userId: participant.userId,
        },
      },
      data: {
        rank: index + 1,
      },
    });
  }
}

async function finalizeAcceptedDuelMatches(
  tx: Prisma.TransactionClient,
  problemId: string,
  userId: string,
) {
  const matches = await tx.duelMatch.findMany({
    where: {
      status: DuelMatchStatus.ACTIVE,
      problemId,
      OR: [{ playerAId: userId }, { playerBId: userId }],
    },
    select: {
      id: true,
      playerAId: true,
      playerBId: true,
      playerARatingBefore: true,
      playerBRatingBefore: true,
      drawRequestedByA: true,
      drawRequestedByB: true,
      startedAt: true,
    },
  });

  for (const match of matches) {
    const firstAccepted = await tx.submission.findFirst({
      where: {
        problemId,
        userId: {
          in: [match.playerAId, match.playerBId],
        },
        kind: SubmissionKind.NORMAL,
        verdict: SubmissionVerdict.ACCEPTED,
        submittedAt: {
          gte: match.startedAt,
        },
        finishedAt: {
          not: null,
        },
      },
      orderBy: [{ finishedAt: 'asc' }, { submittedAt: 'asc' }],
      select: {
        userId: true,
        finishedAt: true,
      },
    });

    if (!firstAccepted) {
      continue;
    }

    const winnerId = firstAccepted.userId;
    const loserId =
      winnerId === match.playerAId ? match.playerBId : match.playerAId;
    const resultA = winnerId === match.playerAId ? 1 : 0;
    const deltaA = calculateDuelDelta(
      match.playerARatingBefore,
      match.playerBRatingBefore,
      resultA,
    );
    const deltaB = -deltaA;
    const playerARatingAfter = match.playerARatingBefore + deltaA;
    const playerBRatingAfter = match.playerBRatingBefore + deltaB;

    const completion = await tx.duelMatch.updateMany({
      where: {
        id: match.id,
        status: DuelMatchStatus.ACTIVE,
      },
      data: {
        status: DuelMatchStatus.COMPLETED,
        winnerId,
        loserId,
        isDraw: false,
        playerARatingAfter,
        playerBRatingAfter,
        ratingDeltaA: deltaA,
        ratingDeltaB: deltaB,
        finishedAt: firstAccepted.finishedAt,
      },
    });

    if (completion.count === 0) {
      continue;
    }

    await tx.user.update({
      where: { id: match.playerAId },
      data: {
        duelRating: playerARatingAfter,
        duelWins: resultA === 1 ? { increment: 1 } : undefined,
        duelLosses: resultA === 0 ? { increment: 1 } : undefined,
      },
    });

    await tx.user.update({
      where: { id: match.playerBId },
      data: {
        duelRating: playerBRatingAfter,
        duelWins: resultA === 0 ? { increment: 1 } : undefined,
        duelLosses: resultA === 1 ? { increment: 1 } : undefined,
      },
    });
  }
}

function calculateDuelDelta(
  ratingA: number,
  ratingB: number,
  actualScoreA: number,
) {
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  const ratingGap = Math.abs(ratingA - ratingB);
  const kFactor =
    ratingGap >= 300
      ? DUEL_RATING_K + 8
      : ratingGap >= 150
        ? DUEL_RATING_K + 4
        : DUEL_RATING_K - 4;

  return Math.round(kFactor * (actualScoreA - expectedA));
}

function hashSource(sourceCode: string) {
  return Buffer.from(sourceCode).toString('base64').slice(0, 64);
}

function isPendingStatus(
  statusId: number | undefined,
  nestedStatusId: number | undefined,
) {
  return [statusId, nestedStatusId].some((value) => value === 1 || value === 2);
}

function isExecutionTerminal(state: JudgeExecutionState) {
  return (
    state === JudgeExecutionState.COMPLETED || state === JudgeExecutionState.FAILED
  );
}

function mapExecutionState(statusId: number | undefined) {
  if (statusId === 2) {
    return JudgeExecutionState.PROCESSING;
  }

  if (statusId === 1 || statusId === undefined || statusId === null) {
    return JudgeExecutionState.SENT;
  }

  return JudgeExecutionState.COMPLETED;
}

function trimPreview(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  return value.slice(0, 4000);
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildSubmissionQueueJobId(submissionId: string) {
  return `submission:${submissionId}`;
}

function buildSubmissionProcessingLockKey(submissionId: string) {
  return `oj:judge:submission-lock:${submissionId}`;
}
