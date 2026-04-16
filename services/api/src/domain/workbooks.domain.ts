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
  Prisma,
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

    const where: Prisma.WorkbookWhereInput = {
      ownerId: onlyMine ? user?.sub : undefined,
      visibility: onlyMine
        ? undefined
        : user &&
            (user.role === UserRole.ADMIN || user.role === UserRole.MODERATOR)
          ? undefined
          : WorkbookVisibility.PUBLIC,
      owner: ownerHandle
        ? {
            handle: ownerHandle,
          }
        : undefined,
      OR: search
        ? [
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
          ]
        : undefined,
    };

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
        orderBy: parseWorkbookSort(sort),
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.workbook.count({ where }),
    ]);

    return {
      items: items.map((workbook) => serializeWorkbook(workbook)),
      pagination: {
        page,
        pageSize,
        total,
      },
    };
  }

  async detail(
    publicId: number,
    query: Record<string, string | undefined>,
    user?: AuthenticatedUser,
  ) {
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize ?? '20')));
    const workbook = await this.prisma.workbook.findUnique({
      where: { publicId },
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
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: {
            problem: {
              select: {
                number: true,
                title: true,
                difficulty: true,
                acceptedCount: true,
                submissionCount: true,
                ...(user
                  ? {
                      submissions: {
                        where: {
                          userId: user.sub,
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

    const canView =
      workbook.visibility === WorkbookVisibility.PUBLIC ||
      (user
        ? workbook.owner.id === user.sub ||
          user.role === UserRole.ADMIN ||
          user.role === UserRole.MODERATOR
        : false);

    if (!canView) {
      throw new NotFoundException('Workbook does not exist.');
    }

    const solvedCountByMe = user
      ? await this.prisma.workbookProblem.count({
          where: {
            workbookId: workbook.id,
            problem: {
              submissions: {
                some: {
                  userId: user.sub,
                  verdict: SubmissionVerdict.ACCEPTED,
                },
              },
            },
          },
        })
      : 0;

    return {
      workbook: serializeWorkbook(workbook),
      pagination: {
        page,
        pageSize,
        total: workbook._count.problems,
      },
      solvedCountByMe,
    };
  }

  async create(actor: AuthenticatedUser | undefined, dto: CreateWorkbookDto) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const problemMap = await this.loadProblemMap(
      dto.problems.map((problem) => problem.problemNumber),
    );

    const group = dto.groupSlug
      ? await this.prisma.group.findUnique({ where: { slug: dto.groupSlug } })
      : null;

    const workbook = await this.prisma.workbook.create({
      data: {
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

    return { workbook: serializeWorkbook(workbook) };
  }

  async update(
    publicId: number,
    actor: AuthenticatedUser | undefined,
    dto: UpdateWorkbookDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const workbook = await this.prisma.workbook.findUnique({
      where: { publicId },
      select: {
        id: true,
        publicId: true,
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
      throw new ForbiddenException('You do not have permission to update this workbook.');
    }

    const group = dto.groupSlug
      ? await this.prisma.group.findUnique({ where: { slug: dto.groupSlug } })
      : dto.groupSlug === ''
        ? null
        : undefined;

    const problemMap = dto.problems
      ? await this.loadProblemMap(dto.problems.map((problem) => problem.problemNumber))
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
          visibility: dto.visibility,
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

  async delete(publicId: number, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const workbook = await this.prisma.workbook.findUnique({
      where: { publicId },
      select: {
        id: true,
        publicId: true,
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

  async like(publicId: number, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const workbook = await this.prisma.workbook.findUnique({
      where: { publicId },
      select: {
        id: true,
        publicId: true,
        ownerId: true,
        visibility: true,
        likeCount: true,
      },
    });

    if (!workbook) {
      throw new NotFoundException('Workbook does not exist.');
    }

    const canView =
      workbook.visibility === WorkbookVisibility.PUBLIC ||
      workbook.ownerId === actor.sub ||
      actor.role === UserRole.ADMIN ||
      actor.role === UserRole.MODERATOR;

    if (!canView) {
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

  async unlike(publicId: number, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const workbook = await this.prisma.workbook.findUnique({
      where: { publicId },
      select: {
        id: true,
        publicId: true,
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

  private async loadProblemMap(problemNumbers: number[]) {
    const uniqueProblemNumbers = Array.from(
      new Set(
        problemNumbers.filter(
          (problemNumber) => Number.isInteger(problemNumber) && problemNumber > 0,
        ),
      ),
    );

    const problems = await this.prisma.problem.findMany({
      where: {
        number: {
          in: uniqueProblemNumbers,
        },
      },
      select: {
        id: true,
        number: true,
      },
    });

    const problemMap = new Map(problems.map((problem) => [problem.number, problem.id]));

    for (const problemNumber of uniqueProblemNumbers) {
      if (!problemMap.has(problemNumber)) {
        throw new NotFoundException(`Problem does not exist: ${problemNumber}`);
      }
    }

    return problemMap;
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
    return this.workbooksService.detail(parseWorkbookPublicId(id), query, user);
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
    return this.workbooksService.like(parseWorkbookPublicId(id), user);
  }

  @Delete(':id/like')
  async unlike(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.workbooksService.unlike(parseWorkbookPublicId(id), user);
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateWorkbookDto,
  ) {
    return this.workbooksService.update(parseWorkbookPublicId(id), user, dto);
  }

  @Delete(':id')
  async delete(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.workbooksService.delete(parseWorkbookPublicId(id), user);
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
          title: true,
          difficulty: true,
          acceptedCount: true,
          submissionCount: true,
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

function serializeWorkbook(workbook: {
  id: string;
  publicId: number;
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
      title: string;
      difficulty: number | null;
      acceptedCount: number;
      submissionCount: number;
      submissions?: Array<{ id: string }>;
    };
  }>;
  likes?: Array<{
    userId: string;
  }>;
  _count?: {
    problems: number;
  };
}) {
  return {
    id: workbook.publicId,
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
    problems:
      workbook.problems?.map((item) => ({
        order: item.order,
        problem: {
          ...item.problem,
          ...getProblemScoring(item.problem.difficulty),
          isSolvedByMe: !!item.problem.submissions?.length,
        },
      })) ?? [],
  };
}

function parseWorkbookPublicId(value: string) {
  const publicId = Number(value);

  if (!Number.isInteger(publicId) || publicId <= 0) {
    throw new NotFoundException('Workbook does not exist.');
  }

  return publicId;
}

function parseWorkbookSort(
  sort: string | undefined,
): Prisma.WorkbookOrderByWithRelationInput | Prisma.WorkbookOrderByWithRelationInput[] {
  switch (sort) {
    case 'newest':
      return [{ createdAt: 'desc' }, { updatedAt: 'desc' }];
    case 'likes_desc':
      return [{ likeCount: 'desc' }, { updatedAt: 'desc' }];
    case 'problems_desc':
      return [{ problems: { _count: 'desc' } }, { updatedAt: 'desc' }];
    case 'title_asc':
      return [{ title: 'asc' }];
    case 'updated':
    default:
      return [{ updatedAt: 'desc' }];
  }
}

function requireProblemId(problemMap: Map<number, string>, problemNumber: number) {
  const problemId = problemMap.get(problemNumber);
  if (!problemId) {
    throw new NotFoundException(`Problem does not exist: ${problemNumber}`);
  }
  return problemId;
}
