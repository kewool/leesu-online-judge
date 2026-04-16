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
import { BoardScope, UserRole } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { CurrentUser, Public, Roles, type AuthenticatedUser } from '../common/auth';
import { MainPrismaService } from '../common/prisma.service';
import {
  getRestrictionErrorMessage,
  getRestrictionSnapshot,
} from '../common/restrictions';

class CreateBoardDto {
  @IsString()
  @MaxLength(160)
  slug!: string;

  @IsString()
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsEnum(BoardScope)
  scope!: BoardScope;

  @IsOptional()
  @IsString()
  groupSlug?: string;

  @IsOptional()
  @IsString()
  contestSlug?: string;
}

class CreatePostDto {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsString()
  contentMd!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  problemNumber?: number | null;
}

class UpdatePostDto {
  @IsOptional()
  @IsString()
  boardSlug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  contentMd?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  problemNumber?: number | null;
}

class CreateCommentDto {
  @IsString()
  contentMd!: string;
}

@Injectable()
export class BoardsService {
  constructor(private readonly prisma: MainPrismaService) {}

  async list(query: Record<string, string | undefined>) {
    const scope = query.scope as BoardScope | undefined;
    const items = await this.prisma.board.findMany({
      where: {
        scope,
      },
      include: {
        group: {
          select: {
            slug: true,
            name: true,
          },
        },
        contest: {
          select: {
            slug: true,
            title: true,
          },
        },
        _count: {
          select: {
            posts: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return {
      items: items.map((board) => serializeBoard(board)),
    };
  }

  async detail(slug: string) {
    const board = await this.prisma.board.findUnique({
      where: { slug },
      include: {
        group: {
          select: {
            slug: true,
            name: true,
          },
        },
        contest: {
          select: {
            slug: true,
            title: true,
          },
        },
        posts: {
          orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
          include: {
            author: {
              select: {
                id: true,
                handle: true,
                displayName: true,
              },
            },
            problem: {
              select: {
                title: true,
                number: true,
              },
            },
            _count: {
              select: {
                comments: true,
              },
            },
          },
        },
        _count: {
          select: {
            posts: true,
          },
        },
      },
    });

    if (!board) {
      throw new NotFoundException('Board does not exist.');
    }

    return {
      board: {
        ...serializeBoard(board),
        posts: board.posts.map((post) =>
          serializePost({
            ...post,
            board: {
              slug: board.slug,
              title: board.title,
            },
          }),
        ),
      },
    };
  }

  async listPosts(query: Record<string, string | undefined>) {
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? '20')));
    const search = query.search?.trim();
    const problemNumber = parseOptionalProblemNumber(query.problemNumber);
    const authorHandle = query.authorHandle?.trim();
    const kind = query.kind?.trim();

    const qnaFilter = {
      OR: [
        {
          board: {
            slug: {
              contains: 'qna',
              mode: 'insensitive' as const,
            },
          },
        },
        {
          board: {
            title: {
              contains: '질문',
              mode: 'insensitive' as const,
            },
          },
        },
      ],
    };

    const tipsFilter = {
      OR: [
        {
          board: {
            slug: {
              contains: 'tip',
              mode: 'insensitive' as const,
            },
          },
        },
        {
          board: {
            slug: {
              contains: 'announce',
              mode: 'insensitive' as const,
            },
          },
        },
        {
          board: {
            title: {
              contains: '공지',
              mode: 'insensitive' as const,
            },
          },
        },
      ],
    };

    const where = {
      board: query.boardSlug
        ? {
            slug: query.boardSlug,
          }
        : undefined,
      problem: problemNumber
        ? {
            number: problemNumber,
          }
        : undefined,
      author: authorHandle
        ? {
            handle: authorHandle,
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
              author: {
                handle: {
                  contains: search,
                  mode: 'insensitive' as const,
                },
              },
            },
            {
              author: {
                displayName: {
                  contains: search,
                  mode: 'insensitive' as const,
                },
              },
            },
          ]
        : undefined,
      AND:
        kind === 'problem'
          ? [
              {
                problemId: {
                  not: null,
                },
              },
            ]
          : kind === 'qna'
            ? [qnaFilter]
            : kind === 'tips'
              ? [tipsFilter]
              : kind === 'general'
                ? [
                    {
                      problemId: null,
                    },
                    {
                      NOT: qnaFilter,
                    },
                    {
                      NOT: tipsFilter,
                    },
                  ]
                : undefined,
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.post.findMany({
        where,
        include: {
          board: {
            select: {
              slug: true,
              title: true,
            },
          },
          author: {
            select: {
              id: true,
              handle: true,
              displayName: true,
            },
          },
          problem: {
            select: {
              title: true,
              number: true,
            },
          },
          _count: {
            select: {
              comments: true,
            },
          },
        },
        orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.post.count({ where }),
    ]);

    return {
      items: items.map((post) => serializePost(post)),
      pagination: {
        page,
        pageSize,
        total,
      },
    };
  }

  async create(actor: AuthenticatedUser | undefined, dto: CreateBoardDto) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const group = dto.groupSlug
      ? await this.prisma.group.findUnique({ where: { slug: dto.groupSlug } })
      : null;
    const contest = dto.contestSlug
      ? await this.prisma.contest.findUnique({ where: { slug: dto.contestSlug } })
      : null;

    const board = await this.prisma.board.create({
      data: {
        slug: dto.slug,
        title: dto.title,
        description: dto.description,
        scope: dto.scope,
        groupId: group?.id,
        contestId: contest?.id,
      },
      include: {
        group: {
          select: {
            slug: true,
            name: true,
          },
        },
        contest: {
          select: {
            slug: true,
            title: true,
          },
        },
        _count: {
          select: {
            posts: true,
          },
        },
      },
    });

    return { board: serializeBoard(board) };
  }

  async createPost(
    boardSlug: string,
    actor: AuthenticatedUser | undefined,
    dto: CreatePostDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    await this.assertCanWriteBoard(actor.sub);

    const board = await this.prisma.board.findUnique({ where: { slug: boardSlug } });
    if (!board) {
      throw new NotFoundException('Board does not exist.');
    }

    const problem = await this.resolveProblem(dto.problemNumber ?? undefined);

    const post = await this.prisma.post.create({
      data: {
        boardId: board.id,
        authorId: actor.sub,
        problemId: problem?.id,
        title: dto.title,
        contentMd: dto.contentMd,
      },
      include: {
        board: {
          select: {
            slug: true,
            title: true,
          },
        },
        author: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
        problem: {
          select: {
            title: true,
            number: true,
          },
        },
        _count: {
          select: {
            comments: true,
          },
        },
      },
    });

    return { post: serializePost(post) };
  }

  async getPost(id: string) {
    const existing = await this.prisma.post.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('Post does not exist.');
    }

    const post = await this.prisma.post.update({
      where: { id },
      data: {
        viewCount: {
          increment: 1,
        },
      },
      include: {
        board: {
          select: {
            slug: true,
            title: true,
          },
        },
        author: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
        problem: {
          select: {
            title: true,
            number: true,
          },
        },
        comments: {
          orderBy: { createdAt: 'asc' },
          include: {
            author: {
              select: {
                id: true,
                handle: true,
                displayName: true,
              },
            },
          },
        },
        _count: {
          select: {
            comments: true,
          },
        },
      },
    });

    return {
      post: serializePost(post, {
        comments: post.comments.map((comment) => serializeComment(comment)),
      }),
    };
  }

  async createComment(
    postId: string,
    actor: AuthenticatedUser | undefined,
    dto: CreateCommentDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    await this.assertCanWriteBoard(actor.sub);

    const post = await this.prisma.post.findUnique({ where: { id: postId } });
    if (!post) {
      throw new NotFoundException('Post does not exist.');
    }

    const comment = await this.prisma.comment.create({
      data: {
        postId,
        authorId: actor.sub,
        contentMd: dto.contentMd,
      },
      include: {
        author: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
      },
    });

    return { comment: serializeComment(comment) };
  }

  async updatePost(
    id: string,
    actor: AuthenticatedUser | undefined,
    dto: UpdatePostDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    await this.assertCanWriteBoard(actor.sub);

    const post = await this.prisma.post.findUnique({
      where: { id },
      select: {
        id: true,
        authorId: true,
      },
    });

    if (!post) {
      throw new NotFoundException('Post does not exist.');
    }

    const canManage =
      post.authorId === actor.sub ||
      actor.role === UserRole.ADMIN ||
      actor.role === UserRole.MODERATOR;

    if (!canManage) {
      throw new ForbiddenException('You do not have permission to update this post.');
    }

    const board = dto.boardSlug
      ? await this.prisma.board.findUnique({
          where: { slug: dto.boardSlug },
          select: { id: true },
        })
      : null;

    if (dto.boardSlug && !board) {
      throw new NotFoundException('Board does not exist.');
    }

    const problem =
      dto.problemNumber === undefined
        ? undefined
        : dto.problemNumber === null
          ? null
          : await this.resolveProblem(dto.problemNumber);

    const updated = await this.prisma.post.update({
      where: { id },
      data: {
        boardId: board?.id,
        problemId: problem?.id ?? (dto.problemNumber !== undefined ? null : undefined),
        title: dto.title,
        contentMd: dto.contentMd,
      },
      include: {
        board: {
          select: {
            slug: true,
            title: true,
          },
        },
        author: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
        problem: {
          select: {
            title: true,
            number: true,
          },
        },
        comments: {
          orderBy: { createdAt: 'asc' },
          include: {
            author: {
              select: {
                id: true,
                handle: true,
                displayName: true,
              },
            },
          },
        },
        _count: {
          select: {
            comments: true,
          },
        },
      },
    });

    return {
      post: serializePost(updated, {
        comments: updated.comments.map((comment) => serializeComment(comment)),
      }),
    };
  }

  async deletePost(id: string, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    await this.assertCanWriteBoard(actor.sub);

    const post = await this.prisma.post.findUnique({
      where: { id },
      select: {
        id: true,
        authorId: true,
      },
    });

    if (!post) {
      throw new NotFoundException('Post does not exist.');
    }

    const canManage =
      post.authorId === actor.sub ||
      actor.role === UserRole.ADMIN ||
      actor.role === UserRole.MODERATOR;

    if (!canManage) {
      throw new ForbiddenException('You do not have permission to delete this post.');
    }

    await this.prisma.post.delete({
      where: { id },
    });

    return { deleted: true };
  }

  private async resolveProblem(problemNumber: number | undefined) {
    if (!problemNumber) {
      return null;
    }

    const problem = await this.prisma.problem.findUnique({
      where: { number: problemNumber },
      select: {
        id: true,
      },
    });

    if (!problem) {
      throw new NotFoundException('Problem does not exist.');
    }

    return problem;
  }

  private async assertCanWriteBoard(userId: string) {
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

    const restriction = getRestrictionSnapshot(user, 'board');
    if (!restriction.active) {
      return;
    }

    throw new ForbiddenException(
      getRestrictionErrorMessage(
        'board',
        restriction.reason,
        restriction.until,
      ),
    );
  }
}

@Controller()
export class BoardsController {
  constructor(private readonly boardsService: BoardsService) {}

  @Public()
  @Get('boards')
  async list(@Query() query: Record<string, string | undefined>) {
    return this.boardsService.list(query);
  }

  @Public()
  @Get('boards/:slug')
  async detail(@Param('slug') slug: string) {
    return this.boardsService.detail(slug);
  }

  @Public()
  @Get('posts')
  async listPosts(@Query() query: Record<string, string | undefined>) {
    return this.boardsService.listPosts(query);
  }

  @Public()
  @Get('posts/:id')
  async getPost(@Param('id') id: string) {
    return this.boardsService.getPost(id);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Post('admin/boards')
  async createBoard(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateBoardDto,
  ) {
    return this.boardsService.create(user, dto);
  }

  @Post('boards/:slug/posts')
  async createPost(
    @Param('slug') slug: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreatePostDto,
  ) {
    return this.boardsService.createPost(slug, user, dto);
  }

  @Post('posts/:id/comments')
  async createComment(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateCommentDto,
  ) {
    return this.boardsService.createComment(id, user, dto);
  }

  @Patch('posts/:id')
  async updatePost(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdatePostDto,
  ) {
    return this.boardsService.updatePost(id, user, dto);
  }

  @Delete('posts/:id')
  async deletePost(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.boardsService.deletePost(id, user);
  }
}

function serializeBoard(board: {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  scope: BoardScope;
  createdAt: Date;
  updatedAt: Date;
  group?: { slug: string; name: string } | null;
  contest?: { slug: string; title: string } | null;
  _count?: {
    posts: number;
  };
}) {
  return {
    id: board.id,
    slug: board.slug,
    title: board.title,
    description: board.description,
    scope: board.scope,
    group: board.group ?? null,
    contest: board.contest ?? null,
    postCount: board._count?.posts ?? 0,
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
  };
}

function serializePost(
  post: {
    id: string;
    title: string;
    contentMd: string;
    isPinned: boolean;
    viewCount: number;
    likeCount: number;
    createdAt: Date;
    updatedAt: Date;
    board: { slug: string; title: string };
    author: { id: string; handle: string; displayName: string };
    problem?: { title: string; number: number } | null;
    _count?: { comments: number };
  },
  extra?: {
    comments?: Array<ReturnType<typeof serializeComment>>;
  },
) {
  return {
    id: post.id,
    title: post.title,
    contentMd: post.contentMd,
    isPinned: post.isPinned,
    viewCount: post.viewCount,
    likeCount: post.likeCount,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    board: post.board,
    author: post.author,
    problem: post.problem ?? null,
    commentCount: post._count?.comments ?? 0,
    comments: extra?.comments,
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

function serializeComment(comment: {
  id: string;
  contentMd: string;
  createdAt: Date;
  updatedAt: Date;
  author: { id: string; handle: string; displayName: string };
}) {
  return {
    id: comment.id,
    contentMd: comment.contentMd,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
    author: comment.author,
  };
}
