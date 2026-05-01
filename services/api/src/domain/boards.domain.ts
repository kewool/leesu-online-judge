import {
  Body,
  BadRequestException,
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
  Res,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'crypto';
import type { Response } from 'express';
import {
  BoardKind,
  BoardScope,
  ContestVisibility,
  PostReportStatus,
  GroupVisibility,
  Prisma,
  ProblemTrack,
  ProblemVisibility,
  UserRole,
} from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { CurrentUser, Public, Roles, type AuthenticatedUser } from '../common/auth';
import { apiConfig } from '../common/config';
import { MainPrismaService } from '../common/prisma.service';
import {
  getRestrictionErrorMessage,
  getRestrictionSnapshot,
} from '../common/restrictions';
import { StorageService } from '../common/storage.service';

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

  @IsOptional()
  @IsEnum(BoardKind)
  kind?: BoardKind;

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

  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{8,64}$/)
  draftAssetKey?: string;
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

class UpdateCommentDto {
  @IsString()
  contentMd!: string;
}

class CreatePostReportDto {
  @IsString()
  @MaxLength(1000)
  reason!: string;
}

class UpdatePostReportDto {
  @IsEnum(PostReportStatus)
  status!: PostReportStatus;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reviewNote?: string;
}

type UploadedImageFile = {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
};

type BoardDraftMigrationResult = {
  contentMd: string;
  sourceKeys: string[];
  targetKeys: string[];
};

const DEFAULT_GLOBAL_BOARDS: Array<{
  slug: string;
  title: string;
  description: string;
  kind: BoardKind;
}> = [
  {
    slug: 'general',
    title: '자유게시판',
    description: '자유롭게 이야기를 나누는 게시판입니다.',
    kind: BoardKind.GENERAL,
  },
  {
    slug: 'qna',
    title: '질문게시판',
    description: '문제나 사이트 사용법 질문을 올릴 수 있습니다.',
    kind: BoardKind.QNA,
  },
  {
    slug: 'tips',
    title: '팁',
    description: '학습 팁과 연습 기록을 나누는 게시판입니다.',
    kind: BoardKind.TIPS,
  },
  {
    slug: 'announcements',
    title: '공지사항',
    description: '서비스 공지와 운영 소식을 안내합니다.',
    kind: BoardKind.NOTICE,
  },
];

const DEFAULT_GLOBAL_BOARDS_CLEAN: Array<{
  slug: string;
  title: string;
  description: string;
  kind: BoardKind;
}> = [
  {
    slug: 'general',
    title: '자유게시판',
    description: '자유롭게 이야기를 나누는 게시판입니다.',
    kind: BoardKind.GENERAL,
  },
  {
    slug: 'qna',
    title: '질문게시판',
    description: '문제와 사이트 사용법 질문을 남길 수 있습니다.',
    kind: BoardKind.QNA,
  },
  {
    slug: 'tips',
    title: '팁 게시판',
    description: '학습 성과와 연습 기록을 나누는 게시판입니다.',
    kind: BoardKind.TIPS,
  },
  {
    slug: 'announcements',
    title: '공지사항',
    description: '서비스 공지와 운영 소식을 안내합니다.',
    kind: BoardKind.NOTICE,
  },
];

const DEFAULT_GLOBAL_BOARDS_SEED: Array<{
  slug: string;
  title: string;
  description: string;
  kind: BoardKind;
}> = [
  {
    slug: 'general',
    title: '자유게시판',
    description: '자유롭게 이야기를 나누는 게시판입니다.',
    kind: BoardKind.GENERAL,
  },
  {
    slug: 'qna',
    title: '질문게시판',
    description: '문제와 사이트 사용법 질문을 남길 수 있습니다.',
    kind: BoardKind.QNA,
  },
  {
    slug: 'tips',
    title: '팁 게시판',
    description: '학습 성과와 연습 기록을 나누는 게시판입니다.',
    kind: BoardKind.TIPS,
  },
  {
    slug: 'announcements',
    title: '공지사항',
    description: '서비스 공지와 운영 소식을 안내합니다.',
    kind: BoardKind.NOTICE,
  },
];

@Injectable()
export class BoardsService {
  constructor(
    private readonly prisma: MainPrismaService,
    private readonly storage: StorageService,
  ) {}

  async list(
    query: Record<string, string | undefined>,
    user?: AuthenticatedUser,
  ) {
    await this.ensureDefaultGlobalBoards();

    const scope = query.scope as BoardScope | undefined;
    const kind = parseBoardKind(query.kind);
    const items = await this.prisma.board.findMany({
      where: {
        AND: [
          {
            scope,
            kind,
          },
          buildBoardReadWhere(user),
        ],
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

  async detail(slug: string, user?: AuthenticatedUser) {
    const board = await this.prisma.board.findFirst({
      where: {
        slug,
        AND: [buildBoardReadWhere(user)],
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
                track: true,
                trackNumber: true,
                visibility: true,
                createdById: true,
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
              kind: board.kind,
            },
          }, undefined, user),
        ),
      },
    };
  }

  async listPosts(
    query: Record<string, string | undefined>,
    user?: AuthenticatedUser,
  ) {
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? '20')));
    const search = query.search?.trim();
    const problemNumber = parseOptionalProblemNumber(query.problemNumber);
    const authorHandle = query.authorHandle?.trim();
    const kind = query.kind?.trim();
    const filters: Prisma.PostWhereInput[] = [];
    filters.push({
      board: buildBoardReadWhere(user),
    });

    if (query.boardSlug?.trim()) {
      filters.push({
        board: {
          slug: query.boardSlug.trim(),
        },
      });
    }

    if (problemNumber) {
      filters.push({
        problem: {
          number: problemNumber,
        },
      });
    }

    if (authorHandle) {
      filters.push({
        author: {
          handle: authorHandle,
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
        ],
      });
    }

    if (kind === 'problem') {
      filters.push({
        problemId: {
          not: null,
        },
      });
      filters.push({
        board: {
          kind: BoardKind.GENERAL,
          scope: BoardScope.GLOBAL,
        },
      });
    } else if (kind === 'general') {
      filters.push({
        board: {
          kind: BoardKind.GENERAL,
        },
      });
      filters.push({
        problemId: null,
      });
    } else if (kind === 'qna') {
      filters.push({
        board: {
          kind: BoardKind.QNA,
        },
      });
    } else if (kind === 'tips') {
      filters.push({
        board: {
          kind: BoardKind.TIPS,
        },
      });
    } else if (kind === 'notice') {
      filters.push({
        board: {
          kind: BoardKind.NOTICE,
        },
      });
    } else if (kind) {
      throw new BadRequestException('Post kind is invalid.');
    }

    const where: Prisma.PostWhereInput =
      filters.length > 0 ? { AND: filters } : {};

    const [items, total] = await this.prisma.$transaction([
      this.prisma.post.findMany({
        where,
        include: {
          board: {
            select: {
              slug: true,
              title: true,
              kind: true,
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
              track: true,
              trackNumber: true,
              visibility: true,
              createdById: true,
            },
          },
          _count: {
            select: {
              comments: true,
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
            : false,
        },
        orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.post.count({ where }),
    ]);

    return {
      items: items.map((post) => serializePost(post, undefined, user)),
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
        kind: dto.kind ?? BoardKind.GENERAL,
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
    await this.ensureDefaultGlobalBoards();

    const board = await this.prisma.board.findUnique({
      where: { slug: boardSlug },
      select: boardWriteAccessSelect(actor.sub),
    });
    if (!board) {
      throw new NotFoundException('Board does not exist.');
    }

    this.assertCanPostToBoard(actor, board);

    const problem = await this.resolveProblem(dto.problemNumber ?? undefined, actor);
    if (problem && (board.scope !== BoardScope.GLOBAL || board.kind !== BoardKind.GENERAL)) {
      throw new BadRequestException('Problem discussion posts must be created in the global general board.');
    }

    const include = {
      board: {
        select: {
          slug: true,
          title: true,
          kind: true,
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
          track: true,
          trackNumber: true,
          visibility: true,
          createdById: true,
        },
      },
      _count: {
        select: {
          comments: true,
        },
      },
    } satisfies Prisma.PostInclude;

    let postId: number | null = null;
    let migratedDraftAssets: BoardDraftMigrationResult | null = null;
    let post;

    try {
      post = await this.prisma.post.create({
        data: {
          boardId: board.id,
          authorId: actor.sub,
          problemId: problem?.id,
          title: dto.title,
          contentMd: dto.contentMd,
        },
        include,
      });
      postId = post.id;

      if (dto.draftAssetKey) {
        migratedDraftAssets = await this.migrateDraftAssetsForCreate(
          post.id,
          actor.sub,
          dto.draftAssetKey,
          dto.contentMd,
        );

        if (migratedDraftAssets) {
          post = await this.prisma.post.update({
            where: { id: post.id },
            data: {
              contentMd: migratedDraftAssets.contentMd,
            },
            include,
          });
        }
      }
    } catch (error) {
      if (migratedDraftAssets) {
        await Promise.all(
          migratedDraftAssets.targetKeys.map((targetKey) =>
            this.storage.deleteProblemObject(targetKey).catch(() => undefined),
          ),
        );
      }

      if (postId) {
        await this.prisma.post.delete({ where: { id: postId } }).catch(() => undefined);
      }

      throw error;
    }

    if (migratedDraftAssets) {
      await Promise.all(
        migratedDraftAssets.sourceKeys.map((sourceKey) =>
          this.storage.deleteProblemObject(sourceKey).catch(() => undefined),
        ),
      );
    }

    return { post: serializePost(post, undefined, actor) };
  }

  async uploadDraftAsset(
    draftKey: string,
    actor: AuthenticatedUser | undefined,
    file: UploadedImageFile | undefined,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    assertBoardDraftAssetKey(draftKey);

    if (!file) {
      throw new BadRequestException('Image file is required.');
    }

    const contentType = normalizeBoardAssetContentType(file.mimetype);
    if (!contentType) {
      throw new BadRequestException(
        'Only PNG, JPG, WEBP, GIF, and AVIF images are allowed.',
      );
    }

    const fileName = buildBoardAssetFileName(file.originalname, contentType);
    const storage = resolveBoardDraftAssetStorage(actor.sub, draftKey);
    const assetKey = `${storage.assetPrefix}/${fileName}`;

    await this.storage.putProblemBuffer(assetKey, file.buffer, contentType);

    const url = buildBoardDraftAssetUrl(draftKey, fileName);
    return {
      asset: {
        fileName,
        url,
        markdown: `![${buildBoardAssetAltText(file.originalname)}](${url})`,
      },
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

    assertBoardDraftAssetKey(draftKey);
    const storage = resolveBoardDraftAssetStorage(actor.sub, draftKey);
    return this.storage.getProblemObject(`${storage.assetPrefix}/${fileName}`);
  }

  async getPostAsset(
    postId: string,
    fileName: string,
    user?: AuthenticatedUser,
  ) {
    const id = parseNumericPostId(postId);
    const post = await this.prisma.post.findFirst({
      where: {
        id,
        board: buildBoardReadWhere(user),
      },
      select: {
        id: true,
      },
    });

    if (!post) {
      throw new NotFoundException('Post does not exist.');
    }

    const storage = resolvePostAssetStorage(post.id);
    return this.storage.getProblemObject(`${storage.assetPrefix}/${fileName}`);
  }

  async getPost(id: string, user?: AuthenticatedUser) {
    const postId = parseNumericPostId(id);
    const existing = await this.prisma.post.findFirst({
      where: {
        id: postId,
        board: buildBoardReadWhere(user),
      },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('Post does not exist.');
    }

    const post = await this.prisma.post.update({
      where: { id: postId },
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
            kind: true,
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
            track: true,
            trackNumber: true,
            visibility: true,
            createdById: true,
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
        reports: user
          ? {
              where: {
                reporterId: user.sub,
              },
              select: {
                status: true,
                createdAt: true,
              },
              take: 1,
            }
          : false,
        _count: {
          select: {
            comments: true,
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
          : false,
      },
    });

      return {
        post: serializePost(post, {
          comments: post.comments.map((comment) => serializeComment(comment, user)),
          viewerReportStatus: post.reports?.[0]?.status ?? null,
          viewerReportedAt: post.reports?.[0]?.createdAt ?? null,
        }, user),
      };
    }

  async likePost(id: string, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const postId = parseNumericPostId(id);
    const post = await this.prisma.post.findFirst({
      where: {
        id: postId,
        board: buildBoardReadWhere(actor),
      },
      select: {
        id: true,
        likeCount: true,
      },
    });

    if (!post) {
      throw new NotFoundException('Post does not exist.');
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.postLike.findUnique({
        where: {
          postId_userId: {
            postId: post.id,
            userId: actor.sub,
          },
        },
      });

      if (!existing) {
        await tx.postLike.create({
          data: {
            postId: post.id,
            userId: actor.sub,
          },
        });
      }

      const updated = existing
        ? post
        : await tx.post.update({
            where: { id: post.id },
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
  }

  async unlikePost(id: string, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const postId = parseNumericPostId(id);
    const post = await this.prisma.post.findFirst({
      where: {
        id: postId,
        board: buildBoardReadWhere(actor),
      },
      select: {
        id: true,
        likeCount: true,
      },
    });

    if (!post) {
      throw new NotFoundException('Post does not exist.');
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.postLike.findUnique({
        where: {
          postId_userId: {
            postId: post.id,
            userId: actor.sub,
          },
        },
      });

      if (existing) {
        await tx.postLike.delete({
          where: {
            postId_userId: {
              postId: post.id,
              userId: actor.sub,
            },
          },
        });
      }

      const updated = existing
        ? await tx.post.update({
            where: { id: post.id },
            data: {
              likeCount: {
                decrement: post.likeCount > 0 ? 1 : 0,
              },
            },
            select: {
              likeCount: true,
            },
          })
        : post;

      return {
        likedByMe: false,
        likeCount: updated.likeCount,
      };
    });
  }

  async createComment(
    postIdValue: string,
    actor: AuthenticatedUser | undefined,
    dto: CreateCommentDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    await this.assertCanWriteBoard(actor.sub);

    const postId = parseNumericPostId(postIdValue);
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: {
        id: true,
        board: {
          select: boardWriteAccessSelect(actor.sub),
        },
      },
    });
    if (!post) {
      throw new NotFoundException('Post does not exist.');
    }

    this.assertCanPostToBoard(actor, post.board);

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

      return { comment: serializeComment(comment, actor) };
    }

  async updateComment(
    postIdValue: string,
    commentId: string,
    actor: AuthenticatedUser | undefined,
    dto: UpdateCommentDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    await this.assertCanWriteBoard(actor.sub);

    const contentMd = dto.contentMd.trim();
    if (!contentMd) {
      throw new BadRequestException('Comment content is required.');
    }

    const postId = parseNumericPostId(postIdValue);
    const comment = await this.prisma.comment.findFirst({
      where: {
        id: commentId,
        postId,
      },
      select: {
        id: true,
        authorId: true,
        post: {
          select: {
            board: {
              select: boardWriteAccessSelect(actor.sub),
            },
          },
        },
      },
    });

    if (!comment) {
      throw new NotFoundException('Comment does not exist.');
    }

    if (!canManageComment(comment, actor)) {
      throw new ForbiddenException('You do not have permission to update this comment.');
    }

    this.assertCanPostToBoard(actor, comment.post.board);

    const updated = await this.prisma.comment.update({
      where: { id: comment.id },
      data: { contentMd },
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

    return { comment: serializeComment(updated, actor) };
  }

  async deleteComment(
    postIdValue: string,
    commentId: string,
    actor: AuthenticatedUser | undefined,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    await this.assertCanWriteBoard(actor.sub);

    const postId = parseNumericPostId(postIdValue);
    const comment = await this.prisma.comment.findFirst({
      where: {
        id: commentId,
        postId,
      },
      select: {
        id: true,
        authorId: true,
        post: {
          select: {
            board: {
              select: boardWriteAccessSelect(actor.sub),
            },
          },
        },
      },
    });

    if (!comment) {
      throw new NotFoundException('Comment does not exist.');
    }

    if (!canManageComment(comment, actor)) {
      throw new ForbiddenException('You do not have permission to delete this comment.');
    }

    this.assertCanPostToBoard(actor, comment.post.board);

    await this.prisma.comment.delete({
      where: { id: comment.id },
    });

    return { deleted: true };
  }

  async createPostReport(
    postIdValue: string,
    actor: AuthenticatedUser | undefined,
    dto: CreatePostReportDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const reason = dto.reason.trim();
    if (!reason) {
      throw new BadRequestException('Report reason is required.');
    }

    const postId = parseNumericPostId(postIdValue);
    const post = await this.prisma.post.findFirst({
      where: {
        id: postId,
        board: buildBoardReadWhere(actor),
      },
      select: {
        id: true,
        title: true,
        authorId: true,
      },
    });

    if (!post) {
      throw new NotFoundException('Post does not exist.');
    }

    if (post.authorId === actor.sub) {
      throw new ForbiddenException('You cannot report your own post.');
    }

    const report = await this.prisma.postReport.upsert({
      where: {
        postId_reporterId: {
          postId,
          reporterId: actor.sub,
        },
      },
      update: {
        reason,
        status: PostReportStatus.PENDING,
        reviewNote: null,
        reviewedById: null,
        reviewedAt: null,
      },
      create: {
        postId,
        reporterId: actor.sub,
        reason,
      },
      include: {
        reporter: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
        reviewedBy: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
      },
    });

    return { report: serializePostReport(report) };
  }

  async listAdminPostReports(
    query: Record<string, string | undefined>,
    actor: AuthenticatedUser | undefined,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize ?? '20')));
    const search = query.search?.trim();
    const status = parsePostReportStatus(query.status);

    const where: Prisma.PostReportWhereInput = {
      status,
      ...(search
        ? {
            OR: [
              {
                post: {
                  title: {
                    contains: search,
                    mode: 'insensitive',
                  },
                },
              },
              {
                post: {
                  author: {
                    handle: {
                      contains: search,
                      mode: 'insensitive',
                    },
                  },
                },
              },
              {
                post: {
                  author: {
                    displayName: {
                      contains: search,
                      mode: 'insensitive',
                    },
                  },
                },
              },
              {
                reporter: {
                  handle: {
                    contains: search,
                    mode: 'insensitive',
                  },
                },
              },
              {
                reporter: {
                  displayName: {
                    contains: search,
                    mode: 'insensitive',
                  },
                },
              },
              {
                reason: {
                  contains: search,
                  mode: 'insensitive',
                },
              },
            ],
          }
        : {}),
    };

    const [items, total, pending, resolved, dismissed] =
      await this.prisma.$transaction([
      this.prisma.postReport.findMany({
        where,
        include: {
          post: {
            select: {
              id: true,
              title: true,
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
            },
          },
          reporter: {
            select: {
              id: true,
              handle: true,
              displayName: true,
            },
          },
          reviewedBy: {
            select: {
              id: true,
              handle: true,
              displayName: true,
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.postReport.count({ where }),
      this.prisma.postReport.count({
        where: {
          ...where,
          status: PostReportStatus.PENDING,
        },
      }),
      this.prisma.postReport.count({
        where: {
          ...where,
          status: PostReportStatus.RESOLVED,
        },
      }),
      this.prisma.postReport.count({
        where: {
          ...where,
          status: PostReportStatus.DISMISSED,
        },
      }),
    ]);

    return {
      items: items.map((item) => serializePostReport(item)),
      counts: {
        pending,
        resolved,
        dismissed,
      },
      pagination: {
        page,
        pageSize,
        total,
      },
    };
  }

  async getAdminPostReport(id: string, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const report = await this.prisma.postReport.findUnique({
      where: { id },
      include: {
        post: {
          select: {
            id: true,
            title: true,
            contentMd: true,
            isPinned: true,
            viewCount: true,
            likeCount: true,
            createdAt: true,
            updatedAt: true,
            board: {
              select: {
                slug: true,
                title: true,
                kind: true,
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
                number: true,
                title: true,
                track: true,
                trackNumber: true,
                visibility: true,
                createdById: true,
              },
            },
            _count: {
              select: {
                comments: true,
              },
            },
          },
        },
        reporter: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
        reviewedBy: {
          select: {
            id: true,
            handle: true,
            displayName: true,
          },
        },
      },
    });

    if (!report) {
      throw new NotFoundException('Report does not exist.');
    }

    return {
      report: serializePostReport(report, {
        post: serializePost(report.post, undefined, actor),
      }),
    };
  }

  async updateAdminPostReport(
    id: string,
    actor: AuthenticatedUser | undefined,
    dto: UpdatePostReportDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const existing = await this.prisma.postReport.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        reviewNote: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Report does not exist.');
    }

    const reviewNote = dto.reviewNote?.trim() ? dto.reviewNote.trim() : null;

    const report = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.postReport.update({
        where: { id },
        data: {
          status: dto.status,
          reviewNote,
          reviewedById: dto.status === PostReportStatus.PENDING ? null : actor.sub,
          reviewedAt: dto.status === PostReportStatus.PENDING ? null : new Date(),
        },
        include: {
          post: {
            select: {
              id: true,
              title: true,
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
            },
          },
          reporter: {
            select: {
              id: true,
              handle: true,
              displayName: true,
            },
          },
          reviewedBy: {
            select: {
              id: true,
              handle: true,
              displayName: true,
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'post.report.updated',
          targetType: 'post-report',
          targetId: id,
          payload: {
            previousStatus: existing.status,
            nextStatus: dto.status,
            previousReviewNote: existing.reviewNote,
            nextReviewNote: reviewNote,
          },
        },
      });

      return updated;
    });

    return { report: serializePostReport(report) };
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

    const postId = parseNumericPostId(id);
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: {
        id: true,
        authorId: true,
        problemId: true,
        board: {
          select: boardWriteAccessSelect(actor.sub),
        },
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

    const nextBoard = dto.boardSlug
      ? await this.prisma.board.findUnique({
          where: { slug: dto.boardSlug },
          select: boardWriteAccessSelect(actor.sub),
        })
      : null;

    if (dto.boardSlug && !nextBoard) {
      throw new NotFoundException('Board does not exist.');
    }

    this.assertCanPostToBoard(actor, nextBoard ?? post.board);

    const problem =
      dto.problemNumber === undefined
        ? undefined
        : dto.problemNumber === null
          ? null
          : await this.resolveProblem(dto.problemNumber, actor);
    const targetBoard = nextBoard ?? post.board;
    const willBeProblemDiscussion =
      problem === undefined ? post.problemId !== null : problem !== null;
    if (
      willBeProblemDiscussion &&
      (targetBoard.scope !== BoardScope.GLOBAL || targetBoard.kind !== BoardKind.GENERAL)
    ) {
      throw new BadRequestException('Problem discussion posts must be kept in the global general board.');
    }

    const updated = await this.prisma.post.update({
      where: { id: postId },
      data: {
        boardId: nextBoard?.id,
        problemId: problem?.id ?? (dto.problemNumber !== undefined ? null : undefined),
        title: dto.title,
        contentMd: dto.contentMd,
      },
      include: {
        board: {
          select: {
            slug: true,
            title: true,
            kind: true,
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
            track: true,
            trackNumber: true,
            visibility: true,
            createdById: true,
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
        comments: updated.comments.map((comment) => serializeComment(comment, actor)),
      }, actor),
    };
  }

  async deletePost(id: string, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    await this.assertCanWriteBoard(actor.sub);

    const postId = parseNumericPostId(id);
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: {
        id: true,
        authorId: true,
        board: {
          select: boardWriteAccessSelect(actor.sub),
        },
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

    this.assertCanPostToBoard(actor, post.board);

    await this.prisma.post.delete({
      where: { id: postId },
    });

    return { deleted: true };
  }

  private async migrateDraftAssetsForCreate(
    postId: number,
    userId: string,
    draftKey: string,
    contentMd: string,
  ) {
    assertBoardDraftAssetKey(draftKey);

    const fileNames = extractBoardDraftAssetFileNames([contentMd], draftKey);
    if (fileNames.length === 0) {
      return null;
    }

    const sourceStorage = resolveBoardDraftAssetStorage(userId, draftKey);
    const targetStorage = resolvePostAssetStorage(postId);
    const replacements = new Map<string, string>();
    const sourceKeys: string[] = [];
    const targetKeys: string[] = [];

    for (const fileName of fileNames) {
      const sourceKey = `${sourceStorage.assetPrefix}/${fileName}`;
      const targetKey = `${targetStorage.assetPrefix}/${fileName}`;
      const object = await this.storage.getProblemObject(sourceKey);

      await this.storage.putProblemBuffer(targetKey, object.body, object.contentType);

      replacements.set(
        buildBoardDraftAssetUrl(draftKey, fileName),
        buildPostAssetUrl(postId, fileName),
      );
      sourceKeys.push(sourceKey);
      targetKeys.push(targetKey);
    }

    return {
      contentMd: replaceBoardDraftAssetUrls(contentMd, replacements),
      sourceKeys,
      targetKeys,
    };
  }

  private async ensureDefaultGlobalBoards() {
    const existing = await this.prisma.board.findMany({
      where: {
        slug: {
          in: DEFAULT_GLOBAL_BOARDS_SEED.map((board) => board.slug),
        },
      },
      select: {
        id: true,
        slug: true,
        title: true,
        description: true,
        kind: true,
        scope: true,
        groupId: true,
        contestId: true,
      },
    });

    const existingBySlug = new Map(existing.map((board) => [board.slug, board]));
    const missingBoards = DEFAULT_GLOBAL_BOARDS_SEED.filter(
      (board) => !existingBySlug.has(board.slug),
    );
    const boardsToUpdate = DEFAULT_GLOBAL_BOARDS_SEED.filter((board) => {
      const existingBoard = existingBySlug.get(board.slug);
      if (!existingBoard) {
        return false;
      }

      return (
        existingBoard.title !== board.title ||
        existingBoard.description !== board.description ||
        existingBoard.kind !== board.kind ||
        existingBoard.scope !== BoardScope.GLOBAL ||
        existingBoard.groupId !== null ||
        existingBoard.contestId !== null
      );
    });

    if (missingBoards.length === 0 && boardsToUpdate.length === 0) {
      return;
    }

    await this.prisma.$transaction([
      ...(missingBoards.length > 0
        ? [
            this.prisma.board.createMany({
              data: missingBoards.map((board) => ({
                slug: board.slug,
                title: board.title,
                description: board.description,
                kind: board.kind,
                scope: BoardScope.GLOBAL,
              })),
              skipDuplicates: true,
            }),
          ]
        : []),
      ...boardsToUpdate.map((board) =>
        this.prisma.board.update({
          where: {
            id: existingBySlug.get(board.slug)!.id,
          },
          data: {
            title: board.title,
            description: board.description,
            kind: board.kind,
            scope: BoardScope.GLOBAL,
            groupId: null,
            contestId: null,
          },
        }),
      ),
    ]);
  }

  private async resolveProblem(
    problemNumber: number | undefined,
    actor: AuthenticatedUser,
  ) {
    if (!problemNumber) {
      return null;
    }

    const problem = await this.prisma.problem.findFirst({
      where: { number: problemNumber, deletedAt: null },
      select: {
        id: true,
        visibility: true,
        createdById: true,
      },
    });

    if (!problem) {
      throw new NotFoundException('Problem does not exist.');
    }

    if (!canReadLinkedProblem(problem, actor)) {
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

  private assertCanPostToBoard(
    actor: AuthenticatedUser,
    board: {
      id: number;
      slug: string;
      title: string;
      kind: BoardKind;
      scope: BoardScope;
      group?: {
        id: string;
        ownerId: string;
        visibility: GroupVisibility;
        members?: Array<{ userId: string }>;
      } | null;
      contest?: {
        id: string;
        visibility: ContestVisibility;
        hostId: string;
        participants?: Array<{ userId: string }>;
        group?: {
          id: string;
          ownerId: string;
          visibility: GroupVisibility;
          members?: Array<{ userId: string }>;
        } | null;
      } | null;
    },
  ) {
    if (actor.role === UserRole.ADMIN || actor.role === UserRole.MODERATOR) {
      return;
    }

    if (board.kind === BoardKind.NOTICE) {
      throw new ForbiddenException(
        'Only moderators and administrators can write posts in the notice board.',
      );
    }

    if (board.scope === BoardScope.GLOBAL) {
      return;
    }

    if (board.scope === BoardScope.GROUP) {
      if (canManageGroupScope(board.group, actor.sub)) {
        return;
      }

      throw new ForbiddenException(
        'You do not have permission to write in this board.',
      );
    }

    if (
      board.scope === BoardScope.CONTEST &&
      canManageContestScope(board.contest, actor.sub)
    ) {
      return;
    }

    throw new ForbiddenException('You do not have permission to write in this board.');
  }
}

@Controller()
export class BoardsController {
  constructor(private readonly boardsService: BoardsService) {}

  @Public()
  @Get('boards')
  async list(
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.boardsService.list(query, user);
  }

  @Public()
  @Get('boards/:slug')
  async detail(
    @Param('slug') slug: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.boardsService.detail(slug, user);
  }

  @Public()
  @Get('posts')
  async listPosts(
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.boardsService.listPosts(query, user);
  }

  @Public()
  @Get('posts/:id')
  async getPost(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.boardsService.getPost(id, user);
  }

  @Post('posts/:id/like')
  async likePost(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.boardsService.likePost(id, user);
  }

  @Delete('posts/:id/like')
  async unlikePost(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.boardsService.unlikePost(id, user);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Get('admin/post-reports')
  async listAdminPostReports(
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.boardsService.listAdminPostReports(query, user);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Get('admin/post-reports/:id')
  async getAdminPostReport(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.boardsService.getAdminPostReport(id, user);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Patch('admin/post-reports/:id')
  async updateAdminPostReport(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdatePostReportDto,
  ) {
    return this.boardsService.updateAdminPostReport(id, user, dto);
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

  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 8 * 1024 * 1024,
      },
    }),
  )
  @Post('board-drafts/:draftKey/assets')
  async uploadDraftAsset(
    @Param('draftKey') draftKey: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @UploadedFile() file: UploadedImageFile | undefined,
  ) {
    return this.boardsService.uploadDraftAsset(draftKey, user, file);
  }

  @Get('board-drafts/:draftKey/assets/:filename')
  async getDraftAsset(
    @Param('draftKey') draftKey: string,
    @Param('filename') fileName: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Res() response: Response,
  ) {
    const asset = await this.boardsService.getDraftAsset(draftKey, fileName, user);
    response.setHeader('Content-Type', asset.contentType);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    response.send(asset.body);
  }

  @Public()
  @Get('posts/:id/assets/:filename')
  async getPostAsset(
    @Param('id') id: string,
    @Param('filename') fileName: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Res() response: Response,
  ) {
    const asset = await this.boardsService.getPostAsset(id, fileName, user);
    response.setHeader('Content-Type', asset.contentType);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    response.send(asset.body);
  }

  @Post('posts/:id/comments')
  async createComment(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateCommentDto,
  ) {
    return this.boardsService.createComment(id, user, dto);
  }

  @Patch('posts/:id/comments/:commentId')
  async updateComment(
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateCommentDto,
  ) {
    return this.boardsService.updateComment(id, commentId, user, dto);
  }

  @Delete('posts/:id/comments/:commentId')
  async deleteComment(
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.boardsService.deleteComment(id, commentId, user);
  }

  @Post('posts/:id/reports')
  async createPostReport(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreatePostReportDto,
  ) {
    return this.boardsService.createPostReport(id, user, dto);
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
  id: number;
  slug: string;
  title: string;
  description: string | null;
  kind: BoardKind;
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
    kind: board.kind,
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
    id: number;
    title: string;
    contentMd: string;
    isPinned: boolean;
    viewCount: number;
    likeCount: number;
    createdAt: Date;
    updatedAt: Date;
    board: { slug: string; title: string; kind: BoardKind };
    author: { id: string; handle: string; displayName: string };
    problem?: {
      title: string;
      number: number;
      track: ProblemTrack;
      trackNumber: number;
      visibility: ProblemVisibility;
      createdById: string;
    } | null;
    _count?: { comments: number };
    likes?: Array<{ userId: string }>;
  },
    extra?: {
      comments?: Array<ReturnType<typeof serializeComment>>;
      viewerReportStatus?: PostReportStatus | null;
      viewerReportedAt?: Date | null;
    },
    viewer?: AuthenticatedUser,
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
      problem:
        post.problem && canReadLinkedProblem(post.problem, viewer)
        ? {
            title: post.problem.title,
            number: post.problem.number,
            track: post.problem.track,
            trackNumber: post.problem.trackNumber,
            visibility: post.problem.visibility,
          }
        : null,
      commentCount: post._count?.comments ?? 0,
      likedByMe: !!post.likes?.length,
      comments: extra?.comments,
      viewerCanReport: !!viewer && viewer.sub !== post.author.id,
      viewerReportStatus: extra?.viewerReportStatus ?? null,
      viewerReportedAt: extra?.viewerReportedAt ?? null,
    };
  }

function parseBoardKind(value: string | undefined) {
  if (!value?.trim()) {
    return undefined;
  }

  const normalized = value.trim().toUpperCase();

  if (normalized === BoardKind.GENERAL) {
    return BoardKind.GENERAL;
  }

  if (normalized === BoardKind.NOTICE) {
    return BoardKind.NOTICE;
  }

  if (normalized === BoardKind.TIPS) {
    return BoardKind.TIPS;
  }

  if (normalized === BoardKind.QNA) {
    return BoardKind.QNA;
  }

  return undefined;
}

function parsePostReportStatus(value: string | undefined) {
  if (!value?.trim()) {
    return undefined;
  }

  const normalized = value.trim().toUpperCase();

  if (normalized === PostReportStatus.PENDING) {
    return PostReportStatus.PENDING;
  }

  if (normalized === PostReportStatus.RESOLVED) {
    return PostReportStatus.RESOLVED;
  }

  if (normalized === PostReportStatus.DISMISSED) {
    return PostReportStatus.DISMISSED;
  }

  throw new BadRequestException('Post report status is invalid.');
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

function parseNumericPostId(value: string) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new BadRequestException('Post id is invalid.');
  }

  return parsed;
}

function buildBoardReadWhere(
  user?: AuthenticatedUser,
): Prisma.BoardWhereInput {
  if (user && (user.role === UserRole.ADMIN || user.role === UserRole.MODERATOR)) {
    return {};
  }

  if (!user) {
    return {
      OR: [
        { scope: BoardScope.GLOBAL },
        {
          scope: BoardScope.GROUP,
          group: {
            visibility: GroupVisibility.PUBLIC,
          },
        },
        {
          scope: BoardScope.CONTEST,
          contest: {
            visibility: ContestVisibility.PUBLIC,
          },
        },
      ],
    };
  }

  return {
    OR: [
      { scope: BoardScope.GLOBAL },
      {
        scope: BoardScope.GROUP,
        group: {
          OR: [
            { visibility: GroupVisibility.PUBLIC },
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
      {
        scope: BoardScope.CONTEST,
        contest: {
          OR: [
            { visibility: ContestVisibility.PUBLIC },
            { hostId: user.sub },
            {
              participants: {
                some: {
                  userId: user.sub,
                },
              },
            },
            {
              visibility: ContestVisibility.GROUP_ONLY,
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
        },
      },
    ],
  };
}

function boardWriteAccessSelect(userId: string) {
  return {
    id: true,
    slug: true,
    title: true,
    kind: true,
    scope: true,
    group: {
      select: {
        id: true,
        ownerId: true,
        visibility: true,
        members: {
          where: { userId },
          select: { userId: true },
          take: 1,
        },
      },
    },
    contest: {
      select: {
        id: true,
        visibility: true,
        hostId: true,
        participants: {
          where: { userId },
          select: { userId: true },
          take: 1,
        },
        group: {
          select: {
            id: true,
            ownerId: true,
            visibility: true,
            members: {
              where: { userId },
              select: { userId: true },
              take: 1,
            },
          },
        },
      },
    },
  } as const;
}

function canReadLinkedProblem(
  problem: {
    visibility: ProblemVisibility;
    createdById: string;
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
    user.role === UserRole.MODERATOR
  );
}

function canManageGroupScope(
  group:
    | {
        ownerId: string;
        members?: Array<{ userId: string }>;
      }
    | null
    | undefined,
  userId: string,
) {
  return !!group && (group.ownerId === userId || !!group.members?.length);
}

function canManageContestScope(
  contest:
    | {
        visibility: ContestVisibility;
        hostId: string;
        participants?: Array<{ userId: string }>;
        group?: {
          ownerId: string;
          members?: Array<{ userId: string }>;
        } | null;
      }
    | null
    | undefined,
  userId: string,
) {
  if (!contest) {
    return false;
  }

  if (contest.hostId === userId || !!contest.participants?.length) {
    return true;
  }

  return (
    contest.visibility === ContestVisibility.GROUP_ONLY &&
    canManageGroupScope(contest.group, userId)
  );
}

function serializeComment(comment: {
  id: string;
  contentMd: string;
  createdAt: Date;
  updatedAt: Date;
  author: { id: string; handle: string; displayName: string };
}, viewer?: AuthenticatedUser) {
  return {
    id: comment.id,
    contentMd: comment.contentMd,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
    author: comment.author,
    canEdit: canManageComment({ authorId: comment.author.id }, viewer),
    canDelete: canManageComment({ authorId: comment.author.id }, viewer),
  };
}

function canManageComment(
  comment: { authorId: string },
  viewer?: AuthenticatedUser,
) {
  if (!viewer) {
    return false;
  }

  return (
    viewer.sub === comment.authorId ||
    viewer.role === UserRole.ADMIN ||
    viewer.role === UserRole.MODERATOR
  );
}

function serializePostReport(
  report: {
    id: string;
    status: PostReportStatus;
    reason: string;
    reviewNote: string | null;
    reviewedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    post?: {
      id: number;
      title: string;
      board?:
        | { slug: string; title: string }
        | { slug: string; title: string; kind: BoardKind }
        | null;
      author?: { id: string; handle: string; displayName: string } | null;
    } | null;
    reporter: { id: string; handle: string; displayName: string };
    reviewedBy?: { id: string; handle: string; displayName: string } | null;
  },
  extra?: {
    post?: ReturnType<typeof serializePost>;
  },
) {
  return {
    id: report.id,
    status: report.status,
    reason: report.reason,
    reviewNote: report.reviewNote,
    reviewedAt: report.reviewedAt,
    createdAt: report.createdAt,
    updatedAt: report.updatedAt,
    post: extra?.post ?? report.post ?? null,
    reporter: report.reporter,
    reviewedBy: report.reviewedBy ?? null,
  };
}

function resolvePostAssetStorage(postId: number | string) {
  return {
    assetPrefix: `assets/boards/posts/${postId}`,
  };
}

function resolveBoardDraftAssetStorage(userId: string, draftKey: string) {
  return {
    assetPrefix: `assets/board-drafts/${userId}/${draftKey}`,
  };
}

function normalizeBoardAssetContentType(mimeType: string) {
  if (mimeType === 'image/png') {
    return 'image/png';
  }

  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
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

function buildBoardAssetFileName(originalName: string, contentType: string) {
  const extension = getBoardAssetExtension(contentType);
  const baseName = originalName.replace(/\.[^.]+$/, '');
  const slug = baseName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const prefix = slug || 'image';
  return `${Date.now()}-${randomUUID().slice(0, 8)}-${prefix}.${extension}`;
}

function buildBoardAssetAltText(originalName: string) {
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

function getBoardAssetExtension(contentType: string) {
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

function buildPostAssetUrl(postId: number | string, fileName: string) {
  const baseUrl = apiConfig.urls.api.replace(/\/$/, '');
  return `${baseUrl}/posts/${encodeURIComponent(postId)}/assets/${encodeURIComponent(fileName)}`;
}

function buildBoardDraftAssetUrl(draftKey: string, fileName: string) {
  const baseUrl = apiConfig.urls.api.replace(/\/$/, '');
  return `${baseUrl}/board-drafts/${encodeURIComponent(draftKey)}/assets/${encodeURIComponent(fileName)}`;
}

function assertBoardDraftAssetKey(draftKey: string) {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(draftKey)) {
    throw new BadRequestException('Invalid draft asset key.');
  }
}

function extractBoardDraftAssetFileNames(values: string[], draftKey: string) {
  const prefix = escapeRegExp(buildBoardDraftAssetUrl(draftKey, ''));
  const pattern = new RegExp(`${prefix}([^\\s)\"]+)`, 'g');
  const fileNames = new Set<string>();

  for (const value of values) {
    let match: RegExpExecArray | null = null;
    while ((match = pattern.exec(value)) !== null) {
      fileNames.add(decodeURIComponent(match[1] ?? ''));
    }
  }

  return [...fileNames];
}

function replaceBoardDraftAssetUrls(
  value: string,
  replacements: Map<string, string>,
) {
  let nextValue = value;

  for (const [source, target] of replacements.entries()) {
    nextValue = nextValue.split(source).join(target);
  }

  return nextValue;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
