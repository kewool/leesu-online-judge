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
  CheckerBuildStatus,
  DuelMatchStatus,
  ExternalSystem,
  JudgeAttemptKind,
  JudgeAttemptStatus,
  Prisma,
  ProblemJudgeRevisionStatus,
  ProblemJudgeDataStatus,
  ProblemVerificationStatus,
  RejudgeTaskItemStatus,
  RejudgeTaskStatus,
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
import { DelayedError, Job, Queue, Worker } from 'bullmq';
import type Redis from 'ioredis';
import JSZip from 'jszip';
import { orchestratorConfig } from '../common/config';
import {
  DomjudgeClient,
  type DomjudgeJudgement,
  type DomjudgeProblem,
  type DomjudgeRun,
} from '../common/domjudge.client';
import {
  DOMJUDGE_ENTRY_POINTS,
  DOMJUDGE_LANGUAGE_IDS,
  DOMJUDGE_SOURCE_EXTENSIONS,
  isDomjudgeSupportedLanguageKey,
} from '../common/domjudge.constants';
import {
  DomjudgeMetadataClient,
  type DomjudgeRunResourceUsage,
} from '../common/domjudge-metadata.client';
import {
  FastRunnerClient,
  FastRunnerHttpError,
  isRetryableRunnerRequestError,
  type FastRunnerCheckerBuildRequest,
  type FastRunnerCheckerBuildResponse,
  type FastRunnerJobRequest,
  type FastRunnerJobResponse,
  type FastRunnerJobSnapshot,
} from '../common/fast-runner.client';
import { Judge0Client, Judge0HttpError } from '../common/judge0.client';
import { JudgePrismaService } from '../common/judge-prisma.service';
import { isFastRunnerSupportedLanguageKey } from '../common/languages';
import { MainPrismaService } from '../common/main-prisma.service';
import { OrchestratorRedisService } from '../common/redis.service';
import { StorageService } from '../common/storage.service';
import type {
  ManifestStrategy,
  ProblemManifest,
  ProblemManifestChecker,
  ProblemManifestExecutableChecker,
} from './judge.interface';
import {
  MAX_SIMILARITY_REVIEWS_PER_SUBMISSION,
  SUBMISSION_SIMILARITY_DETECTOR_VERSION,
  buildSubmissionSimilarityProfile,
  compareSubmissionSimilarityProfiles,
  isSubmissionSimilaritySuspicious,
  shouldAnalyzeSubmissionSimilarity,
  type SubmissionSimilarityProfile,
} from './code-similarity';

const CHECKER_ERROR_VERDICT = 'CHECKER_ERROR' as SubmissionVerdict;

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
const SUBMISSION_PROCESSING_LOCK_TTL_MS = 2 * 60 * 1000;
const SUBMISSION_PROCESSING_LOCK_RENEW_INTERVAL_MS = 30 * 1000;
const SUBMISSION_LOCK_BUSY_RETRY_DELAY_MS = 5 * 1000;
const FAST_RUNNER_SHADOW_POLL_INTERVAL_MS = 250;
const FAST_RUNNER_ASSET_URL_TTL_SECONDS = 3600;
const FAST_RUNNER_TRANSIENT_RETRY_DELAY_MS = 15 * 1000;
const FAST_RUNNER_TRANSIENT_RETRY_WINDOW_MS = 15 * 60 * 1000;
const SUBMISSION_JOB_ATTEMPTS = 3;
const SUBMISSION_JOB_BACKOFF_MS = 2000;
const NORMAL_SUBMISSION_JOB_PRIORITY = 1;
const REJUDGE_SUBMISSION_JOB_PRIORITY = 100;
const SUBMISSION_RECOVERY_LOCK_TTL_MS = 2 * 60 * 1000;
const RUN_ONLY_SOURCE_PLACEHOLDER = '// compile artifact reuse';
const COMPILE_ARTIFACT_ENABLED_LANGUAGE_KEYS = new Set([
  'c17',
  'cpp17',
  'cpp26',
  'csharp',
  'go',
  'java17',
  'kotlin',
  'nasm64',
  'rust',
  'swift',
  'typescript-node22',
]);

type SubmissionJobData = {
  submissionId: string;
  rejudgeTaskId?: string;
};

class FastRunnerTransientJudgeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FastRunnerTransientJudgeError';
  }
}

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

type FinalizedSubtask = {
  subtaskIndex: number;
  title?: string;
  verdict: SubmissionVerdict;
  score: number;
  maxScore: number;
  caseIndexes: number[];
};

type FinalizeSubmissionOptions = {
  startedAt: Date;
  judgeAttemptId: string;
  preserveExistingOnSystemError?: boolean;
  notifyUser?: boolean;
  isRejudge?: boolean;
};

type FinalizeSubmissionResult = {
  applied: boolean;
  aggregate: ReturnType<typeof aggregateVerdict>;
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
  status: SubmissionStatus;
  verdict: SubmissionVerdict;
  score: number;
  runtimeMs: number | null;
  memoryKb: number | null;
  compilerOutput: string | null;
  stdoutPreview: string | null;
  stderrPreview: string | null;
  judgeBatchId: string | null;
  sourceHash: string | null;
  judgeFingerprint: string | null;
  sourceStorageKey: string;
  languageKey: string;
  submittedAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  user: {
    id: string;
    role: UserRole;
  };
  problem: {
    id: string;
    number: number;
    createdById: string;
    bundleManifestKey: string;
    testcaseBundleKey: string;
    timeLimitMs: number;
    memoryLimitKb: number;
    activeJudgeRevisionId: string | null;
    activeJudgeRevision: {
      id: string;
      revisionNumber: number;
      checkerBuildId: string | null;
    } | null;
  };
  sourceCode: string;
};

type DomjudgeProblemSyncPackage = {
  problemId: string;
  syncHash: string;
  zip: Buffer;
};

type DomjudgeCompletedResult = {
  judgement: DomjudgeJudgement;
  runs: DomjudgeRun[];
  runUsageById: Map<string, DomjudgeRunResourceUsage>;
};

type DomjudgeProgressSnapshot = {
  state: JudgeExecutionState;
  statusId: number | null;
  statusDescription: string;
  timeSeconds: number | null;
};

type JudgeProgressExecution = {
  caseIndex: number;
  state: JudgeExecutionState;
  statusDescription: string | null;
};

type JudgeProgressBatch = {
  state: JudgeBatchState;
  pollAttempts: number;
  manifestSnapshot: unknown;
  executions: JudgeProgressExecution[];
} | null;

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
    private readonly domjudge: DomjudgeClient,
    private readonly domjudgeMetadata: DomjudgeMetadataClient,
    private readonly fastRunner: FastRunnerClient,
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
        concurrency: orchestratorConfig.judgeWorker.concurrency,
      },
    );
    this.worker.on('failed', (job, error) => {
      this.logger.error(
        `Submission job failed: ${job?.data.submissionId ?? 'unknown'}`,
        error.stack,
      );
    });
    await this.recoverInFlightSubmissionJobs();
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

    await this.enqueueSubmissionJob(submissionId, rejudgeTaskId);
    await this.updateQueueMetrics();

    return { queued: true, submissionId };
  }

  private async enqueueSubmissionJob(
    submissionId: string,
    rejudgeTaskId?: string,
  ) {
    await this.queue.add(
      'evaluate',
      {
        submissionId,
        rejudgeTaskId,
      },
      {
        jobId: buildSubmissionQueueJobId(submissionId, rejudgeTaskId),
        attempts: SUBMISSION_JOB_ATTEMPTS,
        backoff: {
          type: 'exponential',
          delay: SUBMISSION_JOB_BACKOFF_MS,
        },
        priority: rejudgeTaskId
          ? REJUDGE_SUBMISSION_JOB_PRIORITY
          : NORMAL_SUBMISSION_JOB_PRIORITY,
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }

  async enqueueRejudge(taskId: string) {
    const task = await this.mainPrisma.rejudgeTask.findUnique({
      where: { id: taskId },
    });
    if (!task) {
      throw new NotFoundException('Rejudge task does not exist.');
    }
    if (task.status !== RejudgeTaskStatus.PENDING) {
      return {
        queued: task.targetCount,
        taskId,
        status: task.status,
      };
    }

    const submissionWhere = buildRejudgeSubmissionWhere(task);
    const submissions = await this.mainPrisma.submission.findMany({
      where: submissionWhere,
      select: { id: true },
    });
    const submissionIds = submissions.map((submission) => submission.id);

    if (submissions.length === 0) {
      await this.mainPrisma.rejudgeTask.update({
        where: { id: task.id },
        data: {
          status: RejudgeTaskStatus.COMPLETED,
          targetCount: 0,
          completedCount: 0,
          failedCount: 0,
          errorMessage: null,
          startedAt: new Date(),
          finishedAt: new Date(),
        },
      });

      return {
        queued: 0,
        taskId,
      };
    }

    await this.mainPrisma.$transaction(async (tx) => {
      await tx.rejudgeTask.update({
        where: { id: task.id },
        data: {
          status: RejudgeTaskStatus.RUNNING,
          targetCount: submissionIds.length,
          completedCount: 0,
          failedCount: 0,
          errorMessage: null,
          startedAt: new Date(),
          finishedAt: null,
        },
      });
      await tx.rejudgeTaskItem.createMany({
        data: submissionIds.map((submissionId) => ({
          taskId: task.id,
          submissionId,
          status: RejudgeTaskItemStatus.PENDING,
        })),
        skipDuplicates: true,
      });
    });

    try {
      for (const submissionId of submissionIds) {
        await this.enqueueSubmissionJob(submissionId, task.id);
      }
      await this.updateQueueMetrics();
    } catch (error) {
      await this.mainPrisma.rejudgeTask.update({
        where: { id: task.id },
        data: {
          status: RejudgeTaskStatus.FAILED,
          errorMessage:
            error instanceof Error ? error.message : 'Unknown enqueue failure',
          finishedAt: new Date(),
        },
      });
      throw error;
    }

    return {
      queued: submissions.length,
      taskId,
    };
  }

  private async recoverInFlightSubmissionJobs() {
    const lockKey = 'oj:judge:startup-recovery-lock';
    const lockToken = randomUUID();
    const acquired = await this.redis.judgeConnection.set(
      lockKey,
      lockToken,
      'PX',
      SUBMISSION_RECOVERY_LOCK_TTL_MS,
      'NX',
    );
    if (acquired !== 'OK') {
      this.logger.warn(
        'Skipping in-flight submission recovery because another orchestrator owns the recovery lock.',
      );
      return;
    }

    let recovered = 0;
    try {
      const runningRejudgeTasks = await this.mainPrisma.rejudgeTask.findMany({
        where: { status: RejudgeTaskStatus.RUNNING },
        select: {
          id: true,
          items: {
            where: {
              status: {
                in: [
                  RejudgeTaskItemStatus.PENDING,
                  RejudgeTaskItemStatus.RUNNING,
                ],
              },
            },
            select: {
              submissionId: true,
            },
          },
        },
      });
      const rejudgeSubmissionIds = new Set<string>();

      for (const task of runningRejudgeTasks) {
        for (const item of task.items) {
          rejudgeSubmissionIds.add(item.submissionId);
          await this.enqueueSubmissionJob(item.submissionId, task.id);
          recovered++;
        }
        await this.syncRejudgeTaskStatus(task.id);
      }

      const normalSubmissions = await this.mainPrisma.submission.findMany({
        where: {
          status: {
            in: [SubmissionStatus.QUEUED, SubmissionStatus.RUNNING],
          },
          ...(rejudgeSubmissionIds.size > 0
            ? { id: { notIn: Array.from(rejudgeSubmissionIds) } }
            : {}),
        },
        select: { id: true },
      });

      for (const submission of normalSubmissions) {
        await this.enqueueSubmissionJob(submission.id);
        recovered++;
      }

      if (recovered > 0) {
        this.logger.warn(
          `Recovered ${recovered} in-flight submission judge job(s) on startup.`,
        );
      }
    } finally {
      await this.releaseSubmissionProcessingLock(lockKey, lockToken);
    }
  }

  async syncDomjudgeProblem(problemNumber: number) {
    if (orchestratorConfig.judgeBackend !== 'domjudge') {
      return {
        synced: false,
        skipped: true,
        reason: 'JUDGE_BACKEND is not domjudge.',
        problemId: null,
      };
    }

    const problem = await this.mainPrisma.problem.findUnique({
      where: { number: problemNumber },
      select: {
        id: true,
        number: true,
        title: true,
        judgeDataStatus: true,
        judgeStrategy: true,
        statementMd: true,
        inputSpecMd: true,
        outputSpecMd: true,
        constraintMd: true,
        constraints: true,
        examplesJson: true,
        hintMd: true,
        source: true,
        timeLimitMs: true,
        memoryLimitKb: true,
        outputLimitKb: true,
        bundleManifestKey: true,
        testcaseBundleKey: true,
        domjudgeProblemId: true,
        domjudgeSyncHash: true,
      },
    });

    if (!problem) {
      throw new NotFoundException('Problem does not exist.');
    }

    if (problem.judgeDataStatus !== ProblemJudgeDataStatus.READY) {
      throw new InternalServerErrorException(
        `Problem #${problem.number} is not ready for DOMjudge sync.`,
      );
    }

    if (problem.judgeStrategy !== 'STANDARD') {
      throw new InternalServerErrorException(
        `DOMjudge sync only supports STANDARD problems. Problem #${problem.number} uses ${problem.judgeStrategy}.`,
      );
    }

    try {
      const manifest = await this.storage.getProblemJson<ProblemManifest>(
        problem.bundleManifestKey,
      );
      const syncPackage = await this.buildDomjudgeProblemPackage(
        problem,
        manifest,
      );
      const domjudgeProblems = await this.domjudge.listProblems();
      const existingProblem = domjudgeProblems.find(
        (item) => item.id === syncPackage.problemId,
      );

      if (
        existingProblem &&
        problem.domjudgeProblemId === syncPackage.problemId &&
        problem.domjudgeSyncHash === syncPackage.syncHash
      ) {
        return {
          synced: false,
          skipped: true,
          reason: 'DOMjudge problem is already up to date.',
          problemId: syncPackage.problemId,
          syncHash: syncPackage.syncHash,
        };
      }

      const result = await this.domjudge.importProblemPackage({
        problemId: syncPackage.problemId,
        packageZip: syncPackage.zip,
        updateExisting: !!existingProblem,
      });

      await this.mainPrisma.problem.update({
        where: { id: problem.id },
        data: {
          domjudgeProblemId: syncPackage.problemId,
          domjudgeSyncHash: syncPackage.syncHash,
          domjudgeSyncedAt: new Date(),
          domjudgeSyncError: null,
        },
      });

      return {
        synced: true,
        skipped: false,
        problemId: syncPackage.problemId,
        syncHash: syncPackage.syncHash,
        domjudgeResult: result,
      };
    } catch (error) {
      await this.mainPrisma.problem
        .update({
          where: { id: problem.id },
          data: {
            domjudgeSyncError:
              error instanceof Error ? error.message : String(error),
          },
        })
        .catch(() => undefined);
      throw error;
    }
  }

  async prepareJudgeRevision(revisionId: string) {
    if (!revisionId) {
      throw new NotFoundException('Judge revision does not exist.');
    }

    const revision = await this.mainPrisma.problemJudgeRevision.findUnique({
      where: { id: revisionId },
      include: {
        problem: {
          select: {
            id: true,
            number: true,
            judgeDataStatus: true,
            activeJudgeRevisionId: true,
            judgeStrategy: true,
          },
        },
        checkerBuild: true,
      },
    });

    if (!revision) {
      throw new NotFoundException('Judge revision does not exist.');
    }

    const manifest = revision.manifestSnapshot as ProblemManifest;
    try {
      let checkerBuild = revision.checkerBuild;

      if (isExecutableManifestChecker(manifest.checker)) {
        checkerBuild = await this.ensureCheckerBuildForRevision(
          revision,
          manifest,
        );
      }

      const activation = await this.activateProblemJudgeRevision(
        revision,
        manifest,
        checkerBuild,
      );

      if (
        activation.activated &&
        orchestratorConfig.judgeBackend === 'domjudge' &&
        manifest.strategy === 'STANDARD'
      ) {
        await this.syncDomjudgeProblem(revision.problem.number);
      }

      return this.readPreparedJudgeRevision(revision.id, activation.activated);
    } catch (error) {
      const failedRevision =
        await this.mainPrisma.problemJudgeRevision.findUniqueOrThrow({
          where: { id: revision.id },
          select: {
            status: true,
          },
        });
      if (failedRevision.status === ProblemJudgeRevisionStatus.FAILED) {
        if (!revision.problem.activeJudgeRevisionId) {
          await this.mainPrisma.problem.update({
            where: { id: revision.problemId },
            data: {
              judgeDataStatus: ProblemJudgeDataStatus.FAILED,
            },
          });
        }
        return this.readPreparedJudgeRevision(revision.id, false);
      }
      throw error;
    }
  }

  private async ensureCheckerBuildForRevision(
    revision: {
      id: string;
      checkerSpecHash: string | null;
      problemId: string;
      revisionNumber: number;
      problem: {
        id: string;
        number: number;
      };
    },
    manifest: ProblemManifest,
  ) {
    if (!isExecutableManifestChecker(manifest.checker)) {
      return null;
    }
    if (!revision.checkerSpecHash) {
      throw new InternalServerErrorException(
        `Judge revision ${revision.id} is missing checkerSpecHash.`,
      );
    }

    const checker = manifest.checker;
    const sourceCode = checker.sourceCode?.trim();
    if (!sourceCode) {
      throw new InternalServerErrorException(
        `Judge revision ${revision.id} is missing checker source code.`,
      );
    }

    const toolchain = await this.fastRunner.getCheckerToolchain(
      checker.languageKey,
    );
    const existingReady = await this.mainPrisma.checkerBuild.findUnique({
      where: {
        checkerSpecHash_toolchainFingerprint: {
          checkerSpecHash: revision.checkerSpecHash,
          toolchainFingerprint: toolchain.toolchainFingerprint,
        },
      },
    });

    if (
      existingReady?.status === CheckerBuildStatus.READY &&
      existingReady.artifactKey &&
      existingReady.artifactSha256
    ) {
      return existingReady;
    }

    const sourceHash = sha256Hex(sourceCode);
    const build = await this.mainPrisma.checkerBuild.upsert({
      where: {
        checkerSpecHash_toolchainFingerprint: {
          checkerSpecHash: revision.checkerSpecHash,
          toolchainFingerprint: toolchain.toolchainFingerprint,
        },
      },
      create: {
        checkerSpecHash: revision.checkerSpecHash,
        toolchainFingerprint: toolchain.toolchainFingerprint,
        status: CheckerBuildStatus.BUILDING,
        languageKey: checker.languageKey,
        sourceHash,
        buildStartedAt: new Date(),
      },
      update: {
        status: CheckerBuildStatus.BUILDING,
        languageKey: checker.languageKey,
        sourceHash,
        buildError: null,
        compileOutput: null,
        completedAt: null,
        buildStartedAt: new Date(),
      },
    });

    await this.mainPrisma.problemJudgeRevision.update({
      where: { id: revision.id },
      data: {
        checkerBuildId: build.id,
        status: ProblemJudgeRevisionStatus.BUILDING,
        buildError: null,
      },
    });

    const buildRequest: FastRunnerCheckerBuildRequest = {
      languageKey: checker.languageKey,
      source: {
        contentBase64: Buffer.from(sourceCode).toString('base64'),
        sha256: sourceHash,
      },
    };

    let buildResponse: FastRunnerCheckerBuildResponse;
    try {
      buildResponse = await this.fastRunner.buildCheckerArtifact(buildRequest);
    } catch (error) {
      const message = buildJudgeFailureMessage(error);
      await this.mainPrisma.$transaction([
        this.mainPrisma.checkerBuild.update({
          where: { id: build.id },
          data: {
            status: CheckerBuildStatus.FAILED,
            buildError: message,
            completedAt: new Date(),
          },
        }),
        this.mainPrisma.problemJudgeRevision.update({
          where: { id: revision.id },
          data: {
            status: ProblemJudgeRevisionStatus.FAILED,
            buildError: message,
            buildCompletedAt: new Date(),
          },
        }),
      ]);
      throw new InternalServerErrorException(message);
    }

    if (buildResponse.toolchainFingerprint !== toolchain.toolchainFingerprint) {
      throw new InternalServerErrorException(
        `Fast runner returned mismatched checker toolchain fingerprint for ${checker.languageKey}.`,
      );
    }

    const artifactBuffer = Buffer.from(buildResponse.artifactBase64, 'base64');
    const artifactKey = [
      'judge-checkers',
      revision.checkerSpecHash,
      `${toolchain.toolchainFingerprint}.tar.gz`,
    ].join('/');
    await this.storage.putProblemBuffer(artifactKey, artifactBuffer, 'application/gzip');

    const completedAt = new Date();
    return this.mainPrisma.checkerBuild.update({
      where: { id: build.id },
      data: {
        status: CheckerBuildStatus.READY,
        artifactKey,
        artifactSha256: buildResponse.artifactSha256,
        artifactSizeBytes: Number(buildResponse.artifactSizeBytes),
        compileOutput: trimPreview(buildResponse.compileOutput),
        buildError: null,
        completedAt,
      },
    });
  }

  private async activateProblemJudgeRevision(
    revision: {
      id: string;
      problemId: string;
      revisionNumber: number;
      storageManifestKey: string;
      storageBundleKey: string;
      problem: {
        id: string;
        number: number;
        activeJudgeRevisionId: string | null;
      };
    },
    manifest: ProblemManifest,
    checkerBuild:
      | {
          id: string;
          artifactKey: string | null;
          artifactSha256: string | null;
        }
      | null,
  ) {
    const runtimeManifest = attachCheckerArtifact(manifest, checkerBuild);
    await this.storage.putProblemText(
      revision.storageManifestKey,
      JSON.stringify(runtimeManifest, null, 2),
      'application/json; charset=utf-8',
    );

    const latestRevision = await this.mainPrisma.problemJudgeRevision.findFirst({
      where: { problemId: revision.problemId },
      orderBy: { revisionNumber: 'desc' },
      select: {
        id: true,
        revisionNumber: true,
      },
    });
    const activated = latestRevision?.id === revision.id;
    const completedAt = new Date();

    await this.mainPrisma.$transaction(async (tx) => {
      await tx.problemJudgeRevision.update({
        where: { id: revision.id },
        data: {
          status: ProblemJudgeRevisionStatus.READY,
          checkerBuildId: checkerBuild?.id ?? null,
          buildError: null,
          buildCompletedAt: completedAt,
          activatedAt: activated ? completedAt : undefined,
        },
      });

      if (!activated) {
        return;
      }

      await tx.problem.update({
        where: { id: revision.problemId },
        data: {
          activeJudgeRevisionId: revision.id,
          bundleManifestKey: revision.storageManifestKey,
          testcaseBundleKey: revision.storageBundleKey,
          judgeDataStatus: ProblemJudgeDataStatus.READY,
        },
      });
    });

    return { activated };
  }

  private async readPreparedJudgeRevision(
    revisionId: string,
    activated: boolean,
  ) {
    const refreshedRevision =
      await this.mainPrisma.problemJudgeRevision.findUniqueOrThrow({
        where: { id: revisionId },
        select: {
          id: true,
          revisionNumber: true,
          status: true,
          buildError: true,
          checkerBuildId: true,
          checkerBuild: {
            select: {
              status: true,
            },
          },
        },
      });

    return {
      revisionId: refreshedRevision.id,
      revisionNumber: refreshedRevision.revisionNumber,
      revisionStatus: refreshedRevision.status,
      activated,
      checkerBuildId: refreshedRevision.checkerBuildId,
      checkerBuildStatus: refreshedRevision.checkerBuild?.status ?? null,
      buildError: refreshedRevision.buildError,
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

    const queueMetrics = await this.readQueueMetrics();

    return {
      progress: this.buildSubmissionProgress(
        submission.status,
        judgeBatch,
        queueMetrics,
      ),
    };
  }

  async getSubmissionsProgress(submissionIds: unknown[]) {
    const uniqueSubmissionIds = [
      ...new Set(
        submissionIds
          .filter(
            (submissionId): submissionId is string =>
              typeof submissionId === 'string',
          )
          .map((submissionId) => submissionId.trim())
          .filter(Boolean),
      ),
    ].slice(0, 100);

    if (uniqueSubmissionIds.length === 0) {
      return { progressBySubmissionId: {} };
    }

    const [submissions, judgeBatches, queueMetrics] = await Promise.all([
      this.mainPrisma.submission.findMany({
        where: {
          id: {
            in: uniqueSubmissionIds,
          },
        },
        select: {
          id: true,
          status: true,
        },
      }),
      this.judgePrisma.judgeBatch.findMany({
        where: {
          submissionId: {
            in: uniqueSubmissionIds,
          },
        },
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
      }),
      this.readQueueMetrics(),
    ]);

    const judgeBatchBySubmissionId = new Map(
      judgeBatches.map((judgeBatch) => [judgeBatch.submissionId, judgeBatch]),
    );
    const progressBySubmissionId: Record<string, unknown> = {};

    for (const submission of submissions) {
      progressBySubmissionId[submission.id] = this.buildSubmissionProgress(
        submission.status,
        judgeBatchBySubmissionId.get(submission.id) ?? null,
        queueMetrics,
      );
    }

    return { progressBySubmissionId };
  }

  private async readQueueMetrics() {
    const [queueDepthRaw, avgWaitMsRaw] = await Promise.all([
      this.redis.appPublisher.get('oj:judge:queueDepth'),
      this.redis.appPublisher.get('oj:judge:avgWaitMs'),
    ]);
    return { queueDepthRaw, avgWaitMsRaw };
  }

  private async publishSubmissionProgress(submissionId: string, userId: string) {
    try {
      await this.redis.publishEvent({
        type: 'submission.progress',
        userId,
        payload: {
          submissionId,
          at: new Date().toISOString(),
        },
      });
    } catch (error) {
      this.logger.warn(
        `Failed to publish submission progress event for ${submissionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private buildSubmissionProgress(
    status: SubmissionStatus,
    judgeBatch: JudgeProgressBatch,
    queueMetrics: { queueDepthRaw: string | null; avgWaitMsRaw: string | null },
  ) {
    const totalCases = Array.isArray(judgeBatch?.manifestSnapshot)
      ? 0
      : Array.isArray(
            (judgeBatch?.manifestSnapshot as { cases?: unknown[] } | null)
              ?.cases,
          )
        ? ((judgeBatch?.manifestSnapshot as { cases: unknown[] }).cases
            .length ?? 0)
        : (judgeBatch?.executions.length ?? 0);

    const completedCases =
      judgeBatch?.executions.filter((execution) =>
        isExecutionTerminal(execution.state),
      ).length ?? 0;

    const processingExecution =
      judgeBatch?.executions.find(
        (execution) => execution.state === JudgeExecutionState.PROCESSING,
      ) ?? null;
    const nextExecution =
      judgeBatch?.executions.find(
        (execution) =>
          execution.state === JudgeExecutionState.SENT ||
          execution.state === JudgeExecutionState.PENDING,
      ) ?? null;
    const caseDisplayOffset = getCaseDisplayOffset(judgeBatch);
    const visibleProgressCases =
      completedCases +
      (status === SubmissionStatus.RUNNING && processingExecution ? 1 : 0);

    const percent =
      status === SubmissionStatus.COMPLETED ||
      status === SubmissionStatus.FAILED
        ? 100
        : totalCases > 0
          ? Math.max(
              visibleProgressCases > 0 ? 1 : 0,
              Math.min(
                99,
                Math.floor((visibleProgressCases / totalCases) * 100),
              ),
            )
          : 0;

    return {
      state: status,
      batchState: judgeBatch?.state ?? null,
      percent,
      totalCases,
      completedCases,
      processingCases:
        processingExecution?.state === JudgeExecutionState.PROCESSING ? 1 : 0,
      currentCase:
        processingExecution && Number.isInteger(processingExecution.caseIndex)
          ? processingExecution.caseIndex + caseDisplayOffset
          : null,
      currentStatusDescription:
        processingExecution?.statusDescription ??
        nextExecution?.statusDescription ??
        null,
      pollAttempts: judgeBatch?.pollAttempts ?? 0,
      queueDepth:
        status !== SubmissionStatus.QUEUED ||
        queueMetrics.queueDepthRaw === null ||
        Number.isNaN(Number(queueMetrics.queueDepthRaw))
          ? null
          : Number(queueMetrics.queueDepthRaw),
      estimatedWaitMs:
        status !== SubmissionStatus.QUEUED ||
        queueMetrics.avgWaitMsRaw === null ||
        Number.isNaN(Number(queueMetrics.avgWaitMsRaw))
          ? null
          : Number(queueMetrics.avgWaitMsRaw),
    };
  }

  private async processSubmissionJob(job: Job<SubmissionJobData>) {
    const lockKey = buildSubmissionProcessingLockKey(job.data.submissionId);
    const lockToken = randomUUID();
    const rejudgeTaskId = job.data.rejudgeTaskId;
    const lockAcquired = await this.acquireSubmissionProcessingLock(
      lockKey,
      lockToken,
    );

    if (!lockAcquired) {
      this.logger.warn(
        `Submission ${job.data.submissionId} is already locked; delaying judge job retry.`,
      );
      await this.updateQueueMetrics();
      await delayJobRetry(job, SUBMISSION_LOCK_BUSY_RETRY_DELAY_MS);
    }

    const stopLockRenewal = this.startSubmissionProcessingLockRenewal(
      lockKey,
      lockToken,
    );

    try {
      if (rejudgeTaskId) {
        const itemMarkedRunning = await this.markRejudgeTaskItemRunning(
          rejudgeTaskId,
          job.data.submissionId,
        );
        if (!itemMarkedRunning) {
          this.logger.warn(
            `Skipping stale rejudge job for submission ${job.data.submissionId} in task ${rejudgeTaskId}.`,
          );
          return;
        }
      }

      const storedSubmission = await this.mainPrisma.submission.findUnique({
        where: { id: job.data.submissionId },
        include: {
          user: true,
          problem: {
            include: {
              activeJudgeRevision: {
                select: {
                  id: true,
                  revisionNumber: true,
                  checkerBuildId: true,
                },
              },
            },
          },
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
        !rejudgeTaskId &&
        storedSubmission.status !== SubmissionStatus.QUEUED &&
        storedSubmission.status !== SubmissionStatus.RUNNING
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

      const manifest = await this.storage.getProblemJson<ProblemManifest>(
        submission.problem.bundleManifestKey,
      );

      if (manifest.strategy === 'INTERACTIVE') {
        throw new InternalServerErrorException(
          'Interactive judge manifests are not supported by the current runner.',
        );
      }

      const rejudgeTaskContext = rejudgeTaskId
        ? await this.mainPrisma.rejudgeTask.findUnique({
            where: { id: rejudgeTaskId },
            select: {
              createdById: true,
              reason: true,
            },
          })
        : null;
      if (rejudgeTaskId && !rejudgeTaskContext) {
        throw new InternalServerErrorException(
          `Rejudge task ${rejudgeTaskId} does not exist.`,
        );
      }

      const judgedStartedAt = new Date();
      const activeBackend = orchestratorConfig.judgeBackend;
      if (!rejudgeTaskId) {
        await this.mainPrisma.submission.update({
          where: { id: submission.id },
          data: {
            status: SubmissionStatus.RUNNING,
            verdict: SubmissionVerdict.RUNNING,
            startedAt: judgedStartedAt,
          },
        });
      }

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
      await this.publishSubmissionProgress(submission.id, submission.userId);

      const judgeAttempt = await this.createJudgeAttempt({
        submission,
        manifest,
        judgeRevisionId: submission.problem.activeJudgeRevision?.id,
        checkerBuildId:
          submission.problem.activeJudgeRevision?.checkerBuildId ?? null,
        kind: rejudgeTaskId
          ? JudgeAttemptKind.REJUDGE
          : JudgeAttemptKind.INITIAL,
        rejudgeTaskId,
        triggeredById: rejudgeTaskContext?.createdById ?? null,
        reason: rejudgeTaskContext?.reason ?? null,
        judgeBackend: activeBackend,
        judgeBatchId: judgeBatch.id,
        startedAt: judgedStartedAt,
      });
      let attemptFinalized = false;

      try {
        const judgedCases =
          activeBackend === 'fast-runner'
            ? await this.runFastRunnerSubmission(
                submission,
                manifest,
                judgeBatch.id,
              )
            : activeBackend === 'domjudge'
              ? await this.runDomjudgeSubmission(
                  submission,
                  manifest,
                  judgeBatch.id,
                )
              : await this.runCases(submission, manifest, judgeBatch.id);
        const finalizedCases = applyManifestScoringToCases(
          manifest,
          judgedCases,
        );
        const finalizedSubtasks = buildFinalizedSubtasks(
          manifest,
          judgedCases,
        );
        const finalizeResult = await this.finalizeSubmission(
          submission,
          judgeBatch.id,
          finalizedCases,
          finalizedSubtasks,
          {
            startedAt: judgedStartedAt,
            judgeAttemptId: judgeAttempt.id,
            preserveExistingOnSystemError: !!rejudgeTaskId,
            notifyUser: !rejudgeTaskId,
            isRejudge: !!rejudgeTaskId,
          },
        );
        attemptFinalized = true;
        await this.judgePrisma.judgeBatch.update({
          where: { id: judgeBatch.id },
          data: {
            state: finalizeResult.applied
              ? JudgeBatchState.COMPLETED
              : JudgeBatchState.FAILED,
            errorMessage: finalizeResult.applied
              ? null
              : 'Rejudge produced judge error; previous submission result was preserved.',
          },
        });
        if (rejudgeTaskId) {
          if (finalizeResult.applied) {
            await this.markRejudgeTaskItemCompleted(
              rejudgeTaskId,
              submission.id,
            );
          } else {
            await this.markRejudgeTaskItemFailed(
              rejudgeTaskId,
              submission.id,
              'Rejudge produced judge error; previous submission result was preserved.',
            );
          }
        }
        if (finalizeResult.applied && activeBackend !== 'fast-runner') {
          this.launchFastRunnerShadow(submission, manifest, finalizedCases);
        }
      } catch (error) {
        if (error instanceof DelayedError) {
          throw error;
        }

        if (!attemptFinalized) {
          await this.markJudgeAttemptFailed(judgeAttempt.id, error);
        }

        if (this.shouldDelayFastRunnerTransientRetry(job, error)) {
          await this.delayFastRunnerTransientRetry(
            job,
            submission.id,
            rejudgeTaskId,
            error,
          );
        }

        const willRetry = hasRemainingAttempts(job);
        await this.judgePrisma.judgeBatch.update({
          where: { id: judgeBatch.id },
          data: {
            state: JudgeBatchState.FAILED,
            errorMessage:
              error instanceof Error ? error.message : 'Unknown judge failure',
          },
        });
        if (willRetry) {
          if (rejudgeTaskId) {
            await this.markRejudgeTaskItemPending(
              rejudgeTaskId,
              submission.id,
              error,
            );
          } else {
            await this.markSubmissionForJudgeRetry(submission.id, error);
          }
        } else {
          if (rejudgeTaskId) {
            await this.markRejudgeTaskItemFailed(
              rejudgeTaskId,
              submission.id,
              error,
            );
          } else {
            const failedAt = new Date();
            await this.mainPrisma.$transaction([
              this.mainPrisma.submission.update({
                where: { id: submission.id },
                data: {
                  status: SubmissionStatus.FAILED,
                  verdict: SubmissionVerdict.SYSTEM_ERROR,
                  compilerOutput:
                    error instanceof Error
                      ? error.message
                      : 'Unknown judge failure',
                  finishedAt: failedAt,
                  currentJudgeAttemptId: judgeAttempt.id,
                },
              }),
              this.mainPrisma.judgeAttempt.update({
                where: { id: judgeAttempt.id },
                data: {
                  finishedAt: failedAt,
                  appliedAt: failedAt,
                },
              }),
            ]);
          }
        }
        throw error;
      }
    } catch (error) {
      if (error instanceof DelayedError) {
        throw error;
      }

      if (this.shouldDelayFastRunnerTransientRetry(job, error)) {
        await this.delayFastRunnerTransientRetry(
          job,
          job.data.submissionId,
          rejudgeTaskId,
          error,
        );
      }

      if (hasRemainingAttempts(job)) {
        if (rejudgeTaskId) {
          await this.markRejudgeTaskItemPending(
            rejudgeTaskId,
            job.data.submissionId,
            error,
          );
        } else {
          await this.markSubmissionForJudgeRetry(job.data.submissionId, error);
        }
      } else {
        if (rejudgeTaskId) {
          await this.markRejudgeTaskItemFailed(
            rejudgeTaskId,
            job.data.submissionId,
            error,
          );
        } else {
          await this.markSubmissionAsSystemError(job.data.submissionId, error);
        }
      }
      throw error;
    } finally {
      stopLockRenewal();
      await Promise.all([
        this.releaseSubmissionProcessingLock(lockKey, lockToken),
        this.updateQueueMetrics(),
      ]);
      if (rejudgeTaskId) {
        await this.syncRejudgeTaskStatus(rejudgeTaskId).catch((error) => {
          this.logger.warn(
            `Failed to sync rejudge task ${rejudgeTaskId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        });
      }
    }
  }

  private async markSubmissionAsSystemError(
    submissionId: string,
    error: unknown,
  ) {
    const message =
      error instanceof Error ? error.message : 'Unknown judge failure';

    await this.mainPrisma.submission.updateMany({
      where: {
        id: submissionId,
        status: {
          in: [SubmissionStatus.QUEUED, SubmissionStatus.RUNNING],
        },
      },
      data: {
        status: SubmissionStatus.FAILED,
        verdict: SubmissionVerdict.SYSTEM_ERROR,
        compilerOutput: message,
        finishedAt: new Date(),
      },
    });
  }

  private async markSubmissionForJudgeRetry(
    submissionId: string,
    error: unknown,
  ) {
    const message =
      error instanceof Error ? error.message : 'Unknown judge failure';

    await this.mainPrisma.submission.updateMany({
      where: {
        id: submissionId,
        status: {
          in: [SubmissionStatus.QUEUED, SubmissionStatus.RUNNING],
        },
      },
      data: {
        status: SubmissionStatus.QUEUED,
        verdict: SubmissionVerdict.PENDING,
        compilerOutput: `Judge retry scheduled after transient failure: ${message}`,
        startedAt: null,
        finishedAt: null,
      },
    });
  }

  private async createJudgeAttempt(input: {
    submission: LoadedSubmission;
    manifest: ProblemManifest;
    judgeRevisionId?: string | null;
    checkerBuildId?: string | null;
    kind: JudgeAttemptKind;
    rejudgeTaskId?: string;
    triggeredById?: string | null;
    reason?: string | null;
    judgeBackend: string;
    judgeBatchId: string;
    startedAt: Date;
  }) {
    if (input.kind === JudgeAttemptKind.REJUDGE) {
      await this.ensureLegacyJudgeAttemptSnapshot(
        input.submission,
        input.manifest,
      );
    }

    const latestAttempt = await this.mainPrisma.judgeAttempt.findFirst({
      where: { submissionId: input.submission.id },
      select: { attemptNumber: true },
      orderBy: { attemptNumber: 'desc' },
    });
    const attemptNumber = (latestAttempt?.attemptNumber ?? 0) + 1;

    return this.mainPrisma.judgeAttempt.create({
      data: {
        submissionId: input.submission.id,
        attemptNumber,
        kind: input.kind,
        status: JudgeAttemptStatus.RUNNING,
        verdict: SubmissionVerdict.RUNNING,
        judgeBackend: input.judgeBackend,
        judgeBatchId: input.judgeBatchId,
        rejudgeTaskId: input.rejudgeTaskId,
        judgeRevisionId: input.judgeRevisionId ?? undefined,
        checkerBuildId: input.checkerBuildId ?? undefined,
        triggeredById:
          input.triggeredById ??
          (input.kind === JudgeAttemptKind.INITIAL
            ? input.submission.userId
            : undefined),
        reason:
          input.reason ??
          (input.kind === JudgeAttemptKind.INITIAL
            ? 'Initial submission judge.'
            : undefined),
        problemNumber: input.submission.problem.number,
        languageKey: input.submission.languageKey,
        sourceHash: input.submission.sourceHash,
        judgeFingerprint: input.submission.judgeFingerprint,
        manifestSnapshot: input.manifest as Prisma.JsonObject,
        startedAt: input.startedAt,
      },
    });
  }

  private async ensureLegacyJudgeAttemptSnapshot(
    submission: LoadedSubmission,
    manifest: ProblemManifest,
  ) {
    const existing = await this.mainPrisma.submission.findUnique({
      where: { id: submission.id },
      select: {
        currentJudgeAttemptId: true,
        _count: {
          select: { judgeAttempts: true },
        },
      },
    });
    if (
      !existing ||
      existing.currentJudgeAttemptId ||
      existing._count.judgeAttempts > 0
    ) {
      return;
    }

    const visibleCases = await this.mainPrisma.submissionCaseResult.findMany({
      where: { submissionId: submission.id },
      orderBy: { caseIndex: 'asc' },
    });
    const visibleSubtasks =
      await this.mainPrisma.submissionSubtaskResult.findMany({
        where: { submissionId: submission.id },
        orderBy: { subtaskIndex: 'asc' },
      });
    const finishedAt = submission.finishedAt ?? new Date();

    await this.mainPrisma.$transaction(async (tx) => {
      const current = await tx.submission.findUnique({
        where: { id: submission.id },
        select: {
          currentJudgeAttemptId: true,
          _count: {
            select: { judgeAttempts: true },
          },
        },
      });
      if (
        !current ||
        current.currentJudgeAttemptId ||
        current._count.judgeAttempts > 0
      ) {
        return;
      }

      const attempt = await tx.judgeAttempt.create({
        data: {
          submissionId: submission.id,
          attemptNumber: 1,
          kind: JudgeAttemptKind.INITIAL,
          status: mapVisibleSubmissionAttemptStatus(
            submission.status,
            submission.verdict,
          ),
          verdict: submission.verdict,
          score: submission.score,
          runtimeMs: submission.runtimeMs,
          memoryKb: submission.memoryKb,
          compilerOutput: trimPreview(submission.compilerOutput ?? undefined),
          stdoutPreview: trimPreview(submission.stdoutPreview ?? undefined),
          stderrPreview: trimPreview(submission.stderrPreview ?? undefined),
          judgeBackend: 'legacy',
          judgeBatchId: submission.judgeBatchId,
          judgeRevisionId: submission.problem.activeJudgeRevision?.id,
          checkerBuildId:
            submission.problem.activeJudgeRevision?.checkerBuildId ?? undefined,
          triggeredById: submission.userId,
          reason: 'Legacy visible result snapshot before rejudge.',
          problemNumber: submission.problem.number,
          languageKey: submission.languageKey,
          sourceHash: submission.sourceHash,
          judgeFingerprint: submission.judgeFingerprint,
          manifestSnapshot: manifest as Prisma.JsonObject,
          startedAt: submission.startedAt ?? submission.submittedAt,
          finishedAt,
          appliedAt: finishedAt,
        },
      });

      if (visibleCases.length > 0) {
        await tx.judgeAttemptCaseResult.createMany({
          data: visibleCases.map((item) => ({
            attemptId: attempt.id,
            caseIndex: item.caseIndex,
            verdict: item.verdict,
            runtimeMs: item.runtimeMs,
            memoryKb: item.memoryKb,
            stdoutPreview: trimPreview(item.stdoutPreview ?? undefined),
            stderrPreview: trimPreview(item.stderrPreview ?? undefined),
            checkerMessage: trimPreview(item.checkerMessage ?? undefined),
          })),
        });
      }

      if (visibleSubtasks.length > 0) {
        await tx.judgeAttemptSubtaskResult.createMany({
          data: visibleSubtasks.map((item) => ({
            attemptId: attempt.id,
            subtaskIndex: item.subtaskIndex,
            title: item.title,
            verdict: item.verdict,
            score: item.score,
            maxScore: item.maxScore,
            caseIndexes: item.caseIndexes,
          })),
        });
      }

      await tx.submission.update({
        where: { id: submission.id },
        data: { currentJudgeAttemptId: attempt.id },
      });
    });
  }

  private async markJudgeAttemptFailed(attemptId: string, error: unknown) {
    const message = buildJudgeFailureMessage(error);

    await this.mainPrisma.judgeAttempt.update({
      where: { id: attemptId },
      data: {
        status: JudgeAttemptStatus.FAILED,
        verdict: SubmissionVerdict.SYSTEM_ERROR,
        compilerOutput: trimPreview(message),
        errorMessage: message,
        finishedAt: new Date(),
      },
    });
  }

  private shouldDelayFastRunnerTransientRetry(
    job: Job<SubmissionJobData>,
    error: unknown,
  ) {
    if (orchestratorConfig.judgeBackend !== 'fast-runner') {
      return false;
    }
    if (!isFastRunnerTransientError(error)) {
      return false;
    }
    return Date.now() - job.timestamp < FAST_RUNNER_TRANSIENT_RETRY_WINDOW_MS;
  }

  private async delayFastRunnerTransientRetry(
    job: Job<SubmissionJobData>,
    submissionId: string,
    rejudgeTaskId: string | undefined,
    error: unknown,
  ): Promise<never> {
    const message = buildJudgeFailureMessage(error);
    this.logger.warn(
      `Fast runner transient failure for submission ${submissionId}; retrying in ${FAST_RUNNER_TRANSIENT_RETRY_DELAY_MS}ms: ${message}`,
    );

    if (rejudgeTaskId) {
      await this.markRejudgeTaskItemPending(rejudgeTaskId, submissionId, error);
    } else {
      await this.markSubmissionForJudgeRetry(submissionId, error);
    }

    return delayJobRetry(job, FAST_RUNNER_TRANSIENT_RETRY_DELAY_MS);
  }

  private async markRejudgeTaskItemRunning(
    taskId: string,
    submissionId: string,
  ) {
    const result = await this.mainPrisma.rejudgeTaskItem.updateMany({
      where: {
        taskId,
        submissionId,
        status: {
          in: [RejudgeTaskItemStatus.PENDING, RejudgeTaskItemStatus.RUNNING],
        },
        task: {
          status: RejudgeTaskStatus.RUNNING,
        },
      },
      data: {
        status: RejudgeTaskItemStatus.RUNNING,
        startedAt: new Date(),
        finishedAt: null,
        errorMessage: null,
      },
    });
    return result.count > 0;
  }

  private async markRejudgeTaskItemPending(
    taskId: string,
    submissionId: string,
    error: unknown,
  ) {
    await this.mainPrisma.rejudgeTaskItem.updateMany({
      where: {
        taskId,
        submissionId,
        status: RejudgeTaskItemStatus.RUNNING,
      },
      data: {
        status: RejudgeTaskItemStatus.PENDING,
        errorMessage: buildJudgeFailureMessage(error),
        finishedAt: null,
      },
    });
  }

  private async markRejudgeTaskItemCompleted(
    taskId: string,
    submissionId: string,
  ) {
    await this.mainPrisma.rejudgeTaskItem.updateMany({
      where: {
        taskId,
        submissionId,
        status: {
          in: [RejudgeTaskItemStatus.PENDING, RejudgeTaskItemStatus.RUNNING],
        },
      },
      data: {
        status: RejudgeTaskItemStatus.COMPLETED,
        errorMessage: null,
        finishedAt: new Date(),
      },
    });
  }

  private async markRejudgeTaskItemFailed(
    taskId: string,
    submissionId: string,
    error: unknown,
  ) {
    await this.mainPrisma.rejudgeTaskItem.updateMany({
      where: {
        taskId,
        submissionId,
        status: {
          in: [RejudgeTaskItemStatus.PENDING, RejudgeTaskItemStatus.RUNNING],
        },
      },
      data: {
        status: RejudgeTaskItemStatus.FAILED,
        errorMessage: buildJudgeFailureMessage(error),
        finishedAt: new Date(),
      },
    });
  }

  private async syncRejudgeTaskStatus(taskId: string) {
    const task = await this.mainPrisma.rejudgeTask.findUnique({
      where: { id: taskId },
      include: {
        items: {
          select: {
            status: true,
            errorMessage: true,
          },
        },
      },
    });
    if (!task || task.status !== RejudgeTaskStatus.RUNNING) {
      return;
    }

    const targetCount = task.items.length;
    const completedCount = task.items.filter(
      (item) => item.status === RejudgeTaskItemStatus.COMPLETED,
    ).length;
    const failedItems = task.items.filter(
      (item) => item.status === RejudgeTaskItemStatus.FAILED,
    );
    const failedCount = failedItems.length;
    const inFlight = task.items.some(
      (item) =>
        item.status === RejudgeTaskItemStatus.PENDING ||
        item.status === RejudgeTaskItemStatus.RUNNING,
    );

    if (inFlight) {
      await this.mainPrisma.rejudgeTask.update({
        where: { id: task.id },
        data: {
          targetCount,
          completedCount,
          failedCount,
        },
      });
      return;
    }

    await this.mainPrisma.rejudgeTask.update({
      where: { id: task.id },
      data: {
        status:
          failedCount > 0
            ? RejudgeTaskStatus.FAILED
            : RejudgeTaskStatus.COMPLETED,
        targetCount,
        completedCount,
        failedCount,
        errorMessage:
          failedCount > 0
            ? (failedItems.find((item) => item.errorMessage)?.errorMessage ??
              `${failedCount} rejudge item(s) failed.`)
            : null,
        finishedAt: new Date(),
      },
    });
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

  private startSubmissionProcessingLockRenewal(key: string, token: string) {
    const timer = setInterval(() => {
      this.renewSubmissionProcessingLock(key, token).catch((error) => {
        this.logger.warn(
          `Failed to renew submission processing lock ${key}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
    }, SUBMISSION_PROCESSING_LOCK_RENEW_INTERVAL_MS);
    timer.unref();
    return () => clearInterval(timer);
  }

  private async renewSubmissionProcessingLock(
    key: string,
    token: string,
  ): Promise<void> {
    const renewed = await this.redis.judgeConnection.eval(
      `
      if redis.call("get", KEYS[1]) == ARGV[1] then
        return redis.call("pexpire", KEYS[1], ARGV[2])
      end
      return 0
      `,
      1,
      key,
      token,
      String(SUBMISSION_PROCESSING_LOCK_TTL_MS),
    );
    if (renewed !== 1) {
      this.logger.warn(
        `Submission processing lock ${key} was not renewed because ownership was lost.`,
      );
    }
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

  private async runDomjudgeSubmission(
    submission: LoadedSubmission,
    manifest: ProblemManifest,
    judgeBatchId: string,
  ): Promise<FinalizedCase[]> {
    if (manifest.strategy === 'INTERACTIVE') {
      throw new InternalServerErrorException(
        'Interactive judge manifests are not supported by the DOMjudge adapter yet.',
      );
    }

    if (manifest.cases.length === 0) {
      throw new InternalServerErrorException(
        'DOMjudge adapter requires at least one manifest testcase for result mapping.',
      );
    }

    const domjudgeProblem = await this.syncDomjudgeProblem(
      submission.problem.number,
    );
    if (!domjudgeProblem.problemId) {
      throw new InternalServerErrorException(
        `DOMjudge sync did not return a problem id for LOJ #${submission.problem.number}.`,
      );
    }

    await this.judgePrisma.judgeExecution.createMany({
      data: manifest.cases.map((testcase) => ({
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

    const languageId = this.resolveDomjudgeLanguageId(submission.languageKey);
    const domjudgeSubmission = await this.domjudge.submitSource({
      problemId: domjudgeProblem.problemId,
      languageId,
      sourceCode: submission.sourceCode,
      filename: this.buildDomjudgeFilename(submission.languageKey),
      entryPoint: this.resolveDomjudgeEntryPoint(submission.languageKey),
    });

    await this.judgePrisma.judgeBatch.update({
      where: { id: judgeBatchId },
      data: {
        state: JudgeBatchState.RUNNING,
      },
    });

    await this.judgePrisma.judgeExecution.updateMany({
      where: {
        batchId: judgeBatchId,
        stage: JudgeExecutionStage.PROGRAM,
      },
      data: {
        state: JudgeExecutionState.PROCESSING,
        statusDescription: `DOMjudge submission ${domjudgeSubmission.id}`,
      },
    });

    const result = await this.pollDomjudgeResult(
      domjudgeSubmission.id,
      judgeBatchId,
      submission.id,
      submission.userId,
      submission.languageKey,
    );
    const finalizedCases = this.toDomjudgeFinalizedCases(manifest, result);
    await this.syncDomjudgeFinalExecutions(
      judgeBatchId,
      submission.languageKey,
      manifest,
      result,
      finalizedCases,
    );

    return finalizedCases;
  }

  private async runFastRunnerSubmission(
    submission: LoadedSubmission,
    manifest: ProblemManifest,
    judgeBatchId: string,
  ): Promise<FinalizedCase[]> {
    const eligibilityError = this.getFastRunnerEligibilityError(
      submission,
      manifest,
    );
    if (eligibilityError) {
      throw new InternalServerErrorException(eligibilityError);
    }

    await this.judgePrisma.judgeExecution.createMany({
      data: manifest.cases.map((testcase) => ({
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

    const request = await this.buildFastRunnerRequest(submission, manifest);
    const submitted = await this.fastRunner.submitJob(request);

    await this.judgePrisma.judgeBatch.update({
      where: { id: judgeBatchId },
      data: {
        state: JudgeBatchState.RUNNING,
      },
    });

    const completed = await this.pollFastRunnerJob(
      submission.id,
      submitted.jobId,
      {
        judgeBatchId,
        submissionId: submission.id,
        userId: submission.userId,
        languageKey: submission.languageKey,
        manifest,
      },
    );

    if (!completed.response) {
      throw new InternalServerErrorException(
        `Fast runner job ${submitted.jobId} completed without response.`,
      );
    }

    if (isFastRunnerSystemErrorResponse(completed.response)) {
      throw new FastRunnerTransientJudgeError(
        summarizeFastRunnerSystemError(submitted.jobId, completed.response),
      );
    }

    const finalizedCases = this.toFastRunnerFinalizedCases(
      manifest,
      completed.response,
    );
    await this.syncFastRunnerFinalExecutions(
      judgeBatchId,
      submission.languageKey,
      manifest,
      finalizedCases,
      completed.response,
    );

    return finalizedCases;
  }

  private launchFastRunnerShadow(
    submission: LoadedSubmission,
    manifest: ProblemManifest,
    officialCases: FinalizedCase[],
  ): void {
    if (!this.shouldRunFastRunnerShadow(submission, manifest)) {
      return;
    }

    void this.runFastRunnerShadow(submission, manifest, officialCases).catch(
      (error) => {
        const message = error instanceof Error ? error.message : String(error);
        if (error instanceof FastRunnerHttpError && error.status === 503) {
          this.logger.warn(
            `Fast runner shadow skipped for submission ${submission.id}: ${message}`,
          );
          return;
        }
        this.logger.warn(
          `Fast runner shadow failed for submission ${submission.id}: ${message}`,
        );
      },
    );
  }

  private shouldRunFastRunnerShadow(
    submission: LoadedSubmission,
    manifest: ProblemManifest,
  ) {
    return (
      orchestratorConfig.fastRunner.shadowMode &&
      !this.getFastRunnerEligibilityError(submission, manifest)
    );
  }

  private getFastRunnerEligibilityError(
    submission: LoadedSubmission,
    manifest: ProblemManifest,
  ) {
    if (orchestratorConfig.fastRunner.urls.length === 0) {
      return 'FAST_RUNNER_URL or FAST_RUNNER_URLS is not configured.';
    }
    if (manifest.strategy !== 'STANDARD' && manifest.strategy !== 'SPECIAL') {
      return `Fast runner only supports STANDARD and SPECIAL problems. Submission ${submission.id} uses ${manifest.strategy}.`;
    }
    if (
      manifest.strategy === 'SPECIAL' &&
      !isExecutableManifestChecker(manifest.checker)
    ) {
      return 'Fast runner SPECIAL problems require an executable custom checker.';
    }
    if (
      manifest.strategy === 'STANDARD' &&
      isExecutableManifestChecker(manifest.checker)
    ) {
      return 'Fast runner custom checkers require SPECIAL judging.';
    }
    const checkerError = getFastRunnerCheckerEligibilityError(manifest.checker);
    if (checkerError) {
      return checkerError;
    }
    if (!isFastRunnerSupportedLanguageKey(submission.languageKey)) {
      return `Fast runner does not support language ${submission.languageKey}.`;
    }
    if (manifest.cases.length === 0) {
      return 'Fast runner requires at least one testcase.';
    }
    if (
      manifest.strategy === 'STANDARD' &&
      !manifest.cases.every((testcase) => !!testcase.outputKey)
    ) {
      return 'Fast runner requires outputKey for every STANDARD testcase.';
    }
    return null;
  }

  private async runFastRunnerShadow(
    submission: LoadedSubmission,
    manifest: ProblemManifest,
    officialCases: FinalizedCase[],
  ) {
    const request = await this.buildFastRunnerRequest(submission, manifest);
    const submitted = await this.fastRunner.submitJob(request);
    const completed = await this.pollFastRunnerJob(
      submission.id,
      submitted.jobId,
    );

    if (!completed.response) {
      throw new Error(
        `Fast runner shadow job ${submitted.jobId} completed without response.`,
      );
    }

    const shadowCases = applyManifestScoringToCases(
      manifest,
      this.toFastRunnerFinalizedCases(manifest, completed.response),
    );
    this.logFastRunnerShadowComparison(
      submission.id,
      officialCases,
      shadowCases,
      completed.response.runnerVersion,
    );
  }

  private async pollFastRunnerJob(
    submissionId: string,
    jobId: string,
    progress?: {
      judgeBatchId: string;
      submissionId: string;
      userId: string;
      languageKey: string;
      manifest: ProblemManifest;
    },
  ): Promise<FastRunnerJobSnapshot> {
    const startedAt = Date.now();
    let lastProgressPublishedAt = 0;

    while (true) {
      const snapshot = await this.fastRunner.getJob(jobId);
      if (progress) {
        await this.syncFastRunnerProgress(
          progress.judgeBatchId,
          progress.languageKey,
          progress.manifest,
          snapshot,
        );
        const now = Date.now();
        if (
          now - lastProgressPublishedAt >= 500 ||
          snapshot.status === 'COMPLETED' ||
          snapshot.status === 'FAILED' ||
          snapshot.status === 'CANCELED'
        ) {
          lastProgressPublishedAt = now;
          await this.publishSubmissionProgress(
            progress.submissionId,
            progress.userId,
          );
        }
      }
      if (snapshot.status === 'COMPLETED') {
        return snapshot;
      }
      if (snapshot.status === 'FAILED' || snapshot.status === 'CANCELED') {
        throw new Error(
          `Fast runner job ${jobId} ended with ${snapshot.status}: ${
            snapshot.error ?? 'no error message'
          }`,
        );
      }
      if (Date.now() - startedAt > orchestratorConfig.defaults.pollTimeoutMs) {
        await this.fastRunner.cancelJob(jobId).catch(() => undefined);
        throw new Error(
          `Fast runner polling timed out for submission ${submissionId}.`,
        );
      }

      await wait(FAST_RUNNER_SHADOW_POLL_INTERVAL_MS);
      if (progress) {
        await this.judgePrisma.judgeBatch.update({
          where: { id: progress.judgeBatchId },
          data: {
            state: JudgeBatchState.RUNNING,
            pollAttempts: {
              increment: 1,
            },
          },
        });
      }
    }
  }

  private async syncFastRunnerProgress(
    judgeBatchId: string,
    languageKey: string,
    manifest: ProblemManifest,
    snapshot: FastRunnerJobSnapshot,
  ) {
    const normalizeCaseIndex = this.createFastRunnerCaseIndexNormalizer(
      manifest,
      snapshot.cases,
    );

    await Promise.all(
      snapshot.cases.map((caseSnapshot) => {
        const result = caseSnapshot.result;
        const caseIndex = normalizeCaseIndex(caseSnapshot.caseIndex);
        const state =
          caseSnapshot.status === 'COMPLETED'
            ? JudgeExecutionState.COMPLETED
            : caseSnapshot.status === 'RUNNING'
              ? JudgeExecutionState.PROCESSING
              : JudgeExecutionState.SENT;

        return this.judgePrisma.judgeExecution.updateMany({
          where: {
            batchId: judgeBatchId,
            caseIndex,
            stage: JudgeExecutionStage.PROGRAM,
          },
          data: {
            languageKey,
            state,
            statusId: result ? mapFastRunnerStatusId(result.verdict) : null,
            statusDescription: result
              ? `Fast runner ${result.verdict}`
              : describeFastRunnerPhase(snapshot.phase, snapshot.jobId),
            checkerMessage: result?.checkerMessage,
            timeSeconds:
              result?.runtimeMs === undefined ? null : result.runtimeMs / 1000,
            memoryKb: result?.memoryKb === undefined ? null : result.memoryKb,
            exitCode: result?.exitCode,
            exitSignal: result?.signal,
          },
        });
      }),
    );
  }

  private async buildFastRunnerRequest(
    submission: LoadedSubmission,
    manifest: ProblemManifest,
  ): Promise<FastRunnerJobRequest> {
    for (const testcase of manifest.cases) {
      if (manifest.strategy === 'STANDARD' && !testcase.outputKey) {
        throw new Error(
          `Fast runner requires outputKey for STANDARD case ${testcase.index}.`,
        );
      }
    }

    const testcaseBundleDownloadUrl = await this.storage.getProblemDownloadUrl(
      submission.problem.testcaseBundleKey,
      FAST_RUNNER_ASSET_URL_TTL_SECONDS,
    );
    const cases: FastRunnerJobRequest['cases'] = manifest.cases.map(
      (testcase) => ({
        index: testcase.index,
        score: testcase.score,
        inputKey: testcase.inputKey,
        ...(testcase.outputKey ? { outputKey: testcase.outputKey } : {}),
        timeLimitMs: testcase.timeLimitMs ?? submission.problem.timeLimitMs,
        memoryLimitKb:
          testcase.memoryLimitKb ?? submission.problem.memoryLimitKb,
      }),
    );

    return {
      submissionId: submission.id,
      strategy: toFastRunnerStrategy(manifest.strategy),
      languageKey: submission.languageKey,
      source: {
        storageKey: submission.sourceStorageKey,
        downloadUrl: await this.storage.getSubmissionArtifactDownloadUrl(
          submission.sourceStorageKey,
          FAST_RUNNER_ASSET_URL_TTL_SECONDS,
        ),
        sha256: sha256Hex(submission.sourceCode),
      },
      limits: {
        timeLimitMs: submission.problem.timeLimitMs,
        memoryLimitKb: submission.problem.memoryLimitKb,
        outputLimitKb: 65536,
        wallTimeMultiplier: 2,
      },
      checker: await this.buildFastRunnerChecker(manifest.checker),
      testcaseBundle: {
        storageKey: submission.problem.testcaseBundleKey,
        downloadUrl: testcaseBundleDownloadUrl,
        format: 'zip',
      },
      cases,
    };
  }

  private async buildFastRunnerChecker(
    checker: ProblemManifestChecker | undefined,
  ): Promise<FastRunnerJobRequest['checker']> {
    if (checker?.type === 'numeric') {
      return {
        type: 'numeric',
        policy: 'loj-numeric-v1',
        absEps: normalizeFastRunnerEps(checker.absEps),
        relEps: normalizeFastRunnerEps(checker.relEps),
      };
    }
    if (isExecutableManifestChecker(checker)) {
      if (!checker.artifactKey || !checker.artifactSha256) {
        throw new InternalServerErrorException(
          'Fast runner custom checker requires prepared checker artifact metadata.',
        );
      }

      return {
        type: 'custom',
        policy: 'loj-special-v1',
        languageKey: checker.languageKey,
        checkerBuildId: checker.checkerBuildId,
        artifact: {
          storageKey: checker.artifactKey,
          downloadUrl: await this.storage.getProblemDownloadUrl(
            checker.artifactKey,
            FAST_RUNNER_ASSET_URL_TTL_SECONDS,
          ),
          sha256: checker.artifactSha256,
        },
      };
    }

    return {
      type: 'default',
      policy: 'loj-default-v1',
    };
  }

  private toFastRunnerFinalizedCases(
    manifest: ProblemManifest,
    response: FastRunnerJobResponse,
  ): FinalizedCase[] {
    if (response.verdict === 'COMPILATION_ERROR') {
      return [
        {
          caseIndex: manifest.cases[0]?.index ?? 0,
          verdict: SubmissionVerdict.COMPILATION_ERROR,
          runtimeMs: null,
          memoryKb: null,
          score: 0,
          compilerOutput: response.compileOutput ?? response.message,
        },
      ];
    }

    const responseCases = Array.isArray(response.cases) ? response.cases : [];
    if (responseCases.length === 0 && response.verdict !== 'ACCEPTED') {
      return [
        {
          caseIndex: manifest.cases[0]?.index ?? 0,
          verdict: mapFastRunnerVerdict(response.verdict),
          runtimeMs: response.runtimeMs ?? null,
          memoryKb: response.memoryKb ?? null,
          score: 0,
          checkerMessage: response.message,
        },
      ];
    }

    const normalizeCaseIndex = this.createFastRunnerCaseIndexNormalizer(
      manifest,
      responseCases,
    );

    const finalizedCases: FinalizedCase[] = responseCases.map((caseResult) => {
      const caseIndex = normalizeCaseIndex(caseResult.caseIndex);
      const testcase = manifest.cases.find(
        (candidate) => candidate.index === caseIndex,
      );
      const verdict = mapFastRunnerVerdict(caseResult.verdict);
      return {
        caseIndex,
        verdict,
        runtimeMs: caseResult.runtimeMs,
        memoryKb: caseResult.memoryKb,
        score:
          verdict === SubmissionVerdict.ACCEPTED ? (testcase?.score ?? 0) : 0,
        checkerMessage: caseResult.checkerMessage,
        stdoutPreview: caseResult.stdoutPreview,
        stderrPreview: caseResult.stderrPreview,
      };
    });

    const responseVerdict = mapFastRunnerVerdict(response.verdict);
    if (
      responseVerdict !== SubmissionVerdict.ACCEPTED &&
      finalizedCases.every(
        (item) => item.verdict === SubmissionVerdict.ACCEPTED,
      )
    ) {
      const finalizedCaseIndexes = new Set(
        finalizedCases.map((item) => item.caseIndex),
      );
      const firstMissingCase = manifest.cases.find(
        (testcase) => !finalizedCaseIndexes.has(testcase.index),
      );
      finalizedCases.push({
        caseIndex: firstMissingCase?.index ?? manifest.cases[0]?.index ?? 0,
        verdict: responseVerdict,
        runtimeMs: response.runtimeMs ?? null,
        memoryKb: response.memoryKb ?? null,
        score: 0,
        checkerMessage: response.message,
        compilerOutput: response.compileOutput,
      });
    }

    return finalizedCases.sort(
      (left, right) => left.caseIndex - right.caseIndex,
    );
  }

  private createFastRunnerCaseIndexNormalizer(
    manifest: ProblemManifest,
    reportedCases: Array<{ caseIndex: number }>,
  ) {
    const manifestCaseIndexes = new Set(
      manifest.cases.map((testcase) => testcase.index),
    );
    const reportedIndexes = reportedCases
      .map((item) => item.caseIndex)
      .filter((caseIndex) => Number.isInteger(caseIndex));
    const looksOneBasedByPosition =
      manifest.cases.length > 0 &&
      manifestCaseIndexes.has(0) &&
      reportedIndexes.length > 0 &&
      reportedIndexes.every(
        (caseIndex) => caseIndex >= 1 && caseIndex <= manifest.cases.length,
      ) &&
      !reportedIndexes.includes(0);

    return (reportedCaseIndex: number) => {
      if (looksOneBasedByPosition) {
        return (
          manifest.cases[reportedCaseIndex - 1]?.index ?? reportedCaseIndex - 1
        );
      }
      return reportedCaseIndex;
    };
  }

  private async syncFastRunnerFinalExecutions(
    judgeBatchId: string,
    languageKey: string,
    manifest: ProblemManifest,
    finalizedCases: FinalizedCase[],
    response: FastRunnerJobResponse,
  ) {
    await Promise.all(
      finalizedCases.map((item) =>
        this.judgePrisma.judgeExecution.updateMany({
          where: {
            batchId: judgeBatchId,
            caseIndex: item.caseIndex,
            stage: JudgeExecutionStage.PROGRAM,
          },
          data: {
            languageKey,
            state: JudgeExecutionState.COMPLETED,
            statusId: mapFastRunnerStatusId(
              item.verdict === SubmissionVerdict.PARTIAL
                ? response.verdict
                : item.verdict,
            ),
            statusDescription: `Fast runner ${item.verdict}`,
            timeSeconds:
              item.runtimeMs === null || item.runtimeMs === undefined
                ? null
                : item.runtimeMs / 1000,
            memoryKb: item.memoryKb,
            checkerMessage: item.checkerMessage,
            compileOutput: item.compilerOutput,
          },
        }),
      ),
    );

    const finalizedCaseIndexes = new Set(
      finalizedCases.map((item) => item.caseIndex),
    );
    const skippedCaseIndexes = manifest.cases
      .map((testcase) => testcase.index)
      .filter((caseIndex) => !finalizedCaseIndexes.has(caseIndex));

    if (skippedCaseIndexes.length > 0) {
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
          statusDescription: 'Skipped by fast runner after final verdict',
        },
      });
    }
  }

  private logFastRunnerShadowComparison(
    submissionId: string,
    officialCases: FinalizedCase[],
    shadowCases: FinalizedCase[],
    runnerVersion: string,
  ) {
    const officialAggregate = aggregateVerdict(officialCases);
    const shadowAggregate = aggregateVerdict(shadowCases);
    const caseVerdictsMatch = haveSameCaseVerdicts(officialCases, shadowCases);
    const aggregateMatches =
      officialAggregate.verdict === shadowAggregate.verdict &&
      caseVerdictsMatch;

    if (!aggregateMatches) {
      this.logger.warn(
        `Fast runner shadow mismatch for submission ${submissionId}: official=${officialAggregate.verdict}/${officialCases.length}cases shadow=${shadowAggregate.verdict}/${shadowCases.length}cases runner=${runnerVersion}`,
      );
      return;
    }

    this.logger.debug(
      `Fast runner shadow matched submission ${submissionId}: verdict=${shadowAggregate.verdict} runtimeMs=${shadowAggregate.runtimeMs ?? '-'} memoryKb=${shadowAggregate.memoryKb ?? '-'} runner=${runnerVersion}`,
    );
  }

  private async pollDomjudgeResult(
    submissionId: string,
    judgeBatchId: string,
    lojSubmissionId: string,
    userId: string,
    languageKey: string,
  ): Promise<DomjudgeCompletedResult> {
    const startedAt = Date.now();
    const progressSnapshots = new Map<number, string>();

    while (true) {
      const judgements = await this.domjudge.listJudgements({ submissionId });
      const judgement = this.findDomjudgeJudgement(judgements, submissionId);
      const judgementRuns = judgement
        ? sortDomjudgeRuns(
            await this.domjudge.listRuns({ judgementId: judgement.id }),
          )
        : [];

      await this.syncDomjudgeProgress(
        judgeBatchId,
        languageKey,
        judgement,
        judgementRuns,
        progressSnapshots,
      );
      await this.publishSubmissionProgress(lojSubmissionId, userId);

      if (judgement?.judgement_type_id) {
        const runUsageById = await this.domjudgeMetadata.listRunResourceUsage(
          judgementRuns.map((run) => run.id),
        );
        return {
          judgement,
          runs: judgementRuns,
          runUsageById,
        };
      }

      if (Date.now() - startedAt > orchestratorConfig.defaults.pollTimeoutMs) {
        throw new InternalServerErrorException('DOMjudge polling timed out.');
      }

      await wait(orchestratorConfig.defaults.pollIntervalMs);
      await this.judgePrisma.judgeBatch.update({
        where: { id: judgeBatchId },
        data: {
          state: JudgeBatchState.RUNNING,
          pollAttempts: {
            increment: 1,
          },
        },
      });
    }
  }

  private findDomjudgeJudgement(
    judgements: DomjudgeJudgement[],
    submissionId: string,
  ) {
    const matches = judgements
      .filter(
        (judgement) =>
          judgement.submission_id === submissionId && judgement.valid !== false,
      )
      .sort((left, right) => Number(right.id) - Number(left.id));

    return (
      matches.find((judgement) => judgement.judgement_type_id) ??
      matches[0] ??
      null
    );
  }

  private async syncDomjudgeProgress(
    judgeBatchId: string,
    languageKey: string,
    judgement: DomjudgeJudgement | null,
    runs: DomjudgeRun[],
    progressSnapshots: Map<number, string>,
  ) {
    if (!judgement) {
      return;
    }

    const updates = runs.flatMap((run, index) => {
      const caseIndex = domjudgeRunCaseIndex(run, index + 1);
      const judgementType =
        run.judgement_type_id ?? judgement.judgement_type_id;
      const snapshot: DomjudgeProgressSnapshot = {
        state: judgementType
          ? JudgeExecutionState.COMPLETED
          : JudgeExecutionState.PROCESSING,
        statusId: mapDomjudgeStatusId(judgementType),
        statusDescription: judgementType
          ? `DOMjudge ${judgementType}`
          : `DOMjudge judgement ${judgement.id}`,
        timeSeconds: domjudgeRunTimeSeconds(run),
      };
      const snapshotKey = JSON.stringify(snapshot);
      if (progressSnapshots.get(caseIndex) === snapshotKey) {
        return [];
      }
      progressSnapshots.set(caseIndex, snapshotKey);

      return this.judgePrisma.judgeExecution.updateMany({
        where: {
          batchId: judgeBatchId,
          caseIndex,
          stage: JudgeExecutionStage.PROGRAM,
        },
        data: {
          languageKey,
          ...snapshot,
        },
      });
    });

    await Promise.all(updates);
  }

  private toDomjudgeFinalizedCases(
    manifest: ProblemManifest,
    result: DomjudgeCompletedResult,
  ): FinalizedCase[] {
    const verdict = mapDomjudgeVerdict(result.judgement.judgement_type_id);
    const scoreByCaseIndex = new Map(
      manifest.cases.map(
        (testcase) => [testcase.index, testcase.score] as const,
      ),
    );

    if (result.runs.length === 0) {
      return [
        {
          caseIndex: manifest.cases[0]?.index ?? 0,
          verdict,
          runtimeMs: domjudgeJudgementRuntimeMs(result.judgement),
          memoryKb: maxDomjudgeMemoryKb(result.runUsageById),
          score:
            verdict === SubmissionVerdict.ACCEPTED
              ? totalManifestScore(manifest)
              : 0,
          compilerOutput:
            verdict === SubmissionVerdict.COMPILATION_ERROR
              ? 'DOMjudge reported compiler error.'
              : undefined,
          checkerMessage: `DOMjudge judgement ${result.judgement.id}: ${result.judgement.judgement_type_id}`,
        },
      ];
    }

    const finalizedCases = sortDomjudgeRuns(result.runs).map((run, index) => {
      const caseIndex = domjudgeRunCaseIndex(run, index + 1);
      const caseVerdict = mapDomjudgeVerdict(
        run.judgement_type_id ?? result.judgement.judgement_type_id,
      );
      return {
        caseIndex,
        verdict: caseVerdict,
        runtimeMs: domjudgeRunRuntimeMs(run),
        memoryKb: domjudgeRunMemoryKb(run, result.runUsageById),
        score:
          caseVerdict === SubmissionVerdict.ACCEPTED
            ? (scoreByCaseIndex.get(caseIndex) ?? 0)
            : 0,
        checkerMessage: `DOMjudge run ${run.id}: ${
          run.judgement_type_id ?? result.judgement.judgement_type_id
        }`,
      };
    });

    const finalizedCaseIndexes = new Set(
      finalizedCases.map((item) => item.caseIndex),
    );

    if (verdict === SubmissionVerdict.ACCEPTED) {
      for (const testcase of manifest.cases) {
        if (!finalizedCaseIndexes.has(testcase.index)) {
          finalizedCases.push({
            caseIndex: testcase.index,
            verdict,
            runtimeMs: null,
            memoryKb: null,
            score: testcase.score,
            checkerMessage: `DOMjudge judgement ${result.judgement.id}: ${result.judgement.judgement_type_id}`,
          });
        }
      }
    } else if (
      finalizedCases.every(
        (item) => item.verdict === SubmissionVerdict.ACCEPTED,
      )
    ) {
      const firstMissingCase = manifest.cases.find(
        (testcase) => !finalizedCaseIndexes.has(testcase.index),
      );
      finalizedCases.push({
        caseIndex: firstMissingCase?.index ?? finalizedCases.length,
        verdict,
        runtimeMs: domjudgeJudgementRuntimeMs(result.judgement),
        memoryKb: maxDomjudgeMemoryKb(result.runUsageById),
        score: 0,
        checkerMessage: `DOMjudge judgement ${result.judgement.id}: ${result.judgement.judgement_type_id}`,
      });
    }

    return finalizedCases.sort(
      (left, right) => left.caseIndex - right.caseIndex,
    );
  }

  private async syncDomjudgeFinalExecutions(
    judgeBatchId: string,
    languageKey: string,
    manifest: ProblemManifest,
    result: DomjudgeCompletedResult,
    finalizedCases: FinalizedCase[],
  ) {
    await Promise.all(
      finalizedCases.map((item) =>
        this.judgePrisma.judgeExecution.updateMany({
          where: {
            batchId: judgeBatchId,
            caseIndex: item.caseIndex,
            stage: JudgeExecutionStage.PROGRAM,
          },
          data: {
            languageKey,
            state: JudgeExecutionState.COMPLETED,
            statusId: mapDomjudgeStatusId(
              item.verdict === SubmissionVerdict.ACCEPTED
                ? 'AC'
                : result.judgement.judgement_type_id,
            ),
            statusDescription: `DOMjudge ${item.verdict}`,
            timeSeconds:
              item.runtimeMs === null || item.runtimeMs === undefined
                ? null
                : item.runtimeMs / 1000,
            memoryKb: item.memoryKb,
            checkerMessage: item.checkerMessage,
            compileOutput: item.compilerOutput,
          },
        }),
      ),
    );

    const finalizedCaseIndexes = new Set(
      finalizedCases.map((item) => item.caseIndex),
    );
    const skippedCaseIndexes = manifest.cases
      .map((testcase) => testcase.index)
      .filter((caseIndex) => !finalizedCaseIndexes.has(caseIndex));

    if (skippedCaseIndexes.length > 0) {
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
          statusDescription: 'Skipped by DOMjudge after final judgement',
        },
      });
    }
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
      const compileResult = await this.compileProgramArtifact(
        submission,
        artifactKey,
      );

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
      const loadedBatch = await this.loadProgramCases(
        submission.problem.testcaseBundleKey,
        testcaseBatch,
      );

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
            ((testcase.timeLimitMs ?? submission.problem.timeLimitMs) * 2) /
            1000,
          memory_limit:
            testcase.memoryLimitKb ?? submission.problem.memoryLimitKb,
          redirect_stderr_to_stdout: false,
          enable_network: false,
        })),
      );

      if (
        tokens.length !== loadedBatch.length ||
        tokens.some((token) => !token?.token)
      ) {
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
            : this.toFinalizedCase(
                testcase.index,
                testcase.score,
                programResult,
              );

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
    const loadedCases = await this.loadProgramCases(
      submission.problem.testcaseBundleKey,
      manifest.cases,
    );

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
      loadedCases.map(
        (loadedCase) => [loadedCase.testcase.index, loadedCase] as const,
      ),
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
        chunkGroup.map(
          (chunk, index) =>
            [chunk[0]!.testcase.index, tokens[index]!.token] as const,
        ),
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
        .sort(
          (left, right) =>
            left.caseResult.case_index - right.caseResult.case_index,
        );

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

  private async loadCasesFromBundleOrStorage(
    testcaseBundleKey: string | null | undefined,
    cases: ProblemManifest['cases'],
  ): Promise<
    Array<{
      testcase: ProblemManifest['cases'][number];
      input: string;
      output?: string;
    }>
  > {
    if (testcaseBundleKey) {
      try {
        return await this.loadCasesFromBundle(testcaseBundleKey, cases);
      } catch (error) {
        this.logger.warn(
          `Failed to load testcase bundle ${testcaseBundleKey}; falling back to per-case objects: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    return Promise.all(
      cases.map(async (testcase) => ({
        testcase,
        input: await this.storage.getProblemText(testcase.inputKey),
        output: testcase.outputKey
          ? await this.storage.getProblemText(testcase.outputKey)
          : undefined,
      })),
    );
  }

  private async loadCasesFromBundle(
    testcaseBundleKey: string,
    cases: ProblemManifest['cases'],
  ): Promise<
    Array<{
      testcase: ProblemManifest['cases'][number];
      input: string;
      output?: string;
    }>
  > {
    const bundle = await this.storage.getProblemObject(testcaseBundleKey);
    const zip = await JSZip.loadAsync(bundle.body);

    return Promise.all(
      cases.map(async (testcase) => {
        const inputEntry = zip.file(`cases/${testcase.index}.in`);
        if (!inputEntry) {
          throw new Error(
            `bundle ${testcaseBundleKey} is missing cases/${testcase.index}.in`,
          );
        }
        const outputEntry = testcase.outputKey
          ? zip.file(`cases/${testcase.index}.out`)
          : null;
        if (testcase.outputKey && !outputEntry) {
          throw new Error(
            `bundle ${testcaseBundleKey} is missing cases/${testcase.index}.out`,
          );
        }

        return {
          testcase,
          input: await inputEntry.async('string'),
          output: outputEntry ? await outputEntry.async('string') : undefined,
        };
      }),
    );
  }

  private async loadProgramCases(
    testcaseBundleKey: string,
    cases: ProblemManifest['cases'],
  ): Promise<LoadedProgramCase[]> {
    const loadedCases = await this.loadCasesFromBundleOrStorage(
      testcaseBundleKey,
      cases,
    );
    return loadedCases.map(({ testcase, input, output }) => ({
      testcase,
      stdin: input,
      expectedOutput: output,
    }));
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
      .update(
        `${PROGRAM_COMPILE_ARTIFACT_VERSION}:${submission.id}:${randomUUID()}`,
      )
      .digest('hex');
  }

  private buildCompileArtifactObjectKey(artifactKey: string) {
    return `${PROGRAM_COMPILE_ARTIFACT_PREFIX}/${artifactKey}.tar.gz`;
  }

  private shouldUseCompileArtifact(languageKey: string) {
    return COMPILE_ARTIFACT_ENABLED_LANGUAGE_KEYS.has(languageKey);
  }

  private async cleanupProgramArtifact(artifactKey: string) {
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
    if (!isExecutableManifestChecker(checker)) {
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

    const checkerResult = (
      await this.pollForResults([checkerTokens[0]!.token])
    )[0]!;
    await this.updateExecutionRecord(
      judgeBatchId,
      caseIndex,
      JudgeExecutionStage.CHECKER,
      checker.languageKey,
      checkerResult,
    );

    const checkerVerdict = this.toFinalizedCase(
      caseIndex,
      score,
      checkerResult,
    );
    return {
      ...preliminary,
      verdict: checkerVerdict.verdict,
      score: checkerVerdict.verdict === SubmissionVerdict.ACCEPTED ? score : 0,
      checkerMessage: checkerResult.stdout?.trim(),
    };
  }

  private async pollForResults(tokens: string[]) {
    const startedAt = Date.now();
    let results = await this.fetchBatchResults(tokens);
    await this.syncExecutionProgress(results);

    while (
      results.some((result) =>
        isPendingStatus(result.status_id, result.status?.id),
      )
    ) {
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

  private async submitProgramRequests(
    programRequests: Array<{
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
    }>,
  ): Promise<Array<{ token: string }>> {
    if (programRequests.length > JUDGE0_BATCH_LIMIT) {
      const midpoint = Math.ceil(programRequests.length / 2);
      return [
        ...(await this.submitProgramRequests(
          programRequests.slice(0, midpoint),
        )),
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
        .filter(
          (result) =>
            typeof result.token === 'string' && result.token.length > 0,
        )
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
      (parsed as { version?: unknown }).version !==
        PROGRAM_RUN_MANY_RESULTS_VERSION ||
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
        stdout: typeof candidate.stdout === 'string' ? candidate.stdout : null,
        stderr: typeof candidate.stderr === 'string' ? candidate.stderr : null,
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

  private async writeJudgeAttemptResult(
    tx: Prisma.TransactionClient,
    attemptId: string,
    cases: FinalizedCase[],
    subtasks: FinalizedSubtask[],
    aggregate: ReturnType<typeof aggregateVerdict>,
    finishedAt: Date,
    appliedAt: Date | null,
  ) {
    await tx.judgeAttemptCaseResult.deleteMany({
      where: { attemptId },
    });
    await tx.judgeAttemptSubtaskResult.deleteMany({
      where: { attemptId },
    });

    if (cases.length > 0) {
      await tx.judgeAttemptCaseResult.createMany({
        data: cases.map((item) => ({
          attemptId,
          caseIndex: item.caseIndex,
          verdict: item.verdict,
          runtimeMs: item.runtimeMs,
          memoryKb: item.memoryKb,
          stdoutPreview: trimPreview(item.stdoutPreview),
          stderrPreview: trimPreview(item.stderrPreview),
          checkerMessage: trimPreview(item.checkerMessage),
          compilerOutput: trimPreview(item.compilerOutput),
        })),
      });
    }

    if (subtasks.length > 0) {
      await tx.judgeAttemptSubtaskResult.createMany({
        data: subtasks.map((item) => ({
          attemptId,
          subtaskIndex: item.subtaskIndex,
          title: item.title,
          verdict: item.verdict,
          score: item.score,
          maxScore: item.maxScore,
          caseIndexes: item.caseIndexes,
        })),
      });
    }

    await tx.judgeAttempt.update({
      where: { id: attemptId },
      data: {
        status:
          isJudgeErrorVerdict(aggregate.verdict)
            ? JudgeAttemptStatus.FAILED
            : JudgeAttemptStatus.COMPLETED,
        verdict: aggregate.verdict,
        score: aggregate.score,
        runtimeMs: aggregate.runtimeMs,
        memoryKb: aggregate.memoryKb,
        compilerOutput: trimPreview(aggregate.compilerOutput),
        stdoutPreview: trimPreview(aggregate.stdoutPreview),
        stderrPreview: trimPreview(aggregate.stderrPreview),
        errorMessage:
          isJudgeErrorVerdict(aggregate.verdict)
            ? (trimPreview(aggregate.compilerOutput) ??
              (aggregate.verdict === CHECKER_ERROR_VERDICT
                ? 'Checker error'
                : 'Judge system error'))
            : null,
        finishedAt,
        appliedAt,
      },
    });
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
    subtasks: FinalizedSubtask[],
    options: FinalizeSubmissionOptions,
  ): Promise<FinalizeSubmissionResult> {
    const aggregate = aggregateVerdict(cases, subtasks);
    const finishedAt = new Date();

    if (
      options.preserveExistingOnSystemError &&
      isJudgeErrorVerdict(aggregate.verdict)
    ) {
      await this.mainPrisma.$transaction(async (tx) => {
        await this.writeJudgeAttemptResult(
          tx,
          options.judgeAttemptId,
          cases,
          subtasks,
          aggregate,
          finishedAt,
          null,
        );
      });

      return {
        applied: false,
        aggregate,
      };
    }

    let notificationPayload: unknown = null;

    await this.mainPrisma.$transaction(async (tx) => {
      await this.writeJudgeAttemptResult(
        tx,
        options.judgeAttemptId,
        cases,
        subtasks,
        aggregate,
        finishedAt,
        finishedAt,
      );

      await tx.submissionCaseResult.deleteMany({
        where: { submissionId: submission.id },
      });
      await tx.submissionSubtaskResult.deleteMany({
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
            stdoutPreview: trimPreview(item.stdoutPreview),
            stderrPreview: trimPreview(item.stderrPreview),
            checkerMessage: trimPreview(item.checkerMessage),
          })),
        });
      }

      if (subtasks.length > 0) {
        await tx.submissionSubtaskResult.createMany({
          data: subtasks.map((item) => ({
            submissionId: submission.id,
            subtaskIndex: item.subtaskIndex,
            title: item.title,
            verdict: item.verdict,
            score: item.score,
            maxScore: item.maxScore,
            caseIndexes: item.caseIndexes,
          })),
        });
      }

      await tx.submission.update({
        where: { id: submission.id },
        data: {
          judgeBatchId,
          status:
            isJudgeErrorVerdict(aggregate.verdict)
              ? SubmissionStatus.FAILED
              : SubmissionStatus.COMPLETED,
          verdict: aggregate.verdict,
          score: aggregate.score,
          runtimeMs: aggregate.runtimeMs,
          memoryKb: aggregate.memoryKb,
          cacheHit: false,
          compilerOutput: trimPreview(aggregate.compilerOutput),
          stdoutPreview: trimPreview(aggregate.stdoutPreview),
          stderrPreview: trimPreview(aggregate.stderrPreview),
          startedAt: options.startedAt,
          finishedAt,
          currentJudgeAttemptId: options.judgeAttemptId,
        },
      });

      if (submission.kind === SubmissionKind.NORMAL && !submission.contestId) {
        await tx.integrationEventOutbox.create({
          data: {
            system: ExternalSystem.SOLVED_AC,
            eventType:
              options.isRejudge
                ? 'submission.rejudged'
                : 'submission.finished',
            aggregateType: 'submission',
            aggregateId: submission.id,
            payload: {
              submissionId: submission.id,
              userId: submission.userId,
              problemId: submission.problemId,
              verdict: aggregate.verdict,
              score: aggregate.score,
              runtimeMs: aggregate.runtimeMs,
              memoryKb: aggregate.memoryKb,
              finishedAt: finishedAt.toISOString(),
              judgeAttemptId: options.judgeAttemptId,
            },
          },
        });
      }

      await syncUserAndProblemStats(
        tx,
        submission.userId,
        submission.problemId,
      );
      if (submission.kind === SubmissionKind.NORMAL && submission.contestId) {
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

      if (
        options.notifyUser !== false &&
        submission.kind === SubmissionKind.NORMAL &&
        !isJudgeErrorVerdict(aggregate.verdict)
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
        notificationPayload = notification;
      }
    });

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
    if (notificationPayload) {
      await this.redis.publishEvent({
        type: 'notification.created',
        userId: submission.userId,
        payload: notificationPayload,
      });
    }

    await this.refreshSubmissionSimilarityBestEffort(submission.id);
    return {
      applied: true,
      aggregate,
    };
  }

  private async resolveDomjudgeProblemId(problemNumber: number) {
    const templatedProblemId =
      orchestratorConfig.domjudge.problemIdTemplate.replace(
        /\{number\}/g,
        String(problemNumber),
      );

    const problems = await this.domjudge.listProblems();
    const templateMatch = problems.find(
      (problem) => problem.id === templatedProblemId,
    );
    if (templateMatch) {
      return templateMatch.id;
    }

    const numericMatch = problems.find((problem) => {
      const probid = numericDomjudgeField(problem.probid);
      const ordinal = numericDomjudgeField(problem.ordinal);
      return probid === problemNumber || ordinal === problemNumber - 1;
    });
    if (numericMatch) {
      return numericMatch.id;
    }

    const knownProblemIds = problems
      .map((problem) => problem.id)
      .filter(Boolean)
      .join(', ');

    throw new InternalServerErrorException(
      `DOMjudge problem for LOJ #${problemNumber} was not found. Tried '${templatedProblemId}'. Available DOMjudge problem ids: ${knownProblemIds || '(none)'}.`,
    );
  }

  private async buildDomjudgeProblemPackage(
    problem: {
      number: number;
      title: string;
      statementMd: string;
      inputSpecMd: string;
      outputSpecMd: string;
      constraintMd: string | null;
      constraints: string[];
      examplesJson: Prisma.JsonValue | null;
      hintMd: string | null;
      source: string | null;
      timeLimitMs: number;
      memoryLimitKb: number;
      outputLimitKb: number;
      testcaseBundleKey: string;
    },
    manifest: ProblemManifest,
  ): Promise<DomjudgeProblemSyncPackage> {
    if (manifest.strategy !== 'STANDARD') {
      throw new InternalServerErrorException(
        `DOMjudge sync only supports STANDARD manifests. Problem #${problem.number} uses ${manifest.strategy}.`,
      );
    }

    if (manifest.cases.length === 0) {
      throw new InternalServerErrorException(
        `Problem #${problem.number} has no testcases to sync to DOMjudge.`,
      );
    }

    const bundleCases = await this.loadCasesFromBundleOrStorage(
      problem.testcaseBundleKey,
      manifest.cases,
    );
    const cases = [...bundleCases]
      .sort((left, right) => left.testcase.index - right.testcase.index)
      .map(({ testcase, input, output }) => ({
        ...testcase,
        input,
        output: output ?? '',
      }));

    const problemId = buildDomjudgeProblemId(problem.number);
    const packageModel = {
      packageVersion: 'domjudge-problem-sync-v1',
      problemId,
      problem: {
        number: problem.number,
        title: problem.title,
        statementMd: problem.statementMd,
        inputSpecMd: problem.inputSpecMd,
        outputSpecMd: problem.outputSpecMd,
        constraintMd: problem.constraintMd,
        constraints: problem.constraints,
        examplesJson: problem.examplesJson,
        hintMd: problem.hintMd,
        source: problem.source,
        timeLimitMs: problem.timeLimitMs,
        memoryLimitKb: problem.memoryLimitKb,
        outputLimitKb: problem.outputLimitKb,
      },
      manifest: {
        version: manifest.version,
        strategy: manifest.strategy,
        cases: cases.map((testcase) => ({
          index: testcase.index,
          score: testcase.score,
          timeLimitMs: testcase.timeLimitMs,
          memoryLimitKb: testcase.memoryLimitKb,
          input: testcase.input,
          output: testcase.output,
        })),
        subtasks: normalizeManifestSubtasks(manifest),
      },
    };
    const syncHash = createHash('sha256')
      .update(JSON.stringify(packageModel), 'utf8')
      .digest('hex');

    const zip = new JSZip();
    zip.file(
      'problem.yaml',
      `name: ${yamlString(problem.title)}\nvalidation: default\n`,
    );
    zip.file(
      'domjudge-problem.ini',
      [
        `name = ${iniString(problem.title)}`,
        `timelimit = ${formatDomjudgeTimeLimit(problem.timeLimitMs)}`,
        `externalid = ${problemId}`,
        'allow_submit = 1',
        'allow_judge = 1',
        'points = 1',
        `short-name = ${iniString(String(problem.number))}`,
        '',
      ].join('\n'),
    );
    zip.file('problem.txt', buildDomjudgeProblemStatement(problem));

    for (const testcase of cases) {
      const caseName = String(testcase.index).padStart(3, '0');
      zip.file(`data/secret/${caseName}.in`, testcase.input);
      zip.file(`data/secret/${caseName}.ans`, testcase.output);
    }

    return {
      problemId,
      syncHash,
      zip: await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
      }),
    };
  }

  private resolveDomjudgeLanguageId(languageKey: string) {
    if (!isDomjudgeSupportedLanguageKey(languageKey)) {
      throw new InternalServerErrorException(
        `Unsupported DOMjudge language: ${languageKey}`,
      );
    }
    return DOMJUDGE_LANGUAGE_IDS[languageKey];
  }

  private buildDomjudgeFilename(languageKey: string) {
    if (!isDomjudgeSupportedLanguageKey(languageKey)) {
      throw new InternalServerErrorException(
        `Unsupported DOMjudge language: ${languageKey}`,
      );
    }
    return `Main.${DOMJUDGE_SOURCE_EXTENSIONS[languageKey]}`;
  }

  private resolveDomjudgeEntryPoint(languageKey: string) {
    return isDomjudgeSupportedLanguageKey(languageKey)
      ? DOMJUDGE_ENTRY_POINTS[languageKey]
      : undefined;
  }

  private resolveLanguageId(languageKey: string) {
    const value =
      orchestratorConfig.judge0.languageIds[
        languageKey as keyof typeof orchestratorConfig.judge0.languageIds
      ];
    if (!value) {
      throw new InternalServerErrorException(
        `Unsupported language: ${languageKey}`,
      );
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

    const sourceCode = await this.getSubmissionSource(
      submission.sourceStorageKey,
    );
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
        !isSubmissionSimilaritySuspicious(
          candidateProfile,
          currentProfile,
          match,
        )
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
    existingProfile: {
      detectorVersion: number;
      tokenCount: number;
      normalizedLength: number;
      normalizedHash: string;
      shingleHashes: string[];
    } | null;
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
    const profile = buildSubmissionSimilarityProfile(
      sourceCode,
      input.languageKey,
    );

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

  private async refreshSubmissionSimilarityBestEffort(submissionId: string) {
    try {
      await this.refreshSubmissionSimilarity(submissionId);
    } catch (error) {
      this.logger.warn(
        `Submission similarity refresh failed for ${submissionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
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

function mapDomjudgeVerdict(judgementType: string | null | undefined) {
  switch ((judgementType ?? '').toUpperCase()) {
    case 'AC':
    case 'CORRECT':
      return SubmissionVerdict.ACCEPTED;
    case 'WA':
    case 'NO':
    case 'NO-OUTPUT':
      return SubmissionVerdict.WRONG_ANSWER;
    case 'TLE':
      return SubmissionVerdict.TIME_LIMIT_EXCEEDED;
    case 'MLE':
      return SubmissionVerdict.MEMORY_LIMIT_EXCEEDED;
    case 'RTE':
      return SubmissionVerdict.RUNTIME_ERROR;
    case 'CE':
      return SubmissionVerdict.COMPILATION_ERROR;
    case 'OLE':
      return SubmissionVerdict.OUTPUT_LIMIT_EXCEEDED;
    case 'PE':
      return SubmissionVerdict.PRESENTATION_ERROR;
    default:
      return SubmissionVerdict.SYSTEM_ERROR;
  }
}

function mapDomjudgeStatusId(judgementType: string | null | undefined) {
  switch ((judgementType ?? '').toUpperCase()) {
    case 'AC':
    case 'CORRECT':
      return 3;
    case 'WA':
    case 'NO':
    case 'NO-OUTPUT':
    case 'PE':
      return 4;
    case 'TLE':
      return 5;
    case 'CE':
      return 6;
    case 'MLE':
      return 12;
    case 'RTE':
    case 'OLE':
      return 11;
    default:
      return null;
  }
}

function mapFastRunnerVerdict(verdict: string): SubmissionVerdict {
  switch (verdict) {
    case 'ACCEPTED':
      return SubmissionVerdict.ACCEPTED;
    case 'WRONG_ANSWER':
      return SubmissionVerdict.WRONG_ANSWER;
    case 'TIME_LIMIT_EXCEEDED':
      return SubmissionVerdict.TIME_LIMIT_EXCEEDED;
    case 'MEMORY_LIMIT_EXCEEDED':
      return SubmissionVerdict.MEMORY_LIMIT_EXCEEDED;
    case 'OUTPUT_LIMIT_EXCEEDED':
      return SubmissionVerdict.OUTPUT_LIMIT_EXCEEDED;
    case 'RUNTIME_ERROR':
      return SubmissionVerdict.RUNTIME_ERROR;
    case 'COMPILATION_ERROR':
      return SubmissionVerdict.COMPILATION_ERROR;
    case 'CHECKER_ERROR':
      return CHECKER_ERROR_VERDICT;
    default:
      return SubmissionVerdict.SYSTEM_ERROR;
  }
}

function mapFastRunnerStatusId(verdict: string): number {
  switch (verdict) {
    case 'ACCEPTED':
      return 3;
    case 'WRONG_ANSWER':
      return 4;
    case 'TIME_LIMIT_EXCEEDED':
      return 5;
    case 'COMPILATION_ERROR':
      return 6;
    case 'MEMORY_LIMIT_EXCEEDED':
      return 12;
    case 'CHECKER_ERROR':
      return 13;
    case 'RUNTIME_ERROR':
    case 'OUTPUT_LIMIT_EXCEEDED':
      return 11;
    default:
      return 13;
  }
}

function getFastRunnerCheckerEligibilityError(
  checker: ProblemManifestChecker | undefined,
) {
  if (isExecutableManifestChecker(checker)) {
    if (!checker.languageKey) {
      return 'Fast runner custom checker requires languageKey.';
    }
    if (!checker.artifactKey || !checker.artifactSha256) {
      return 'Fast runner custom checker requires prepared checker artifact metadata.';
    }
    if (!isFastRunnerSupportedLanguageKey(checker.languageKey)) {
      return `Fast runner does not support checker language ${checker.languageKey}.`;
    }
    return null;
  }
  if (!checker || checker.type === undefined || checker.type === 'default') {
    return null;
  }
  if (checker.type === 'numeric') {
    return null;
  }
  return 'Fast runner only supports default, numeric, and custom checkers.';
}

function toFastRunnerStrategy(
  strategy: ManifestStrategy,
): FastRunnerJobRequest['strategy'] {
  if (strategy === 'STANDARD' || strategy === 'SPECIAL') {
    return strategy;
  }
  throw new Error(`Fast runner does not support ${strategy} strategy.`);
}

function isExecutableManifestChecker(
  checker: ProblemManifestChecker | undefined,
): checker is ProblemManifestExecutableChecker {
  return !!checker && typeof checker === 'object' && 'languageKey' in checker;
}

function attachCheckerArtifact(
  manifest: ProblemManifest,
  checkerBuild:
    | {
        id: string;
        artifactKey: string | null;
        artifactSha256: string | null;
      }
    | null,
): ProblemManifest {
  if (!isExecutableManifestChecker(manifest.checker) || !checkerBuild) {
    return manifest;
  }
  if (!checkerBuild.artifactKey || !checkerBuild.artifactSha256) {
    throw new InternalServerErrorException(
      'Prepared checker build is missing artifact metadata.',
    );
  }

  return {
    ...manifest,
    checker: {
      ...manifest.checker,
      checkerBuildId: checkerBuild.id,
      artifactKey: checkerBuild.artifactKey,
      artifactSha256: checkerBuild.artifactSha256,
    },
  };
}

function describeFastRunnerPhase(
  phase: FastRunnerJobSnapshot['phase'],
  jobId: string,
) {
  switch (phase) {
    case 'COMPILING_SUBMISSION':
      return 'Compiling submission';
    case 'PREPARING_CHECKER':
      return 'Preparing checker';
    case 'RUNNING_CASES':
      return `Fast runner job ${jobId}`;
    case 'COMPLETED':
      return 'Completed';
    default:
      return 'Dispatching to fast runner';
  }
}

function normalizeFastRunnerEps(value: unknown) {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
    ? value
    : 1e-6;
}

function sortDomjudgeRuns(runs: DomjudgeRun[]) {
  return [...runs].sort(
    (left, right) =>
      domjudgeRunCaseIndex(left, 0) - domjudgeRunCaseIndex(right, 0),
  );
}

function domjudgeRunCaseIndex(run: DomjudgeRun, fallbackIndex: number) {
  return typeof run.ordinal === 'number' && Number.isFinite(run.ordinal)
    ? run.ordinal
    : fallbackIndex;
}

function numericDomjudgeField(
  value: DomjudgeProblem['probid'] | DomjudgeProblem['ordinal'],
) {
  if (value === null || value === undefined) {
    return null;
  }

  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function buildDomjudgeProblemId(problemNumber: number) {
  return `p${problemNumber}`;
}

function yamlString(value: string) {
  return JSON.stringify(value);
}

function iniString(value: string) {
  return JSON.stringify(value);
}

function formatDomjudgeTimeLimit(timeLimitMs: number) {
  const seconds = Math.max(timeLimitMs, 1) / 1000;
  return Number.isInteger(seconds)
    ? String(seconds)
    : seconds.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

function buildDomjudgeProblemStatement(problem: {
  title: string;
  statementMd: string;
  inputSpecMd: string;
  outputSpecMd: string;
  constraintMd: string | null;
  constraints: string[];
  examplesJson: Prisma.JsonValue | null;
  hintMd: string | null;
  source: string | null;
  timeLimitMs: number;
  memoryLimitKb: number;
  outputLimitKb: number;
}) {
  const examples = Array.isArray(problem.examplesJson)
    ? problem.examplesJson
    : [];
  const exampleText = examples
    .map((entry, index) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        return '';
      }
      const record = entry as Record<string, unknown>;
      return [
        `Example ${index + 1}`,
        '',
        'Input',
        '```',
        typeof record.input === 'string' ? record.input : '',
        '```',
        '',
        'Output',
        '```',
        typeof record.output === 'string' ? record.output : '',
        '```',
        typeof record.explanation === 'string' && record.explanation.trim()
          ? `\n${record.explanation}`
          : '',
      ].join('\n');
    })
    .filter(Boolean)
    .join('\n\n');

  return [
    problem.title,
    '='.repeat(Math.max(1, problem.title.length)),
    '',
    problem.statementMd,
    '',
    'Input',
    '-----',
    '',
    problem.inputSpecMd,
    '',
    'Output',
    '------',
    '',
    problem.outputSpecMd,
    '',
    problem.constraintMd
      ? ['Constraints', '-----------', '', problem.constraintMd].join('\n')
      : '',
    problem.constraints.length > 0
      ? [
          'Constraint List',
          '---------------',
          '',
          ...problem.constraints.map((item) => `- ${item}`),
        ].join('\n')
      : '',
    exampleText,
    problem.hintMd ? ['Hint', '----', '', problem.hintMd].join('\n') : '',
    problem.source ? `Source: ${problem.source}` : '',
    '',
    `Time limit: ${formatDomjudgeTimeLimit(problem.timeLimitMs)} seconds`,
    `Memory limit: ${Math.floor(problem.memoryLimitKb / 1024)} MB`,
    `Output limit: ${problem.outputLimitKb} KB`,
    '',
  ]
    .filter((section) => section !== '')
    .join('\n');
}

function domjudgeRunTimeSeconds(run: DomjudgeRun) {
  const value = run.run_time;
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function domjudgeRunRuntimeMs(run: DomjudgeRun) {
  const seconds = domjudgeRunTimeSeconds(run);
  return seconds === null ? null : Math.round(seconds * 1000);
}

function domjudgeRunMemoryKb(
  run: DomjudgeRun,
  runUsageById: Map<string, DomjudgeRunResourceUsage>,
) {
  return runUsageById.get(run.id)?.memoryKb ?? null;
}

function maxDomjudgeMemoryKb(
  runUsageById: Map<string, DomjudgeRunResourceUsage>,
) {
  const memoryValues = [...runUsageById.values()]
    .map((usage) => usage.memoryKb)
    .filter((memoryKb): memoryKb is number => memoryKb !== null);
  if (memoryValues.length === 0) {
    return null;
  }
  return Math.max(...memoryValues);
}

function domjudgeJudgementRuntimeMs(judgement: DomjudgeJudgement) {
  const value = judgement.max_run_time;
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 1000) : null;
}

function totalManifestScore(manifest: ProblemManifest) {
  return normalizeManifestSubtasks(manifest).reduce(
    (total, subtask) => total + subtask.score,
    0,
  );
}

function applyManifestScoringToCases(
  manifest: ProblemManifest,
  cases: FinalizedCase[],
): FinalizedCase[] {
  if (cases.length === 0) {
    return cases;
  }

  const subtasks = normalizeManifestSubtasks(manifest);
  if (subtasks.length === 0) {
    return cases.map((item) => ({ ...item, score: 0 }));
  }

  const caseByIndex = new Map(cases.map((item) => [item.caseIndex, item]));
  const awardedScoreByCaseIndex = new Map<number, number>();

  for (const subtask of subtasks) {
    const isAccepted = subtask.caseIndexes.every(
      (caseIndex) =>
        caseByIndex.get(caseIndex)?.verdict === SubmissionVerdict.ACCEPTED,
    );
    if (!isAccepted) {
      continue;
    }

    const representativeCaseIndex =
      [...subtask.caseIndexes]
        .filter((caseIndex) => caseByIndex.has(caseIndex))
        .sort((left, right) => left - right)
        .at(-1) ?? subtask.caseIndexes.at(-1);
    if (representativeCaseIndex === undefined) {
      continue;
    }

    awardedScoreByCaseIndex.set(
      representativeCaseIndex,
      (awardedScoreByCaseIndex.get(representativeCaseIndex) ?? 0) +
        subtask.score,
    );
  }

  return cases.map((item) => ({
    ...item,
    score: awardedScoreByCaseIndex.get(item.caseIndex) ?? 0,
  }));
}

function buildFinalizedSubtasks(
  manifest: ProblemManifest,
  cases: FinalizedCase[],
): FinalizedSubtask[] {
  const subtasks = normalizeManifestSubtasks(manifest);
  if (subtasks.length === 0) {
    return [];
  }

  const caseByIndex = new Map(cases.map((item) => [item.caseIndex, item]));
  const firstNonAccepted = cases.find(
    (item) => item.verdict !== SubmissionVerdict.ACCEPTED,
  );

  return subtasks.map((subtask) => {
    const subtaskCases = subtask.caseIndexes
      .map((caseIndex) => caseByIndex.get(caseIndex))
      .filter((item): item is FinalizedCase => item !== undefined);
    const firstFailedCase = subtaskCases.find(
      (item) => item.verdict !== SubmissionVerdict.ACCEPTED,
    );
    const accepted =
      subtask.caseIndexes.length > 0 &&
      subtask.caseIndexes.every(
        (caseIndex) =>
          caseByIndex.get(caseIndex)?.verdict === SubmissionVerdict.ACCEPTED,
      );
    const verdict = accepted
      ? SubmissionVerdict.ACCEPTED
      : (firstFailedCase?.verdict ??
        firstNonAccepted?.verdict ??
        SubmissionVerdict.SYSTEM_ERROR);

    return {
      subtaskIndex: subtask.index,
      title: subtask.title,
      verdict,
      score: accepted ? subtask.score : 0,
      maxScore: subtask.score,
      caseIndexes: [...subtask.caseIndexes],
    };
  });
}

function normalizeManifestSubtasks(manifest: ProblemManifest) {
  const validCaseIndexes = new Set(manifest.cases.map((testcase) => testcase.index));
  const subtasks: Array<{
    index: number;
    title?: string;
    score: number;
    caseIndexes: number[];
  }> = Array.isArray(manifest.subtasks)
    ? manifest.subtasks
        .map(
          (
            subtask,
            index,
          ): {
            index: number;
            title?: string;
            score: number;
            caseIndexes: number[];
          } | null => {
            const caseIndexes = Array.isArray(subtask.caseIndexes)
              ? subtask.caseIndexes.filter((caseIndex) =>
                  validCaseIndexes.has(caseIndex),
                )
              : [];
            if (
              !Number.isSafeInteger(subtask.score) ||
              subtask.score < 1 ||
              caseIndexes.length === 0
            ) {
              return null;
            }
            return {
              index: Number.isSafeInteger(subtask.index)
                ? subtask.index
                : index + 1,
              title:
                typeof subtask.title === 'string' && subtask.title.trim()
                  ? subtask.title.trim()
                  : undefined,
              score: subtask.score,
              caseIndexes,
            };
          },
        )
        .filter(
          (
            subtask,
          ): subtask is {
            index: number;
            title?: string;
            score: number;
            caseIndexes: number[];
          } => subtask !== null,
        )
    : [];

  if (subtasks.length > 0) {
    return subtasks;
  }

  return manifest.cases.length > 0
    ? [
        {
          index: 1,
          title: '전체',
          score: 100,
          caseIndexes: manifest.cases.map((testcase) => testcase.index),
        },
      ]
    : [];
}

function getCaseDisplayOffset(judgeBatch: JudgeProgressBatch) {
  const manifestCases = (
    judgeBatch?.manifestSnapshot as {
      cases?: Array<{ index?: unknown }>;
    } | null
  )?.cases;
  const manifestIndexes = Array.isArray(manifestCases)
    ? manifestCases
        .map((testcase) => testcase?.index)
        .filter((caseIndex): caseIndex is number => Number.isInteger(caseIndex))
    : [];

  if (manifestIndexes.length > 0) {
    return manifestIndexes.includes(0) ? 1 : 0;
  }

  const executionIndexes =
    judgeBatch?.executions
      .map((execution) => execution.caseIndex)
      .filter((caseIndex): caseIndex is number =>
        Number.isInteger(caseIndex),
      ) ?? [];
  return executionIndexes.includes(0) ? 1 : 0;
}

function aggregateVerdict(cases: FinalizedCase[], subtasks: FinalizedSubtask[] = []) {
  const firstNonAccepted = cases.find(
    (item) => item.verdict !== SubmissionVerdict.ACCEPTED,
  ) ?? subtasks.find((item) => item.verdict !== SubmissionVerdict.ACCEPTED);
  const score =
    subtasks.length > 0
      ? subtasks.reduce((total, item) => total + item.score, 0)
      : cases.reduce((total, item) => total + item.score, 0);
  const runtimeMs = maxNullable(cases.map((item) => item.runtimeMs));
  const memoryKb = maxNullable(cases.map((item) => item.memoryKb));
  const compilerOutput =
    cases.find((item) => item.compilerOutput)?.compilerOutput ??
    cases.find(
      (item) =>
        item.verdict === CHECKER_ERROR_VERDICT &&
        item.checkerMessage,
    )?.checkerMessage;

  let verdict: SubmissionVerdict = SubmissionVerdict.ACCEPTED;
  if (firstNonAccepted) {
    verdict =
      score > 0 && !isJudgeErrorVerdict(firstNonAccepted.verdict)
        ? SubmissionVerdict.PARTIAL
        : firstNonAccepted.verdict;
  }

  return {
    verdict,
    score,
    runtimeMs,
    memoryKb,
    compilerOutput,
    stdoutPreview: undefined,
    stderrPreview: undefined,
  };
}

function mapVisibleSubmissionAttemptStatus(
  status: SubmissionStatus,
  verdict: SubmissionVerdict,
) {
  if (
    status === SubmissionStatus.RUNNING ||
    status === SubmissionStatus.QUEUED
  ) {
    return JudgeAttemptStatus.RUNNING;
  }
  if (
    status === SubmissionStatus.FAILED ||
    isJudgeErrorVerdict(verdict)
  ) {
    return JudgeAttemptStatus.FAILED;
  }
  return JudgeAttemptStatus.COMPLETED;
}

function haveSameCaseVerdicts(
  officialCases: FinalizedCase[],
  shadowCases: FinalizedCase[],
) {
  if (officialCases.length !== shadowCases.length) {
    return false;
  }

  const shadowVerdictByCaseIndex = new Map(
    shadowCases.map((item) => [item.caseIndex, item.verdict]),
  );
  return officialCases.every(
    (item) => shadowVerdictByCaseIndex.get(item.caseIndex) === item.verdict,
  );
}

function maxNullable(values: Array<number | null | undefined>) {
  const numericValues = values.filter(
    (value): value is number => value !== null && value !== undefined,
  );
  return numericValues.length === 0 ? null : Math.max(...numericValues);
}

function isJudgeErrorVerdict(verdict: SubmissionVerdict) {
  return (
    verdict === SubmissionVerdict.SYSTEM_ERROR ||
    verdict === CHECKER_ERROR_VERDICT
  );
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
    problemStats,
  ] = await Promise.all([
    tx.submission.count({
      where: {
        userId,
        kind: SubmissionKind.NORMAL,
        verdict: {
          notIn: [
            SubmissionVerdict.SYSTEM_ERROR,
            CHECKER_ERROR_VERDICT,
          ],
        },
        problem: {
          deletedAt: null,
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
          deletedAt: null,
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
          deletedAt: null,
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
    countProblemAcceptanceStats(tx, problemId),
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
        submissionCount: problemStats.submissionCount,
        acceptedCount: problemStats.acceptedCount,
      },
    }),
  ]);
}

async function countProblemAcceptanceStats(
  tx: Prisma.TransactionClient,
  problemId: string,
) {
  const [stats] = await tx.$queryRaw<
    Array<{ submissionCount: number | bigint; acceptedCount: number | bigint }>
  >(Prisma.sql`
    WITH eligible AS (
      SELECT
        submissions."id",
        submissions."userId",
        submissions."verdict",
        ROW_NUMBER() OVER (
          PARTITION BY submissions."userId"
          ORDER BY submissions."submittedAt" ASC, submissions."id" ASC
        ) AS "submissionRank"
      FROM "Submission" submissions
      INNER JOIN "Problem" problems
        ON problems."id" = submissions."problemId"
      INNER JOIN "User" users
        ON users."id" = submissions."userId"
      WHERE submissions."problemId" = ${problemId}
        AND submissions."kind" = CAST(${SubmissionKind.NORMAL} AS "SubmissionKind")
        AND submissions."verdict" <> CAST(${SubmissionVerdict.SYSTEM_ERROR} AS "SubmissionVerdict")
        AND submissions."verdict" <> CAST(${CHECKER_ERROR_VERDICT} AS "SubmissionVerdict")
        AND submissions."userId" <> problems."createdById"
        AND users."role" = CAST(${UserRole.USER} AS "UserRole")
    ),
    ranked AS (
      SELECT
        eligible.*,
        MIN(
          CASE
            WHEN eligible."verdict" = CAST(${SubmissionVerdict.ACCEPTED} AS "SubmissionVerdict")
            THEN eligible."submissionRank"
            ELSE NULL
          END
        ) OVER (PARTITION BY eligible."userId") AS "firstAcceptedRank"
      FROM eligible
    )
    SELECT
      COUNT(*) FILTER (
        WHERE ranked."firstAcceptedRank" IS NULL
          OR ranked."submissionRank" <= ranked."firstAcceptedRank"
      )::int AS "submissionCount",
      COUNT(*) FILTER (
        WHERE ranked."verdict" = CAST(${SubmissionVerdict.ACCEPTED} AS "SubmissionVerdict")
          AND ranked."submissionRank" = ranked."firstAcceptedRank"
      )::int AS "acceptedCount"
    FROM ranked
  `);

  return {
    submissionCount: Number(stats?.submissionCount ?? 0),
    acceptedCount: Number(stats?.acceptedCount ?? 0),
  };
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
          notIn: [
            SubmissionVerdict.SYSTEM_ERROR,
            CHECKER_ERROR_VERDICT,
          ],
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

function sha256Hex(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function isPendingStatus(
  statusId: number | undefined,
  nestedStatusId: number | undefined,
) {
  return [statusId, nestedStatusId].some((value) => value === 1 || value === 2);
}

function isExecutionTerminal(state: JudgeExecutionState) {
  return (
    state === JudgeExecutionState.COMPLETED ||
    state === JudgeExecutionState.FAILED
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

async function delayJobRetry(
  job: Job<SubmissionJobData>,
  delayMs: number,
): Promise<never> {
  await job.moveToDelayed(Date.now() + delayMs, job.token);
  throw new DelayedError();
}

function buildSubmissionQueueJobId(
  submissionId: string,
  rejudgeTaskId?: string,
) {
  if (rejudgeTaskId) {
    return `rejudge-${rejudgeTaskId}-${submissionId}`;
  }
  return `submission-${submissionId}`;
}

function buildSubmissionProcessingLockKey(submissionId: string) {
  return `oj:judge:submission-lock:${submissionId}`;
}

function buildJudgeFailureMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Unknown judge failure';
}

function isFastRunnerTransientError(error: unknown) {
  if (error instanceof FastRunnerTransientJudgeError) {
    return true;
  }
  if (error instanceof FastRunnerHttpError && error.status === 404) {
    return true;
  }
  if (isRetryableRunnerRequestError(error)) {
    return true;
  }
  if (!(error instanceof Error)) {
    return false;
  }

  return (
    error.message.includes('Fast runner job') ||
    error.message.includes('Fast runner polling timed out') ||
    error.message.includes('completed without response')
  );
}

function isFastRunnerSystemErrorResponse(response: FastRunnerJobResponse) {
  return (
    response.verdict === SubmissionVerdict.SYSTEM_ERROR ||
    response.cases?.some(
      (caseResult) => caseResult.verdict === SubmissionVerdict.SYSTEM_ERROR,
    ) === true
  );
}

function summarizeFastRunnerSystemError(
  jobId: string,
  response: FastRunnerJobResponse,
) {
  const caseMessage = response.cases?.find(
    (caseResult) => caseResult.verdict === SubmissionVerdict.SYSTEM_ERROR,
  )?.checkerMessage;
  const message =
    response.message ?? caseMessage ?? response.compileOutput ?? 'no message';
  return `Fast runner job ${jobId} returned SYSTEM_ERROR: ${message}`;
}

function hasRemainingAttempts(job: Job<SubmissionJobData>) {
  const attempts =
    typeof job.opts.attempts === 'number' && job.opts.attempts > 0
      ? job.opts.attempts
      : 1;
  return job.attemptsMade + 1 < attempts;
}

function buildRejudgeSubmissionWhere(task: {
  submissionId: string | null;
  problemId: string | null;
  createdAt: Date;
}): Prisma.SubmissionWhereInput {
  const terminalStatusFilter = {
    status: {
      in: [SubmissionStatus.COMPLETED, SubmissionStatus.FAILED],
    },
  };

  if (task.submissionId) {
    return {
      id: task.submissionId,
      ...terminalStatusFilter,
    };
  }

  return {
    ...terminalStatusFilter,
    kind: SubmissionKind.NORMAL,
    problem: {
      deletedAt: null,
    },
    ...(task.problemId ? { problemId: task.problemId } : {}),
    submittedAt: {
      lte: task.createdAt,
    },
  };
}
