import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import type { Request, Response } from 'express';
import { StorageService } from '../common/storage.service';
import {
  ProblemJudgeDataStatus,
  ProblemJudgeType,
  ProblemTrack,
  GroupMemberStatus,
  SubmissionKind,
  SubmissionAutomationReviewStatus,
  ProblemVisibility,
  Prisma,
  RejudgeTaskStatus,
  SubmissionAutomationRiskLevel,
  SubmissionStatus,
  SubmissionVerdict,
  UserRole,
} from '@prisma/client';
import {
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  CurrentUser,
  Public,
  Roles,
  type AuthenticatedUser,
} from '../common/auth';
import { apiConfig } from '../common/config';
import { SUPPORTED_LANGUAGES } from '../common/languages';
import { MainPrismaService } from '../common/prisma.service';
import { AppRedisService } from '../common/redis.service';
import { RealtimeEventsService } from '../common/realtime-events.service';
import {
  getRestrictionErrorMessage,
  getRestrictionSnapshot,
} from '../common/restrictions';
import {
  serializeSubmissionMemoryKb,
  serializeSubmissionRuntimeMs,
} from './submission-metrics';

const CHECKER_ERROR_VERDICT = 'CHECKER_ERROR' as SubmissionVerdict;

class CreateSubmissionDto {
  @IsInt()
  @Min(1)
  problemNumber!: number;

  @IsOptional()
  @IsString()
  contestSlug?: string;

  @IsString()
  @MinLength(1)
  sourceCode!: string;

  @IsString()
  @MaxLength(32)
  languageKey!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  captchaToken?: string;
}

type SubmissionAutomationRiskAssessment = {
  suspicious: boolean;
  reviewNeeded: boolean;
  riskLevel: SubmissionAutomationRiskLevel;
  suspicionScore: number;
  captchaRequired: boolean;
  factors: string[];
  signals: {
    shortBurstCount: number;
    mediumBurstCount: number;
    uniqueProblemCount: number;
    uniqueLanguageCount: number;
    recentSubmissionCount: number;
    sourceLength: number;
  };
};

type SubmissionJudgingProgress = {
  state: SubmissionStatus;
  batchState: string | null;
  percent: number;
  totalCases: number;
  completedCases: number;
  processingCases?: number;
  currentCase: number | null;
  currentStatusDescription: string | null;
  pollAttempts: number;
  queueDepth: number | null;
  estimatedWaitMs: number | null;
};

type PublicSubmissionJudgingProgress = Omit<
  SubmissionJudgingProgress,
  'currentStatusDescription'
>;

type JudgeAttemptDebugRecord = Prisma.JudgeAttemptGetPayload<{
  include: {
    cases: true;
    subtasks: true;
    triggeredBy: {
      select: {
        id: true;
        handle: true;
        displayName: true;
        role: true;
      };
    };
    rejudgeTask: {
      select: {
        id: true;
        status: true;
        reason: true;
        createdAt: true;
        startedAt: true;
        finishedAt: true;
      };
    };
  };
}>;

const ADMIN_RECENT_VERDICT_FILTERS = new Set<SubmissionVerdict>([
  SubmissionVerdict.ACCEPTED,
  SubmissionVerdict.WRONG_ANSWER,
  SubmissionVerdict.PARTIAL,
  SubmissionVerdict.TIME_LIMIT_EXCEEDED,
  SubmissionVerdict.MEMORY_LIMIT_EXCEEDED,
  SubmissionVerdict.RUNTIME_ERROR,
  SubmissionVerdict.COMPILATION_ERROR,
  SubmissionVerdict.OUTPUT_LIMIT_EXCEEDED,
  SubmissionVerdict.PRESENTATION_ERROR,
  CHECKER_ERROR_VERDICT,
  SubmissionVerdict.SYSTEM_ERROR,
]);

@Injectable()
export class SubmissionsService {
  private readonly logger = new Logger(SubmissionsService.name);

  constructor(
    private readonly prisma: MainPrismaService,
    private readonly storage: StorageService,
    private readonly redis: AppRedisService,
  ) {}

  async create(
    user: AuthenticatedUser | undefined,
    dto: CreateSubmissionDto,
    requestMeta?: { ip?: string | null },
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    await this.assertCanSubmit(user.sub);

    const language = SUPPORTED_LANGUAGES.find(
      (item) => item.key === dto.languageKey,
    );
    if (!language) {
      throw new BadRequestException('Unsupported language.');
    }

    const problem = await this.prisma.problem.findFirst({
      where: { number: dto.problemNumber, deletedAt: null },
      select: {
        id: true,
        number: true,
        title: true,
        createdById: true,
        judgeDataStatus: true,
        judgeType: true,
        visibility: true,
        judgeStrategy: true,
        difficulty: true,
        timeLimitMs: true,
        memoryLimitKb: true,
        outputLimitKb: true,
        submissionCooldownSec: true,
        bundleManifestKey: true,
        verificationRequiredAt: true,
        groupProblemAccessGrants: {
          where: {
            revokedAt: null,
            group: {
              members: {
                some: {
                  userId: user.sub,
                  status: GroupMemberStatus.ACTIVE,
                },
              },
            },
          },
          select: { id: true },
          take: 1,
        },
      },
    });
    if (!problem) {
      throw new NotFoundException('Problem does not exist.');
    }

    if (problem.judgeDataStatus !== ProblemJudgeDataStatus.READY) {
      throw new BadRequestException('Problem is not ready for judging.');
    }

    const canSubmitViaGroup = problem.groupProblemAccessGrants.length > 0;

    if (
      problem.visibility !== ProblemVisibility.PUBLIC &&
      problem.createdById !== user.sub &&
      user.role !== UserRole.ADMIN &&
      user.role !== UserRole.MODERATOR &&
      !canSubmitViaGroup
    ) {
      throw new NotFoundException('Problem does not exist.');
    }

    if (
      problem.visibility === ProblemVisibility.PUBLIC &&
      problem.createdById === user.sub
    ) {
      throw new ForbiddenException(
        'You cannot submit to your own published problem.',
      );
    }

    const contest = dto.contestSlug
      ? await this.prisma.contest.findUnique({
          where: { slug: dto.contestSlug },
        })
      : null;
    if (dto.contestSlug && !contest) {
      throw new NotFoundException('Contest does not exist.');
    }

    const sourceHash = hashSubmissionSource(dto.sourceCode);
    const sourceLength = getSubmissionSourceLength(dto.sourceCode);
    const judgeFingerprint = buildJudgeFingerprint(problem);
    const submissionKind =
      problem.visibility === ProblemVisibility.PUBLIC || canSubmitViaGroup
        ? SubmissionKind.NORMAL
        : SubmissionKind.VERIFICATION;
    const submissionId = randomUUID();
    const sourceStorageKey = buildSubmissionSourceKey(submissionId);
    const cooldownWindowMs = Math.max(0, problem.submissionCooldownSec) * 1000;
    const submissionLockKey = buildSubmissionCreateLockKey(user.sub);
    const submissionLockToken = randomUUID();

    await this.acquireSubmissionCreateLock(
      submissionLockKey,
      submissionLockToken,
    );

    try {
      if (cooldownWindowMs > 0 && user.role !== UserRole.ADMIN) {
        const recentSubmission = await this.prisma.submission.findFirst({
          where: {
            userId: user.sub,
            problemId: problem.id,
          },
          select: {
            submittedAt: true,
          },
          orderBy: {
            submittedAt: 'desc',
          },
        });

        if (recentSubmission) {
          const availableAt =
            recentSubmission.submittedAt.getTime() + cooldownWindowMs;
          const remainingMs = availableAt - Date.now();

          if (remainingMs > 0) {
            const remainingSeconds = Math.ceil(remainingMs / 1000);
            throw new HttpException(
              `You can submit this problem again in ${remainingSeconds} second${remainingSeconds === 1 ? '' : 's'}.`,
              HttpStatus.TOO_MANY_REQUESTS,
            );
          }
        }
      }

      const automationRisk = isStaffUser(user)
        ? createEmptySubmissionAutomationRisk(sourceLength)
        : await this.assessSubmissionAutomationRisk(
            user.sub,
            {
              difficulty: problem.difficulty,
            },
            sourceLength,
          );

      await this.ensureCaptchaIfNeeded(
        user,
        dto,
        problem,
        automationRisk,
        requestMeta?.ip ?? null,
      );

      const inFlightDuplicate = await this.prisma.submission.findFirst({
        where: {
          userId: user.sub,
          problemId: problem.id,
          languageKey: dto.languageKey,
          sourceHash,
          judgeFingerprint,
          status: {
            in: [SubmissionStatus.QUEUED, SubmissionStatus.RUNNING],
          },
        },
        include: {
          problem: {
            select: {
              number: true,
              track: true,
              trackNumber: true,
              visibility: true,
              title: true,
              deletedAt: true,
            },
          },
          user: {
            select: {
              handle: true,
              displayName: true,
              excludeFromSubmissionStatus: true,
            },
          },
        },
        orderBy: {
          submittedAt: 'desc',
        },
      });

      if (inFlightDuplicate) {
        const serialized = serializeSubmission(
          inFlightDuplicate,
          dto.sourceCode,
          user,
        );
        return {
          submission: attachQueuedProgress(serialized),
          deduplicated: true,
        };
      }

      try {
        await this.storage.putSubmissionText(sourceStorageKey, dto.sourceCode);
      } catch {
        throw new BadGatewayException('Failed to store submission source.');
      }

      let submission;
      try {
        submission = await this.prisma.$transaction(async (tx) => {
          const created = await tx.submission.create({
            data: {
              id: submissionId,
              userId: user.sub,
              problemId: problem.id,
              problemNumberSnapshot: problem.number,
              problemTitleSnapshot: problem.title,
              contestId: contest?.id,
              sourceStorageKey,
              sourceHash,
              judgeFingerprint,
              sourceLength,
              languageKey: dto.languageKey,
              kind: submissionKind,
              status: SubmissionStatus.QUEUED,
              verdict: SubmissionVerdict.PENDING,
            },
            include: {
              problem: {
                select: {
                  number: true,
                  track: true,
                  trackNumber: true,
                  visibility: true,
                  title: true,
                  deletedAt: true,
                },
              },
              user: {
                select: {
                  handle: true,
                  displayName: true,
                },
              },
            },
          });

          if (automationRisk.reviewNeeded) {
            await tx.submissionAutomationReview.create({
              data: {
                submissionId,
                userId: user.sub,
                problemId: problem.id,
                languageKey: dto.languageKey,
                status: SubmissionAutomationReviewStatus.PENDING,
                riskLevel: automationRisk.riskLevel,
                suspicionScore: automationRisk.suspicionScore,
                triggeredByCaptcha: automationRisk.captchaRequired,
                sourceLength,
                riskFactorsJson: {
                  factors: automationRisk.factors,
                  signals: automationRisk.signals,
                },
              },
            });
          }

          await tx.user.update({
            where: { id: user.sub },
            data: {
              lastActiveAt: new Date(),
            },
          });

          return created;
        });
      } catch (error) {
        await this.storage.deleteSubmissionObject(sourceStorageKey);
        throw error;
      }

      await this.dispatchToOrchestrator(submission.id);

      const serialized = serializeSubmission(submission, dto.sourceCode, user);
      return {
        submission: attachQueuedProgress(serialized),
      };
    } finally {
      await this.redis.releaseLock(submissionLockKey, submissionLockToken);
    }
  }

  async list(
    query: Record<string, string | undefined>,
    currentUser?: AuthenticatedUser,
  ) {
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize ?? '20')));
    const onlyMine = query.mine === 'true' || query.mine === '1';
    const publicOnly = query.publicOnly === 'true' || query.publicOnly === '1';

    if (onlyMine && !currentUser) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const problemNumber = parseOptionalProblemNumber(query.problemNumber);
    const search = query.search?.trim();
    const andFilters: Prisma.SubmissionWhereInput[] = [];

    const visibilityFilter = buildSubmissionVisibilityWhere(
      publicOnly ? undefined : currentUser,
    );
    if (visibilityFilter) {
      andFilters.push(visibilityFilter);
    }

    andFilters.push({
      verdict: {
        not: SubmissionVerdict.SYSTEM_ERROR,
      },
    });

    if (search) {
      andFilters.push({
        OR: [
          {
            problem: {
              title: {
                contains: search,
                mode: 'insensitive',
              },
            },
          },
          {
            user: {
              handle: {
                contains: search,
                mode: 'insensitive',
              },
            },
          },
          {
            user: {
              displayName: {
                contains: search,
                mode: 'insensitive',
              },
            },
          },
        ],
      });
    }

    const problemFilter = buildSubmissionProblemListWhere(
      problemNumber,
      publicOnly ? undefined : currentUser,
    );
    if (problemFilter) {
      andFilters.push(problemFilter);
    }

    const where: Prisma.SubmissionWhereInput = {
      kind: SubmissionKind.NORMAL,
      languageKey: query.languageKey,
      verdict: query.verdict as SubmissionVerdict | undefined,
      user: query.handle ? { handle: query.handle } : undefined,
      userId: onlyMine ? currentUser?.sub : undefined,
      AND: andFilters.length ? andFilters : undefined,
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.submission.findMany({
        where,
        include: {
          problem: {
            select: {
              number: true,
              track: true,
              trackNumber: true,
              visibility: true,
              title: true,
              deletedAt: true,
            },
          },
          user: {
            select: {
              handle: true,
              displayName: true,
              excludeFromSubmissionStatus: true,
            },
          },
        },
        orderBy: { submittedAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.submission.count({ where }),
    ]);

    return {
      items: items.map((item) => serializeSubmission(item, undefined, currentUser)),
      pagination: {
        page,
        pageSize,
        total,
      },
    };
  }

  async detail(id: string, currentUser?: AuthenticatedUser) {
    const submission = await this.prisma.submission.findUnique({
      where: { id },
      include: {
        problem: {
          select: {
            number: true,
            track: true,
            trackNumber: true,
            visibility: true,
            title: true,
            createdById: true,
            deletedAt: true,
          },
        },
        user: {
          select: {
            id: true,
            handle: true,
            displayName: true,
            excludeFromSubmissionStatus: true,
          },
        },
        testcaseResults: {
          orderBy: { caseIndex: 'asc' },
        },
        subtaskResults: {
          orderBy: { subtaskIndex: 'asc' },
        },
      },
    });

    if (!submission) {
      throw new NotFoundException('Submission does not exist.');
    }

    if (!canViewSubmission(submission, currentUser)) {
      throw new NotFoundException('Submission does not exist.');
    }

    const canViewSource =
      !!currentUser &&
      (currentUser.sub === submission.userId ||
        currentUser.role === UserRole.ADMIN ||
        currentUser.role === UserRole.MODERATOR);

    const sourceCode = canViewSource
      ? await this.getSubmissionSource(submission.sourceStorageKey)
      : undefined;

    const serialized = serializeSubmission(submission, sourceCode, currentUser);
    const judgingProgress = await this.fetchJudgingProgress(
      submission.id,
      submission.status,
    );

    return {
      submission: judgingProgress
        ? {
            ...serialized,
            judgingProgress: toPublicJudgingProgress(judgingProgress),
          }
        : serialized,
    };
  }

  async listAdminJudgingOverview(query: Record<string, string | undefined>) {
    const recentPage = Math.max(1, Number(query.recentPage ?? '1'));
    const recentPageSize = Math.min(
      50,
      Math.max(1, Number(query.recentPageSize ?? '20')),
    );
    const recentKind = parseAdminRecentKindFilter(query.recentKind);
    const recentVerdict = parseAdminRecentVerdictFilter(query.recentVerdict);

    const activeWhere: Prisma.SubmissionWhereInput = {
      status: {
        in: [SubmissionStatus.QUEUED, SubmissionStatus.RUNNING],
      },
    };

    const recentWhere: Prisma.SubmissionWhereInput = {
      status: {
        in: [SubmissionStatus.COMPLETED, SubmissionStatus.FAILED],
      },
      kind: recentKind,
      verdict: recentVerdict,
    };

    const [
      activeItems,
      recentItems,
      queuedCount,
      runningCount,
      verificationQueuedCount,
      verificationRunningCount,
      recentTotal,
    ] = await this.prisma.$transaction([
      this.prisma.submission.findMany({
        where: activeWhere,
        include: {
          problem: {
            select: {
              number: true,
              track: true,
              trackNumber: true,
              visibility: true,
              title: true,
              deletedAt: true,
            },
          },
          user: {
            select: {
              handle: true,
              displayName: true,
              role: true,
            },
          },
        },
        orderBy: [{ status: 'asc' }, { submittedAt: 'asc' }],
        take: 100,
      }),
      this.prisma.submission.findMany({
        where: recentWhere,
        include: {
          problem: {
            select: {
              number: true,
              track: true,
              trackNumber: true,
              visibility: true,
              title: true,
              deletedAt: true,
            },
          },
          user: {
            select: {
              handle: true,
              displayName: true,
              role: true,
            },
          },
        },
        orderBy: [{ finishedAt: 'desc' }, { submittedAt: 'desc' }],
        skip: (recentPage - 1) * recentPageSize,
        take: recentPageSize,
      }),
      this.prisma.submission.count({
        where: {
          status: SubmissionStatus.QUEUED,
        },
      }),
      this.prisma.submission.count({
        where: {
          status: SubmissionStatus.RUNNING,
        },
      }),
      this.prisma.submission.count({
        where: {
          status: SubmissionStatus.QUEUED,
          kind: SubmissionKind.VERIFICATION,
        },
      }),
      this.prisma.submission.count({
        where: {
          status: SubmissionStatus.RUNNING,
          kind: SubmissionKind.VERIFICATION,
        },
      }),
      this.prisma.submission.count({
        where: recentWhere,
      }),
    ]);

    const progressBySubmissionId = await this.fetchJudgingProgressMany(
      activeItems.map((item) => ({
        id: item.id,
        status: item.status,
      })),
    );

    const activeItemsWithProgress = activeItems.map((item) => ({
      ...serializeAdminJudgingSubmission(item),
      judgingProgress: progressBySubmissionId.get(item.id) ?? null,
    }));

    activeItemsWithProgress.sort((a, b) => {
      const aPriority = a.status === SubmissionStatus.RUNNING ? 0 : 1;
      const bPriority = b.status === SubmissionStatus.RUNNING ? 0 : 1;
      if (aPriority !== bPriority) {
        return aPriority - bPriority;
      }

      return (
        new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime()
      );
    });

    const counts = {
      active: activeItems.length,
      queued: queuedCount,
      running: runningCount,
      verificationQueued: verificationQueuedCount,
      verificationRunning: verificationRunningCount,
    };

    return {
      activeItems: activeItemsWithProgress,
      recentItems: recentItems.map((item) =>
        serializeAdminJudgingSubmission(item),
      ),
      counts,
      recentPagination: {
        page: recentPage,
        pageSize: recentPageSize,
        total: recentTotal,
      },
      recentFilters: {
        kind: recentKind ?? 'ALL',
        verdict: recentVerdict ?? 'ALL',
      },
    };
  }

  async rejudge(id: string, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const submission = await this.prisma.submission.findUnique({
      where: { id },
      select: { id: true, problemId: true, status: true },
    });
    if (!submission) {
      throw new NotFoundException('Submission does not exist.');
    }
    if (
      submission.status !== SubmissionStatus.COMPLETED &&
      submission.status !== SubmissionStatus.FAILED
    ) {
      throw new BadRequestException(
        'Only completed or failed submissions can be rejudged.',
      );
    }

    const task = await this.prisma.rejudgeTask.create({
      data: {
        createdById: actor.sub,
        submissionId: submission.id,
        reason: 'Manual rejudge requested by admin.',
      },
    });

    let dispatch: unknown = null;
    try {
      const response = await fetch(
        `${stripTrailingSlash(apiConfig.urls.orchestrator)}/internal/rejudge/${task.id}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-internal-token': apiConfig.internalServiceToken,
          },
        },
      );

      if (!response.ok) {
        await this.prisma.rejudgeTask.update({
          where: { id: task.id },
          data: { status: RejudgeTaskStatus.FAILED, finishedAt: new Date() },
        });
        throw new BadGatewayException('Failed to dispatch rejudge task.');
      }
      dispatch = await response.json().catch(() => null);
    } catch (error) {
      if (error instanceof BadGatewayException) {
        throw error;
      }
      await this.prisma.rejudgeTask.update({
        where: { id: task.id },
        data: { status: RejudgeTaskStatus.FAILED, finishedAt: new Date() },
      });
      throw new BadGatewayException('Failed to dispatch rejudge task.');
    }

    const updatedTask = await this.prisma.rejudgeTask.findUnique({
      where: { id: task.id },
    });
    return { task: updatedTask ?? task, dispatch };
  }

  async rejudgeAll(actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }
    if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MODERATOR) {
      throw new ForbiddenException(
        'Admin or moderator permission is required.',
      );
    }

    const task = await this.prisma.rejudgeTask.create({
      data: {
        createdById: actor.sub,
        reason: 'Manual full rejudge requested by admin.',
      },
    });

    let dispatch: unknown = null;
    try {
      const response = await fetch(
        `${stripTrailingSlash(apiConfig.urls.orchestrator)}/internal/rejudge/${task.id}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-internal-token': apiConfig.internalServiceToken,
          },
        },
      );

      if (!response.ok) {
        await this.prisma.rejudgeTask.update({
          where: { id: task.id },
          data: { status: RejudgeTaskStatus.FAILED, finishedAt: new Date() },
        });
        throw new BadGatewayException('Failed to dispatch rejudge task.');
      }
      dispatch = await response.json().catch(() => null);
    } catch (error) {
      if (error instanceof BadGatewayException) {
        throw error;
      }
      await this.prisma.rejudgeTask.update({
        where: { id: task.id },
        data: { status: RejudgeTaskStatus.FAILED, finishedAt: new Date() },
      });
      throw new BadGatewayException('Failed to dispatch rejudge task.');
    }

    const updatedTask = await this.prisma.rejudgeTask.findUnique({
      where: { id: task.id },
    });
    return { task: updatedTask ?? task, dispatch };
  }

  async listJudgeAttempts(id: string, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }
    if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MODERATOR) {
      throw new ForbiddenException(
        'Admin or moderator permission is required.',
      );
    }

    const submission = await this.prisma.submission.findUnique({
      where: { id },
      select: {
        id: true,
        currentJudgeAttemptId: true,
      },
    });
    if (!submission) {
      throw new NotFoundException('Submission does not exist.');
    }

    const attempts = await this.prisma.judgeAttempt.findMany({
      where: { submissionId: id },
      include: {
        cases: {
          orderBy: { caseIndex: 'asc' },
        },
        subtasks: {
          orderBy: { subtaskIndex: 'asc' },
        },
        triggeredBy: {
          select: {
            id: true,
            handle: true,
            displayName: true,
            role: true,
          },
        },
        rejudgeTask: {
          select: {
            id: true,
            status: true,
            reason: true,
            createdAt: true,
            startedAt: true,
            finishedAt: true,
          },
        },
      },
      orderBy: { attemptNumber: 'desc' },
    });

    return {
      submissionId: submission.id,
      currentJudgeAttemptId: submission.currentJudgeAttemptId,
      items: attempts.map((attempt) =>
        serializeJudgeAttempt(
          attempt,
          attempt.id === submission.currentJudgeAttemptId,
        ),
      ),
    };
  }

  private async ensureCaptchaIfNeeded(
    user: AuthenticatedUser,
    dto: CreateSubmissionDto,
    problem: {
      id: string;
      number: number;
      title: string;
    },
    automationRisk: SubmissionAutomationRiskAssessment,
    ipAddress: string | null,
  ) {
    if (
      !apiConfig.turnstile.enabled ||
      user.role === UserRole.ADMIN ||
      user.role === UserRole.MODERATOR
    ) {
      return;
    }

    if (!automationRisk.suspicious) {
      return;
    }

    const passKey = buildSubmissionCaptchaPassKey(user.sub);
    const existingPass = await this.redis.get(passKey);
    if (existingPass) {
      return;
    }

    if (!dto.captchaToken?.trim()) {
      throw new HttpException(
        {
          code: 'captcha_required',
          message: 'Additional verification is required before submitting.',
          captchaRequired: true,
          captchaProvider: 'cloudflare-turnstile',
          captchaSiteKey: apiConfig.turnstile.siteKey,
        },
        HttpStatus.FORBIDDEN,
      );
    }

    const verified = await this.verifyTurnstileToken(
      dto.captchaToken.trim(),
      ipAddress,
    );

    if (!verified) {
      throw new HttpException(
        {
          code: 'captcha_invalid',
          message: 'Verification failed. Please try again.',
          captchaRequired: true,
          captchaProvider: 'cloudflare-turnstile',
          captchaSiteKey: apiConfig.turnstile.siteKey,
        },
        HttpStatus.FORBIDDEN,
      );
    }

    await this.redis.setWithTtl(
      passKey,
      JSON.stringify({
        verifiedAt: new Date().toISOString(),
        problemNumber: problem.number,
      }),
      apiConfig.turnstile.passTtlSeconds,
    );
  }

  private async assessSubmissionAutomationRisk(
    userId: string,
    problem: {
      difficulty: number | null;
    },
    sourceLength: number,
  ): Promise<SubmissionAutomationRiskAssessment> {
    const now = Date.now();
    const shortWindowStart = new Date(now - 60 * 1000);
    const mediumWindowStart = new Date(now - 10 * 60 * 1000);
    const spreadWindowStart = new Date(now - 5 * 60 * 1000);

    const [shortBurstCount, mediumBurstCount, spread] = await Promise.all([
      this.prisma.submission.count({
        where: {
          userId,
          submittedAt: {
            gte: shortWindowStart,
          },
        },
      }),
      this.prisma.submission.count({
        where: {
          userId,
          submittedAt: {
            gte: mediumWindowStart,
          },
        },
      }),
      this.prisma.submission.findMany({
        where: {
          userId,
          submittedAt: {
            gte: spreadWindowStart,
          },
        },
        select: {
          problemId: true,
          languageKey: true,
        },
      }),
    ]);

    const uniqueProblemCount = new Set(spread.map((item) => item.problemId))
      .size;
    const uniqueLanguageCount = new Set(spread.map((item) => item.languageKey))
      .size;
    const factors: string[] = [];
    let suspicionScore = 0;

    if (shortBurstCount >= 4) {
      suspicionScore += 24;
      factors.push('rapid_submission_burst');
    }

    if (mediumBurstCount >= 12) {
      suspicionScore += 16;
      factors.push('elevated_submission_volume');
    }

    if (uniqueProblemCount >= 5) {
      suspicionScore += 18;
      factors.push('wide_problem_spread');
    }

    if (
      uniqueProblemCount >= 3 &&
      uniqueLanguageCount >= 3 &&
      spread.length >= 6
    ) {
      suspicionScore += 14;
      factors.push('multi_language_problem_spread');
    }

    if (shortBurstCount >= 6 && mediumBurstCount >= 10) {
      suspicionScore += 12;
      factors.push('sustained_submission_burst');
    }

    if (spread.length >= 8 && uniqueProblemCount >= 4) {
      suspicionScore += 10;
      factors.push('high_recent_submission_volume');
    }

    if (sourceLength >= 600 && shortBurstCount >= 4) {
      suspicionScore += 8;
      factors.push('large_source_under_burst');
    }

    if ((problem.difficulty ?? -1) >= 10 && suspicionScore >= 45) {
      suspicionScore += 8;
      factors.push('high_difficulty_target');
    }

    const riskLevel =
      suspicionScore >= 70
        ? SubmissionAutomationRiskLevel.HIGH
        : suspicionScore >= 45
          ? SubmissionAutomationRiskLevel.MEDIUM
          : SubmissionAutomationRiskLevel.LOW;
    const suspicious = suspicionScore >= 45;
    const reviewNeeded =
      suspicionScore >= 75 ||
      ((problem.difficulty ?? -1) >= 10 && suspicionScore >= 60);

    return {
      suspicious,
      reviewNeeded,
      riskLevel,
      suspicionScore,
      captchaRequired:
        suspicious &&
        apiConfig.turnstile.enabled &&
        !!apiConfig.turnstile.siteKey &&
        !!apiConfig.turnstile.secretKey,
      factors,
      signals: {
        shortBurstCount,
        mediumBurstCount,
        uniqueProblemCount,
        uniqueLanguageCount,
        recentSubmissionCount: spread.length,
        sourceLength,
      },
    };
  }

  private async verifyTurnstileToken(
    token: string,
    ipAddress: string | null,
  ): Promise<boolean> {
    const body = new URLSearchParams({
      secret: apiConfig.turnstile.secretKey ?? '',
      response: token,
    });

    if (ipAddress) {
      body.set('remoteip', ipAddress);
    }

    try {
      const response = await fetch(
        'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body,
        },
      );

      if (!response.ok) {
        return false;
      }

      const data = (await response.json()) as {
        success?: boolean;
      };

      return data.success === true;
    } catch {
      return false;
    }
  }

  private async dispatchToOrchestrator(submissionId: string): Promise<void> {
    const dispatchUrl = `${stripTrailingSlash(apiConfig.urls.orchestrator)}/internal/submissions/${submissionId}/dispatch`;
    const markDispatchFailure = async (message: string) => {
      await this.prisma.submission.update({
        where: { id: submissionId },
        data: {
          status: SubmissionStatus.FAILED,
          verdict: SubmissionVerdict.SYSTEM_ERROR,
          compilerOutput: message,
          finishedAt: new Date(),
        },
      });
    };

    try {
      const response = await fetch(dispatchUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-token': apiConfig.internalServiceToken,
        },
      });

      if (!response.ok) {
        const responseBody = await response.text();
        this.logger.error(
          `Orchestrator dispatch failed with ${response.status} for submission ${submissionId}. url=${dispatchUrl} body=${truncateForLog(responseBody)}`,
        );
        await markDispatchFailure(
          'Orchestrator dispatch failed before execution.',
        );
        throw new BadGatewayException('Failed to dispatch submission.');
      }
    } catch (error) {
      if (error instanceof BadGatewayException) {
        throw error;
      }

      this.logger.error(
        `Orchestrator dispatch request threw for submission ${submissionId}. url=${dispatchUrl} error=${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      await markDispatchFailure(
        'Orchestrator dispatch failed before execution.',
      );
      throw new BadGatewayException('Failed to dispatch submission.');
    }
  }

  private async fetchJudgingProgress(
    submissionId: string,
    status: SubmissionStatus,
  ): Promise<SubmissionJudgingProgress | null> {
    if (
      ![
        SubmissionStatus.QUEUED,
        SubmissionStatus.RUNNING,
        SubmissionStatus.COMPLETED,
        SubmissionStatus.FAILED,
      ].includes(status)
    ) {
      return null;
    }

    try {
      const response = await fetch(
        `${stripTrailingSlash(apiConfig.urls.orchestrator)}/internal/submissions/${submissionId}/progress`,
        {
          headers: {
            'Content-Type': 'application/json',
            'x-internal-token': apiConfig.internalServiceToken,
          },
        },
      );

      if (!response.ok) {
        return status === SubmissionStatus.QUEUED
          ? buildQueuedProgress(status)
          : null;
      }

      const payload = (await response.json()) as {
        progress?: SubmissionJudgingProgress;
      };

      return payload.progress ?? null;
    } catch {
      return status === SubmissionStatus.QUEUED
        ? buildQueuedProgress(status)
        : null;
    }
  }

  private async fetchJudgingProgressMany(
    submissions: Array<{ id: string; status: SubmissionStatus }>,
  ): Promise<Map<string, SubmissionJudgingProgress | null>> {
    const eligibleSubmissions = submissions.filter((submission) =>
      [
        SubmissionStatus.QUEUED,
        SubmissionStatus.RUNNING,
        SubmissionStatus.COMPLETED,
        SubmissionStatus.FAILED,
      ].includes(submission.status),
    );
    const progressBySubmissionId = new Map<
      string,
      SubmissionJudgingProgress | null
    >();

    if (eligibleSubmissions.length === 0) {
      return progressBySubmissionId;
    }

    try {
      const response = await fetch(
        `${stripTrailingSlash(apiConfig.urls.orchestrator)}/internal/submissions/progress`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-internal-token': apiConfig.internalServiceToken,
          },
          body: JSON.stringify({
            submissionIds: eligibleSubmissions.map(
              (submission) => submission.id,
            ),
          }),
        },
      );

      if (!response.ok) {
        throw new Error(
          `Progress batch request failed with ${response.status}`,
        );
      }

      const payload = (await response.json()) as {
        progressBySubmissionId?: Record<
          string,
          SubmissionJudgingProgress | null
        >;
      };
      const progressMap = payload.progressBySubmissionId ?? {};

      for (const submission of eligibleSubmissions) {
        progressBySubmissionId.set(
          submission.id,
          progressMap[submission.id] ??
            (submission.status === SubmissionStatus.QUEUED
              ? buildQueuedProgress(submission.status)
              : null),
        );
      }
    } catch {
      for (const submission of eligibleSubmissions) {
        progressBySubmissionId.set(
          submission.id,
          submission.status === SubmissionStatus.QUEUED
            ? buildQueuedProgress(submission.status)
            : null,
        );
      }
    }

    return progressBySubmissionId;
  }

  private async assertCanSubmit(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        accountBlocked: true,
        accountBlockedUntil: true,
        accountBlockedReason: true,
        boardBlocked: true,
        boardBlockedUntil: true,
        boardBlockedReason: true,
        submissionBlocked: true,
        submissionBlockedUntil: true,
        submissionBlockedReason: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('User does not exist.');
    }

    const restriction = getRestrictionSnapshot(user, 'submission');
    if (!restriction.active) {
      return;
    }

    throw new ForbiddenException(
      getRestrictionErrorMessage(
        'submission',
        restriction.reason,
        restriction.until,
      ),
    );
  }

  private async getSubmissionSource(sourceStorageKey: string) {
    return this.storage.getSubmissionText(sourceStorageKey);
  }

  private async acquireSubmissionCreateLock(
    key: string,
    token: string,
  ): Promise<void> {
    const startedAt = Date.now();

    while (Date.now() - startedAt < 5000) {
      const acquired = await this.redis.acquireLock(key, token, 30000);
      if (acquired) {
        return;
      }

      await delay(100);
    }

    throw new HttpException(
      'Another submission request is already being processed. Please try again.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

@Controller()
export class SubmissionsController {
  constructor(
    private readonly submissionsService: SubmissionsService,
    private readonly realtimeEvents: RealtimeEventsService,
  ) {}

  @Public()
  @Get('languages')
  async listLanguages() {
    return { items: SUPPORTED_LANGUAGES };
  }

  @Post('submissions')
  async create(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateSubmissionDto,
    @Req() request: Request,
  ) {
    return this.submissionsService.create(user, dto, {
      ip: getRequestIp(request),
    });
  }

  @Public()
  @Get('submissions')
  async list(
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.submissionsService.list(query, user);
  }

  @Get('submissions/:id')
  async detail(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.submissionsService.detail(id, user);
  }

  @Get('submissions/:id/events')
  async submissionEvents(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Res() response: Response,
  ) {
    const initialPayload = await this.submissionsService.detail(id, user);
    setupSseResponse(response);
    let closed = false;
    let sending = false;
    let pending = false;

    const sendSnapshot = async (
      event: string,
      options?: { requireTerminal?: boolean },
    ) => {
      if (closed) {
        return;
      }
      if (sending) {
        pending = true;
        return;
      }

      sending = true;
      try {
        let payload = await this.submissionsService.detail(id, user);
        if (options?.requireTerminal) {
          for (
            let retryCount = 0;
            retryCount < 20 && isSseSubmissionPending(payload);
            retryCount += 1
          ) {
            await delay(100);
            if (closed) {
              return;
            }
            payload = await this.submissionsService.detail(id, user);
          }
        }
        writeSse(
          response,
          options?.requireTerminal && isSseSubmissionPending(payload)
            ? 'submission.progress'
            : event,
          payload,
        );
      } catch (error) {
        writeSse(response, 'submission.error', {
          message:
            error instanceof Error
              ? error.message
              : 'Failed to load submission.',
        });
      } finally {
        sending = false;
        if (pending) {
          pending = false;
          void sendSnapshot('submission.progress');
        }
      }
    };

    writeSse(response, 'submission.snapshot', initialPayload);
    const heartbeat = setInterval(() => writeSseComment(response, 'ping'), 25000);
    const unsubscribe = this.realtimeEvents.subscribeSubmission(id, (event) => {
      void sendSnapshot(
        event.type === 'submission.updated'
          ? 'submission.finished'
          : 'submission.progress',
        {
          requireTerminal: event.type === 'submission.updated',
        },
      );
    });

    response.on('close', () => {
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
    });
  }

  @Roles('ADMIN', 'MODERATOR')
  @Get('admin/submissions/judging')
  async judgingOverview(@Query() query: Record<string, string | undefined>) {
    return this.submissionsService.listAdminJudgingOverview(query);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Get('admin/submissions/judging/events')
  async judgingEvents(
    @Query() query: Record<string, string | undefined>,
    @Res() response: Response,
  ) {
    setupSseResponse(response);
    let closed = false;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;

    const sendSnapshot = async (event: string) => {
      if (closed) {
        return;
      }

      try {
        const payload =
          await this.submissionsService.listAdminJudgingOverview(query);
        writeSse(response, event, payload);
      } catch (error) {
        writeSse(response, 'judge.error', {
          message:
            error instanceof Error
              ? error.message
              : 'Failed to load judging overview.',
        });
      }
    };

    const scheduleSnapshot = () => {
      if (closed || refreshTimer) {
        return;
      }

      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        void sendSnapshot('judge.snapshot');
      }, 150);
    };

    await sendSnapshot('judge.snapshot');
    const heartbeat = setInterval(() => writeSseComment(response, 'ping'), 25000);
    const unsubscribe = this.realtimeEvents.subscribeAdminJudge(scheduleSnapshot);

    response.on('close', () => {
      closed = true;
      if (refreshTimer) {
        clearTimeout(refreshTimer);
      }
      clearInterval(heartbeat);
      unsubscribe();
    });
  }

  @Roles('ADMIN', 'MODERATOR')
  @Get('admin/submissions/:id/judge-attempts')
  async judgeAttempts(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.submissionsService.listJudgeAttempts(id, user);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Post('admin/submissions/rejudge-all')
  async rejudgeAll(@CurrentUser() user: AuthenticatedUser | undefined) {
    return this.submissionsService.rejudgeAll(user);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Post('admin/submissions/:id/rejudge')
  async rejudge(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.submissionsService.rejudge(id, user);
  }
}

function parseAdminRecentKindFilter(value: string | undefined) {
  const normalized = value?.trim().toUpperCase();
  if (!normalized || normalized === 'ALL') {
    return undefined;
  }

  if (
    normalized === SubmissionKind.NORMAL ||
    normalized === SubmissionKind.VERIFICATION
  ) {
    return normalized as SubmissionKind;
  }

  throw new BadRequestException('Recent submission kind filter is invalid.');
}

function parseAdminRecentVerdictFilter(value: string | undefined) {
  const normalized = value?.trim().toUpperCase();
  if (!normalized || normalized === 'ALL') {
    return undefined;
  }

  if (ADMIN_RECENT_VERDICT_FILTERS.has(normalized as SubmissionVerdict)) {
    return normalized as SubmissionVerdict;
  }

  throw new BadRequestException('Recent verdict filter is invalid.');
}

function serializeSubmission(
  submission: {
    id: string;
    userId: string;
    languageKey: string;
    sourceLength: number;
    cacheHit?: boolean;
    status: SubmissionStatus;
    verdict: SubmissionVerdict;
    score: number;
    runtimeMs: number | null;
    memoryKb: number | null;
    compilerOutput: string | null;
    stdoutPreview: string | null;
    stderrPreview: string | null;
    submittedAt: Date;
    startedAt: Date | null;
    finishedAt: Date | null;
    problemNumberSnapshot?: number | null;
    problemTitleSnapshot?: string | null;
    problem: {
      number: number;
      track: ProblemTrack;
      trackNumber: number;
      visibility: ProblemVisibility;
      title: string;
      deletedAt?: Date | null;
    };
    user: {
      handle: string;
      displayName: string;
      excludeFromSubmissionStatus?: boolean;
    };
    testcaseResults?: Array<{
      id: string;
      caseIndex: number;
      verdict: SubmissionVerdict;
      runtimeMs: number | null;
      memoryKb: number | null;
      stdoutPreview: string | null;
      stderrPreview: string | null;
      checkerMessage: string | null;
    }>;
    subtaskResults?: Array<{
      subtaskIndex: number;
      title: string | null;
      verdict: SubmissionVerdict;
      score: number;
      maxScore: number;
      caseIndexes: number[];
    }>;
  },
  sourceCode?: string,
  currentUser?: AuthenticatedUser,
) {
  const canSeeHiddenUserMarker = currentUser ? isStaffUser(currentUser) : false;

  return {
    id: submission.id,
    canViewDetail: canViewSubmission(submission, currentUser),
    kind:
      (submission as { kind?: SubmissionKind }).kind ?? SubmissionKind.NORMAL,
    languageKey: submission.languageKey,
    sourceLength: submission.sourceLength,
    sourceCode,
    cacheHit: submission.cacheHit ?? false,
    status: submission.status,
    verdict: submission.verdict,
    score: submission.score,
    runtimeMs: serializeSubmissionRuntimeMs(
      submission.runtimeMs,
      submission.verdict,
    ),
    memoryKb: serializeSubmissionMemoryKb(
      submission.memoryKb,
      submission.verdict,
    ),
    compilerOutput: canViewCompilerOutput(submission, currentUser)
      ? submission.compilerOutput
      : null,
    stdoutPreview: null,
    stderrPreview: null,
    submittedAt: submission.submittedAt,
    startedAt: submission.startedAt,
    finishedAt: submission.finishedAt,
    problem: {
      number: submission.problemNumberSnapshot ?? submission.problem.number,
      track: submission.problem.track,
      trackNumber: submission.problem.trackNumber,
      visibility: submission.problem.visibility,
      isDeleted: submission.problem.deletedAt != null,
      title:
        submission.problem.deletedAt != null
          ? submission.problemTitleSnapshot ?? submission.problem.title
          : submission.problem.title,
    },
    user: {
      ...submission.user,
      excludeFromSubmissionStatus:
        canSeeHiddenUserMarker &&
        !!submission.user.excludeFromSubmissionStatus,
    },
    testcaseResults: submission.testcaseResults?.map((item) => ({
      ...item,
      runtimeMs: serializeSubmissionRuntimeMs(item.runtimeMs, item.verdict),
      memoryKb: serializeSubmissionMemoryKb(item.memoryKb, item.verdict),
    })),
    subtaskResults: submission.subtaskResults?.map((item) => ({
      ...item,
    })),
  };
}

function setupSseResponse(response: Response) {
  response.status(200);
  response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  response.setHeader('Cache-Control', 'no-cache, no-transform');
  response.setHeader('Connection', 'keep-alive');
  response.setHeader('X-Accel-Buffering', 'no');
  response.flushHeaders?.();
}

function isSseSubmissionPending(payload: { submission?: { status?: unknown } }) {
  return (
    payload.submission?.status === SubmissionStatus.QUEUED ||
    payload.submission?.status === SubmissionStatus.RUNNING
  );
}

function writeSse(response: Response, event: string, data: unknown) {
  if (response.destroyed) {
    return;
  }

  response.write(`event: ${event}\n`);
  response.write(`data: ${JSON.stringify(data)}\n\n`);
}

function writeSseComment(response: Response, comment: string) {
  if (response.destroyed) {
    return;
  }

  response.write(`: ${comment}\n\n`);
}

function serializeJudgeAttempt(
  attempt: JudgeAttemptDebugRecord,
  isCurrent: boolean,
) {
  const verdict = attempt.verdict ?? SubmissionVerdict.PENDING;

  return {
    id: attempt.id,
    attemptNumber: attempt.attemptNumber,
    kind: attempt.kind,
    status: attempt.status,
    verdict: attempt.verdict,
    score: attempt.score,
    runtimeMs: serializeSubmissionRuntimeMs(attempt.runtimeMs, verdict),
    memoryKb: serializeSubmissionMemoryKb(attempt.memoryKb, verdict),
    compilerOutput: attempt.compilerOutput,
    stdoutPreview: attempt.stdoutPreview,
    stderrPreview: attempt.stderrPreview,
    judgeBackend: attempt.judgeBackend,
    judgeBatchId: attempt.judgeBatchId,
    rejudgeTaskId: attempt.rejudgeTaskId,
    triggeredBy: attempt.triggeredBy,
    reason: attempt.reason,
    problemNumber: attempt.problemNumber,
    languageKey: attempt.languageKey,
    sourceHash: attempt.sourceHash,
    judgeFingerprint: attempt.judgeFingerprint,
    errorMessage: attempt.errorMessage,
    startedAt: attempt.startedAt,
    finishedAt: attempt.finishedAt,
    appliedAt: attempt.appliedAt,
    createdAt: attempt.createdAt,
    updatedAt: attempt.updatedAt,
    isCurrent,
    rejudgeTask: attempt.rejudgeTask,
    cases: attempt.cases.map((item) => ({
      id: item.id,
      caseIndex: item.caseIndex,
      verdict: item.verdict,
      runtimeMs: serializeSubmissionRuntimeMs(item.runtimeMs, item.verdict),
      memoryKb: serializeSubmissionMemoryKb(item.memoryKb, item.verdict),
      stdoutPreview: item.stdoutPreview,
      stderrPreview: item.stderrPreview,
      checkerMessage: item.checkerMessage,
      compilerOutput: item.compilerOutput,
    })),
    subtasks: attempt.subtasks.map((item) => ({
      subtaskIndex: item.subtaskIndex,
      title: item.title,
      verdict: item.verdict,
      score: item.score,
      maxScore: item.maxScore,
      caseIndexes: item.caseIndexes,
    })),
  };
}

function serializeAdminJudgingSubmission(submission: {
  id: string;
  kind: SubmissionKind;
  languageKey: string;
  status: SubmissionStatus;
  verdict: SubmissionVerdict;
  score: number;
  runtimeMs: number | null;
  memoryKb: number | null;
  submittedAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  problemNumberSnapshot?: number | null;
  problemTitleSnapshot?: string | null;
  problem: {
    number: number;
    track: ProblemTrack;
    trackNumber: number;
    visibility: ProblemVisibility;
    title: string;
    deletedAt?: Date | null;
  };
  user: {
    handle: string;
    displayName: string;
    role?: UserRole;
  };
}) {
  return {
    id: submission.id,
    kind: submission.kind,
    languageKey: submission.languageKey,
    status: submission.status,
    verdict: submission.verdict,
    score: submission.score,
    runtimeMs: serializeSubmissionRuntimeMs(
      submission.runtimeMs,
      submission.verdict,
    ),
    memoryKb: serializeSubmissionMemoryKb(
      submission.memoryKb,
      submission.verdict,
    ),
    submittedAt: submission.submittedAt,
    startedAt: submission.startedAt,
    finishedAt: submission.finishedAt,
    problem: {
      number: submission.problemNumberSnapshot ?? submission.problem.number,
      track: submission.problem.track,
      trackNumber: submission.problem.trackNumber,
      visibility: submission.problem.visibility,
      isDeleted: submission.problem.deletedAt != null,
      title:
        submission.problem.deletedAt != null
          ? submission.problemTitleSnapshot ?? submission.problem.title
          : submission.problem.title,
    },
    user: submission.user,
  };
}

function buildQueuedProgress(
  state: SubmissionStatus = SubmissionStatus.QUEUED,
): SubmissionJudgingProgress {
  return {
    state,
    batchState: null,
    percent: 0,
    totalCases: 0,
    completedCases: 0,
    currentCase: null,
    currentStatusDescription: null,
    pollAttempts: 0,
    queueDepth: null,
    estimatedWaitMs: null,
  };
}

function toPublicJudgingProgress(
  progress: SubmissionJudgingProgress,
): PublicSubmissionJudgingProgress {
  const {
    currentStatusDescription: _currentStatusDescription,
    ...publicProgress
  } = progress;
  return publicProgress;
}

function attachQueuedProgress<T extends { status: SubmissionStatus }>(
  submission: T,
) {
  return {
    ...submission,
    judgingProgress: buildQueuedProgress(submission.status),
  };
}

function buildSubmissionVisibilityWhere(
  currentUser?: AuthenticatedUser,
): Prisma.SubmissionWhereInput | undefined {
  if (
    currentUser &&
    (currentUser.role === UserRole.ADMIN ||
      currentUser.role === UserRole.MODERATOR)
  ) {
    return undefined;
  }

  const orFilters: Prisma.SubmissionWhereInput[] = [
    {
      problem: {
        deletedAt: null,
        visibility: ProblemVisibility.PUBLIC,
      },
    },
  ];

  if (currentUser) {
    orFilters.push(
      {
        userId: currentUser.sub,
      },
      {
        problem: {
          deletedAt: null,
          createdById: currentUser.sub,
        },
      },
    );
  }

  const exposureFilters: Prisma.SubmissionWhereInput[] = [
    {
      user: {
        excludeFromSubmissionStatus: false,
      },
    },
  ];

  if (currentUser) {
    exposureFilters.push(
      {
        userId: currentUser.sub,
      },
      {
        problem: {
          deletedAt: null,
          createdById: currentUser.sub,
        },
      },
    );
  }

  return {
    AND: [
      {
        OR: orFilters,
      },
      {
        OR: exposureFilters,
      },
    ],
  };
}

function buildSubmissionProblemListWhere(
  problemNumber: number | undefined,
  currentUser?: AuthenticatedUser,
): Prisma.SubmissionWhereInput | undefined {
  if (currentUser && isStaffUser(currentUser)) {
    return problemNumber
      ? {
          OR: [
            { problem: { number: problemNumber } },
            { problemNumberSnapshot: problemNumber },
          ],
        }
      : undefined;
  }

  return problemNumber
    ? { problem: { number: problemNumber, deletedAt: null } }
    : { problem: { deletedAt: null } };
}

function canViewSubmission(
  submission: {
    userId: string;
  },
  currentUser?: AuthenticatedUser,
) {
  if (!currentUser) {
    return false;
  }

  if (
    currentUser.role === UserRole.ADMIN ||
    currentUser.role === UserRole.MODERATOR
  ) {
    return true;
  }

  return currentUser.sub === submission.userId;
}

function canViewCompilerOutput(
  submission: {
    userId: string;
    verdict: SubmissionVerdict;
  },
  currentUser?: AuthenticatedUser,
) {
  if (!currentUser) {
    return false;
  }

  if (isStaffUser(currentUser)) {
    return true;
  }

  return (
    currentUser.sub === submission.userId &&
    submission.verdict === SubmissionVerdict.COMPILATION_ERROR
  );
}

function parseOptionalProblemNumber(value: string | undefined) {
  if (!value?.trim()) {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return undefined;
  }

  return parsed;
}

function hashSubmissionSource(sourceCode: string) {
  return createHash('sha256').update(sourceCode, 'utf8').digest('hex');
}

function getSubmissionSourceLength(sourceCode: string) {
  return Buffer.byteLength(sourceCode, 'utf8');
}

const JUDGE_RESULT_METRIC_VERSION = 'max-rss-v1';

function isStaffUser(user: AuthenticatedUser) {
  return user.role === UserRole.ADMIN || user.role === UserRole.MODERATOR;
}

function createEmptySubmissionAutomationRisk(
  sourceLength: number,
): SubmissionAutomationRiskAssessment {
  return {
    suspicious: false,
    reviewNeeded: false,
    riskLevel: SubmissionAutomationRiskLevel.LOW,
    suspicionScore: 0,
    captchaRequired: false,
    factors: [],
    signals: {
      shortBurstCount: 0,
      mediumBurstCount: 0,
      uniqueProblemCount: 0,
      uniqueLanguageCount: 0,
      recentSubmissionCount: 0,
      sourceLength,
    },
  };
}

function buildJudgeFingerprint(problem: {
  id: string;
  judgeType: ProblemJudgeType;
  judgeStrategy: string;
  timeLimitMs: number;
  memoryLimitKb: number;
  outputLimitKb: number;
  bundleManifestKey: string;
  verificationRequiredAt: Date;
}) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        resultMetricVersion: JUDGE_RESULT_METRIC_VERSION,
        problemId: problem.id,
        judgeType: problem.judgeType,
        judgeStrategy: problem.judgeStrategy,
        timeLimitMs: problem.timeLimitMs,
        memoryLimitKb: problem.memoryLimitKb,
        outputLimitKb: problem.outputLimitKb,
        bundleManifestKey: problem.bundleManifestKey,
        verificationRequiredAt: problem.verificationRequiredAt.toISOString(),
      }),
      'utf8',
    )
    .digest('hex');
}

function buildSubmissionSourceKey(submissionId: string) {
  return `submissions/${submissionId}/source.txt`;
}

function buildSubmissionCaptchaPassKey(userId: string) {
  return `oj:submission:captcha:pass:${userId}`;
}

function buildSubmissionCreateLockKey(userId: string) {
  return `oj:submission:create:${userId}`;
}

function stripTrailingSlash(value: string) {
  return value.replace(/\/+$/, '');
}

function truncateForLog(value: string | null | undefined, maxLength = 400) {
  if (!value) {
    return '';
  }

  return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRequestIp(request: Request) {
  const cfConnectingIp = request.headers['cf-connecting-ip'];
  if (typeof cfConnectingIp === 'string' && cfConnectingIp.trim()) {
    return cfConnectingIp.trim();
  }

  if (Array.isArray(cfConnectingIp) && cfConnectingIp[0]?.trim()) {
    return cfConnectingIp[0].trim();
  }

  const forwardedFor = request.headers['x-forwarded-for'];
  if (typeof forwardedFor === 'string' && forwardedFor.trim()) {
    return forwardedFor.split(',')[0]?.trim() || null;
  }

  if (Array.isArray(forwardedFor) && forwardedFor[0]?.trim()) {
    return forwardedFor[0].split(',')[0]?.trim() || null;
  }

  return request.ip ?? null;
}
