import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import {
  ProblemJudgeDataStatus,
  ProblemVisibility,
  Prisma,
  SubmissionStatus,
  SubmissionVerdict,
  UserRole,
} from '@prisma/client';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { CurrentUser, Public, Roles, type AuthenticatedUser } from '../common/auth';
import { apiConfig } from '../common/config';
import { MainPrismaService } from '../common/prisma.service';
import {
  getRestrictionErrorMessage,
  getRestrictionSnapshot,
} from '../common/restrictions';

export const SUPPORTED_LANGUAGES = [
  { key: 'cpp17', label: 'C++17', monaco: 'cpp' },
  { key: 'python3', label: 'Python 3', monaco: 'python' },
  { key: 'java17', label: 'Java 17', monaco: 'java' },
];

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
}

@Injectable()
export class SubmissionsService {
  constructor(private readonly prisma: MainPrismaService) {}

  async create(user: AuthenticatedUser | undefined, dto: CreateSubmissionDto) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    await this.assertCanSubmit(user.sub);

    const language = SUPPORTED_LANGUAGES.find((item) => item.key === dto.languageKey);
    if (!language) {
      throw new BadRequestException('Unsupported language.');
    }

    const problem = await this.prisma.problem.findUnique({
      where: { number: dto.problemNumber },
      select: {
        id: true,
        number: true,
        title: true,
        createdById: true,
        judgeDataStatus: true,
        visibility: true,
        judgeStrategy: true,
        timeLimitMs: true,
        memoryLimitKb: true,
        outputLimitKb: true,
        bundleManifestKey: true,
        verificationRequiredAt: true,
      },
    });
    if (!problem) {
      throw new NotFoundException('Problem does not exist.');
    }

    if (problem.judgeDataStatus !== ProblemJudgeDataStatus.READY) {
      throw new BadRequestException('Problem is not ready for judging.');
    }

    if (
      problem.visibility !== ProblemVisibility.PUBLIC &&
      problem.createdById !== user.sub &&
      user.role !== UserRole.ADMIN &&
      user.role !== UserRole.MODERATOR
    ) {
      throw new NotFoundException('Problem does not exist.');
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
    const judgeFingerprint = buildJudgeFingerprint(problem);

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
            title: true,
          },
        },
        user: {
          select: {
            handle: true,
            displayName: true,
          },
        },
      },
      orderBy: {
        submittedAt: 'desc',
      },
    });

    if (inFlightDuplicate) {
      return {
        submission: serializeSubmission(inFlightDuplicate, true),
        deduplicated: true,
      };
    }

    const submission = await this.prisma.$transaction(async (tx) => {
      const created = await tx.submission.create({
        data: {
          userId: user.sub,
          problemId: problem.id,
          contestId: contest?.id,
          sourceCode: dto.sourceCode,
          sourceHash,
          judgeFingerprint,
          languageKey: dto.languageKey,
          status: SubmissionStatus.QUEUED,
          verdict: SubmissionVerdict.PENDING,
        },
        include: {
          problem: {
            select: {
              number: true,
              title: true,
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

      await Promise.all([
        tx.user.update({
          where: { id: user.sub },
          data: {
            submissionCount: { increment: 1 },
            lastActiveAt: new Date(),
          },
        }),
        tx.problem.update({
          where: { id: problem.id },
          data: {
            submissionCount: { increment: 1 },
          },
        }),
      ]);

      return created;
    });

    await this.dispatchToOrchestrator(submission.id);

    return {
      submission: serializeSubmission(submission, true),
    };
  }

  async list(
    query: Record<string, string | undefined>,
    currentUser?: AuthenticatedUser,
  ) {
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize ?? '20')));
    const onlyMine = query.mine === 'true' || query.mine === '1';

    if (onlyMine && !currentUser) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const problemNumber = parseOptionalProblemNumber(query.problemNumber);

    const where: Prisma.SubmissionWhereInput = {
      languageKey: query.languageKey,
      verdict: query.verdict as SubmissionVerdict | undefined,
      problem: problemNumber ? { number: problemNumber } : undefined,
      user: query.handle ? { handle: query.handle } : undefined,
      userId: onlyMine ? currentUser?.sub : undefined,
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.submission.findMany({
        where,
        include: {
          problem: {
            select: {
              number: true,
              title: true,
            },
          },
          user: {
            select: {
              handle: true,
              displayName: true,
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
      items: items.map((item) =>
        serializeSubmission(item, currentUser?.sub === item.userId),
      ),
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
            title: true,
          },
        },
        user: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
        testcaseResults: {
          orderBy: { caseIndex: 'asc' },
        },
      },
    });

    if (!submission) {
      throw new NotFoundException('Submission does not exist.');
    }

    const canViewSource =
      !!currentUser &&
      (currentUser.sub === submission.userId ||
        currentUser.role === UserRole.ADMIN ||
        currentUser.role === UserRole.MODERATOR);

    return {
      submission: serializeSubmission(submission, canViewSource),
    };
  }

  async rejudge(id: string, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const submission = await this.prisma.submission.findUnique({
      where: { id },
      select: { id: true, problemId: true },
    });
    if (!submission) {
      throw new NotFoundException('Submission does not exist.');
    }

    const task = await this.prisma.rejudgeTask.create({
      data: {
        createdById: actor.sub,
        submissionId: submission.id,
        reason: 'Manual rejudge requested by admin.',
      },
    });

    const response = await fetch(
      `${apiConfig.urls.orchestrator}/internal/rejudge/${task.id}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-token': apiConfig.internalServiceToken,
        },
      },
    );

    if (!response.ok) {
      throw new BadGatewayException('Failed to dispatch rejudge task.');
    }

    return { task };
  }

  private async dispatchToOrchestrator(submissionId: string): Promise<void> {
    const response = await fetch(
      `${apiConfig.urls.orchestrator}/internal/submissions/${submissionId}/dispatch`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-token': apiConfig.internalServiceToken,
        },
      },
    );

    if (!response.ok) {
      await this.prisma.submission.update({
        where: { id: submissionId },
        data: {
          status: SubmissionStatus.FAILED,
          verdict: SubmissionVerdict.SYSTEM_ERROR,
          compilerOutput: 'Orchestrator dispatch failed before execution.',
          finishedAt: new Date(),
        },
      });
      throw new BadGatewayException('Failed to dispatch submission.');
    }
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
}

@Controller()
export class SubmissionsController {
  constructor(private readonly submissionsService: SubmissionsService) {}

  @Public()
  @Get('languages')
  async listLanguages() {
    return { items: SUPPORTED_LANGUAGES };
  }

  @Post('submissions')
  async create(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateSubmissionDto,
  ) {
    return this.submissionsService.create(user, dto);
  }

  @Public()
  @Get('submissions')
  async list(
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.submissionsService.list(query, user);
  }

  @Public()
  @Get('submissions/:id')
  async detail(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.submissionsService.detail(id, user);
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

function serializeSubmission(
  submission: {
    id: string;
    userId: string;
    languageKey: string;
    sourceCode: string;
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
    problem: { number: number; title: string };
    user: { handle: string; displayName: string };
    testcaseResults?: Array<{
      id: string;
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
  includeSource: boolean,
) {
  return {
    id: submission.id,
    languageKey: submission.languageKey,
    sourceCode: includeSource ? submission.sourceCode : undefined,
    cacheHit: submission.cacheHit ?? false,
    status: submission.status,
    verdict: submission.verdict,
    score: submission.score,
    runtimeMs: submission.runtimeMs,
    memoryKb: submission.memoryKb,
    compilerOutput: submission.compilerOutput,
    stdoutPreview: submission.stdoutPreview,
    stderrPreview: submission.stderrPreview,
    submittedAt: submission.submittedAt,
    startedAt: submission.startedAt,
    finishedAt: submission.finishedAt,
    problem: submission.problem,
    user: submission.user,
    testcaseResults: submission.testcaseResults,
  };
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

function buildJudgeFingerprint(problem: {
  id: string;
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
        problemId: problem.id,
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
