import {
  Body,
  Controller,
  Get,
  Injectable,
  NotFoundException,
  Patch,
  Query,
  Param,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, SubmissionSimilarityReviewStatus } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, Roles, type AuthenticatedUser } from '../common/auth';
import { MainPrismaService } from '../common/prisma.service';
import { StorageService } from '../common/storage.service';
import {
  serializeSubmissionMemoryKb,
  serializeSubmissionRuntimeMs,
} from './submission-metrics';

class UpdateSimilarityReviewDto {
  @IsEnum(SubmissionSimilarityReviewStatus)
  status!: SubmissionSimilarityReviewStatus;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  reviewNote?: string;
}

@Injectable()
export class CodeSimilarityService {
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
    const status = normalizeStatus(query.status);
    const search = query.search?.trim();
    const problemNumber = parseOptionalProblemNumber(query.problemNumber);

    const baseWhere: Prisma.SubmissionSimilarityReviewWhereInput = {
      AND: [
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
                  baselineUser: {
                    handle: {
                      contains: search,
                      mode: 'insensitive',
                    },
                  },
                },
                {
                  baselineUser: {
                    displayName: {
                      contains: search,
                      mode: 'insensitive',
                    },
                  },
                },
                {
                  candidateUser: {
                    handle: {
                      contains: search,
                      mode: 'insensitive',
                    },
                  },
                },
                {
                  candidateUser: {
                    displayName: {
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

    const where: Prisma.SubmissionSimilarityReviewWhereInput = {
      ...baseWhere,
      status,
    };

    const [items, total, pendingCount, confirmedCount, dismissedCount] =
      await this.prisma.$transaction([
        this.prisma.submissionSimilarityReview.findMany({
          where,
          include: {
            problem: {
              select: {
                number: true,
                title: true,
              },
            },
            baselineUser: {
              select: {
                handle: true,
                displayName: true,
              },
            },
            candidateUser: {
              select: {
                handle: true,
                displayName: true,
              },
            },
          },
          orderBy: [{ createdAt: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        this.prisma.submissionSimilarityReview.count({ where }),
        this.prisma.submissionSimilarityReview.count({
          where: {
            ...baseWhere,
            status: SubmissionSimilarityReviewStatus.PENDING,
          },
        }),
        this.prisma.submissionSimilarityReview.count({
          where: {
            ...baseWhere,
            status: SubmissionSimilarityReviewStatus.CONFIRMED,
          },
        }),
        this.prisma.submissionSimilarityReview.count({
          where: {
            ...baseWhere,
            status: SubmissionSimilarityReviewStatus.DISMISSED,
          },
        }),
      ]);

    return {
      items: items.map((item) => serializeSimilarityReviewListItem(item)),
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

    const review = await this.prisma.submissionSimilarityReview.findUnique({
      where: { id },
      include: {
        problem: {
          select: {
            number: true,
            title: true,
          },
        },
        baselineUser: {
          select: {
            handle: true,
            displayName: true,
            role: true,
          },
        },
        candidateUser: {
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
        baselineSubmission: {
          select: {
            id: true,
            sourceStorageKey: true,
            sourceLength: true,
            verdict: true,
            score: true,
            runtimeMs: true,
            memoryKb: true,
            submittedAt: true,
            finishedAt: true,
          },
        },
        candidateSubmission: {
          select: {
            id: true,
            sourceStorageKey: true,
            sourceLength: true,
            verdict: true,
            score: true,
            runtimeMs: true,
            memoryKb: true,
            submittedAt: true,
            finishedAt: true,
          },
        },
      },
    });

    if (!review) {
      throw new NotFoundException('Similarity review does not exist.');
    }

    const [baselineSource, candidateSource] = await Promise.all([
      this.storage.getSubmissionText(
        review.baselineSubmission.sourceStorageKey,
      ),
      this.storage.getSubmissionText(
        review.candidateSubmission.sourceStorageKey,
      ),
    ]);

    return {
      review: serializeSimilarityReviewDetail(review, {
        baselineSource,
        candidateSource,
      }),
    };
  }

  async update(
    id: string,
    actor: AuthenticatedUser | undefined,
    dto: UpdateSimilarityReviewDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const existing = await this.prisma.submissionSimilarityReview.findUnique({
      where: { id },
      select: {
        id: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Similarity review does not exist.');
    }

    const review = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.submissionSimilarityReview.update({
        where: { id },
        data: {
          status: dto.status,
          reviewNote: dto.reviewNote?.trim() || null,
          reviewedById:
            dto.status === SubmissionSimilarityReviewStatus.PENDING
              ? null
              : actor.sub,
          reviewedAt:
            dto.status === SubmissionSimilarityReviewStatus.PENDING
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
          baselineUser: {
            select: {
              handle: true,
              displayName: true,
              role: true,
            },
          },
          candidateUser: {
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
          baselineSubmission: {
            select: {
              id: true,
              sourceStorageKey: true,
              sourceLength: true,
              verdict: true,
              score: true,
              runtimeMs: true,
              memoryKb: true,
              submittedAt: true,
              finishedAt: true,
            },
          },
          candidateSubmission: {
            select: {
              id: true,
              sourceStorageKey: true,
              sourceLength: true,
              verdict: true,
              score: true,
              runtimeMs: true,
              memoryKb: true,
              submittedAt: true,
              finishedAt: true,
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'submission_similarity.review',
          targetType: 'submission_similarity_review',
          targetId: id,
          payload: {
            status: dto.status,
            reviewNote: dto.reviewNote?.trim() || null,
          },
        },
      });

      return updated;
    });

    const [baselineSource, candidateSource] = await Promise.all([
      this.storage.getSubmissionText(
        review.baselineSubmission.sourceStorageKey,
      ),
      this.storage.getSubmissionText(
        review.candidateSubmission.sourceStorageKey,
      ),
    ]);

    return {
      review: serializeSimilarityReviewDetail(review, {
        baselineSource,
        candidateSource,
      }),
    };
  }
}

@Controller()
export class CodeSimilarityController {
  constructor(private readonly similarityService: CodeSimilarityService) {}

  @Roles('ADMIN', 'MODERATOR')
  @Get('admin/code-similarity')
  async list(
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.similarityService.list(query, user);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Get('admin/code-similarity/:id')
  async detail(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.similarityService.detail(id, user);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Patch('admin/code-similarity/:id')
  async update(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateSimilarityReviewDto,
  ) {
    return this.similarityService.update(id, user, dto);
  }
}

function normalizeStatus(value?: string) {
  if (
    value === SubmissionSimilarityReviewStatus.PENDING ||
    value === SubmissionSimilarityReviewStatus.CONFIRMED ||
    value === SubmissionSimilarityReviewStatus.DISMISSED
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

function serializeSimilarityReviewListItem(
  review: Prisma.SubmissionSimilarityReviewGetPayload<{
    include: {
      problem: {
        select: {
          number: true;
          title: true;
        };
      };
      baselineUser: {
        select: {
          handle: true;
          displayName: true;
        };
      };
      candidateUser: {
        select: {
          handle: true;
          displayName: true;
        };
      };
    };
  }>,
) {
  return {
    id: review.id,
    status: review.status,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    similarityScore: review.similarityScore,
    overlapScore: review.overlapScore,
    sharedFingerprintCount: review.sharedFingerprintCount,
    languageKey: review.languageKey,
    problem: review.problem,
    baselineUser: review.baselineUser,
    candidateUser: review.candidateUser,
  };
}

function serializeSimilarityReviewDetail(
  review: Prisma.SubmissionSimilarityReviewGetPayload<{
    include: {
      problem: {
        select: {
          number: true;
          title: true;
        };
      };
      baselineUser: {
        select: {
          handle: true;
          displayName: true;
          role: true;
        };
      };
      candidateUser: {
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
      baselineSubmission: {
        select: {
          id: true;
          sourceStorageKey: true;
          sourceLength: true;
          verdict: true;
          score: true;
          runtimeMs: true;
          memoryKb: true;
          submittedAt: true;
          finishedAt: true;
        };
      };
      candidateSubmission: {
        select: {
          id: true;
          sourceStorageKey: true;
          sourceLength: true;
          verdict: true;
          score: true;
          runtimeMs: true;
          memoryKb: true;
          submittedAt: true;
          finishedAt: true;
        };
      };
    };
  }>,
  sources: {
    baselineSource: string;
    candidateSource: string;
  },
) {
  return {
    id: review.id,
    status: review.status,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    reviewedAt: review.reviewedAt,
    reviewNote: review.reviewNote,
    detectorVersion: review.detectorVersion,
    similarityScore: review.similarityScore,
    overlapScore: review.overlapScore,
    sharedFingerprintCount: review.sharedFingerprintCount,
    baselineTokenCount: review.baselineTokenCount,
    candidateTokenCount: review.candidateTokenCount,
    languageKey: review.languageKey,
    problem: review.problem,
    reviewedBy: review.reviewedBy,
    baselineUser: review.baselineUser,
    candidateUser: review.candidateUser,
    baselineSubmission: {
      id: review.baselineSubmission.id,
      sourceLength: review.baselineSubmission.sourceLength,
      verdict: review.baselineSubmission.verdict,
      score: review.baselineSubmission.score,
      runtimeMs: serializeSubmissionRuntimeMs(
        review.baselineSubmission.runtimeMs,
        review.baselineSubmission.verdict,
      ),
      memoryKb: serializeSubmissionMemoryKb(
        review.baselineSubmission.memoryKb,
        review.baselineSubmission.verdict,
      ),
      submittedAt: review.baselineSubmission.submittedAt,
      finishedAt: review.baselineSubmission.finishedAt,
      sourceCode: sources.baselineSource,
    },
    candidateSubmission: {
      id: review.candidateSubmission.id,
      sourceLength: review.candidateSubmission.sourceLength,
      verdict: review.candidateSubmission.verdict,
      score: review.candidateSubmission.score,
      runtimeMs: serializeSubmissionRuntimeMs(
        review.candidateSubmission.runtimeMs,
        review.candidateSubmission.verdict,
      ),
      memoryKb: serializeSubmissionMemoryKb(
        review.candidateSubmission.memoryKb,
        review.candidateSubmission.verdict,
      ),
      submittedAt: review.candidateSubmission.submittedAt,
      finishedAt: review.candidateSubmission.finishedAt,
      sourceCode: sources.candidateSource,
    },
  };
}
