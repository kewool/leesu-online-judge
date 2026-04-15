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
import { UserRole, WorkbookVisibility } from '@prisma/client';
import { IsArray, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, Public, type AuthenticatedUser } from '../common/auth';
import { MainPrismaService } from '../common/prisma.service';
import { getProblemScoring } from './scoring';

class CreateWorkbookDto {
  @IsString()
  @MaxLength(160)
  slug!: string;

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

  async list(query: Record<string, string | undefined>) {
    const items = await this.prisma.workbook.findMany({
      where: {
        visibility: WorkbookVisibility.PUBLIC,
        title: query.search
          ? {
              contains: query.search,
              mode: 'insensitive',
            }
          : undefined,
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
        _count: {
          select: {
            problems: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return {
      items: items.map((workbook) => serializeWorkbook(workbook)),
    };
  }

  async detail(slug: string) {
    const workbook = await this.prisma.workbook.findUnique({
      where: { slug },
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
      },
    });

    if (!workbook) {
      throw new NotFoundException('Workbook does not exist.');
    }

    return { workbook: serializeWorkbook(workbook) };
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
        slug: dto.slug,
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
    slug: string,
    actor: AuthenticatedUser | undefined,
    dto: UpdateWorkbookDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const workbook = await this.prisma.workbook.findUnique({
      where: { slug },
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

  async delete(slug: string, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const workbook = await this.prisma.workbook.findUnique({
      where: { slug },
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
  async list(@Query() query: Record<string, string | undefined>) {
    return this.workbooksService.list(query);
  }

  @Public()
  @Get(':slug')
  async detail(@Param('slug') slug: string) {
    return this.workbooksService.detail(slug);
  }

  @Post()
  async create(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateWorkbookDto,
  ) {
    return this.workbooksService.create(user, dto);
  }

  @Patch(':slug')
  async update(
    @Param('slug') slug: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateWorkbookDto,
  ) {
    return this.workbooksService.update(slug, user, dto);
  }

  @Delete(':slug')
  async delete(
    @Param('slug') slug: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.workbooksService.delete(slug, user);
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
  slug: string;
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
    slug: string;
    name: string;
  } | null;
  problems?: Array<{
    order: number;
    problem: {
      number: number;
      title: string;
      difficulty: number;
      acceptedCount: number;
      submissionCount: number;
    };
  }>;
  _count?: {
    problems: number;
  };
}) {
  return {
    id: workbook.id,
    slug: workbook.slug,
    title: workbook.title,
    description: workbook.description,
    visibility: workbook.visibility,
    likeCount: workbook.likeCount,
    problemCount: workbook._count?.problems ?? workbook.problems?.length ?? 0,
    createdAt: workbook.createdAt,
    updatedAt: workbook.updatedAt,
    owner: workbook.owner,
    group: workbook.group ?? null,
    problems:
      workbook.problems?.map((item) => ({
        order: item.order,
        problem: {
          ...item.problem,
          ...getProblemScoring(item.problem.difficulty),
        },
      })) ?? [],
  };
}

function requireProblemId(problemMap: Map<number, string>, problemNumber: number) {
  const problemId = problemMap.get(problemNumber);
  if (!problemId) {
    throw new NotFoundException(`Problem does not exist: ${problemNumber}`);
  }
  return problemId;
}
