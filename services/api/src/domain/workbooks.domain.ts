import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ProblemTrack,
  ProblemVisibility,
  Prisma,
  SubmissionKind,
  SubmissionVerdict,
  UserRole,
  WorkbookVisibility,
} from '@prisma/client';
import { IsArray, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, Public, type AuthenticatedUser } from '../common/auth';
import { MainPrismaService } from '../common/prisma.service';
import { getProblemScoring } from './scoring';

class CreateWorkbookDto {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsEnum(WorkbookVisibility)
  visibility!: WorkbookVisibility;

  @IsOptional()
  @IsString()
  groupSlug?: string;

  @IsArray()
  problems!: Array<{
    problemNumber: number;
    order: number;
  }>;
}

class UpdateWorkbookDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(WorkbookVisibility)
  visibility?: WorkbookVisibility;

  @IsOptional()
  @IsString()
  groupSlug?: string;

  @IsOptional()
  @IsArray()
  problems?: Array<{
    problemNumber: number;
    order: number;
  }>;
}

@Injectable()
export class WorkbooksService {
  constructor(private readonly prisma: MainPrismaService) {}

  private async nextWorkbookId(tx: Prisma.TransactionClient) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(42424201)`;
    const workbooks = await tx.workbook.findMany({
      select: { id: true },
      orderBy: { id: 'asc' },
    });

    let nextId = 1;
    for (const workbook of workbooks) {
      if (workbook.id === nextId) {
        nextId += 1;
      } else if (workbook.id > nextId) {
        break;
      }
    }

    return nextId;
  }

  async list(
    query: Record<string, string | undefined>,
    user?: AuthenticatedUser,
  ) {
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize ?? '20')));
    const search = query.search?.trim();
    const ownerHandle = query.ownerHandle?.trim();
    const sort = query.sort?.trim();
    const onlyMine = query.mine === 'true' || query.mine === '1';

    if (onlyMine && !user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const filters: Prisma.WorkbookWhereInput[] = [];
    const readWhere = buildWorkbookReadWhere(user);
    const visibleProblemWhere = buildWorkbookProblemReadWhere(user);
    if (readWhere) {
      filters.push(readWhere);
    }

    if (onlyMine) {
      filters.push({
        ownerId: user?.sub,
      });
    }

    if (ownerHandle) {
      filters.push({
        owner: {
          handle: ownerHandle,
        },
      });
    }

    if (search) {
      filters.push({
        OR: [
          {
            title: {
              contains: search,
              mode: 'insensitive' as const,
            },
          },
          {
            description: {
              contains: search,
              mode: 'insensitive' as const,
            },
          },
          {
            owner: {
              handle: {
                contains: search,
                mode: 'insensitive' as const,
              },
            },
          },
          {
            owner: {
              displayName: {
                contains: search,
                mode: 'insensitive' as const,
              },
            },
          },
        ],
      });
    }

    const where: Prisma.WorkbookWhereInput =
      filters.length > 0 ? { AND: filters } : {};

    const [items, total] = await this.prisma.$transaction([
      this.prisma.workbook.findMany({
        where,
        include: {
          owner: {
            select: {
              id: true,
              handle: true,
              displayName: true,
            },
          },
          group: {
            select: {
              slug: true,
              name: true,
            },
          },
          _count: {
            select: {
              problems: {
                where: {
                  problem: visibleProblemWhere,
                },
              },
            },
          },
          likes: user
            ? {
                where: {
                  userId: user.sub,
                },
                select: {
                  userId: true,
                },
                take: 1,
              }
            : undefined,
        },
        orderBy: parseWorkbookSort(sort),
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.workbook.count({ where }),
    ]);
    const solvedCountByWorkbookId = new Map<number, number>();

    if (user && items.length > 0) {
      const solvedCounts = await this.prisma.workbookProblem.groupBy({
        by: ['workbookId'],
        where: {
          workbookId: {
            in: items.map((workbook) => workbook.id),
          },
          problem: {
            AND: [
              visibleProblemWhere,
              {
                OR: [
                  { createdById: user.sub },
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
              },
            ],
          },
        },
        _count: {
          _all: true,
        },
      });

      for (const entry of solvedCounts) {
        solvedCountByWorkbookId.set(entry.workbookId, entry._count._all);
      }
    }

    return {
      items: items.map((workbook) =>
        serializeWorkbook(workbook, {
          solvedCountByMe: solvedCountByWorkbookId.get(workbook.id) ?? 0,
        }),
      ),
      pagination: {
        page,
        pageSize,
        total,
      },
    };
  }

  async detail(
    id: number,
    query: Record<string, string | undefined>,
    user?: AuthenticatedUser,
  ) {
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize ?? '20')));
    const visibleProblemWhere = buildWorkbookProblemReadWhere(user);
    const workbook = await this.prisma.workbook.findFirst({
      where: {
        id,
        AND: buildWorkbookReadWhere(user) ? [buildWorkbookReadWhere(user)!] : undefined,
      },
      include: {
        owner: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
        group: {
          select: {
            slug: true,
            name: true,
          },
        },
        problems: {
          orderBy: { order: 'asc' },
          where: {
            problem: visibleProblemWhere,
          },
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: {
            problem: {
              select: {
                number: true,
                track: true,
                trackNumber: true,
                visibility: true,
                title: true,
                difficulty: true,
                acceptedCount: true,
                submissionCount: true,
                createdById: true,
                ...(user
                  ? {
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
              },
            },
          },
        },
        _count: {
          select: {
            problems: true,
          },
        },
        likes: user
          ? {
              where: {
                userId: user.sub,
              },
              select: {
                userId: true,
              },
              take: 1,
            }
          : undefined,
      },
    });

    if (!workbook) {
      throw new NotFoundException('Workbook does not exist.');
    }

    const visibleProblemTotal = await this.prisma.workbookProblem.count({
      where: {
        workbookId: workbook.id,
        problem: visibleProblemWhere,
      },
    });
    const solvedCountByMe = user
      ? await this.prisma.workbookProblem.count({
          where: {
            workbookId: workbook.id,
            problem: {
              AND: [
                visibleProblemWhere,
                {
                  OR: [
                    { createdById: user.sub },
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
                },
              ],
            },
          },
        })
      : 0;

    return {
      workbook: {
        ...serializeWorkbook(workbook, {
          solvedCountByMe: solvedCountByMe,
          viewerId: user?.sub,
        }),
        problemCount: visibleProblemTotal,
      },
      pagination: {
        page,
        pageSize,
        total: visibleProblemTotal,
      },
      solvedCountByMe,
    };
  }

  async create(actor: AuthenticatedUser | undefined, dto: CreateWorkbookDto) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    if (dto.visibility === WorkbookVisibility.GROUP_ONLY && !dto.groupSlug?.trim()) {
      throw new ForbiddenException('Group workbooks must be connected to a group.');
    }

    const problemMap = await this.loadProblemMap(
      dto.problems.map((problem) => problem.problemNumber),
      actor,
      dto.visibility,
    );

    const group = dto.groupSlug?.trim()
      ? await this.resolveGroupForWorkbook(dto.groupSlug.trim(), actor)
      : null;

    const workbook = await this.prisma.$transaction(async (tx) => {
      const id = await this.nextWorkbookId(tx);

      return tx.workbook.create({
        data: {
          id,
          title: dto.title,
          description: dto.description,
          visibility: dto.visibility,
          ownerId: actor.sub,
          groupId: group?.id,
          problems: {
            create: dto.problems.map((problem) => ({
              order: problem.order,
              problemId: requireProblemId(problemMap, problem.problemNumber),
            })),
          },
        },
        include: workbookDetailInclude,
      });
    });

    return { workbook: serializeWorkbook(workbook) };
  }

  async update(
    id: number,
    actor: AuthenticatedUser | undefined,
    dto: UpdateWorkbookDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const workbook = await this.prisma.workbook.findUnique({
      where: { id },
      select: {
        id: true,
        ownerId: true,
        visibility: true,
        groupId: true,
      },
    });

    if (!workbook) {
      throw new NotFoundException('Workbook does not exist.');
    }

    const canManage =
      workbook.ownerId === actor.sub ||
      actor.role === UserRole.ADMIN ||
      actor.role === UserRole.MODERATOR;

    if (!canManage) {
      throw new ForbiddenException('You do not have permission to update this workbook.');
    }

    const nextVisibility = dto.visibility ?? workbook.visibility;
    const group = dto.groupSlug?.trim()
      ? await this.resolveGroupForWorkbook(dto.groupSlug.trim(), actor)
      : dto.groupSlug === ''
        ? null
        : undefined;
    const nextGroupId =
      dto.groupSlug !== undefined ? group?.id ?? null : workbook.groupId;

    if (nextVisibility === WorkbookVisibility.GROUP_ONLY && !nextGroupId) {
      throw new ForbiddenException('Group workbooks must be connected to a group.');
    }

    const problemMap = dto.problems
      ? await this.loadProblemMap(
          dto.problems.map((problem) => problem.problemNumber),
          actor,
          nextVisibility,
        )
      : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.problems) {
        await tx.workbookProblem.deleteMany({
          where: {
            workbookId: workbook.id,
          },
        });
      }

      return tx.workbook.update({
        where: { id: workbook.id },
        data: {
          title: dto.title,
          description: dto.description,
          visibility: nextVisibility,
          groupId: dto.groupSlug !== undefined ? group?.id ?? null : undefined,
          problems: dto.problems
            ? {
                create: dto.problems.map((problem) => ({
                  order: problem.order,
                  problemId: requireProblemId(problemMap!, problem.problemNumber),
                })),
              }
            : undefined,
        },
        include: workbookDetailInclude,
      });
    });

    return { workbook: serializeWorkbook(updated) };
  }

  async delete(id: number, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const workbook = await this.prisma.workbook.findUnique({
      where: { id },
      select: {
        id: true,
        ownerId: true,
      },
    });

    if (!workbook) {
      throw new NotFoundException('Workbook does not exist.');
    }

    const canManage =
      workbook.ownerId === actor.sub ||
      actor.role === UserRole.ADMIN ||
      actor.role === UserRole.MODERATOR;

    if (!canManage) {
      throw new ForbiddenException('You do not have permission to delete this workbook.');
    }

    await this.prisma.workbook.delete({
      where: { id: workbook.id },
    });

    return { deleted: true };
  }

  async like(id: number, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const workbook = await this.prisma.workbook.findFirst({
      where: {
        id,
        AND: buildWorkbookReadWhere(actor) ? [buildWorkbookReadWhere(actor)!] : undefined,
      },
      select: {
        id: true,
        ownerId: true,
        visibility: true,
        likeCount: true,
      },
    });

    if (!workbook) {
      throw new NotFoundException('Workbook does not exist.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.workbookLike.findUnique({
        where: {
          workbookId_userId: {
            workbookId: workbook.id,
            userId: actor.sub,
          },
        },
      });

      if (!existing) {
        await tx.workbookLike.create({
          data: {
            workbookId: workbook.id,
            userId: actor.sub,
          },
        });
      }

      const updated = existing
        ? workbook
        : await tx.workbook.update({
            where: { id: workbook.id },
            data: {
              likeCount: {
                increment: 1,
              },
            },
            select: {
              likeCount: true,
            },
          });

      return {
        likedByMe: true,
        likeCount: updated.likeCount,
      };
    });

    return result;
  }

  async unlike(id: number, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const workbook = await this.prisma.workbook.findFirst({
      where: {
        id,
        AND: buildWorkbookReadWhere(actor) ? [buildWorkbookReadWhere(actor)!] : undefined,
      },
      select: {
        id: true,
        likeCount: true,
      },
    });

    if (!workbook) {
      throw new NotFoundException('Workbook does not exist.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.workbookLike.findUnique({
        where: {
          workbookId_userId: {
            workbookId: workbook.id,
            userId: actor.sub,
          },
        },
      });

      if (existing) {
        await tx.workbookLike.delete({
          where: {
            workbookId_userId: {
              workbookId: workbook.id,
              userId: actor.sub,
            },
          },
        });
      }

      const updated = existing
        ? await tx.workbook.update({
            where: { id: workbook.id },
            data: {
              likeCount: {
                decrement: workbook.likeCount > 0 ? 1 : 0,
              },
            },
            select: {
              likeCount: true,
            },
          })
        : workbook;

      return {
        likedByMe: false,
        likeCount: updated.likeCount,
      };
    });

    return result;
  }

  private async loadProblemMap(
    problemNumbers: number[],
    actor: AuthenticatedUser,
    workbookVisibility: WorkbookVisibility,
  ) {
    const uniqueProblemNumbers = Array.from(
      new Set(
        problemNumbers.filter(
          (problemNumber) => Number.isInteger(problemNumber) && problemNumber > 0,
        ),
      ),
    );

    const problems = await this.prisma.problem.findMany({
      where: {
        deletedAt: null,
        number: {
          in: uniqueProblemNumbers,
        },
      },
      select: {
        id: true,
        number: true,
        visibility: true,
        createdById: true,
      },
    });

    const problemMap = new Map(problems.map((problem) => [problem.number, problem]));

    for (const problemNumber of uniqueProblemNumbers) {
      const problem = problemMap.get(problemNumber);
      if (!problem) {
        throw new NotFoundException(`Problem does not exist: ${problemNumber}`);
      }

      if (!canReferenceWorkbookProblem(problem, actor)) {
        throw new NotFoundException(`Problem does not exist: ${problemNumber}`);
      }

      if (
        workbookVisibility !== WorkbookVisibility.PRIVATE &&
        problem.visibility !== ProblemVisibility.PUBLIC
      ) {
        throw new ForbiddenException(
          'Only public problems can be added to public or group workbooks.',
        );
      }
    }

    return new Map(
      Array.from(problemMap.entries()).map(([problemNumber, problem]) => [
        problemNumber,
        problem.id,
      ]),
    );
  }

  private async resolveGroupForWorkbook(
    groupSlug: string,
    actor: AuthenticatedUser,
  ) {
    const group = await this.prisma.group.findUnique({
      where: { slug: groupSlug },
      select: {
        id: true,
        slug: true,
        ownerId: true,
        members: {
          where: { userId: actor.sub },
          select: { userId: true },
          take: 1,
        },
      },
    });

    if (!group) {
      throw new NotFoundException('Group does not exist.');
    }

    if (
      actor.role === UserRole.ADMIN ||
      actor.role === UserRole.MODERATOR ||
      group.ownerId === actor.sub ||
      group.members.length > 0
    ) {
      return group;
    }

    throw new ForbiddenException(
      'You do not have permission to connect this workbook to the group.',
    );
  }
}

@Controller('workbooks')
export class WorkbooksController {
  constructor(private readonly workbooksService: WorkbooksService) {}

  @Public()
  @Get()
  async list(
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.workbooksService.list(query, user);
  }

  @Public()
  @Get(':id')
  async detail(
    @Param('id') id: string,
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.workbooksService.detail(parseWorkbookId(id), query, user);
  }

  @Post()
  async create(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateWorkbookDto,
  ) {
    return this.workbooksService.create(user, dto);
  }

  @Post(':id/like')
  async like(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.workbooksService.like(parseWorkbookId(id), user);
  }

  @Delete(':id/like')
  async unlike(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.workbooksService.unlike(parseWorkbookId(id), user);
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateWorkbookDto,
  ) {
    return this.workbooksService.update(parseWorkbookId(id), user, dto);
  }

  @Delete(':id')
  async delete(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.workbooksService.delete(parseWorkbookId(id), user);
  }
}

const workbookDetailInclude = {
  owner: {
    select: {
      id: true,
      handle: true,
      displayName: true,
    },
  },
  group: {
    select: {
      slug: true,
      name: true,
    },
  },
  problems: {
    orderBy: { order: 'asc' as const },
    include: {
      problem: {
        select: {
          number: true,
          track: true,
          trackNumber: true,
          visibility: true,
          title: true,
          difficulty: true,
          acceptedCount: true,
          submissionCount: true,
          createdById: true,
        },
      },
    },
  },
  _count: {
    select: {
      problems: true,
    },
  },
};

function serializeWorkbook(
  workbook: {
    id: number;
    title: string;
    description: string | null;
    visibility: WorkbookVisibility;
    likeCount: number;
    createdAt: Date;
    updatedAt: Date;
    owner: {
      id: string;
      handle: string;
      displayName: string;
    };
    group?: {
      name: string;
    } | null;
    problems?: Array<{
      order: number;
      problem: {
        number: number;
        track: ProblemTrack;
        trackNumber: number;
        visibility: ProblemVisibility;
        title: string;
        difficulty: number | null;
        acceptedCount: number;
        submissionCount: number;
        createdById: string;
        submissions?: Array<{ id: string }>;
      };
    }>;
    likes?: Array<{
      userId: string;
    }>;
    _count?: {
      problems: number;
    };
  },
  options: {
    solvedCountByMe?: number;
    viewerId?: string;
  } = {},
) {
  return {
    id: workbook.id,
    title: workbook.title,
    description: workbook.description,
    visibility: workbook.visibility,
    likeCount: workbook.likeCount,
    problemCount: workbook._count?.problems ?? workbook.problems?.length ?? 0,
    createdAt: workbook.createdAt,
    updatedAt: workbook.updatedAt,
    owner: workbook.owner,
    group: workbook.group ?? null,
    likedByMe: !!workbook.likes?.length,
    solvedCountByMe: options.solvedCountByMe ?? 0,
    problems:
      workbook.problems?.map((item) => ({
        order: item.order,
        problem: {
          ...item.problem,
          ...getProblemScoring(item.problem.difficulty),
          isSolvedByMe:
            !!options.viewerId &&
            (item.problem.createdById === options.viewerId ||
              !!item.problem.submissions?.length),
        },
      })) ?? [],
  };
}

function parseWorkbookId(value: string) {
  const id = Number(value);

  if (!Number.isInteger(id) || id <= 0) {
    throw new NotFoundException('Workbook does not exist.');
  }

  return id;
}

function parseWorkbookSort(
  sort: string | undefined,
): Prisma.WorkbookOrderByWithRelationInput | Prisma.WorkbookOrderByWithRelationInput[] {
  switch (sort) {
    case 'newest':
      return [{ createdAt: 'desc' }, { updatedAt: 'desc' }];
    case 'oldest':
      return [{ createdAt: 'asc' }, { id: 'asc' }];
    case 'likes_desc':
      return [{ likeCount: 'desc' }, { updatedAt: 'desc' }];
    case 'problems_desc':
      return [{ problems: { _count: 'desc' } }, { updatedAt: 'desc' }];
    case 'title_asc':
      return [{ title: 'asc' }];
    default:
      return [{ createdAt: 'asc' }, { id: 'asc' }];
  }
}

function requireProblemId(problemMap: Map<number, string>, problemNumber: number) {
  const problemId = problemMap.get(problemNumber);
  if (!problemId) {
    throw new NotFoundException(`Problem does not exist: ${problemNumber}`);
  }
  return problemId;
}

function buildWorkbookReadWhere(
  user?: AuthenticatedUser,
): Prisma.WorkbookWhereInput | undefined {
  if (user && (user.role === UserRole.ADMIN || user.role === UserRole.MODERATOR)) {
    return undefined;
  }

  if (!user) {
    return {
      visibility: WorkbookVisibility.PUBLIC,
    };
  }

  return {
    OR: [
      { visibility: WorkbookVisibility.PUBLIC },
      { ownerId: user.sub },
      {
        visibility: WorkbookVisibility.GROUP_ONLY,
        group: {
          OR: [
            { ownerId: user.sub },
            {
              members: {
                some: {
                  userId: user.sub,
                },
              },
            },
          ],
        },
      },
    ],
  };
}

function buildWorkbookProblemReadWhere(
  user?: AuthenticatedUser,
): Prisma.ProblemWhereInput {
  if (user && (user.role === UserRole.ADMIN || user.role === UserRole.MODERATOR)) {
    return {
      deletedAt: null,
    };
  }

  if (!user) {
    return {
      deletedAt: null,
      visibility: ProblemVisibility.PUBLIC,
    };
  }

  return {
    deletedAt: null,
    OR: [
      { visibility: ProblemVisibility.PUBLIC },
      { createdById: user.sub },
    ],
  };
}

function canReferenceWorkbookProblem(
  problem: {
    visibility: ProblemVisibility;
    createdById: string;
  },
  actor: AuthenticatedUser,
) {
  return (
    problem.visibility === ProblemVisibility.PUBLIC ||
    problem.createdById === actor.sub ||
    actor.role === UserRole.ADMIN ||
    actor.role === UserRole.MODERATOR
  );
}
