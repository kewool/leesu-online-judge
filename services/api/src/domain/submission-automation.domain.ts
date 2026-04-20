import {
  Body,
  Controller,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import {
  Prisma,
  SubmissionAutomationRiskLevel,
  SubmissionAutomationReviewStatus,
  UserRole,
} from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, Roles, type AuthenticatedUser } from '../common/auth';
import { MainPrismaService } from '../common/prisma.service';
import { StorageService } from '../common/storage.service';
import {
  serializeSubmissionMemoryKb,
  serializeSubmissionRuntimeMs,
} from './submission-metrics';

class UpdateSubmissionAutomationReviewDto {
  @IsEnum(SubmissionAutomationReviewStatus)
  status!: SubmissionAutomationReviewStatus;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  reviewNote?: string;
}

@Injectable()
export class SubmissionAutomationReviewService {
  constructor(
    private readonly prisma: MainPrismaService,
    private readonly storage: StorageService,
  ) {}

  async list(
    query: Record<string, string | undefined>,
    actor: AuthenticatedUser | undefined,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize ?? '20')));
    const status = normalizeAutomationStatus(query.status);
    const riskLevel = normalizeAutomationRiskLevel(query.riskLevel);
    const search = query.search?.trim();
    const problemNumber = parseOptionalProblemNumber(query.problemNumber);

    const baseWhere: Prisma.SubmissionAutomationReviewWhereInput = {
      AND: [
        {
          user: {
            is: {
              role: {
                notIn: [UserRole.ADMIN, UserRole.MODERATOR],
              },
            },
          },
        },
        problemNumber
          ? {
              problem: {
                number: problemNumber,
              },
            }
          : {},
        search
          ? {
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
                {
                  submission: {
                    id: {
                      contains: search,
                      mode: 'insensitive',
                    },
                  },
                },
              ],
            }
          : {},
      ],
    };

    const where: Prisma.SubmissionAutomationReviewWhereInput = {
      ...baseWhere,
      status,
      riskLevel,
    };

    const [items, total, pendingCount, confirmedCount, dismissedCount] =
      await this.prisma.$transaction([
        this.prisma.submissionAutomationReview.findMany({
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
            submission: {
              select: {
                id: true,
                verdict: true,
                score: true,
                runtimeMs: true,
                memoryKb: true,
                submittedAt: true,
              },
            },
          },
          orderBy: [{ createdAt: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        this.prisma.submissionAutomationReview.count({ where }),
        this.prisma.submissionAutomationReview.count({
          where: {
            ...baseWhere,
            status: SubmissionAutomationReviewStatus.PENDING,
          },
        }),
        this.prisma.submissionAutomationReview.count({
          where: {
            ...baseWhere,
            status: SubmissionAutomationReviewStatus.CONFIRMED,
          },
        }),
        this.prisma.submissionAutomationReview.count({
          where: {
            ...baseWhere,
            status: SubmissionAutomationReviewStatus.DISMISSED,
          },
        }),
      ]);

    return {
      items: items.map((item) => serializeAutomationReviewListItem(item)),
      counts: {
        pending: pendingCount,
        confirmed: confirmedCount,
        dismissed: dismissedCount,
      },
      pagination: {
        page,
        pageSize,
        total,
      },
    };
  }

  async detail(id: string, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const review = await this.prisma.submissionAutomationReview.findUnique({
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
            handle: true,
            displayName: true,
            role: true,
          },
        },
        reviewedBy: {
          select: {
            handle: true,
            displayName: true,
          },
        },
        submission: {
          select: {
            id: true,
            sourceStorageKey: true,
            sourceLength: true,
            languageKey: true,
            status: true,
            verdict: true,
            score: true,
            runtimeMs: true,
            memoryKb: true,
            compilerOutput: true,
            stdoutPreview: true,
            stderrPreview: true,
            submittedAt: true,
            finishedAt: true,
          },
        },
      },
    });

    if (!review) {
      throw new NotFoundException('Automation review does not exist.');
    }

    if (
      review.user.role === UserRole.ADMIN ||
      review.user.role === UserRole.MODERATOR
    ) {
      throw new NotFoundException('Automation review does not exist.');
    }

    const sourceCode = await this.storage.getSubmissionText(
      review.submission.sourceStorageKey,
    );

    return {
      review: serializeAutomationReviewDetail(review, sourceCode),
    };
  }

  async update(
    id: string,
    actor: AuthenticatedUser | undefined,
    dto: UpdateSubmissionAutomationReviewDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const existing = await this.prisma.submissionAutomationReview.findUnique({
      where: { id },
      select: {
        id: true,
        user: {
          select: {
            role: true,
          },
        },
      },
    });

    if (
      !existing ||
      existing.user.role === UserRole.ADMIN ||
      existing.user.role === UserRole.MODERATOR
    ) {
      throw new NotFoundException('Automation review does not exist.');
    }

    const review = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.submissionAutomationReview.update({
        where: { id },
        data: {
          status: dto.status,
          reviewNote: dto.reviewNote?.trim() || null,
          reviewedById:
            dto.status === SubmissionAutomationReviewStatus.PENDING
              ? null
              : actor.sub,
          reviewedAt:
            dto.status === SubmissionAutomationReviewStatus.PENDING
              ? null
              : new Date(),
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
              role: true,
            },
          },
          reviewedBy: {
            select: {
              handle: true,
              displayName: true,
            },
          },
          submission: {
            select: {
              id: true,
              sourceStorageKey: true,
              sourceLength: true,
              languageKey: true,
              status: true,
              verdict: true,
              score: true,
              runtimeMs: true,
              memoryKb: true,
              compilerOutput: true,
              stdoutPreview: true,
              stderrPreview: true,
              submittedAt: true,
              finishedAt: true,
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'submission_automation.review',
          targetType: 'submission_automation_review',
          targetId: id,
          payload: {
            status: dto.status,
            reviewNote: dto.reviewNote?.trim() || null,
          },
        },
      });

      return updated;
    });

    const sourceCode = await this.storage.getSubmissionText(
      review.submission.sourceStorageKey,
    );

    return {
      review: serializeAutomationReviewDetail(review, sourceCode),
    };
  }
}

@Controller()
export class SubmissionAutomationReviewController {
  constructor(
    private readonly automationReviewService: SubmissionAutomationReviewService,
  ) {}

  @Roles('ADMIN', 'MODERATOR')
  @Get('admin/automation-reviews')
  async list(
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.automationReviewService.list(query, user);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Get('admin/automation-reviews/:id')
  async detail(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.automationReviewService.detail(id, user);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Patch('admin/automation-reviews/:id')
  async update(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateSubmissionAutomationReviewDto,
  ) {
    return this.automationReviewService.update(id, user, dto);
  }
}

function normalizeAutomationStatus(value?: string) {
  if (
    value === SubmissionAutomationReviewStatus.PENDING ||
    value === SubmissionAutomationReviewStatus.CONFIRMED ||
    value === SubmissionAutomationReviewStatus.DISMISSED
  ) {
    return value;
  }

  return undefined;
}

function normalizeAutomationRiskLevel(value?: string) {
  if (
    value === SubmissionAutomationRiskLevel.LOW ||
    value === SubmissionAutomationRiskLevel.MEDIUM ||
    value === SubmissionAutomationRiskLevel.HIGH
  ) {
    return value;
  }

  return undefined;
}

function parseOptionalProblemNumber(value?: string) {
  if (!value?.trim()) {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return undefined;
  }

  return parsed;
}

function serializeAutomationReviewListItem(
  review: Prisma.SubmissionAutomationReviewGetPayload<{
    include: {
      problem: {
        select: {
          number: true;
          title: true;
        };
      };
      user: {
        select: {
          handle: true;
          displayName: true;
        };
      };
      submission: {
        select: {
          id: true;
          verdict: true;
          score: true;
          runtimeMs: true;
          memoryKb: true;
          submittedAt: true;
        };
      };
    };
  }>,
) {
  return {
    id: review.id,
    status: review.status,
    riskLevel: review.riskLevel,
    suspicionScore: review.suspicionScore,
    triggeredByCaptcha: review.triggeredByCaptcha,
    sourceLength: review.sourceLength,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    problem: review.problem,
    user: review.user,
    submission: review.submission,
  };
}

function serializeAutomationReviewDetail(
  review: Prisma.SubmissionAutomationReviewGetPayload<{
    include: {
      problem: {
        select: {
          number: true;
          title: true;
        };
      };
      user: {
        select: {
          handle: true;
          displayName: true;
          role: true;
        };
      };
      reviewedBy: {
        select: {
          handle: true;
          displayName: true;
        };
      };
      submission: {
        select: {
          id: true;
          sourceStorageKey: true;
          sourceLength: true;
          languageKey: true;
          status: true;
          verdict: true;
          score: true;
          runtimeMs: true;
          memoryKb: true;
          compilerOutput: true;
          stdoutPreview: true;
          stderrPreview: true;
          submittedAt: true;
          finishedAt: true;
        };
      };
    };
  }>,
  sourceCode: string,
) {
  return {
    id: review.id,
    status: review.status,
    riskLevel: review.riskLevel,
    suspicionScore: review.suspicionScore,
    triggeredByCaptcha: review.triggeredByCaptcha,
    sourceLength: review.sourceLength,
    riskFactorsJson: review.riskFactorsJson,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    reviewedAt: review.reviewedAt,
    reviewNote: review.reviewNote,
    problem: review.problem,
    user: review.user,
    reviewedBy: review.reviewedBy,
    submission: {
      id: review.submission.id,
      sourceLength: review.submission.sourceLength,
      languageKey: review.submission.languageKey,
      status: review.submission.status,
      verdict: review.submission.verdict,
      score: review.submission.score,
      runtimeMs: serializeSubmissionRuntimeMs(
        review.submission.runtimeMs,
        review.submission.verdict,
      ),
      memoryKb: serializeSubmissionMemoryKb(
        review.submission.memoryKb,
        review.submission.verdict,
      ),
      compilerOutput: review.submission.compilerOutput,
      stdoutPreview: review.submission.stdoutPreview,
      stderrPreview: review.submission.stderrPreview,
      submittedAt: review.submission.submittedAt,
      finishedAt: review.submission.finishedAt,
      sourceCode,
    },
  };
}
