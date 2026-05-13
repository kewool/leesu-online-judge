import {
  BadGatewayException,
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  CheckerBuildStatus,
  ExternalSystem,
  GroupMemberStatus,
  JudgeStrategy,
  ProblemJudgeType,
  ProblemJudgeDataStatus,
  ProblemJudgeRevisionStatus,
  ProblemTrack,
  ProblemVerificationStatus,
  ProblemVisibility,
  Prisma,
  RejudgeTaskStatus,
  SubmissionKind,
  SubmissionVerdict,
  UserRole,
} from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  Matches,
  IsOptional,
  IsString,
  MaxLength,
  Max,
  Min,
} from 'class-validator';
import type { Response } from 'express';
import JSZip from 'jszip';
import {
  CurrentUser,
  Public,
  Roles,
  type AuthenticatedUser,
} from '../common/auth';
import { apiConfig } from '../common/config';
import { SUPPORTED_LANGUAGE_KEYS } from '../common/languages';
import { MainPrismaService } from '../common/prisma.service';
import { AppRedisService } from '../common/redis.service';
import { StorageService } from '../common/storage.service';
import {
  RANK_WEIGHT_EXPONENT,
  RANKED_PROBLEM_LIMIT,
  buildProblemScoreCase,
  getDifficultyVoteLimit,
  getProblemScoring,
  getProblemTierMeta,
  getProblemTierScale,
} from './scoring';

const CHECKER_ERROR_VERDICT = 'CHECKER_ERROR' as SubmissionVerdict;

type ProblemExampleInput = {
  input?: string;
  output?: string;
  explanation?: string;
};

type UploadedImageFile = {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
};

type UploadedJudgeDataFile = UploadedImageFile;

class UpsertProblemDto {
  @IsOptional()
  @IsEnum(ProblemTrack)
  track?: ProblemTrack;

  @IsOptional()
  @IsInt()
  @Min(1)
  trackNumber?: number;

  @IsOptional()
  @IsEnum(ProblemJudgeType)
  judgeType?: ProblemJudgeType;

  @IsString()
  @MaxLength(200)
  title!: string;

  @IsEnum(JudgeStrategy)
  judgeStrategy!: JudgeStrategy;

  @IsOptional()
  @IsString()
  summary?: string;

  @IsString()
  statementMd!: string;

  @IsString()
  inputSpecMd!: string;

  @IsString()
  outputSpecMd!: string;

  @IsOptional()
  @IsString()
  constraintMd?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  constraints?: string[];

  @IsOptional()
  @IsArray()
  examples?: ProblemExampleInput[];

  @IsOptional()
  @IsString()
  hintMd?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  source?: string;

  @IsInt()
  @Min(100)
  timeLimitMs!: number;

  @IsInt()
  @Min(32768)
  memoryLimitKb!: number;

  @IsOptional()
  @IsInt()
  @Min(64)
  outputLimitKb?: number;

  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  tags!: Array<string | number>;

  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{8,64}$/)
  draftAssetKey?: string;
}

class UpdateProblemDto {
  @IsOptional()
  @IsEnum(ProblemTrack)
  track?: ProblemTrack;

  @IsOptional()
  @IsInt()
  @Min(1)
  trackNumber?: number;

  @IsOptional()
  @IsEnum(ProblemJudgeType)
  judgeType?: ProblemJudgeType;

  @IsOptional()
  @IsInt()
  @Min(1)
  number?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsEnum(ProblemVisibility)
  visibility?: ProblemVisibility;

  @IsOptional()
  @IsEnum(JudgeStrategy)
  judgeStrategy?: JudgeStrategy;

  @IsOptional()
  @IsString()
  summary?: string;

  @IsOptional()
  @IsString()
  statementMd?: string;

  @IsOptional()
  @IsString()
  inputSpecMd?: string;

  @IsOptional()
  @IsString()
  outputSpecMd?: string;

  @IsOptional()
  @IsString()
  constraintMd?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  constraints?: string[];

  @IsOptional()
  @IsArray()
  examples?: ProblemExampleInput[];

  @IsOptional()
  @IsString()
  hintMd?: string;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsInt()
  @Min(100)
  timeLimitMs?: number;

  @IsOptional()
  @IsInt()
  @Min(32768)
  memoryLimitKb?: number;

  @IsOptional()
  @IsInt()
  @Min(64)
  outputLimitKb?: number;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  tags?: Array<string | number>;
}

class CreateProblemTagDto {
  @IsString()
  @MaxLength(50)
  name!: string;
}

class UpdateProblemTagDto {
  @IsString()
  @MaxLength(50)
  name!: string;
}

class UpsertProblemNoteDto {
  @IsString()
  contentMd!: string;
}

class VoteProblemDifficultyDto {
  @IsInt()
  @Min(0)
  @Max(28)
  tierIndex!: number;
}

type UpsertProblemJudgeCaseInput = {
  input: string;
  output: string;
};

type ParsedProblemJudgeCaseInput = UpsertProblemJudgeCaseInput & {
  originalIndex: number;
};

type UpsertProblemJudgeSubtaskInput = {
  index: number;
  title?: string;
  score: number;
  caseIndexes: number[];
};

type ProblemDefaultCheckerInput = {
  type: 'default';
  policy: 'loj-default-v1';
};

type ProblemNumericCheckerInput = {
  type: 'numeric';
  policy: 'loj-numeric-v1';
  absEps: number;
  relEps: number;
};

type ProblemCustomCheckerInput = {
  type: 'custom';
  policy: 'loj-special-v1';
  languageKey: string;
  sourceCode: string;
  checkerBuildId?: string;
  artifactKey?: string;
  artifactSha256?: string;
};

type ProblemCheckerInput =
  | ProblemDefaultCheckerInput
  | ProblemNumericCheckerInput
  | ProblemCustomCheckerInput;

type UpsertProblemJudgeDataPayload = {
  cases?: unknown;
  subtasks?: unknown;
  checker?: unknown;
};

class UpdateProblemDuelSettingsDto {
  @IsBoolean()
  duelEligible!: boolean;
}

@Injectable()
export class ProblemsService {
  private readonly logger = new Logger(ProblemsService.name);

  constructor(
    private readonly prisma: MainPrismaService,
    private readonly redis: AppRedisService,
    private readonly storage: StorageService,
  ) {}

  async list(
    query: Record<string, string | undefined>,
    user?: AuthenticatedUser,
  ) {
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize ?? '20')));
    const search = query.search?.trim();
    const tagId = parseOptionalProblemTagId(query.tagId);
    const status = user ? query.status?.trim() : undefined;
    const sort = query.sort?.trim();
    const track = parseProblemTrackFilter(query.track);
    const createdByHandle = query.createdByHandle?.trim();
    const solvedByHandle = query.solvedByHandle?.trim();
    const attemptedByHandle = query.attemptedByHandle?.trim();
    const minDifficulty = query.minDifficulty
      ? Number(query.minDifficulty)
      : undefined;
    const maxDifficulty = query.maxDifficulty
      ? Number(query.maxDifficulty)
      : undefined;
    const onlyMine = query.mine === 'true' || query.mine === '1';
    const publicOnly = query.publicOnly === 'true' || query.publicOnly === '1';
    const onlyBookmarked =
      query.bookmarked === 'true' || query.bookmarked === '1';

    if (onlyMine && !user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    if (onlyBookmarked && !user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const parsedNumber =
      search && /^\d+$/.test(search) ? Number(search) : undefined;
    const canViewPrivateActivityByHandle =
      !!user &&
      (user.role === UserRole.ADMIN ||
        user.role === UserRole.MODERATOR ||
        solvedByHandle === user.handle ||
        attemptedByHandle === user.handle);

    const andFilters: Prisma.ProblemWhereInput[] = [];

    if (solvedByHandle) {
      andFilters.push({
        OR: [
          {
            createdBy: {
              handle: solvedByHandle,
            },
          },
          {
            submissions: {
              some: {
                user: {
                  handle: solvedByHandle,
                },
                kind: SubmissionKind.NORMAL,
                verdict: SubmissionVerdict.ACCEPTED,
              },
            },
          },
        ],
      });
    } else if (attemptedByHandle) {
      andFilters.push({
        createdBy: {
          handle: {
            not: attemptedByHandle,
          },
        },
      });
      andFilters.push({
        submissions: {
          some: {
            user: {
              handle: attemptedByHandle,
            },
            kind: SubmissionKind.NORMAL,
            verdict: {
              notIn: [
                SubmissionVerdict.SYSTEM_ERROR,
                CHECKER_ERROR_VERDICT,
              ],
            },
          },
        },
      });
      andFilters.push({
        NOT: {
          submissions: {
            some: {
              user: {
                handle: attemptedByHandle,
              },
              kind: SubmissionKind.NORMAL,
              verdict: SubmissionVerdict.ACCEPTED,
            },
          },
        },
      });
    }

    if (user && status === 'solved') {
      andFilters.push({
        OR: [
          {
            createdById: user.sub,
          },
          {
            submissions: {
              some: {
                userId: user.sub,
                kind: SubmissionKind.NORMAL,
                verdict: SubmissionVerdict.ACCEPTED,
              },
            },
          },
        ],
      });
    } else if (user && status === 'unsolved') {
      andFilters.push({
        createdById: {
          not: user.sub,
        },
      });
      andFilters.push({
        NOT: {
          submissions: {
            some: {
              userId: user.sub,
              kind: SubmissionKind.NORMAL,
              verdict: SubmissionVerdict.ACCEPTED,
            },
          },
        },
      });
    }

    const where: Prisma.ProblemWhereInput = {
      deletedAt: null,
      track: track ?? ProblemTrack.ALGORITHM,
      createdById: onlyMine ? user?.sub : undefined,
      visibility: onlyMine
        ? undefined
        : publicOnly
          ? ProblemVisibility.PUBLIC
          : canViewPrivateActivityByHandle
            ? undefined
            : user &&
                (user.role === UserRole.ADMIN ||
                  user.role === UserRole.MODERATOR)
              ? undefined
              : ProblemVisibility.PUBLIC,
      OR: search
        ? [
            {
              title: {
                contains: search,
                mode: 'insensitive',
              },
            },
            ...(parsedNumber !== undefined
              ? [
                  {
                    number: parsedNumber,
                  },
                  {
                    trackNumber: parsedNumber,
                  },
                ]
              : []),
          ]
        : undefined,
      createdBy: createdByHandle
        ? {
            handle: createdByHandle,
          }
        : undefined,
      difficulty:
        minDifficulty !== undefined || maxDifficulty !== undefined
          ? {
              gte: minDifficulty,
              lte: maxDifficulty,
            }
          : undefined,
      tags: tagId
        ? {
            some: {
              tag: {
                id: tagId,
              },
            },
          }
        : undefined,
      bookmarks:
        onlyBookmarked && user
          ? {
              some: {
                userId: user.sub,
              },
            }
          : undefined,
      AND: andFilters.length > 0 ? andFilters : undefined,
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.problem.findMany({
        where,
        orderBy: parseProblemSort(
          sort,
          onlyMine,
          track ?? ProblemTrack.ALGORITHM,
        ),
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          createdBy: {
            select: {
              id: true,
              handle: true,
              displayName: true,
            },
          },
          ...(user
            ? {
                bookmarks: {
                  where: {
                    userId: user.sub,
                  },
                  select: {
                    userId: true,
                  },
                  take: 1,
                },
                submissions: {
                  where: {
                    userId: user.sub,
                    kind: SubmissionKind.NORMAL,
                    verdict: SubmissionVerdict.ACCEPTED,
                  },
                  select: {
                    id: true,
                  },
                  take: 1,
                },
              }
            : {}),
          tags: {
            include: { tag: true },
          },
        },
      }),
      this.prisma.problem.count({ where }),
    ]);

    return {
      items: items.map((problem) => serializeProblem(problem, user)),
      pagination: {
        page,
        pageSize,
        total,
      },
    };
  }

  async detail(problemNumber: number, user?: AuthenticatedUser) {
    const problem = await this.getAccessibleProblem(problemNumber, user);
    const viewerState = await this.getDifficultyVoteState(
      problem.id,
      problem.createdById,
      user,
    );

    return {
      problem: {
        ...serializeProblem(problem, user),
        ...viewerState,
      },
    };
  }

  async randomUnsolved(
    query: Record<string, string | undefined>,
    user: AuthenticatedUser | undefined,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const track = parseProblemTrackFilter(query.track);
    const minDifficulty = parseOptionalDifficultyIndex(query.minDifficulty);
    const maxDifficulty = parseOptionalDifficultyIndex(query.maxDifficulty);
    const difficulty =
      minDifficulty !== undefined || maxDifficulty !== undefined
        ? {
            gte:
              minDifficulty !== undefined && maxDifficulty !== undefined
                ? Math.min(minDifficulty, maxDifficulty)
                : minDifficulty,
            lte:
              minDifficulty !== undefined && maxDifficulty !== undefined
                ? Math.max(minDifficulty, maxDifficulty)
                : maxDifficulty,
          }
        : undefined;

    const where: Prisma.ProblemWhereInput = {
      deletedAt: null,
      track,
      visibility: ProblemVisibility.PUBLIC,
      createdById: {
        not: user.sub,
      },
      difficulty,
      NOT: {
        submissions: {
          some: {
            userId: user.sub,
            kind: SubmissionKind.NORMAL,
            verdict: SubmissionVerdict.ACCEPTED,
          },
        },
      },
    };

    const total = await this.prisma.problem.count({ where });
    if (total < 1) {
      throw new NotFoundException('No unsolved problem matches the filters.');
    }

    const [problem] = await this.prisma.problem.findMany({
      where,
      orderBy: [{ trackNumber: 'asc' }, { number: 'asc' }],
      skip: Math.floor(Math.random() * total),
      take: 1,
      include: {
        createdBy: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
        bookmarks: {
          where: {
            userId: user.sub,
          },
          select: {
            userId: true,
          },
          take: 1,
        },
        submissions: {
          where: {
            userId: user.sub,
            kind: SubmissionKind.NORMAL,
            verdict: SubmissionVerdict.ACCEPTED,
          },
          select: {
            id: true,
          },
          take: 1,
        },
        tags: {
          include: { tag: true },
        },
      },
    });

    if (!problem) {
      throw new NotFoundException('No unsolved problem matches the filters.');
    }

    return {
      problem: serializeProblem(problem, user),
      candidateCount: total,
    };
  }

  async detailByTrackNumber(
    track: ProblemTrack,
    trackNumber: number,
    user?: AuthenticatedUser,
  ) {
    const problem = await this.getAccessibleProblemByWhere(
      { track, trackNumber },
      user,
    );
    const viewerState = await this.getDifficultyVoteState(
      problem.id,
      problem.createdById,
      user,
    );

    return {
      problem: {
        ...serializeProblem(problem, user),
        ...viewerState,
      },
    };
  }

  async listShortCodeRanking(
    problemNumber: number,
    query: Record<string, string | undefined>,
    user?: AuthenticatedUser,
  ) {
    const problem = await this.getAccessibleProblem(problemNumber, user);
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize ?? '20')));
    const languageKey = parseProblemLanguageKey(query.languageKey);

    return this.getProblemShortCodeRankingState(
      problem.id,
      page,
      pageSize,
      100,
      languageKey,
      user,
    );
  }

  async listSolvedUsers(
    problemNumber: number,
    query: Record<string, string | undefined>,
    user?: AuthenticatedUser,
  ) {
    const problem = await this.getAccessibleProblem(problemNumber, user);
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize ?? '20')));
    const languageKey = parseProblemLanguageKey(query.languageKey);
    const sort = parseProblemSolvedSort(query.sort);

    return this.getProblemSolvedUsersState(
      problem.id,
      page,
      pageSize,
      languageKey,
      sort,
      user,
    );
  }

  async listRanking(
    problemNumber: number,
    query: Record<string, string | undefined>,
    user?: AuthenticatedUser,
  ) {
    return this.listShortCodeRanking(problemNumber, query, user);
  }

  async listTags(query: Record<string, string | undefined>) {
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize ?? '20')));
    const search = query.search?.trim();
    const normalizedSearch = search
      ? normalizeProblemTagSearchLookup(search)
      : undefined;
    const id = parseOptionalProblemTagId(query.id);
    const sort = query.sort?.trim();
    const track = query.track ? parseProblemTrackFilter(query.track) : undefined;

    const where: Prisma.ProblemTagWhereInput = {
      id,
    };

    const allTags = await this.prisma.problemTag.findMany({
      where,
      include: {
        _count: {
          select: {
            problems: {
              where: {
                problem: {
                  visibility: ProblemVisibility.PUBLIC,
                  deletedAt: null,
                  track,
                },
              },
            },
          },
        },
      },
    });
    const searchedTags = normalizedSearch
      ? allTags.filter((tag) =>
          normalizeProblemTagSearchLookup(tag.name).includes(normalizedSearch),
        )
      : allTags;
    const visibleTags =
      track && id === undefined
        ? searchedTags.filter((tag) => tag._count.problems > 0)
        : searchedTags;
    const total = visibleTags.length;
    const tags = visibleTags
      .sort((left, right) => compareProblemTags(left, right, sort))
      .slice((page - 1) * pageSize, page * pageSize);

    return {
      items: tags.map((tag) => {
        const { _count, ...tagData } = tag;
        return {
          ...tagData,
          problemCount: _count.problems,
        };
      }),
      pagination: {
        page,
        pageSize,
        total,
      },
    };
  }

  async createTag(
    actor: AuthenticatedUser | undefined,
    dto: CreateProblemTagDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException(
        'Only administrators can create problem tags.',
      );
    }

    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException('Tag name is required.');
    }

    const existing = await this.prisma.problemTag.findFirst({
      where: {
        name: {
          equals: name,
          mode: 'insensitive',
        },
      },
    });

    if (existing) {
      return { tag: existing };
    }

    const tag = await this.createProblemTagWithNextAvailableId(name);

    return { tag };
  }

  async updateTag(
    actor: AuthenticatedUser | undefined,
    tagId: number,
    dto: UpdateProblemTagDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException(
        'Only administrators can manage problem tags.',
      );
    }

    const current = await this.prisma.problemTag.findUnique({
      where: { id: tagId },
    });

    if (!current) {
      throw new NotFoundException('Problem tag not found.');
    }

    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException('Tag name is required.');
    }

    const conflict = await this.prisma.problemTag.findFirst({
      where: {
        NOT: {
          id: tagId,
        },
        name: {
          equals: name,
          mode: 'insensitive',
        },
      },
    });

    if (conflict) {
      throw new ConflictException('Problem tag already exists.');
    }

    const tag = await this.prisma.problemTag.update({
      where: { id: tagId },
      data: {
        name,
      },
      include: {
        _count: {
          select: {
            problems: {
              where: {
                problem: {
                  visibility: ProblemVisibility.PUBLIC,
                  deletedAt: null,
                },
              },
            },
          },
        },
      },
    });

    return {
      tag: (() => {
        const { _count, ...tagData } = tag;
        return {
          ...tagData,
          problemCount: _count.problems,
        };
      })(),
    };
  }

  async deleteTag(actor: AuthenticatedUser | undefined, tagId: number) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException(
        'Only administrators can manage problem tags.',
      );
    }

    const current = await this.prisma.problemTag.findUnique({
      where: { id: tagId },
    });

    if (!current) {
      throw new NotFoundException('Problem tag not found.');
    }

    await this.prisma.problemTag.delete({
      where: { id: tagId },
    });

    return { ok: true };
  }

  private async createProblemTagWithNextAvailableId(name: string) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const existingIds = await this.prisma.problemTag.findMany({
        orderBy: { id: 'asc' },
        select: { id: true },
      });
      const nextId = findNextAvailableProblemTagId(existingIds);

      try {
        return await this.prisma.problemTag.create({
          data: {
            id: nextId,
            name,
          },
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          const targets = Array.isArray(error.meta?.target)
            ? error.meta.target.map((item) => String(item))
            : [];

          if (targets.includes('id')) {
            continue;
          }
        }

        throw error;
      }
    }

    throw new ConflictException('Problem tag id allocation failed. Try again.');
  }

  async create(actor: AuthenticatedUser | undefined, dto: UpsertProblemDto) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const lockKey = 'oj:problem-number:create-lock';
    const lockToken = randomUUID();

    await this.acquireProblemCreateLock(lockKey, lockToken);

    try {
      const requestedTrackFields = [
        dto.track,
        dto.trackNumber,
        dto.judgeType,
      ].some((value) => value !== undefined);
      if (requestedTrackFields && actor.role !== UserRole.ADMIN) {
        throw new ForbiddenException(
          'Only administrators can choose a problem track or judge type.',
        );
      }

      const track =
        actor.role === UserRole.ADMIN
          ? (dto.track ?? ProblemTrack.ALGORITHM)
          : ProblemTrack.ALGORITHM;
      const judgeType =
        actor.role === UserRole.ADMIN
          ? (dto.judgeType ?? ProblemJudgeType.FASTRUNNER)
          : ProblemJudgeType.FASTRUNNER;
      const resolvedTags = await this.resolveProblemTags(dto.tags);
      const existingNumbers = await this.prisma.problem.findMany({
        orderBy: {
          number: 'asc',
        },
        select: {
          number: true,
        },
      });
      const nextNumber = findNextAvailableProblemNumber(existingNumbers);
      const trackNumber =
        actor.role === UserRole.ADMIN && dto.trackNumber !== undefined
          ? dto.trackNumber
          : findNextAvailableProblemTrackNumber(
              await this.prisma.problem.findMany({
                where: { track },
                orderBy: { trackNumber: 'asc' },
                select: { trackNumber: true },
              }),
            );
      const storage = resolveProblemStorage(nextNumber);
      const migratedDraftAssets = dto.draftAssetKey
        ? await this.migrateDraftAssetsForCreate(
            nextNumber,
            actor.sub,
            dto.draftAssetKey,
            dto,
          )
        : null;

      try {
        const problem = await this.prisma.problem.create({
          data: {
            number: nextNumber,
            track,
            trackNumber,
            judgeType,
            title: dto.title,
            difficulty: null,
            visibility: ProblemVisibility.DRAFT,
            judgeDataStatus: ProblemJudgeDataStatus.EMPTY,
            verificationStatus: ProblemVerificationStatus.PENDING,
            judgeStrategy: dto.judgeStrategy,
            summary: dto.summary,
            statementMd: migratedDraftAssets?.statementMd ?? dto.statementMd,
            inputSpecMd: migratedDraftAssets?.inputSpecMd ?? dto.inputSpecMd,
            outputSpecMd: migratedDraftAssets?.outputSpecMd ?? dto.outputSpecMd,
            constraintMd: migratedDraftAssets?.constraintMd ?? dto.constraintMd,
            constraints: dto.constraints ?? [],
            examplesJson: normalizeExamples(
              migratedDraftAssets?.examples ?? dto.examples,
            ),
            hintMd: migratedDraftAssets?.hintMd ?? dto.hintMd,
            source: normalizeProblemSourceInput(dto.source),
            timeLimitMs: dto.timeLimitMs,
            memoryLimitKb: dto.memoryLimitKb,
            outputLimitKb: dto.outputLimitKb ?? 1024,
            bundleManifestKey: storage.bundleManifestKey,
            testcaseBundleKey: storage.testcaseBundleKey,
            assetPrefix: storage.assetPrefix,
            createdById: actor.sub,
            tags: {
              create: resolvedTags.map((tag) => ({
                tag: {
                  connect: {
                    id: tag.id,
                  },
                },
              })),
            },
          },
          include: {
            createdBy: {
              select: {
                id: true,
                handle: true,
                displayName: true,
              },
            },
            tags: {
              include: { tag: true },
            },
          },
        });

        if (migratedDraftAssets) {
          await Promise.all(
            migratedDraftAssets.sourceKeys.map((sourceKey) =>
              this.storage.deleteProblemObject(sourceKey),
            ),
          );
        }

        return { problem: serializeProblem(problem, actor) };
      } catch (error) {
        if (migratedDraftAssets) {
          await Promise.all(
            migratedDraftAssets.targetKeys.map((targetKey) =>
              this.storage.deleteProblemObject(targetKey),
            ),
          );
        }

        throw normalizeProblemUniqueConstraintError(error);
      }
    } finally {
      await this.redis.releaseLock(lockKey, lockToken);
    }
  }

  async update(
    problemNumber: number,
    actor: AuthenticatedUser | undefined,
    dto: UpdateProblemDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const existing = await this.prisma.problem.findFirst({
      where: { number: problemNumber, deletedAt: null },
      select: {
        id: true,
        number: true,
        track: true,
        trackNumber: true,
        judgeType: true,
        title: true,
        createdById: true,
        visibility: true,
        firstPublishedAt: true,
        judgeDataStatus: true,
        verificationStatus: true,
        verificationRequiredAt: true,
        judgeStrategy: true,
        summary: true,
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
        assetPrefix: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Problem does not exist.');
    }

    const canManage =
      existing.createdById === actor.sub ||
      actor.role === UserRole.ADMIN ||
      actor.role === UserRole.MODERATOR;
    const canChangeIdentity = actor.role === UserRole.ADMIN;

    if (!canManage) {
      throw new ForbiddenException(
        'You do not have permission to update this problem.',
      );
    }

    if (dto.title !== undefined && !canChangeIdentity) {
      throw new ForbiddenException(
        'Only administrators can change the problem title.',
      );
    }

    if (dto.number !== undefined && !canChangeIdentity) {
      throw new ForbiddenException(
        'Only administrators can change the problem number.',
      );
    }

    if (
      (dto.track !== undefined ||
        dto.trackNumber !== undefined ||
        dto.judgeType !== undefined) &&
      !canChangeIdentity
    ) {
      throw new ForbiddenException(
        'Only administrators can change the problem track or judge type.',
      );
    }

    const invalidatesVerification = doesProblemUpdateInvalidateVerification(
      existing,
      dto,
    );
    const nextNumber = dto.number ?? existing.number;
    const nextTrack = dto.track ?? existing.track;
    const nextTrackNumber =
      dto.trackNumber ??
      (dto.track !== undefined && dto.track !== existing.track
        ? findNextAvailableProblemTrackNumber(
            await this.prisma.problem.findMany({
              where: { track: dto.track },
              orderBy: { trackNumber: 'asc' },
              select: { trackNumber: true },
            }),
          )
        : existing.trackNumber);
    const currentExamples = normalizeExamples(existing.examplesJson);
    const nextExamples =
      dto.examples === undefined
        ? currentExamples
        : normalizeExamples(dto.examples);
    const renumberedProblemAssets =
      nextNumber !== existing.number
        ? remapProblemAssetUrlsForRenumber(
            existing.number,
            nextNumber,
            dto.statementMd ?? existing.statementMd,
            dto.inputSpecMd ?? existing.inputSpecMd,
            dto.outputSpecMd ?? existing.outputSpecMd,
            dto.constraintMd === undefined
              ? existing.constraintMd
              : dto.constraintMd,
            dto.hintMd === undefined ? existing.hintMd : dto.hintMd,
            nextExamples,
          )
        : null;
    const nextAssetPrefix =
      nextNumber !== existing.number
        ? resolveStoredProblemAssetPrefix(existing)
        : undefined;

    if (dto.visibility !== undefined) {
      assertSupportedProblemVisibility(dto.visibility);
      if (
        dto.visibility === ProblemVisibility.PUBLIC &&
        existing.judgeDataStatus !== ProblemJudgeDataStatus.READY
      ) {
        throw new BadRequestException(
          'Problem can be published only after judge data is ready.',
        );
      }
      if (
        dto.visibility === ProblemVisibility.PUBLIC &&
        (invalidatesVerification ||
          existing.verificationStatus !== ProblemVerificationStatus.VERIFIED)
      ) {
        throw new BadRequestException(
          'Problem can be published only after a verification submission is accepted.',
        );
      }
    }

    const nextVisibility =
      invalidatesVerification &&
      existing.visibility === ProblemVisibility.PUBLIC
        ? ProblemVisibility.DRAFT
        : dto.visibility;
    const shouldMarkFirstPublished =
      nextVisibility === ProblemVisibility.PUBLIC &&
      existing.firstPublishedAt === null;
    const shouldRejudgeAfterRepublish =
      nextVisibility === ProblemVisibility.PUBLIC &&
      existing.visibility !== ProblemVisibility.PUBLIC &&
      existing.firstPublishedAt !== null &&
      existing.verificationRequiredAt > existing.firstPublishedAt;

    const tagsUpdate =
      dto.tags === undefined
        ? undefined
        : {
            deleteMany: {},
            create: (await this.resolveProblemTags(dto.tags)).map((tag) => ({
              tag: {
                connect: {
                  id: tag.id,
                },
              },
            })),
          };

    let problem;
    try {
      problem = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.problem.update({
          where: { id: existing.id },
          data: {
            number: dto.number,
            track: dto.track,
            trackNumber:
              nextTrack !== existing.track ||
              nextTrackNumber !== existing.trackNumber
                ? nextTrackNumber
                : undefined,
            judgeType: dto.judgeType,
            title: dto.title,
            visibility: nextVisibility,
            firstPublishedAt: shouldMarkFirstPublished ? new Date() : undefined,
            verificationStatus: invalidatesVerification
              ? ProblemVerificationStatus.PENDING
              : undefined,
            verificationRequiredAt: invalidatesVerification
              ? new Date()
              : undefined,
            verifiedAt: invalidatesVerification ? null : undefined,
            verifiedSubmissionId: invalidatesVerification ? null : undefined,
            judgeStrategy: dto.judgeStrategy,
            summary: dto.summary,
            statementMd: renumberedProblemAssets?.statementMd ?? dto.statementMd,
            inputSpecMd: renumberedProblemAssets?.inputSpecMd ?? dto.inputSpecMd,
            outputSpecMd:
              renumberedProblemAssets?.outputSpecMd ?? dto.outputSpecMd,
            constraintMd:
              renumberedProblemAssets?.constraintMd ?? dto.constraintMd,
            constraints: dto.constraints,
            examplesJson:
              renumberedProblemAssets?.examples ??
              (dto.examples === undefined
                ? undefined
                : normalizeExamples(dto.examples)),
            hintMd: renumberedProblemAssets?.hintMd ?? dto.hintMd,
            source: normalizeProblemSourceInput(dto.source),
            timeLimitMs: dto.timeLimitMs,
            memoryLimitKb: dto.memoryLimitKb,
            outputLimitKb: dto.outputLimitKb,
            assetPrefix: nextAssetPrefix,
            tags: tagsUpdate,
          },
          include: {
            createdBy: {
              select: {
                id: true,
                handle: true,
                displayName: true,
              },
            },
            tags: {
              include: { tag: true },
            },
          },
        });

        if (updated.visibility === ProblemVisibility.PUBLIC) {
          await tx.integrationEventOutbox.create({
            data: {
              system: ExternalSystem.SOLVED_AC,
              eventType:
                existing.visibility === ProblemVisibility.PUBLIC
                  ? 'problem.updated'
                  : 'problem.created',
              aggregateType: 'problem',
              aggregateId: updated.id,
              payload: {
                problemId: updated.id,
                number: updated.number,
                track: updated.track,
                trackNumber: updated.trackNumber,
                title: updated.title,
                updatedAt: updated.updatedAt.toISOString(),
              },
            },
          });
        }

        return updated;
      });
    } catch (error) {
      throw normalizeProblemUniqueConstraintError(error);
    }

    if (problem.judgeDataStatus === ProblemJudgeDataStatus.READY) {
      await this.syncProblemToJudgeBackend(problem.number);
    }

    const rejudge = shouldRejudgeAfterRepublish
      ? await this.createAndDispatchProblemRejudgeTask({
          problemId: problem.id,
          problemNumber: problem.number,
          createdById: actor.sub,
          reason: `Problem ${problem.number} republished after judge data verification.`,
        })
      : null;

    return {
      problem: serializeProblem(problem, actor),
      ...(rejudge ? { rejudge } : {}),
    };
  }

  async delete(problemNumber: number, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const problem = await this.prisma.problem.findFirst({
      where: { number: problemNumber, deletedAt: null },
      select: {
        id: true,
        number: true,
        title: true,
        createdById: true,
        firstPublishedAt: true,
        bundleManifestKey: true,
        testcaseBundleKey: true,
        assetPrefix: true,
        _count: {
          select: {
            duelMatches: true,
            submissions: true,
          },
        },
      },
    });

    if (!problem) {
      throw new NotFoundException('Problem does not exist.');
    }

    if (actor.role !== UserRole.ADMIN && actor.sub !== problem.createdById) {
      throw new ForbiddenException(
        'Only administrators or the author can delete this problem.',
      );
    }

    if (actor.role !== UserRole.ADMIN && problem.firstPublishedAt !== null) {
      throw new ForbiddenException(
        'Published problems cannot be deleted by their authors.',
      );
    }

    if (problem._count.duelMatches > 0) {
      throw new ConflictException(
        'Problems used in duel history cannot be deleted.',
      );
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        const deletedNumberState = await tx.problem.aggregate({
          where: {
            number: {
              lt: 0,
            },
          },
          _min: {
            number: true,
          },
        });
        const deletedNumber = Math.min(
          -1,
          (deletedNumberState._min.number ?? 0) - 1,
        );

        await tx.submission.updateMany({
          where: {
            problemId: problem.id,
            OR: [
              { problemNumberSnapshot: null },
              { problemTitleSnapshot: null },
            ],
          },
          data: {
            problemNumberSnapshot: problem.number,
            problemTitleSnapshot: problem.title,
          },
        });
        const affectedUsers = await tx.submission.findMany({
          where: {
            problemId: problem.id,
            kind: SubmissionKind.NORMAL,
          },
          distinct: ['userId'],
          select: {
            userId: true,
          },
        });

        await tx.post.updateMany({
          where: {
            problemId: problem.id,
          },
          data: {
            problemId: null,
          },
        });
        await tx.problemTagOnProblem.deleteMany({
          where: { problemId: problem.id },
        });
        await tx.problemBookmark.deleteMany({
          where: { problemId: problem.id },
        });
        await tx.problemDifficultyVote.deleteMany({
          where: { problemId: problem.id },
        });
        await tx.problemNote.deleteMany({
          where: { problemId: problem.id },
        });
        await tx.contestProblem.deleteMany({
          where: { problemId: problem.id },
        });
        await tx.workbookProblem.deleteMany({
          where: { problemId: problem.id },
        });
        if (problem.firstPublishedAt !== null) {
          await tx.integrationEventOutbox.create({
            data: {
              system: ExternalSystem.SOLVED_AC,
              eventType: 'problem.deleted',
              aggregateType: 'problem',
              aggregateId: problem.id,
              payload: {
                problemId: problem.id,
                number: problem.number,
                title: problem.title,
                deletedAt: new Date().toISOString(),
              },
            },
          });
        }
        await tx.problem.update({
          where: {
            id: problem.id,
          },
          data: {
            number: deletedNumber,
            trackNumber: deletedNumber,
            title: `__deleted_problem_${problem.number}_${problem.id}`,
            visibility: ProblemVisibility.DRAFT,
            duelEligible: false,
            deletedAt: new Date(),
          },
        });

        await syncUsersSubmissionStatsAfterProblemDelete(
          tx,
          affectedUsers.map((item) => item.userId),
        );
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException(
          'Problem cannot be deleted because it is still referenced elsewhere.',
        );
      }
      throw error;
    }

    if (problem._count.submissions === 0) {
      const storage = resolveProblemAssetStorage(problem);
      await Promise.all([
        this.storage
          .deleteProblemObject(problem.bundleManifestKey)
          .catch(() => undefined),
        this.storage
          .deleteProblemObject(problem.testcaseBundleKey)
          .catch(() => undefined),
        this.storage
          .deleteProblemObjectsByPrefix(
            `problems/${problem.number}/judge-revisions/`,
          )
          .catch(() => undefined),
        this.storage
          .deleteProblemObjectsByPrefix(`${storage.assetPrefix}/`)
          .catch(() => undefined),
      ]);
    }

    return {
      deleted: true,
      problemNumber: problem.number,
      title: problem.title,
    };
  }

  async getJudgeData(
    problemNumber: number,
    actor: AuthenticatedUser | undefined,
  ) {
    const problem = await this.getManageableProblem(problemNumber, actor);
    const latestRevision = await this.getLatestProblemJudgeRevision(problem.id);
    let caseCount = 0;
    let subtaskCount = 0;
    let totalScore = 0;
    let checker: ProblemCheckerInput = defaultProblemChecker();

    try {
      const manifest =
        latestRevision?.manifestSnapshot ??
        (await this.storage.getProblemJson<StoredProblemManifest>(
          problem.bundleManifestKey,
        ));
      caseCount = manifest.cases.length;
      const subtasks = normalizeStoredManifestSubtasks(manifest);
      subtaskCount = subtasks.length;
      totalScore = subtasks.reduce(
        (total, subtask) => total + subtask.score,
        0,
      );
      checker = normalizeStoredProblemChecker(manifest.checker);
    } catch (error) {
      if (!(error instanceof NotFoundException)) {
        throw error;
      }
    }

    return {
      judgeData: {
        status:
          latestRevision?.status !== undefined
            ? judgeDataStatusFromRevisionStatus(latestRevision.status)
            : problem.judgeDataStatus,
        strategy: problem.judgeStrategy,
        duelEligible: problem.duelEligible,
        caseCount,
        subtaskCount,
        totalScore,
        checker,
        revisionId: latestRevision?.id ?? null,
        revisionNumber: latestRevision?.revisionNumber ?? null,
        activeRevisionNumber: problem.activeJudgeRevision?.revisionNumber ?? null,
        buildError: latestRevision?.buildError ?? null,
        checkerBuildId: latestRevision?.checkerBuildId ?? null,
      },
    };
  }

  async downloadJudgeData(
    problemNumber: number,
    actor: AuthenticatedUser | undefined,
  ) {
    const problem = await this.getManageableProblem(problemNumber, actor);
    const latestRevision = await this.getLatestProblemJudgeRevision(problem.id);

    let cases: Array<{ input: string; output: string }> = [];
    let subtasks: UpsertProblemJudgeSubtaskInput[] = [];
    let checker: ProblemCheckerInput = defaultProblemChecker();
    try {
      const manifest =
        latestRevision?.manifestSnapshot ??
        (await this.storage.getProblemJson<StoredProblemManifest>(
          problem.bundleManifestKey,
        ));
      const testcaseBundleKey =
        latestRevision?.storageBundleKey ?? problem.testcaseBundleKey;
      cases = await this.loadStoredJudgeCases(
        testcaseBundleKey,
        manifest.cases,
      );
      subtasks = normalizeStoredManifestSubtasks(manifest);
      checker = normalizeStoredProblemChecker(manifest.checker);
    } catch (error) {
      if (!(error instanceof NotFoundException)) {
        throw error;
      }
    }

    return {
      fileName: `problem-${problem.number}-testcases.json`,
      body: Buffer.from(
        JSON.stringify({ checker, cases, subtasks }, null, 2),
        'utf8',
      ),
    };
  }

  private async loadStoredJudgeCases(
    testcaseBundleKey: string | null | undefined,
    cases: StoredProblemManifest['cases'],
  ): Promise<Array<{ input: string; output: string }>> {
    if (testcaseBundleKey) {
      try {
        return await this.loadStoredJudgeCasesFromBundle(
          testcaseBundleKey,
          cases,
        );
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
        input: await this.storage.getProblemText(testcase.inputKey),
        output: testcase.outputKey
          ? await this.storage.getProblemText(testcase.outputKey)
          : '',
      })),
    );
  }

  private async loadStoredJudgeCasesFromBundle(
    testcaseBundleKey: string,
    cases: StoredProblemManifest['cases'],
  ): Promise<Array<{ input: string; output: string }>> {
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
          input: await inputEntry.async('string'),
          output: outputEntry ? await outputEntry.async('string') : '',
        };
      }),
    );
  }

  async upsertJudgeData(
    problemNumber: number,
    actor: AuthenticatedUser | undefined,
    file: UploadedJudgeDataFile | undefined,
  ) {
    const problem = await this.getManageableProblem(problemNumber, actor);

    if (problem.judgeStrategy === JudgeStrategy.INTERACTIVE) {
      throw new BadRequestException(
        'Interactive judging is not supported in the current judge-data editor.',
      );
    }

    const parsed = parseJudgeDataUploadFile(file, problem.judgeStrategy);
    const latestRevision = await this.getLatestProblemJudgeRevision(problem.id);
    const revisionNumber = (latestRevision?.revisionNumber ?? 0) + 1;
    const revisionStorage = resolveProblemJudgeRevisionStorage(
      problem.number,
      revisionNumber,
    );
    const normalizedCases = normalizeJudgeCases(
      revisionStorage.casePrefix,
      parsed.cases,
      parsed.subtasks,
      problem.timeLimitMs,
      problem.memoryLimitKb,
    );
    const manifest = buildStoredProblemManifest(
      problem.number,
      problem.judgeStrategy,
      normalizedCases,
      parsed.subtasks,
      parsed.checker,
    );
    const bundle = await buildProblemBundle(manifest, normalizedCases);

    await Promise.all([
      this.storage.putProblemText(
        revisionStorage.bundleManifestKey,
        JSON.stringify(manifest, null, 2),
        'application/json; charset=utf-8',
      ),
      this.storage.putProblemBuffer(
        revisionStorage.testcaseBundleKey,
        bundle,
        'application/zip',
      ),
    ]);

    const createdRevision = await this.prisma.$transaction(async (tx) => {
      const revision = await tx.problemJudgeRevision.create({
        data: {
          problemId: problem.id,
          revisionNumber,
          status: ProblemJudgeRevisionStatus.BUILDING,
          strategy: problem.judgeStrategy,
          manifestSnapshot: manifest as Prisma.JsonObject,
          manifestHash: hashProblemManifest(manifest),
          checkerSpecHash: hashProblemChecker(parsed.checker),
          storageManifestKey: revisionStorage.bundleManifestKey,
          storageBundleKey: revisionStorage.testcaseBundleKey,
          assetPrefix: revisionStorage.assetPrefix,
          buildStartedAt: new Date(),
        },
      });

      await tx.problem.update({
        where: { id: problem.id },
        data: {
          judgeDataStatus:
            problem.activeJudgeRevisionId || problem.judgeDataStatus === ProblemJudgeDataStatus.READY
              ? undefined
              : ProblemJudgeDataStatus.BUILDING,
          verificationStatus: ProblemVerificationStatus.PENDING,
          verificationRequiredAt: new Date(),
          verifiedAt: null,
          verifiedSubmissionId: null,
          visibility:
            problem.visibility === ProblemVisibility.PUBLIC
              ? ProblemVisibility.DRAFT
              : undefined,
        },
      });

      return revision;
    });

    const prepared = await this.prepareJudgeRevision(createdRevision.id);
    this.assertPreparedJudgeRevisionSucceeded(prepared);
    const updated = await this.prisma.problem.findUniqueOrThrow({
      where: { id: problem.id },
      include: {
        createdBy: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
        activeJudgeRevision: {
          select: {
            revisionNumber: true,
          },
        },
        tags: {
          include: { tag: true },
        },
      },
    });

    return {
      problem: serializeProblem(updated, actor),
      judgeData: {
        status: judgeDataStatusFromRevisionStatus(prepared.revisionStatus),
        strategy: problem.judgeStrategy,
        duelEligible: updated.duelEligible,
        caseCount: normalizedCases.length,
        subtaskCount: parsed.subtasks.length,
        totalScore: parsed.subtasks.reduce(
          (total, subtask) => total + subtask.score,
          0,
        ),
        removedEmptyCaseCount: parsed.removedEmptyCaseCount,
        revisionId: prepared.revisionId,
        revisionNumber: prepared.revisionNumber,
        activeRevisionNumber: updated.activeJudgeRevision?.revisionNumber ?? null,
        buildError: prepared.buildError,
        checkerBuildId: prepared.checkerBuildId,
      },
    };
  }

  private assertPreparedJudgeRevisionSucceeded(
    prepared: PreparedJudgeRevisionResponse,
  ) {
    if (prepared.revisionStatus !== ProblemJudgeRevisionStatus.FAILED) {
      return;
    }

    const message =
      prepared.buildError?.trim() ||
      'Judge data could not be prepared. Check the custom checker and test case file.';

    throw new BadRequestException({
      message,
      buildError: prepared.buildError,
      revisionId: prepared.revisionId,
      revisionNumber: prepared.revisionNumber,
      checkerBuildId: prepared.checkerBuildId,
      checkerBuildStatus: prepared.checkerBuildStatus,
    });
  }

  private async resolveProblemTags(inputs: Array<string | number>) {
    const normalized = [
      ...new Set(inputs.map(normalizeProblemTagInput).filter(Boolean)),
    ];

    if (normalized.length === 0) {
      return [];
    }

    const numericIds = normalized
      .filter((tag) => /^\d+$/.test(tag))
      .map((tag) => Number(tag));
    const names = normalized.filter((tag) => !/^\d+$/.test(tag));

    const tags = await this.prisma.problemTag.findMany({
      where: {
        OR: [
          ...(numericIds.length > 0
            ? [
                {
                  id: {
                    in: numericIds,
                  },
                },
              ]
            : []),
          ...(names.length > 0
            ? names.map((name) => ({
                name: {
                  equals: name,
                  mode: 'insensitive' as const,
                },
              }))
            : []),
        ],
      },
    });

    const byId = new Map(tags.map((tag) => [String(tag.id), tag]));
    const byName = new Map(
      tags.map((tag) => [normalizeProblemTagNameLookup(tag.name), tag]),
    );
    const missing = normalized.filter(
      (tag) =>
        !byId.has(tag) && !byName.has(normalizeProblemTagNameLookup(tag)),
    );

    if (missing.length > 0) {
      throw new BadRequestException(
        `Unknown problem tags: ${missing.join(', ')}`,
      );
    }

    const resolved = normalized.map(
      (tag) => byId.get(tag) ?? byName.get(normalizeProblemTagNameLookup(tag))!,
    );
    const seenTagIds = new Set<number>();
    return resolved.filter((tag) => {
      if (seenTagIds.has(tag.id)) {
        return false;
      }
      seenTagIds.add(tag.id);
      return true;
    });
  }

  async uploadAsset(
    problemNumber: number,
    actor: AuthenticatedUser | undefined,
    file: UploadedImageFile | undefined,
  ) {
    const problem = await this.getManageableProblem(problemNumber, actor);

    if (!file) {
      throw new BadRequestException('Image file is required.');
    }

    const contentType = normalizeProblemAssetContentType(file.mimetype);
    if (!contentType) {
      throw new BadRequestException(
        'Only PNG, JPG, WEBP, GIF, and AVIF images are allowed.',
      );
    }

    const fileName = buildProblemAssetFileName(file.originalname, contentType);
    const storage = resolveProblemAssetStorage(problem);
    const assetKey = `${storage.assetPrefix}/${fileName}`;

    await this.storage.putProblemBuffer(assetKey, file.buffer, contentType);

    const url = buildProblemAssetUrl(problem.number, fileName);

    return {
      asset: {
        fileName,
        url,
        markdown: `![${buildProblemAssetAltText(file.originalname)}](${url})`,
      },
    };
  }

  async uploadDraftAsset(
    draftKey: string,
    actor: AuthenticatedUser | undefined,
    file: UploadedImageFile | undefined,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    assertProblemDraftAssetKey(draftKey);

    if (!file) {
      throw new BadRequestException('Image file is required.');
    }

    const contentType = normalizeProblemAssetContentType(file.mimetype);
    if (!contentType) {
      throw new BadRequestException(
        'Only PNG, JPG, WEBP, GIF, and AVIF images are allowed.',
      );
    }

    const fileName = buildProblemAssetFileName(file.originalname, contentType);
    const storage = resolveProblemDraftAssetStorage(actor.sub, draftKey);
    const assetKey = `${storage.assetPrefix}/${fileName}`;

    await this.storage.putProblemBuffer(assetKey, file.buffer, contentType);

    const url = buildProblemDraftAssetUrl(draftKey, fileName);

    return {
      asset: {
        fileName,
        url,
        markdown: `![${buildProblemAssetAltText(file.originalname)}](${url})`,
      },
    };
  }

  async getAsset(
    problemNumber: number,
    fileName: string,
    actor: AuthenticatedUser | undefined,
  ) {
    const problem = await this.getAssetReadableProblem(problemNumber, actor);
    const storage = resolveProblemAssetStorage(problem);
    const object = await this.storage.getProblemObject(
      `${storage.assetPrefix}/${fileName}`,
    );

    return {
      ...object,
      visibility: problem.visibility,
    };
  }

  async getDraftAsset(
    draftKey: string,
    fileName: string,
    actor: AuthenticatedUser | undefined,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    assertProblemDraftAssetKey(draftKey);

    const storage = resolveProblemDraftAssetStorage(actor.sub, draftKey);
    return this.storage.getProblemObject(`${storage.assetPrefix}/${fileName}`);
  }

  async updateDuelSettings(
    problemNumber: number,
    actor: AuthenticatedUser | undefined,
    dto: UpdateProblemDuelSettingsDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException(
        'Only administrators can update duel eligibility.',
      );
    }

    const problem = await this.prisma.problem.findFirst({
      where: { number: problemNumber, deletedAt: null },
      include: {
        createdBy: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
        tags: {
          include: { tag: true },
        },
      },
    });

    if (!problem) {
      throw new NotFoundException('Problem does not exist.');
    }

    const updated = await this.prisma.problem.update({
      where: { id: problem.id },
      data: {
        duelEligible: dto.duelEligible,
      },
      include: {
        createdBy: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
        tags: {
          include: { tag: true },
        },
      },
    });

    return {
      duelEligible: updated.duelEligible,
    };
  }

  async voteDifficulty(
    problemNumber: number,
    user: AuthenticatedUser | undefined,
    dto: VoteProblemDifficultyDto,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const problem = await this.getAccessibleProblem(problemNumber, user);
    const isAuthor = problem.createdById === user.sub;
    const solved = isAuthor
      ? { id: null }
      : await this.prisma.submission.findFirst({
          where: {
            problemId: problem.id,
            userId: user.sub,
            kind: SubmissionKind.NORMAL,
            verdict: SubmissionVerdict.ACCEPTED,
          },
          select: { id: true },
        });

    if (!solved) {
      throw new ForbiddenException(
        'You can vote on difficulty only after solving the problem.',
      );
    }

    const voteLimit = isAuthor
      ? getUnrestrictedDifficultyVoteLimit()
      : getDifficultyVoteLimit(await this.getUserProblemRankingScore(user.sub));

    if (dto.tierIndex > voteLimit.maxTierIndex) {
      throw new ForbiddenException(
        `Your current rank allows voting up to ${voteLimit.maxTierLabel}.`,
      );
    }

    const summary = await this.prisma.$transaction(async (tx) => {
      await tx.problemDifficultyVote.upsert({
        where: {
          userId_problemId: {
            userId: user.sub,
            problemId: problem.id,
          },
        },
        update: {
          tierIndex: dto.tierIndex,
        },
        create: {
          userId: user.sub,
          problemId: problem.id,
          tierIndex: dto.tierIndex,
        },
      });

      const aggregate = await tx.problemDifficultyVote.aggregate({
        where: { problemId: problem.id },
        _avg: { tierIndex: true },
        _count: { _all: true },
      });
      const averageValue =
        aggregate._avg.tierIndex === null
          ? null
          : Number(aggregate._avg.tierIndex);

      const roundedDifficulty = Math.max(
        0,
        Math.min(28, Math.round(averageValue ?? 0)),
      );

      await tx.problem.update({
        where: { id: problem.id },
        data: { difficulty: roundedDifficulty },
      });

      return {
        difficulty: roundedDifficulty,
        voteCount: aggregate._count._all,
        average: averageValue === null ? null : Number(averageValue.toFixed(2)),
      };
    });

    const scoring = getProblemScoring(summary.difficulty);

    return {
      problem: {
        ...serializeProblem(
          {
            ...problem,
            difficulty: summary.difficulty,
          },
          user,
        ),
        difficultyVoteCount: summary.voteCount,
        difficultyVoteAverage: summary.average,
        viewerDifficultyVote: dto.tierIndex,
        canVoteDifficulty: true,
        difficultyVoteMaxTierIndex: voteLimit.maxTierIndex,
        difficultyVoteMaxTierLabel: voteLimit.maxTierLabel,
      },
      vote: {
        tierIndex: dto.tierIndex,
        problemTier: scoring.problemTier,
        problemTierGroup: scoring.problemTierGroup,
        problemScore: scoring.problemScore,
        difficultyVoteCount: summary.voteCount,
        difficultyVoteAverage: summary.average,
      },
    };
  }

  async getNote(problemNumber: number, user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const problem = await this.getAccessibleProblem(problemNumber, user);
    const note = await this.prisma.problemNote.findUnique({
      where: {
        userId_problemId: {
          userId: user.sub,
          problemId: problem.id,
        },
      },
    });

    return {
      note: note
        ? {
            contentMd: note.contentMd,
            createdAt: note.createdAt,
            updatedAt: note.updatedAt,
          }
        : null,
    };
  }

  async upsertNote(
    problemNumber: number,
    user: AuthenticatedUser | undefined,
    dto: UpsertProblemNoteDto,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const problem = await this.getAccessibleProblem(problemNumber, user);
    const note = await this.prisma.problemNote.upsert({
      where: {
        userId_problemId: {
          userId: user.sub,
          problemId: problem.id,
        },
      },
      update: {
        contentMd: dto.contentMd,
      },
      create: {
        userId: user.sub,
        problemId: problem.id,
        contentMd: dto.contentMd,
      },
    });

    return {
      note: {
        contentMd: note.contentMd,
        createdAt: note.createdAt,
        updatedAt: note.updatedAt,
      },
    };
  }

  async deleteNote(problemNumber: number, user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const problem = await this.getAccessibleProblem(problemNumber, user);
    await this.prisma.problemNote.deleteMany({
      where: {
        userId: user.sub,
        problemId: problem.id,
      },
    });

    return { deleted: true };
  }

  async createBookmark(
    problemNumber: number,
    user: AuthenticatedUser | undefined,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const problem = await this.getAccessibleProblem(problemNumber, user);
    await this.prisma.problemBookmark.upsert({
      where: {
        userId_problemId: {
          userId: user.sub,
          problemId: problem.id,
        },
      },
      update: {},
      create: {
        userId: user.sub,
        problemId: problem.id,
      },
    });

    return { bookmarked: true };
  }

  async deleteBookmark(
    problemNumber: number,
    user: AuthenticatedUser | undefined,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const problem = await this.getAccessibleProblem(problemNumber, user);
    await this.prisma.problemBookmark.deleteMany({
      where: {
        userId: user.sub,
        problemId: problem.id,
      },
    });

    return { bookmarked: false };
  }

  private async getDifficultyVoteState(
    problemId: string,
    problemCreatedById: string,
    user?: AuthenticatedUser,
  ) {
    const isAuthor = !!user && problemCreatedById === user.sub;
    const [aggregate, viewerVote, solved] = await Promise.all([
      this.prisma.problemDifficultyVote.aggregate({
        where: { problemId },
        _avg: { tierIndex: true },
        _count: { _all: true },
      }),
      user
        ? this.prisma.problemDifficultyVote.findUnique({
            where: {
              userId_problemId: {
                userId: user.sub,
                problemId,
              },
            },
            select: { tierIndex: true },
          })
        : null,
      user && !isAuthor
        ? this.prisma.submission.findFirst({
            where: {
              problemId,
              userId: user.sub,
              kind: SubmissionKind.NORMAL,
              verdict: SubmissionVerdict.ACCEPTED,
            },
            select: { id: true },
          })
        : isAuthor
          ? { id: null }
          : null,
    ]);
    const averageValue =
      aggregate._avg.tierIndex === null
        ? null
        : Number(aggregate._avg.tierIndex);
    const voteLimit =
      user && solved
        ? isAuthor
          ? getUnrestrictedDifficultyVoteLimit()
          : getDifficultyVoteLimit(
              await this.getUserProblemRankingScore(user.sub),
            )
        : null;

    return {
      difficultyVoteCount: aggregate._count._all,
      difficultyVoteAverage:
        averageValue === null ? null : Number(averageValue.toFixed(2)),
      viewerDifficultyVote: viewerVote?.tierIndex ?? null,
      canVoteDifficulty: !!solved,
      difficultyVoteMaxTierIndex: voteLimit?.maxTierIndex ?? null,
      difficultyVoteMaxTierLabel: voteLimit?.maxTierLabel ?? null,
    };
  }

  async getDifficultyVoteOverview(
    problemNumber: number,
    user: AuthenticatedUser | undefined,
    query: Record<string, string | undefined>,
  ) {
    const problem = await this.getAccessibleProblem(problemNumber, user);
    const parsedPage = Number.parseInt(query.page ?? '1', 10);
    const parsedPageSize = Number.parseInt(query.pageSize ?? '10', 10);
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const pageSize =
      Number.isFinite(parsedPageSize) && parsedPageSize > 0
        ? Math.min(20, parsedPageSize)
        : 10;
    const skip = (page - 1) * pageSize;

    const [distributionRows, total, votes] = await Promise.all([
      this.prisma.problemDifficultyVote.groupBy({
        by: ['tierIndex'],
        where: { problemId: problem.id },
        _count: { _all: true },
      }),
      this.prisma.problemDifficultyVote.count({
        where: { problemId: problem.id },
      }),
      this.prisma.problemDifficultyVote.findMany({
        where: { problemId: problem.id },
        orderBy: [{ updatedAt: 'desc' }, { userId: 'asc' }],
        skip,
        take: pageSize,
        select: {
          tierIndex: true,
          updatedAt: true,
          user: {
            select: {
              handle: true,
              displayName: true,
            },
          },
        },
      }),
    ]);

    const scale = getProblemTierScale();
    const distributionMap = new Map(
      distributionRows.map((row) => [row.tierIndex, row._count._all]),
    );

    return {
      distribution: scale.map((tier) => ({
        tierIndex: tier.index,
        label: tier.label,
        family: tier.family,
        count: distributionMap.get(tier.index) ?? 0,
      })),
      items: votes.map((vote) => {
        const tier = getProblemTierMeta(vote.tierIndex);
        return {
          user: vote.user,
          tierIndex: vote.tierIndex,
          tierLabel: tier.label,
          tierFamily: tier.family,
          updatedAt: vote.updatedAt,
        };
      }),
      pagination: {
        page,
        pageSize,
        total,
      },
    };
  }

  private async getUserProblemRankingScore(userId: string) {
    const problemScoreCase = buildProblemScoreCase('p."difficulty"');
    const [result] = await this.prisma.$queryRaw<Array<{ score: number }>>(
      Prisma.sql`
        WITH solved AS (
          SELECT DISTINCT
            s."problemId",
            p."difficulty",
            ${problemScoreCase} AS "problemScore"
          FROM "Submission" s
          INNER JOIN "Problem" p ON p."id" = s."problemId"
          WHERE s."userId" = ${userId}
            AND s."kind" = 'NORMAL'
            AND s."verdict" = 'ACCEPTED'
            AND p."visibility" = 'PUBLIC'
            AND p."difficulty" IS NOT NULL
            AND p."createdById" <> s."userId"
        ),
        ranked AS (
          SELECT
            solved."problemId",
            solved."difficulty",
            solved."problemScore",
            ROW_NUMBER() OVER (
              ORDER BY solved."problemScore" DESC, solved."difficulty" DESC, solved."problemId" ASC
            ) AS "problemRank"
          FROM solved
        )
        SELECT
          ROUND(
            COALESCE(
              SUM(
                ranked."problemScore" * POWER(ranked."problemRank", ${RANK_WEIGHT_EXPONENT})
              ) FILTER (WHERE ranked."problemRank" <= ${RANKED_PROBLEM_LIMIT}),
              0
            )
          )::int AS "score"
        FROM ranked
      `,
    );

    return Number(result?.score ?? 0);
  }

  private async getProblemShortCodeRankingState(
    problemId: string,
    page = 1,
    pageSize = 20,
    hardCap = 100,
    languageKey?: string,
    currentUser?: AuthenticatedUser,
  ) {
    type ProblemRankingRow = {
      id: string;
      languageKey: string;
      runtimeMs: number | null;
      memoryKb: number | null;
      sourceLength: number;
      submittedAt: Date;
      handle: string;
      displayName: string;
      excludeFromSubmissionStatus: boolean;
    };

    const safePage = Math.max(1, page);
    const safePageSize = Math.min(50, Math.max(1, pageSize));
    const cappedTotal = Math.max(0, hardCap);
    const offset = (safePage - 1) * safePageSize;
    const remaining = Math.max(0, cappedTotal - offset);
    const take = Math.min(safePageSize, remaining);
    const languageFilter = languageKey
      ? Prisma.sql`AND submissions."languageKey" = ${languageKey}`
      : Prisma.empty;
    const userVisibilityFilter =
      buildSubmissionStatusUserVisibilitySql(currentUser);
    const canSeeHiddenUserMarker = isStaffProblemViewer(currentUser);

    const [countRows, rows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ count: number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS "count"
        FROM (
          SELECT DISTINCT ON (submissions."userId")
            submissions."userId"
          FROM "Submission" submissions
          WHERE submissions."problemId" = ${problemId}
            AND submissions."kind" = CAST(${SubmissionKind.NORMAL} AS "SubmissionKind")
            AND submissions."verdict" = CAST(${SubmissionVerdict.ACCEPTED} AS "SubmissionVerdict")
            AND submissions."sourceLength" > 0
            AND submissions."userId" <> (
              SELECT "createdById"
              FROM "Problem"
              WHERE "id" = ${problemId}
            )
            ${languageFilter}
          ORDER BY
            submissions."userId",
            submissions."sourceLength" ASC,
            submissions."runtimeMs" ASC NULLS LAST,
            submissions."memoryKb" ASC NULLS LAST,
            submissions."submittedAt" ASC,
            submissions."id" ASC
        ) ranked
        INNER JOIN "User" users
          ON users."id" = ranked."userId"
        WHERE users."role" = CAST(${UserRole.USER} AS "UserRole")
          ${userVisibilityFilter}
      `),
      take > 0
        ? this.prisma.$queryRaw<ProblemRankingRow[]>(Prisma.sql`
      SELECT
        ranked."id",
        ranked."languageKey",
        ranked."runtimeMs",
        ranked."memoryKb",
        ranked."sourceLength",
        ranked."submittedAt",
        users."handle",
        users."displayName",
        users."excludeFromSubmissionStatus"
      FROM (
        SELECT DISTINCT ON (submissions."userId")
          submissions."id",
          submissions."userId",
          submissions."languageKey",
          submissions."runtimeMs",
          submissions."memoryKb",
          submissions."sourceLength",
          submissions."submittedAt"
        FROM "Submission" submissions
        WHERE submissions."problemId" = ${problemId}
          AND submissions."kind" = CAST(${SubmissionKind.NORMAL} AS "SubmissionKind")
          AND submissions."verdict" = CAST(${SubmissionVerdict.ACCEPTED} AS "SubmissionVerdict")
          AND submissions."sourceLength" > 0
          AND submissions."userId" <> (
            SELECT "createdById"
            FROM "Problem"
            WHERE "id" = ${problemId}
          )
          ${languageFilter}
        ORDER BY
          submissions."userId",
          submissions."sourceLength" ASC,
          submissions."runtimeMs" ASC NULLS LAST,
          submissions."memoryKb" ASC NULLS LAST,
          submissions."submittedAt" ASC,
          submissions."id" ASC
      ) ranked
      INNER JOIN "User" users
        ON users."id" = ranked."userId"
      WHERE users."role" = CAST(${UserRole.USER} AS "UserRole")
        ${userVisibilityFilter}
      ORDER BY
        ranked."sourceLength" ASC,
        ranked."runtimeMs" ASC NULLS LAST,
        ranked."memoryKb" ASC NULLS LAST,
        ranked."submittedAt" ASC,
        ranked."id" ASC
      LIMIT ${take}
      OFFSET ${offset}
    `)
        : Promise.resolve([]),
    ]);

    const total = Math.min(cappedTotal, countRows[0]?.count ?? 0);

    return {
      items: rows.map((entry, index) => ({
        rank: offset + index + 1,
        id: entry.id,
        languageKey: entry.languageKey,
        runtimeMs: entry.runtimeMs,
        memoryKb: entry.memoryKb,
        sourceLength: entry.sourceLength,
        submittedAt: entry.submittedAt,
        user: {
          handle: entry.handle,
          displayName: entry.displayName,
          excludeFromSubmissionStatus:
            canSeeHiddenUserMarker && entry.excludeFromSubmissionStatus,
        },
      })),
      pagination: {
        page: safePage,
        pageSize: safePageSize,
        total,
      },
    };
  }

  private async getProblemSolvedUsersState(
    problemId: string,
    page = 1,
    pageSize = 20,
    languageKey?: string,
    sort: ProblemSolvedSort = 'time',
    currentUser?: AuthenticatedUser,
  ) {
    type ProblemSolvedUserRow = {
      id: string;
      languageKey: string;
      runtimeMs: number | null;
      memoryKb: number | null;
      sourceLength: number;
      submittedAt: Date;
      handle: string;
      displayName: string;
      excludeFromSubmissionStatus: boolean;
    };

    const safePage = Math.max(1, page);
    const safePageSize = Math.min(50, Math.max(1, pageSize));
    const offset = (safePage - 1) * safePageSize;
    const languageFilter = languageKey
      ? Prisma.sql`AND submissions."languageKey" = ${languageKey}`
      : Prisma.empty;
    const userVisibilityFilter =
      buildSubmissionStatusUserVisibilitySql(currentUser);
    const canSeeHiddenUserMarker = isStaffProblemViewer(currentUser);
    const distinctOrder = getProblemSolvedDistinctOrder(sort);
    const rankingOrder = getProblemSolvedRankingOrder(sort);

    const [countRows, rows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ count: number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS "count"
        FROM (
          SELECT DISTINCT ON (submissions."userId")
            submissions."userId"
          FROM "Submission" submissions
          WHERE submissions."problemId" = ${problemId}
            AND submissions."kind" = CAST(${SubmissionKind.NORMAL} AS "SubmissionKind")
            AND submissions."verdict" = CAST(${SubmissionVerdict.ACCEPTED} AS "SubmissionVerdict")
            AND submissions."userId" <> (
              SELECT "createdById"
              FROM "Problem"
              WHERE "id" = ${problemId}
            )
            ${languageFilter}
          ORDER BY
            submissions."userId",
            ${distinctOrder}
        ) solved
        INNER JOIN "User" users
          ON users."id" = solved."userId"
        WHERE users."role" = CAST(${UserRole.USER} AS "UserRole")
          ${userVisibilityFilter}
      `),
      this.prisma.$queryRaw<ProblemSolvedUserRow[]>(Prisma.sql`
        SELECT
          ranked."id",
          ranked."languageKey",
          ranked."runtimeMs",
          ranked."memoryKb",
          ranked."sourceLength",
          ranked."submittedAt",
          users."handle",
          users."displayName",
          users."excludeFromSubmissionStatus"
        FROM (
          SELECT DISTINCT ON (submissions."userId")
            submissions."id",
            submissions."userId",
            submissions."languageKey",
            submissions."runtimeMs",
            submissions."memoryKb",
            submissions."sourceLength",
            submissions."submittedAt"
          FROM "Submission" submissions
          WHERE submissions."problemId" = ${problemId}
            AND submissions."kind" = CAST(${SubmissionKind.NORMAL} AS "SubmissionKind")
            AND submissions."verdict" = CAST(${SubmissionVerdict.ACCEPTED} AS "SubmissionVerdict")
            AND submissions."userId" <> (
              SELECT "createdById"
              FROM "Problem"
              WHERE "id" = ${problemId}
            )
            ${languageFilter}
          ORDER BY
            submissions."userId",
            ${distinctOrder}
        ) ranked
        INNER JOIN "User" users
          ON users."id" = ranked."userId"
        WHERE users."role" = CAST(${UserRole.USER} AS "UserRole")
          ${userVisibilityFilter}
        ORDER BY
          ${rankingOrder}
        LIMIT ${safePageSize}
        OFFSET ${offset}
      `),
    ]);

    const total = countRows[0]?.count ?? 0;

    return {
      items: rows.map((entry, index) => ({
        rank: offset + index + 1,
        id: entry.id,
        languageKey: entry.languageKey,
        runtimeMs: entry.runtimeMs,
        memoryKb: entry.memoryKb,
        sourceLength: entry.sourceLength,
        submittedAt: entry.submittedAt,
        user: {
          handle: entry.handle,
          displayName: entry.displayName,
          excludeFromSubmissionStatus:
            canSeeHiddenUserMarker && entry.excludeFromSubmissionStatus,
        },
      })),
      pagination: {
        page: safePage,
        pageSize: safePageSize,
        total,
      },
    };
  }

  private async acquireProblemCreateLock(
    key: string,
    token: string,
  ): Promise<void> {
    const startedAt = Date.now();

    while (Date.now() - startedAt < 5000) {
      const acquired = await this.redis.acquireLock(key, token, 30000);
      if (acquired) {
        return;
      }

      await delayProblemCreateLock(100);
    }

    throw new HttpException(
      'Another problem creation request is already being processed. Please try again.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private async getManageableProblem(
    problemNumber: number,
    actor: AuthenticatedUser | undefined,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const problem = await this.prisma.problem.findFirst({
      where: { number: problemNumber, deletedAt: null },
      select: {
        id: true,
        number: true,
        createdById: true,
        duelEligible: true,
        visibility: true,
        judgeDataStatus: true,
        verificationStatus: true,
        judgeStrategy: true,
        timeLimitMs: true,
        memoryLimitKb: true,
        bundleManifestKey: true,
        testcaseBundleKey: true,
        assetPrefix: true,
        activeJudgeRevisionId: true,
        activeJudgeRevision: {
          select: {
            revisionNumber: true,
          },
        },
      },
    });

    if (!problem) {
      throw new NotFoundException('Problem does not exist.');
    }

    const canManage =
      problem.createdById === actor.sub ||
      actor.role === UserRole.ADMIN ||
      actor.role === UserRole.MODERATOR;

    if (!canManage) {
      throw new ForbiddenException(
        'You do not have permission to manage this problem.',
      );
    }

    return problem;
  }

  private async getLatestProblemJudgeRevision(problemId: string) {
    const revision = await this.prisma.problemJudgeRevision.findFirst({
      where: { problemId },
      orderBy: { revisionNumber: 'desc' },
      select: {
        id: true,
        revisionNumber: true,
        status: true,
        buildError: true,
        checkerBuildId: true,
        manifestSnapshot: true,
        storageManifestKey: true,
        storageBundleKey: true,
      },
    });

    if (!revision) {
      return null;
    }

    return {
      ...revision,
      manifestSnapshot: revision.manifestSnapshot as StoredProblemManifest,
    } satisfies ProblemJudgeRevisionSummary;
  }

  private async migrateDraftAssetsForCreate(
    problemNumber: number,
    userId: string,
    draftKey: string,
    dto: UpsertProblemDto,
  ) {
    assertProblemDraftAssetKey(draftKey);

    const statementMd = dto.statementMd ?? '';
    const inputSpecMd = dto.inputSpecMd ?? '';
    const outputSpecMd = dto.outputSpecMd ?? '';
    const constraintMd = dto.constraintMd ?? undefined;
    const hintMd = dto.hintMd ?? undefined;
    const examples = dto.examples?.map((example) => ({ ...example })) ?? [];

    const values = [
      statementMd,
      inputSpecMd,
      outputSpecMd,
      constraintMd ?? '',
      hintMd ?? '',
      ...examples.map((example) => example.explanation ?? ''),
    ];
    const fileNames = extractProblemDraftAssetFileNames(values, draftKey);

    if (fileNames.length === 0) {
      return null;
    }

    const sourceStorage = resolveProblemDraftAssetStorage(userId, draftKey);
    const targetStorage = resolveProblemStorage(problemNumber);
    const replacements = new Map<string, string>();
    const sourceKeys: string[] = [];
    const targetKeys: string[] = [];

    for (const fileName of fileNames) {
      const sourceKey = `${sourceStorage.assetPrefix}/${fileName}`;
      const targetKey = `${targetStorage.assetPrefix}/${fileName}`;
      const object = await this.storage.getProblemObject(sourceKey);

      await this.storage.putProblemBuffer(
        targetKey,
        object.body,
        object.contentType,
      );

      replacements.set(
        buildProblemDraftAssetUrl(draftKey, fileName),
        buildProblemAssetUrl(problemNumber, fileName),
      );
      sourceKeys.push(sourceKey);
      targetKeys.push(targetKey);
    }

    return {
      statementMd: replaceProblemDraftAssetUrls(statementMd, replacements),
      inputSpecMd: replaceProblemDraftAssetUrls(inputSpecMd, replacements),
      outputSpecMd: replaceProblemDraftAssetUrls(outputSpecMd, replacements),
      constraintMd:
        constraintMd === undefined
          ? undefined
          : replaceProblemDraftAssetUrls(constraintMd, replacements),
      hintMd:
        hintMd === undefined
          ? undefined
          : replaceProblemDraftAssetUrls(hintMd, replacements),
      examples: examples.map((example) => ({
        ...example,
        explanation: example.explanation
          ? replaceProblemDraftAssetUrls(example.explanation, replacements)
          : example.explanation,
      })),
      sourceKeys,
      targetKeys,
    };
  }

  private async getAssetReadableProblem(
    problemNumber: number,
    user?: AuthenticatedUser,
  ) {
    const problem = await this.prisma.problem.findFirst({
      where: { number: problemNumber, deletedAt: null },
      select: {
        id: true,
        number: true,
        createdById: true,
        visibility: true,
        assetPrefix: true,
        ...(user
          ? {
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
            }
          : {}),
      },
    });

    if (!problem) {
      throw new NotFoundException('Problem does not exist.');
    }

    if (!canViewPrivateProblem(problem, user)) {
      throw new NotFoundException('Problem does not exist.');
    }

    return problem;
  }

  private async syncProblemToJudgeBackend(problemNumber: number) {
    const syncUrl = `${stripTrailingSlash(apiConfig.urls.orchestrator)}/internal/problems/${problemNumber}/sync-domjudge`;

    try {
      const response = await fetch(syncUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-token': apiConfig.internalServiceToken,
        },
      });

      if (!response.ok) {
        const responseBody = await response.text();
        this.logger.error(
          `Problem DOMjudge sync failed with ${response.status} for problem #${problemNumber}. url=${syncUrl} body=${truncateForLog(responseBody)}`,
        );
        throw new BadGatewayException(
          'Failed to sync problem to judge backend.',
        );
      }

      return (await response.json()) as {
        synced: boolean;
        skipped?: boolean;
        problemId?: string | null;
        syncHash?: string;
      };
    } catch (error) {
      if (error instanceof BadGatewayException) {
        throw error;
      }

      this.logger.error(
        `Problem DOMjudge sync request threw for problem #${problemNumber}. url=${syncUrl} error=${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw new BadGatewayException('Failed to sync problem to judge backend.');
    }
  }

  private async prepareJudgeRevision(revisionId: string) {
    const prepareUrl = `${stripTrailingSlash(apiConfig.urls.orchestrator)}/internal/problem-judge-revisions/${revisionId}/prepare`;

    try {
      const response = await fetch(prepareUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-token': apiConfig.internalServiceToken,
        },
      });

      if (!response.ok) {
        const responseBody = await response.text();
        this.logger.error(
          `Judge revision prepare failed with ${response.status} for revision ${revisionId}. url=${prepareUrl} body=${truncateForLog(responseBody)}`,
        );
        throw new BadGatewayException(
          'Failed to prepare judge revision on judge backend.',
        );
      }

      return (await response.json()) as PreparedJudgeRevisionResponse;
    } catch (error) {
      if (error instanceof BadGatewayException) {
        throw error;
      }

      this.logger.error(
        `Judge revision prepare request threw for revision ${revisionId}. url=${prepareUrl} error=${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw new BadGatewayException(
        'Failed to prepare judge revision on judge backend.',
      );
    }
  }

  async rejudge(number: number, user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }
    if (user.role !== UserRole.ADMIN && user.role !== UserRole.MODERATOR) {
      throw new ForbiddenException(
        'Admin or moderator permission is required.',
      );
    }

    const problem = await this.prisma.problem.findFirst({
      where: { number, deletedAt: null },
      select: { id: true, number: true },
    });
    if (!problem) {
      throw new NotFoundException('Problem does not exist.');
    }

    return this.createAndDispatchProblemRejudgeTask({
      problemId: problem.id,
      problemNumber: problem.number,
      createdById: user.sub,
      reason: `Manual problem rejudge requested for problem ${problem.number}.`,
    });
  }

  private async createAndDispatchProblemRejudgeTask(input: {
    problemId: string;
    problemNumber: number;
    createdById: string;
    reason: string;
  }) {
    const task = await this.prisma.rejudgeTask.create({
      data: {
        createdById: input.createdById,
        problemId: input.problemId,
        reason: input.reason,
      },
    });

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
      const dispatch = (await response.json().catch(() => null)) as unknown;
      const updatedTask = await this.prisma.rejudgeTask.findUnique({
        where: { id: task.id },
      });
      return { task: updatedTask ?? task, dispatch };
    } catch (error) {
      if (error instanceof BadGatewayException) {
        throw error;
      }
      await this.prisma.rejudgeTask.update({
        where: { id: task.id },
        data: { status: RejudgeTaskStatus.FAILED, finishedAt: new Date() },
      });
      this.logger.error(
        `Failed to dispatch problem rejudge for problem #${input.problemNumber}. task=${task.id} error=${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw new BadGatewayException('Failed to dispatch rejudge task.');
    }
  }

  private async getAccessibleProblem(
    problemNumber: number,
    user?: AuthenticatedUser,
  ) {
    return this.getAccessibleProblemByWhere({ number: problemNumber }, user);
  }

  private async getAccessibleProblemByWhere(
    where: Prisma.ProblemWhereInput,
    user?: AuthenticatedUser,
  ) {
    const problem = await this.prisma.problem.findFirst({
      where: { ...where, deletedAt: null },
      include: {
        createdBy: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
        ...(user
          ? {
              bookmarks: {
                where: {
                  userId: user.sub,
                },
                select: {
                  userId: true,
                },
                take: 1,
              },
              submissions: {
                where: {
                  userId: user.sub,
                  kind: SubmissionKind.NORMAL,
                  verdict: SubmissionVerdict.ACCEPTED,
                },
                select: {
                  id: true,
                },
                take: 1,
              },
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
            }
          : {}),
        tags: {
          include: { tag: true },
        },
      },
    });

    if (!problem) {
      throw new NotFoundException('Problem does not exist.');
    }

    if (!canViewPrivateProblem(problem, user)) {
      throw new NotFoundException('Problem does not exist.');
    }

    return problem;
  }
}

@Controller()
export class ProblemsController {
  constructor(private readonly problemsService: ProblemsService) {}

  @Public()
  @Get('problems')
  async list(
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.list(query, user);
  }

  @Get('problems/random')
  async randomUnsolved(
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.randomUnsolved(query, user);
  }

  @Public()
  @Get('problems/track/:track/:trackNumber')
  async detailByTrackNumber(
    @Param('track') trackParam: string,
    @Param('trackNumber') trackNumberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.detailByTrackNumber(
      parseProblemTrackFilter(trackParam),
      parseProblemNumber(trackNumberParam),
      user,
    );
  }

  @Public()
  @Get('problems/:number')
  async detail(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.detail(parseProblemNumber(numberParam), user);
  }

  @Public()
  @Get('problems/:number/shortcode')
  async listShortCodeRanking(
    @Param('number') numberParam: string,
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.listShortCodeRanking(
      parseProblemNumber(numberParam),
      query,
      user,
    );
  }

  @Public()
  @Get('problems/:number/solved')
  async listSolvedUsers(
    @Param('number') numberParam: string,
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.listSolvedUsers(
      parseProblemNumber(numberParam),
      query,
      user,
    );
  }

  @Public()
  @Get('problems/:number/ranking')
  async listRanking(
    @Param('number') numberParam: string,
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.listRanking(
      parseProblemNumber(numberParam),
      query,
      user,
    );
  }

  @Post('problems/:number/difficulty-vote')
  async voteDifficulty(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: VoteProblemDifficultyDto,
  ) {
    return this.problemsService.voteDifficulty(
      parseProblemNumber(numberParam),
      user,
      dto,
    );
  }

  @Get('problems/:number/judge-data')
  async getJudgeData(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.getJudgeData(
      parseProblemNumber(numberParam),
      user,
    );
  }

  @Get('problems/:number/judge-data/download')
  async downloadJudgeData(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Res() response: Response,
  ) {
    const file = await this.problemsService.downloadJudgeData(
      parseProblemNumber(numberParam),
      user,
    );
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName}"`,
    );
    response.send(file.body);
  }

  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 256 * 1024 * 1024,
        files: 1,
      },
    }),
  )
  @Patch('problems/:number/judge-data')
  async upsertJudgeData(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @UploadedFile() file: UploadedJudgeDataFile | undefined,
  ) {
    return this.problemsService.upsertJudgeData(
      parseProblemNumber(numberParam),
      user,
      file,
    );
  }

  @Public()
  @Get('problems/:number/difficulty-votes')
  async getDifficultyVoteOverview(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: Record<string, string | undefined>,
  ) {
    return this.problemsService.getDifficultyVoteOverview(
      parseProblemNumber(numberParam),
      user,
      query,
    );
  }

  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 8 * 1024 * 1024,
      },
    }),
  )
  @Post('problems/:number/assets')
  async uploadAsset(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @UploadedFile() file: UploadedImageFile | undefined,
  ) {
    return this.problemsService.uploadAsset(
      parseProblemNumber(numberParam),
      user,
      file,
    );
  }

  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 8 * 1024 * 1024,
      },
    }),
  )
  @Post('problem-drafts/:draftKey/assets')
  async uploadDraftAsset(
    @Param('draftKey') draftKey: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @UploadedFile() file: UploadedImageFile | undefined,
  ) {
    return this.problemsService.uploadDraftAsset(draftKey, user, file);
  }

  @Public()
  @Get('problems/:number/assets/:filename')
  async getAsset(
    @Param('number') numberParam: string,
    @Param('filename') fileName: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Res() response: Response,
  ) {
    const asset = await this.problemsService.getAsset(
      parseProblemNumber(numberParam),
      fileName,
      user,
    );
    response.setHeader('Content-Type', asset.contentType);
    response.setHeader(
      'Cache-Control',
      asset.visibility === ProblemVisibility.PUBLIC
        ? 'public, max-age=300'
        : 'private, no-store',
    );
    response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    response.send(asset.body);
  }

  @Get('problem-drafts/:draftKey/assets/:filename')
  async getDraftAsset(
    @Param('draftKey') draftKey: string,
    @Param('filename') fileName: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Res() response: Response,
  ) {
    const asset = await this.problemsService.getDraftAsset(
      draftKey,
      fileName,
      user,
    );
    response.setHeader('Content-Type', asset.contentType);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    response.send(asset.body);
  }

  @Roles('ADMIN')
  @Patch('admin/problems/:number/duel-settings')
  async updateDuelSettings(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateProblemDuelSettingsDto,
  ) {
    return this.problemsService.updateDuelSettings(
      parseProblemNumber(numberParam),
      user,
      dto,
    );
  }

  @Roles('ADMIN', 'MODERATOR')
  @Post('admin/problems/:number/rejudge')
  async rejudge(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.rejudge(parseProblemNumber(numberParam), user);
  }

  @Get('problems/:number/note')
  async getNote(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.getNote(parseProblemNumber(numberParam), user);
  }

  @Patch('problems/:number/note')
  async upsertNote(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpsertProblemNoteDto,
  ) {
    return this.problemsService.upsertNote(
      parseProblemNumber(numberParam),
      user,
      dto,
    );
  }

  @Delete('problems/:number/note')
  async deleteNote(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.deleteNote(
      parseProblemNumber(numberParam),
      user,
    );
  }

  @Post('problems/:number/bookmark')
  async createBookmark(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.createBookmark(
      parseProblemNumber(numberParam),
      user,
    );
  }

  @Delete('problems/:number/bookmark')
  async deleteBookmark(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.deleteBookmark(
      parseProblemNumber(numberParam),
      user,
    );
  }

  @Public()
  @Get('problem-tags')
  async listTags(@Query() query: Record<string, string | undefined>) {
    return this.problemsService.listTags(query);
  }

  @Roles('ADMIN')
  @Post('problem-tags')
  async createTag(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateProblemTagDto,
  ) {
    return this.problemsService.createTag(user, dto);
  }

  @Roles('ADMIN')
  @Patch('problem-tags/:id')
  async updateTag(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateProblemTagDto,
  ) {
    return this.problemsService.updateTag(user, parseProblemTagId(id), dto);
  }

  @Roles('ADMIN')
  @Delete('problem-tags/:id')
  async deleteTag(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.deleteTag(user, parseProblemTagId(id));
  }

  @Post('problems')
  async create(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpsertProblemDto,
  ) {
    return this.problemsService.create(user, dto);
  }

  @Patch('problems/:number')
  async update(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateProblemDto,
  ) {
    return this.problemsService.update(
      parseProblemNumber(numberParam),
      user,
      dto,
    );
  }

  @Roles('ADMIN')
  @Delete('problems/:number')
  async delete(
    @Param('number') numberParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.problemsService.delete(parseProblemNumber(numberParam), user);
  }
}

function serializeProblem(
  problem: {
    id: string;
    number: number;
    track: ProblemTrack;
    trackNumber: number;
    judgeType: ProblemJudgeType;
    createdById: string;
    firstPublishedAt: Date | null;
    title: string;
    difficulty: number | null;
    visibility: ProblemVisibility;
    judgeDataStatus: ProblemJudgeDataStatus;
    verificationStatus: ProblemVerificationStatus;
    verifiedAt: Date | null;
    verifiedSubmissionId: string | null;
    judgeStrategy: JudgeStrategy;
    summary: string | null;
    statementMd: string;
    inputSpecMd: string;
    outputSpecMd: string;
    constraintMd: string | null;
    constraints: string[];
    examplesJson?: Prisma.JsonValue | null;
    hintMd: string | null;
    source: string | null;
    timeLimitMs: number;
    memoryLimitKb: number;
    outputLimitKb: number;
    acceptedCount: number;
    submissionCount: number;
    createdAt: Date;
    updatedAt: Date;
    createdBy?: { id: string; handle: string; displayName: string } | null;
    bookmarks?: Array<{ userId: string }>;
    submissions?: Array<{ id: string }>;
    tags: Array<{ tag: { id: number; name: string; color: string } }>;
  },
  user?: AuthenticatedUser,
) {
  const examples = normalizeExamples(problem.examplesJson);
  const scoring = getProblemScoring(problem.difficulty);

  return {
    id: problem.id,
    number: problem.number,
    track: problem.track,
    trackNumber: problem.trackNumber,
    judgeType: problem.judgeType,
    title: problem.title,
    difficulty: problem.difficulty,
    problemTier: scoring.problemTier,
    problemTierGroup: scoring.problemTierGroup,
    problemScore: scoring.problemScore,
    visibility: problem.visibility,
    judgeDataStatus: problem.judgeDataStatus,
    verificationStatus: problem.verificationStatus,
    verifiedAt: problem.verifiedAt,
    judgeStrategy: problem.judgeStrategy,
    summary: problem.summary,
    description: problem.statementMd,
    inputDescription: problem.inputSpecMd,
    outputDescription: problem.outputSpecMd,
    statementMd: problem.statementMd,
    inputSpecMd: problem.inputSpecMd,
    outputSpecMd: problem.outputSpecMd,
    constraintMd: problem.constraintMd,
    constraints: problem.constraints,
    categories: problem.tags.map(({ tag }) => tag.name),
    examples,
    hintMd: problem.hintMd,
    source: problem.source,
    timeLimitMs: problem.timeLimitMs,
    memoryLimitKb: problem.memoryLimitKb,
    timeLimit:
      problem.timeLimitMs % 1000 === 0
        ? `${problem.timeLimitMs / 1000}초`
        : `${problem.timeLimitMs}ms`,
    memoryLimit: `${Math.floor(problem.memoryLimitKb / 1024)}MB`,
    outputLimitKb: problem.outputLimitKb,
    acceptedCount: problem.acceptedCount,
    submissionCount: problem.submissionCount,
    createdAt: problem.createdAt,
    updatedAt: problem.updatedAt,
    createdBy: problem.createdBy,
    isSolvedByMe:
      !!user &&
      (problem.createdById === user.sub || !!problem.submissions?.length),
    isBookmarkedByMe: !!user && !!problem.bookmarks?.length,
    canEdit:
      !!user &&
      (problem.createdById === user.sub ||
        user.role === UserRole.ADMIN ||
        user.role === UserRole.MODERATOR),
    canDelete:
      !!user &&
      (user.role === UserRole.ADMIN ||
        (problem.createdById === user.sub &&
          problem.firstPublishedAt === null)),
    tags: problem.tags.map(({ tag }) => tag),
  };
}

function getUnrestrictedDifficultyVoteLimit() {
  const maxTierIndex = getProblemTierScale().length - 1;
  return {
    maxTierIndex,
    maxTierLabel: getProblemTierMeta(maxTierIndex).label,
  };
}

function parseProblemSort(
  value: string | undefined,
  onlyMine: boolean,
  _track: ProblemTrack,
): Prisma.ProblemOrderByWithRelationInput[] {
  const numberOrderField = 'trackNumber';
  switch (value) {
    case 'number_desc':
      return [buildProblemNumberOrder(numberOrderField, 'desc')];
    case 'newest':
      return [
        { createdAt: 'desc' },
        buildProblemNumberOrder(numberOrderField, 'desc'),
      ];
    case 'updated':
      return [
        { updatedAt: 'desc' },
        buildProblemNumberOrder(numberOrderField, 'desc'),
      ];
    case 'difficulty_asc':
      return [
        { difficulty: 'asc' },
        buildProblemNumberOrder(numberOrderField, 'asc'),
      ];
    case 'difficulty_desc':
      return [
        { difficulty: 'desc' },
        buildProblemNumberOrder(numberOrderField, 'asc'),
      ];
    case 'submissions_desc':
      return [
        { submissionCount: 'desc' },
        buildProblemNumberOrder(numberOrderField, 'asc'),
      ];
    case 'accepted_desc':
      return [
        { acceptedCount: 'desc' },
        buildProblemNumberOrder(numberOrderField, 'asc'),
      ];
    case 'title_asc':
      return [
        { title: 'asc' },
        buildProblemNumberOrder(numberOrderField, 'asc'),
      ];
    case 'number_asc':
      return [buildProblemNumberOrder(numberOrderField, 'asc')];
    default:
      return onlyMine
        ? [{ updatedAt: 'desc' }]
        : [buildProblemNumberOrder(numberOrderField, 'asc')];
  }
}

function buildProblemNumberOrder(
  field: 'number' | 'trackNumber',
  direction: Prisma.SortOrder,
): Prisma.ProblemOrderByWithRelationInput {
  return field === 'trackNumber'
    ? { trackNumber: direction }
    : { number: direction };
}

function findNextAvailableProblemNumber(problems: Array<{ number: number }>) {
  let nextNumber = 1;

  for (const problem of problems) {
    if (problem.number < nextNumber) {
      continue;
    }

    if (problem.number === nextNumber) {
      nextNumber += 1;
      continue;
    }

    if (problem.number > nextNumber) {
      break;
    }
  }

  return nextNumber;
}

function findNextAvailableProblemTrackNumber(
  problems: Array<{ trackNumber: number }>,
) {
  let nextNumber = 1;

  for (const problem of problems) {
    if (problem.trackNumber < nextNumber) {
      continue;
    }

    if (problem.trackNumber === nextNumber) {
      nextNumber += 1;
      continue;
    }

    if (problem.trackNumber > nextNumber) {
      break;
    }
  }

  return nextNumber;
}

function findNextAvailableProblemTagId(tags: Array<{ id: number }>) {
  let nextId = 1;

  for (const tag of tags) {
    if (tag.id < nextId) {
      continue;
    }

    if (tag.id === nextId) {
      nextId += 1;
      continue;
    }

    if (tag.id > nextId) {
      break;
    }
  }

  return nextId;
}

function normalizeProblemUniqueConstraintError(error: unknown) {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    const targets = Array.isArray(error.meta?.target)
      ? error.meta.target.map((item) => String(item))
      : [];

    if (targets.includes('number')) {
      throw new ConflictException('Problem number is already in use.');
    }

    if (targets.includes('track') && targets.includes('trackNumber')) {
      throw new ConflictException('Problem track number is already in use.');
    }

    if (targets.includes('title')) {
      throw new ConflictException('Problem title is already in use.');
    }
  }

  throw error;
}

function parseProblemNumber(value: string) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new NotFoundException('Problem does not exist.');
  }
  return parsed;
}

function parseProblemTrackFilter(value: string | undefined) {
  const normalized = value?.trim().toUpperCase();
  if (!normalized) {
    return ProblemTrack.ALGORITHM;
  }
  if (normalized === ProblemTrack.ALGORITHM) {
    return ProblemTrack.ALGORITHM;
  }
  if (normalized === ProblemTrack.AI_ML || normalized === 'AI') {
    return ProblemTrack.AI_ML;
  }
  throw new BadRequestException('Invalid problem track.');
}

function parseOptionalDifficultyIndex(value: string | undefined) {
  const normalized = value?.trim();
  if (!normalized) {
    return undefined;
  }

  const parsed = Number(normalized);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 28) {
    throw new BadRequestException('Invalid difficulty tier.');
  }
  return parsed;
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

function parseProblemTagId(value: string) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new NotFoundException('Problem tag not found.');
  }
  return parsed;
}

function parseOptionalProblemTagId(value: string | undefined) {
  const normalized = value?.trim();
  if (!normalized) {
    return undefined;
  }

  const parsed = Number(normalized);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new BadRequestException('Invalid problem tag id.');
  }
  return parsed;
}

function normalizeProblemTagInput(value: string | number) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? String(value) : '';
  }

  return value.trim();
}

function normalizeProblemTagNameLookup(value: string) {
  return value.trim().toLowerCase();
}

function normalizeProblemTagSearchLookup(value: string) {
  return value.replace(/\s+/g, '').trim().toLowerCase();
}

const problemTagNameCollator = new Intl.Collator('ko-KR', {
  numeric: true,
  sensitivity: 'base',
});

function compareProblemTags(
  left: { id: number; name: string; _count: { problems: number } },
  right: { id: number; name: string; _count: { problems: number } },
  sort: string | undefined,
) {
  if (sort === 'popular') {
    const countDiff = right._count.problems - left._count.problems;
    if (countDiff !== 0) {
      return countDiff;
    }
  }

  const nameDiff = problemTagNameCollator.compare(left.name, right.name);
  return nameDiff || left.id - right.id;
}

function parseProblemLanguageKey(value: string | undefined) {
  const normalized = value?.trim();
  if (!normalized || normalized === 'all') {
    return undefined;
  }

  if (
    !SUPPORTED_LANGUAGE_KEYS.includes(
      normalized as (typeof SUPPORTED_LANGUAGE_KEYS)[number],
    )
  ) {
    throw new BadRequestException('Unsupported language.');
  }

  return normalized;
}

type ProblemSolvedSort = 'time' | 'memory' | 'submitted_at';

function parseProblemSolvedSort(value: string | undefined): ProblemSolvedSort {
  switch (value?.trim()) {
    case 'memory':
      return 'memory';
    case 'submitted_at':
    case 'solved_at':
      return 'submitted_at';
    case 'runtime':
    case 'time':
    default:
      return 'time';
  }
}

function getProblemSolvedDistinctOrder(sort: ProblemSolvedSort) {
  switch (sort) {
    case 'memory':
      return Prisma.sql`
        submissions."memoryKb" ASC NULLS LAST,
        submissions."runtimeMs" ASC NULLS LAST,
        submissions."submittedAt" ASC,
        submissions."id" ASC
      `;
    case 'submitted_at':
      return Prisma.sql`
        submissions."submittedAt" ASC,
        submissions."runtimeMs" ASC NULLS LAST,
        submissions."memoryKb" ASC NULLS LAST,
        submissions."id" ASC
      `;
    case 'time':
    default:
      return Prisma.sql`
        submissions."runtimeMs" ASC NULLS LAST,
        submissions."memoryKb" ASC NULLS LAST,
        submissions."submittedAt" ASC,
        submissions."id" ASC
      `;
  }
}

function getProblemSolvedRankingOrder(sort: ProblemSolvedSort) {
  switch (sort) {
    case 'memory':
      return Prisma.sql`
        ranked."memoryKb" ASC NULLS LAST,
        ranked."runtimeMs" ASC NULLS LAST,
        ranked."submittedAt" ASC,
        ranked."id" ASC
      `;
    case 'submitted_at':
      return Prisma.sql`
        ranked."submittedAt" ASC,
        ranked."runtimeMs" ASC NULLS LAST,
        ranked."memoryKb" ASC NULLS LAST,
        ranked."id" ASC
      `;
    case 'time':
    default:
      return Prisma.sql`
        ranked."runtimeMs" ASC NULLS LAST,
        ranked."memoryKb" ASC NULLS LAST,
        ranked."submittedAt" ASC,
        ranked."id" ASC
      `;
  }
}

function normalizeExamples(
  value: Prisma.JsonValue | ProblemExampleInput[] | undefined | null,
) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return [];
    }

    const candidate = entry as Record<string, unknown>;
    const input = typeof candidate.input === 'string' ? candidate.input : '';
    const output = typeof candidate.output === 'string' ? candidate.output : '';
    const explanation =
      typeof candidate.explanation === 'string'
        ? candidate.explanation
        : undefined;

    return [{ input, output, explanation }];
  });
}

function doesProblemUpdateInvalidateVerification(
  existing: {
    judgeType: ProblemJudgeType;
    judgeStrategy: JudgeStrategy;
    timeLimitMs: number;
    memoryLimitKb: number;
    outputLimitKb: number;
  },
  dto: UpdateProblemDto,
) {
  return (
    hasChangedValue(dto.judgeType, existing.judgeType) ||
    hasChangedValue(dto.judgeStrategy, existing.judgeStrategy) ||
    hasChangedValue(dto.timeLimitMs, existing.timeLimitMs) ||
    hasChangedValue(dto.memoryLimitKb, existing.memoryLimitKb) ||
    hasChangedValue(dto.outputLimitKb, existing.outputLimitKb)
  );
}

function hasChangedValue<T>(nextValue: T | undefined, currentValue: T) {
  return nextValue !== undefined && nextValue !== currentValue;
}

function hasChangedNullableString(
  nextValue: string | undefined,
  currentValue: string | null,
) {
  return nextValue !== undefined && nextValue !== (currentValue ?? undefined);
}

function hasChangedStringArray(
  nextValue: string[] | undefined,
  currentValue: string[],
) {
  if (nextValue === undefined) {
    return false;
  }

  return JSON.stringify(nextValue) !== JSON.stringify(currentValue);
}

function hasChangedExamples(
  nextValue: ProblemExampleInput[] | undefined,
  currentValue: Prisma.JsonValue | null | undefined,
) {
  if (nextValue === undefined) {
    return false;
  }

  return (
    JSON.stringify(normalizeExamples(nextValue)) !==
    JSON.stringify(normalizeExamples(currentValue))
  );
}

function slugifyTag(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function resolveProblemStorage(problemNumber: number) {
  const baseKey = `problems/${problemNumber}`;

  return {
    bundleManifestKey: `${baseKey}/manifest.json`,
    testcaseBundleKey: `${baseKey}/bundle.zip`,
    assetPrefix: `assets/${baseKey}`,
  };
}

function resolveProblemJudgeRevisionStorage(
  problemNumber: number,
  revisionNumber: number,
) {
  const baseKey = `problems/${problemNumber}/judge-revisions/${revisionNumber}`;

  return {
    bundleManifestKey: `${baseKey}/manifest.json`,
    testcaseBundleKey: `${baseKey}/bundle.zip`,
    casePrefix: `${baseKey}/cases`,
    assetPrefix: `assets/${baseKey}`,
  };
}

function resolveStoredProblemAssetPrefix(problem: {
  number: number;
  assetPrefix?: string | null;
}) {
  return (
    problem.assetPrefix ?? resolveProblemStorage(problem.number).assetPrefix
  );
}

function hashProblemManifest(manifest: StoredProblemManifest) {
  return createHash('sha256')
    .update(JSON.stringify(manifest), 'utf8')
    .digest('hex');
}

function hashProblemChecker(checker: ProblemCheckerInput) {
  if (checker.type !== 'custom') {
    return null;
  }

  return createHash('sha256')
    .update(
      JSON.stringify({
        policy: checker.policy,
        languageKey: checker.languageKey,
        sourceCode: checker.sourceCode,
      }),
      'utf8',
    )
    .digest('hex');
}

function judgeDataStatusFromRevisionStatus(
  status: ProblemJudgeRevisionStatus,
): ProblemJudgeDataStatus {
  switch (status) {
    case ProblemJudgeRevisionStatus.READY:
      return ProblemJudgeDataStatus.READY;
    case ProblemJudgeRevisionStatus.FAILED:
      return ProblemJudgeDataStatus.FAILED;
    default:
      return ProblemJudgeDataStatus.BUILDING;
  }
}

function resolveProblemAssetStorage(problem: {
  number: number;
  assetPrefix?: string | null;
}) {
  return {
    assetPrefix: resolveStoredProblemAssetPrefix(problem),
  };
}

function resolveProblemDraftAssetStorage(userId: string, draftKey: string) {
  return {
    assetPrefix: `assets/problem-drafts/${userId}/${draftKey}`,
  };
}

function normalizeProblemAssetContentType(mimeType: string) {
  if (mimeType === 'image/png') {
    return 'image/png';
  }

  if (mimeType === 'image/jpeg') {
    return 'image/jpeg';
  }

  if (mimeType === 'image/webp') {
    return 'image/webp';
  }

  if (mimeType === 'image/gif') {
    return 'image/gif';
  }

  if (mimeType === 'image/avif') {
    return 'image/avif';
  }

  return null;
}

function buildProblemAssetFileName(originalName: string, contentType: string) {
  const extension = getProblemAssetExtension(contentType);
  const baseName = originalName.replace(/\.[^.]+$/, '');
  const slug = baseName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const prefix = slug || 'image';

  return `${Date.now()}-${randomUUID().slice(0, 8)}-${prefix}.${extension}`;
}

function buildProblemAssetAltText(originalName: string) {
  const value = sanitizeMarkdownAltText(originalName.replace(/\.[^.]+$/, ''));
  return value || 'image';
}

function sanitizeMarkdownAltText(value: string) {
  return value
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/g, ' ')
    .replace(/[!()[\]`\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getProblemAssetExtension(contentType: string) {
  if (contentType === 'image/png') {
    return 'png';
  }

  if (contentType === 'image/webp') {
    return 'webp';
  }

  if (contentType === 'image/gif') {
    return 'gif';
  }

  if (contentType === 'image/avif') {
    return 'avif';
  }

  return 'jpg';
}

function buildProblemAssetUrl(problemNumber: number, fileName: string) {
  const baseUrl = apiConfig.urls.api.replace(/\/$/, '');
  return `${baseUrl}/problems/${problemNumber}/assets/${encodeURIComponent(fileName)}`;
}

function buildProblemDraftAssetUrl(draftKey: string, fileName: string) {
  const baseUrl = apiConfig.urls.api.replace(/\/$/, '');
  return `${baseUrl}/problem-drafts/${encodeURIComponent(draftKey)}/assets/${encodeURIComponent(fileName)}`;
}

function assertProblemDraftAssetKey(draftKey: string) {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(draftKey)) {
    throw new BadRequestException('Invalid draft asset key.');
  }
}

function extractProblemDraftAssetFileNames(values: string[], draftKey: string) {
  const prefix = escapeRegExp(buildProblemDraftAssetUrl(draftKey, ''));
  const pattern = new RegExp(`${prefix}([^\\s)"]+)`, 'g');
  const fileNames = new Set<string>();

  for (const value of values) {
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(value)) !== null) {
      fileNames.add(decodeURIComponent(match[1]));
    }
  }

  return [...fileNames];
}

function replaceProblemDraftAssetUrls(
  value: string,
  replacements: Map<string, string>,
) {
  let nextValue = value;

  for (const [from, to] of replacements) {
    nextValue = nextValue.split(from).join(to);
  }

  return nextValue;
}

function remapProblemAssetUrlsForRenumber(
  previousProblemNumber: number,
  nextProblemNumber: number,
  statementMd: string,
  inputSpecMd: string,
  outputSpecMd: string,
  constraintMd: string | null,
  hintMd: string | null,
  examples: ProblemExampleInput[],
) {
  return {
    statementMd: replaceProblemAssetUrlsForRenumber(
      statementMd,
      previousProblemNumber,
      nextProblemNumber,
    ),
    inputSpecMd: replaceProblemAssetUrlsForRenumber(
      inputSpecMd,
      previousProblemNumber,
      nextProblemNumber,
    ),
    outputSpecMd: replaceProblemAssetUrlsForRenumber(
      outputSpecMd,
      previousProblemNumber,
      nextProblemNumber,
    ),
    constraintMd:
      constraintMd === null
        ? null
        : replaceProblemAssetUrlsForRenumber(
            constraintMd,
            previousProblemNumber,
            nextProblemNumber,
          ),
    hintMd:
      hintMd === null
        ? null
        : replaceProblemAssetUrlsForRenumber(
            hintMd,
            previousProblemNumber,
            nextProblemNumber,
          ),
    examples: examples.map((example) => ({
      ...example,
      explanation:
        example.explanation === undefined
          ? undefined
          : replaceProblemAssetUrlsForRenumber(
              example.explanation,
              previousProblemNumber,
              nextProblemNumber,
            ),
    })),
  };
}

function replaceProblemAssetUrlsForRenumber(
  value: string,
  previousProblemNumber: number,
  nextProblemNumber: number,
) {
  const prefix = escapeRegExp(buildProblemAssetUrl(previousProblemNumber, ''));
  const pattern = new RegExp(`${prefix}([^\\s)\"]+)`, 'g');

  return value.replace(pattern, (_, encodedFileName: string) =>
    buildProblemAssetUrl(
      nextProblemNumber,
      safeDecodeProblemAssetFileName(encodedFileName),
    ),
  );
}

function safeDecodeProblemAssetFileName(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function canViewPrivateProblem(
  problem: {
    visibility: ProblemVisibility;
    createdById: string;
    groupProblemAccessGrants?: Array<{ id: string }>;
  },
  user?: AuthenticatedUser,
) {
  if (problem.visibility === ProblemVisibility.PUBLIC) {
    return true;
  }
  if (!user) {
    return false;
  }
  return (
    problem.createdById === user.sub ||
    user.role === UserRole.ADMIN ||
    user.role === UserRole.MODERATOR ||
    !!problem.groupProblemAccessGrants?.length
  );
}

function assertSupportedProblemVisibility(visibility: ProblemVisibility) {
  if (
    visibility !== ProblemVisibility.DRAFT &&
    visibility !== ProblemVisibility.PUBLIC
  ) {
    throw new BadRequestException(
      '문제는 비공개 초안 또는 공개만 사용할 수 있습니다.',
    );
  }
}

function delayProblemCreateLock(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type JudgeEditorCase = {
  input: string;
  output: string;
  score: number;
  timeLimitMs?: number;
  memoryLimitKb?: number;
};

type StoredProblemManifest = {
  version: number;
  strategy: JudgeStrategy;
  checker?: ProblemCheckerInput;
  cases: Array<{
    index: number;
    inputKey: string;
    outputKey: string;
    score: number;
    timeLimitMs?: number;
    memoryLimitKb?: number;
  }>;
  subtasks?: Array<{
    index: number;
    title?: string;
    score: number;
    caseIndexes: number[];
  }>;
};

type ProblemJudgeRevisionSummary = {
  id: string;
  revisionNumber: number;
  status: ProblemJudgeRevisionStatus;
  buildError: string | null;
  checkerBuildId: string | null;
  manifestSnapshot: StoredProblemManifest;
  storageManifestKey: string;
  storageBundleKey: string;
};

type PreparedJudgeRevisionResponse = {
  revisionId: string;
  revisionNumber: number;
  revisionStatus: ProblemJudgeRevisionStatus;
  activated: boolean;
  checkerBuildId: string | null;
  checkerBuildStatus: CheckerBuildStatus | null;
  buildError: string | null;
};

type StoredJudgeCase = JudgeEditorCase & {
  index: number;
  inputKey: string;
  outputKey: string;
};

function parseJudgeDataUploadFile(
  file: UploadedJudgeDataFile | undefined,
  strategy: JudgeStrategy,
): {
  cases: ParsedProblemJudgeCaseInput[];
  subtasks: UpsertProblemJudgeSubtaskInput[];
  checker: ProblemCheckerInput;
  removedEmptyCaseCount: number;
} {
  if (!file?.buffer?.length) {
    throw new BadRequestException('A test case JSON file is required.');
  }

  let payload: UpsertProblemJudgeDataPayload;
  try {
    payload = JSON.parse(
      file.buffer.toString('utf8').replace(/^\uFEFF/, ''),
    ) as UpsertProblemJudgeDataPayload;
  } catch {
    throw new BadRequestException('The test case file must be valid JSON.');
  }

  if (
    !payload ||
    typeof payload !== 'object' ||
    !Array.isArray(payload.cases)
  ) {
    throw new BadRequestException(
      'The test case file must contain a cases array.',
    );
  }

  if (payload.cases.length > 200) {
    throw new BadRequestException('You can upload up to 200 test cases.');
  }

  const cases = payload.cases.map((candidate, index) => ({
    ...normalizeUploadedJudgeCase(candidate, index),
    originalIndex: index + 1,
  }));
  const nonEmptyCases = cases.filter((testcase) => {
    const input = testcase.input ?? '';
    const output = testcase.output ?? '';
    return input.length > 0 || output.length > 0;
  });
  const originalToNormalizedIndex = new Map(
    nonEmptyCases.map((testcase, index) => [testcase.originalIndex, index + 1]),
  );
  const subtasks = normalizeUploadedJudgeSubtasks(
    payload.subtasks,
    payload.cases.length,
    nonEmptyCases.length,
    originalToNormalizedIndex,
  );
  const checker = normalizeUploadedProblemChecker(payload.checker, strategy);

  return {
    cases: nonEmptyCases,
    subtasks,
    checker,
    removedEmptyCaseCount: cases.length - nonEmptyCases.length,
  };
}

function normalizeUploadedJudgeCase(
  candidate: unknown,
  index: number,
): UpsertProblemJudgeCaseInput {
  if (!candidate || typeof candidate !== 'object') {
    throw new BadRequestException(`Case ${index + 1} must be an object.`);
  }

  const input = (candidate as { input?: unknown }).input;
  const output = (candidate as { output?: unknown }).output;

  if (input != null && typeof input !== 'string') {
    throw new BadRequestException(`Case ${index + 1} input must be a string.`);
  }
  if (output != null && typeof output !== 'string') {
    throw new BadRequestException(`Case ${index + 1} output must be a string.`);
  }

  return {
    input: typeof input === 'string' ? input : '',
    output: typeof output === 'string' ? output : '',
  };
}

function normalizeUploadedProblemChecker(
  candidate: unknown,
  strategy: JudgeStrategy,
): ProblemCheckerInput {
  if (candidate === undefined || candidate === null) {
    if (strategy === JudgeStrategy.SPECIAL) {
      throw new BadRequestException(
        'SPECIAL problems require checker.type = custom.',
      );
    }
    return defaultProblemChecker();
  }
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    throw new BadRequestException('checker must be an object when provided.');
  }

  const type = (candidate as { type?: unknown }).type;
  if (type === undefined || type === null || type === 'default') {
    if (strategy === JudgeStrategy.SPECIAL) {
      throw new BadRequestException(
        'SPECIAL problems require checker.type = custom.',
      );
    }
    return defaultProblemChecker();
  }
  if (type === 'custom' || type === 'special') {
    if (strategy !== JudgeStrategy.SPECIAL) {
      throw new BadRequestException(
        'checker.type = custom can only be used with SPECIAL judging.',
      );
    }

    const languageKey = normalizeCheckerLanguageKey(
      (candidate as { languageKey?: unknown; language?: unknown }).languageKey ??
        (candidate as { language?: unknown }).language,
    );
    const sourceCode = normalizeCheckerSourceCode(
      (candidate as { sourceCode?: unknown; source?: unknown }).sourceCode ??
        (candidate as { source?: unknown }).source,
    );

    return {
      type: 'custom',
      policy: 'loj-special-v1',
      languageKey,
      sourceCode,
    };
  }
  if (strategy === JudgeStrategy.SPECIAL) {
    throw new BadRequestException(
      'SPECIAL problems require checker.type = custom.',
    );
  }
  if (type !== 'numeric') {
    throw new BadRequestException(
      'checker.type must be default, numeric, or custom.',
    );
  }

  const absEps = normalizeCheckerEps(
    (candidate as { absEps?: unknown; absoluteEps?: unknown }).absEps ??
      (candidate as { absoluteEps?: unknown }).absoluteEps,
    'checker.absEps',
  );
  const relEps = normalizeCheckerEps(
    (candidate as { relEps?: unknown; relativeEps?: unknown }).relEps ??
      (candidate as { relativeEps?: unknown }).relativeEps,
    'checker.relEps',
  );

  if (absEps === 0 && relEps === 0) {
    throw new BadRequestException(
      'checker.absEps and checker.relEps cannot both be 0.',
    );
  }

  return {
    type: 'numeric',
    policy: 'loj-numeric-v1',
    absEps,
    relEps,
  };
}

function normalizeCheckerLanguageKey(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new BadRequestException('checker.languageKey is required.');
  }
  const languageKey = value.trim();
  if (!(SUPPORTED_LANGUAGE_KEYS as readonly string[]).includes(languageKey)) {
    throw new BadRequestException(
      `checker.languageKey is not supported: ${languageKey}`,
    );
  }
  return languageKey;
}

function normalizeCheckerSourceCode(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new BadRequestException('checker.sourceCode is required.');
  }
  if (Buffer.byteLength(value, 'utf8') > 512 * 1024) {
    throw new BadRequestException('checker.sourceCode must be at most 512KB.');
  }
  return value.replace(/\r\n/g, '\n');
}

function normalizeProblemSourceInput(value: string | undefined) {
  if (value === undefined) {
    return undefined;
  }

  const normalized = value.trim();
  return normalized ? normalized : null;
}

function defaultProblemChecker(): ProblemDefaultCheckerInput {
  return {
    type: 'default',
    policy: 'loj-default-v1',
  };
}

function normalizeCheckerEps(value: unknown, label: string) {
  const normalized = value === undefined || value === null ? 1e-6 : value;
  if (
    typeof normalized !== 'number' ||
    !Number.isFinite(normalized) ||
    normalized < 0 ||
    normalized > 1
  ) {
    throw new BadRequestException(
      `${label} must be a finite number between 0 and 1.`,
    );
  }
  return normalized;
}

function normalizeUploadedJudgeSubtasks(
  candidate: unknown,
  uploadedCaseCount: number,
  normalizedCaseCount: number,
  originalToNormalizedIndex: Map<number, number>,
): UpsertProblemJudgeSubtaskInput[] {
  if (normalizedCaseCount === 0) {
    return [];
  }

  if (candidate === undefined || candidate === null) {
    return [
      {
        index: 1,
        title: '전체',
        score: 100,
        caseIndexes: Array.from(
          { length: normalizedCaseCount },
          (_, index) => index + 1,
        ),
      },
    ];
  }

  if (!Array.isArray(candidate)) {
    throw new BadRequestException('subtasks must be an array when provided.');
  }
  if (candidate.length === 0) {
    throw new BadRequestException(
      'subtasks must contain at least one subtask.',
    );
  }

  const seenCaseIndexes = new Map<number, number>();
  const subtasks = candidate.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new BadRequestException(`Subtask ${index + 1} must be an object.`);
    }

    const score = normalizePositiveInteger(
      (item as { score?: unknown }).score,
      `Subtask ${index + 1} score`,
    );
    const rawTitle =
      (item as { title?: unknown }).title ?? (item as { name?: unknown }).name;
    const title =
      typeof rawTitle === 'string' && rawTitle.trim()
        ? rawTitle.trim().slice(0, 100)
        : undefined;
    const rawCaseIndexes =
      (item as { caseIndexes?: unknown }).caseIndexes ??
      (item as { caseIndices?: unknown }).caseIndices ??
      (item as { cases?: unknown }).cases;

    if (!Array.isArray(rawCaseIndexes) || rawCaseIndexes.length === 0) {
      throw new BadRequestException(
        `Subtask ${index + 1} must contain a non-empty cases or caseIndexes array.`,
      );
    }

    const caseIndexes = expandUploadedSubtaskCases(
      rawCaseIndexes,
      `Subtask ${index + 1}`,
    ).map((originalCaseIndex) => {
      if (originalCaseIndex > uploadedCaseCount) {
        throw new BadRequestException(
          `Subtask ${index + 1} references case ${originalCaseIndex}, but only ${uploadedCaseCount} cases were uploaded.`,
        );
      }

      const normalizedCaseIndex =
        originalToNormalizedIndex.get(originalCaseIndex);
      if (!normalizedCaseIndex) {
        throw new BadRequestException(
          `Subtask ${index + 1} references empty removed case ${originalCaseIndex}.`,
        );
      }

      const previousSubtaskIndex = seenCaseIndexes.get(normalizedCaseIndex);
      if (previousSubtaskIndex !== undefined) {
        throw new BadRequestException(
          `Case ${originalCaseIndex} is assigned to both subtask ${previousSubtaskIndex} and subtask ${index + 1}.`,
        );
      }
      seenCaseIndexes.set(normalizedCaseIndex, index + 1);
      return normalizedCaseIndex;
    });

    return {
      index: index + 1,
      title,
      score,
      caseIndexes,
    };
  });

  const missingCaseIndex = Array.from(
    { length: normalizedCaseCount },
    (_, index) => index + 1,
  ).find((caseIndex) => !seenCaseIndexes.has(caseIndex));
  if (missingCaseIndex) {
    throw new BadRequestException(
      `Case ${missingCaseIndex} is not assigned to any subtask.`,
    );
  }

  return subtasks;
}

function expandUploadedSubtaskCases(values: unknown[], label: string) {
  const expanded: number[] = [];
  for (const [index, value] of values.entries()) {
    expanded.push(
      ...expandUploadedSubtaskCaseRef(value, `${label} case ${index + 1}`),
    );
  }
  return expanded;
}

function expandUploadedSubtaskCaseRef(value: unknown, label: string) {
  if (typeof value === 'string') {
    const rangeMatch = value.trim().match(/^(\d+)\s*(?:-|\.\.)\s*(\d+)$/);
    if (rangeMatch) {
      return expandCaseRange(
        normalizePositiveInteger(rangeMatch[1], `${label} range start`),
        normalizePositiveInteger(rangeMatch[2], `${label} range end`),
        label,
      );
    }
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const from =
      (value as { from?: unknown }).from ??
      (value as { start?: unknown }).start ??
      (value as { begin?: unknown }).begin;
    const to =
      (value as { to?: unknown }).to ??
      (value as { end?: unknown }).end ??
      (value as { stop?: unknown }).stop;
    if (from !== undefined || to !== undefined) {
      return expandCaseRange(
        normalizePositiveInteger(from, `${label} range start`),
        normalizePositiveInteger(to, `${label} range end`),
        label,
      );
    }
  }

  return [normalizePositiveInteger(value, label)];
}

function expandCaseRange(start: number, end: number, label: string) {
  if (end < start) {
    throw new BadRequestException(
      `${label} range end must be greater than or equal to start.`,
    );
  }
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function normalizePositiveInteger(value: unknown, label: string) {
  const normalized =
    typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (
    typeof normalized !== 'number' ||
    !Number.isSafeInteger(normalized) ||
    normalized < 1
  ) {
    throw new BadRequestException(`${label} must be a positive integer.`);
  }
  return normalized;
}

function normalizeJudgeCases(
  casePrefix: string,
  cases: ParsedProblemJudgeCaseInput[],
  subtasks: UpsertProblemJudgeSubtaskInput[],
  defaultTimeLimitMs: number,
  defaultMemoryLimitKb: number,
): StoredJudgeCase[] {
  const nonEmptyCases = cases.filter((testcase) => {
    const input = testcase.input ?? '';
    const output = testcase.output ?? '';
    return input.length > 0 || output.length > 0;
  });
  if (nonEmptyCases.length === 0) {
    throw new BadRequestException(
      'At least one non-empty judge case is required.',
    );
  }
  const representativeScores = buildRepresentativeCaseScores(
    subtasks,
    nonEmptyCases.length,
  );

  return nonEmptyCases.map((testcase, index) => ({
    index: index + 1,
    input: testcase.input ?? '',
    output: testcase.output ?? '',
    score: representativeScores.get(index + 1) ?? 0,
    timeLimitMs: defaultTimeLimitMs,
    memoryLimitKb: defaultMemoryLimitKb,
    inputKey: `${casePrefix}/${index + 1}.in`,
    outputKey: `${casePrefix}/${index + 1}.out`,
  }));
}

function buildRepresentativeCaseScores(
  subtasks: UpsertProblemJudgeSubtaskInput[],
  caseCount: number,
) {
  const scores = new Map<number, number>();
  for (const subtask of subtasks) {
    const representativeCaseIndex =
      [...subtask.caseIndexes]
        .filter((caseIndex) => caseIndex >= 1 && caseIndex <= caseCount)
        .sort((left, right) => left - right)
        .at(-1) ?? subtask.caseIndexes.at(-1);
    if (representativeCaseIndex) {
      scores.set(
        representativeCaseIndex,
        (scores.get(representativeCaseIndex) ?? 0) + subtask.score,
      );
    }
  }
  return scores;
}

function normalizeStoredManifestSubtasks(
  manifest: StoredProblemManifest,
): UpsertProblemJudgeSubtaskInput[] {
  const validCaseIndexes = new Set(
    manifest.cases.map((testcase) => testcase.index),
  );
  const subtasks: UpsertProblemJudgeSubtaskInput[] = Array.isArray(
    manifest.subtasks,
  )
    ? manifest.subtasks
        .map((subtask, index): UpsertProblemJudgeSubtaskInput | null => {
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
        })
        .filter(
          (subtask): subtask is UpsertProblemJudgeSubtaskInput =>
            subtask !== null,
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

function normalizeStoredProblemChecker(
  checker: StoredProblemManifest['checker'] | undefined,
): ProblemCheckerInput {
  if (!checker) {
    return defaultProblemChecker();
  }
  if (checker.type === 'numeric') {
    return {
      type: 'numeric',
      policy: 'loj-numeric-v1',
      absEps: normalizeStoredCheckerEps(checker.absEps),
      relEps: normalizeStoredCheckerEps(checker.relEps),
    };
  }
  if (
    checker.type === 'custom' &&
    typeof checker.languageKey === 'string' &&
    typeof checker.sourceCode === 'string'
  ) {
    return {
      type: 'custom',
      policy: 'loj-special-v1',
      languageKey: checker.languageKey,
      sourceCode: checker.sourceCode,
    };
  }
  return defaultProblemChecker();
}

function buildSubmissionStatusUserVisibilitySql(user?: AuthenticatedUser) {
  if (isStaffProblemViewer(user)) {
    return Prisma.empty;
  }

  if (user) {
    return Prisma.sql`AND (users."excludeFromSubmissionStatus" = false OR users."id" = ${user.sub})`;
  }

  return Prisma.sql`AND users."excludeFromSubmissionStatus" = false`;
}

async function syncUsersSubmissionStatsAfterProblemDelete(
  tx: Prisma.TransactionClient,
  userIds: string[],
) {
  const uniqueUserIds = Array.from(new Set(userIds));

  await Promise.all(
    uniqueUserIds.map(async (userId) => {
      const [submissionCount, acceptedCount, solvedProblems] =
        await Promise.all([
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
        ]);

      await tx.user.update({
        where: { id: userId },
        data: {
          submissionCount,
          acceptedCount,
          solvedCount: solvedProblems.length,
        },
      });
    }),
  );
}

function isStaffProblemViewer(user?: AuthenticatedUser) {
  return (
    !!user &&
    (user.role === UserRole.ADMIN || user.role === UserRole.MODERATOR)
  );
}

function normalizeStoredCheckerEps(value: unknown) {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
    ? value
    : 1e-6;
}

function buildStoredProblemManifest(
  problemNumber: number,
  strategy: JudgeStrategy,
  cases: StoredJudgeCase[],
  subtasks: UpsertProblemJudgeSubtaskInput[],
  checker: ProblemCheckerInput,
): StoredProblemManifest {
  const manifest: StoredProblemManifest = {
    version: 2,
    strategy,
    cases: cases.map((testcase) => ({
      index: testcase.index,
      inputKey: testcase.inputKey,
      outputKey: testcase.outputKey,
      score: testcase.score,
      timeLimitMs: testcase.timeLimitMs,
      memoryLimitKb: testcase.memoryLimitKb,
    })),
    subtasks: subtasks.map((subtask) => ({
      index: subtask.index,
      title: subtask.title,
      score: subtask.score,
      caseIndexes: [...subtask.caseIndexes],
    })),
  };
  if (checker.type !== 'default') {
    manifest.checker = checker;
  }
  return manifest;
}

async function buildProblemBundle(
  manifest: StoredProblemManifest,
  cases: StoredJudgeCase[],
) {
  const bundle = new JSZip();
  bundle.file('manifest.json', JSON.stringify(manifest, null, 2));

  for (const testcase of cases) {
    bundle.file(`cases/${testcase.index}.in`, testcase.input);
    bundle.file(`cases/${testcase.index}.out`, testcase.output);
  }

  return bundle.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });
}
