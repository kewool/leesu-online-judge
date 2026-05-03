import {
  BadRequestException,
  Body,
  ConflictException,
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
import {
  ExternalSystem,
  Prisma,
  ProblemTrack,
  ProblemVisibility,
  SubmissionKind,
  SubmissionVerdict,
  UserRole,
} from '@prisma/client';
import {
  IsEmail,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import {
  CurrentUser,
  Public,
  Roles,
  type AuthenticatedUser,
} from '../common/auth';
import { apiConfig } from '../common/config';
import {
  DEFAULT_LANGUAGE_KEY,
  SUPPORTED_LANGUAGE_KEYS,
} from '../common/languages';
import { SUPPORTED_LOCALES, normalizeLocale } from '../common/locales';
import { MainPrismaService } from '../common/prisma.service';
import {
  type RestrictionScope,
  getRestrictionSnapshot,
} from '../common/restrictions';
import { StorageService } from '../common/storage.service';
import type { Response } from 'express';
import { buildProblemScoreCase } from './scoring';

const CHECKER_ERROR_VERDICT = 'CHECKER_ERROR' as SubmissionVerdict;

class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  displayName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  bio?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  school?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2)
  countryCode?: string;
}

class UpdateSettingsDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsBoolean()
  emailNotificationsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  submissionAlertsEnabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  @IsIn(SUPPORTED_LOCALES)
  locale?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  @IsIn(SUPPORTED_LANGUAGE_KEYS as unknown as string[])
  preferredLanguage?: string;
}

class UpdateUserRoleDto {
  @IsEnum(UserRole)
  role!: UserRole;
}

class UpdateAdminUserDto {
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9_]{3,20}$/)
  handle?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  displayName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  bio?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  school?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2)
  countryCode?: string;

  @IsOptional()
  @IsBoolean()
  excludeFromRanking?: boolean;

  @IsOptional()
  @IsBoolean()
  excludeFromSubmissionStatus?: boolean;
}

class UpdateUserRestrictionDto {
  @IsBoolean()
  active!: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  durationSeconds?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

type UploadedImageFile = {
  buffer: Buffer;
  mimetype: string;
};

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: MainPrismaService,
    private readonly storage: StorageService,
  ) {}

  async getProfile(handle: string, viewer?: AuthenticatedUser) {
    const user = await this.prisma.user.findUnique({
      where: { handle },
      select: {
        id: true,
        handle: true,
        displayName: true,
        bio: true,
        avatarKey: true,
        school: true,
        countryCode: true,
        role: true,
        rating: true,
        duelRating: true,
        duelWins: true,
        duelLosses: true,
        duelDraws: true,
        solvedCount: true,
        acceptedCount: true,
        submissionCount: true,
        createdAt: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User does not exist.');
    }

    const canViewPrivate = canViewPrivateUserActivity(user.id, viewer);
    const counts = await this.loadVisibleUserCounts(user.id, canViewPrivate);

    return {
      user: serializePublicUser({
        ...user,
        ...counts,
      }, canViewPrivate),
    };
  }

  async getProfileStats(handle: string, viewer?: AuthenticatedUser) {
    const user = await this.prisma.user.findUnique({
      where: { handle },
      select: {
        id: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User does not exist.');
    }

    const canViewPrivate = canViewPrivateUserActivity(user.id, viewer);
    const problemScoreCase = buildProblemScoreCase('p."difficulty"');
    const visibleProblemFilter = Prisma.sql`
      AND p."deletedAt" IS NULL
      AND p."track" = CAST(${ProblemTrack.ALGORITHM} AS "ProblemTrack")
      AND p."createdById" <> ${user.id}
      ${
        canViewPrivate
          ? Prisma.empty
          : Prisma.sql`AND p."visibility" = CAST(${ProblemVisibility.PUBLIC} AS "ProblemVisibility")`
      }
    `;
    const eligibleSubmissionCte = Prisma.sql`
      WITH base AS (
        SELECT
          s."id",
          s."problemId",
          s."languageKey",
          s."verdict",
          s."submittedAt",
          ROW_NUMBER() OVER (
            PARTITION BY s."problemId"
            ORDER BY s."submittedAt" ASC, s."id" ASC
          ) AS "submissionRank"
        FROM "Submission" s
        INNER JOIN "Problem" p ON p."id" = s."problemId"
        WHERE s."userId" = ${user.id}
          AND s."kind" = CAST(${SubmissionKind.NORMAL} AS "SubmissionKind")
          AND s."verdict" <> CAST(${SubmissionVerdict.SYSTEM_ERROR} AS "SubmissionVerdict")
          AND s."verdict" <> CAST(${CHECKER_ERROR_VERDICT} AS "SubmissionVerdict")
          ${visibleProblemFilter}
      ),
      ranked AS (
        SELECT
          base.*,
          MIN(
            CASE
              WHEN base."verdict" = CAST(${SubmissionVerdict.ACCEPTED} AS "SubmissionVerdict")
              THEN base."submissionRank"
              ELSE NULL
            END
          ) OVER (PARTITION BY base."problemId") AS "firstAcceptedRank"
        FROM base
      ),
      eligible AS (
        SELECT *
        FROM ranked
        WHERE ranked."firstAcceptedRank" IS NULL
          OR ranked."submissionRank" <= ranked."firstAcceptedRank"
      )
    `;

    const [
      verdictRows,
      languageRows,
      contributionRows,
      [summary],
      topTags,
    ] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{ verdict: SubmissionVerdict; count: number | bigint }>
      >(Prisma.sql`
        ${eligibleSubmissionCte}
        SELECT
          eligible."verdict",
          COUNT(*)::int AS "count"
        FROM eligible
        GROUP BY eligible."verdict"
      `),
      this.prisma.$queryRaw<
        Array<{
          languageKey: string;
          total: number | bigint;
          accepted: number | bigint;
        }>
      >(Prisma.sql`
        ${eligibleSubmissionCte}
        SELECT
          eligible."languageKey",
          COUNT(*)::int AS "total",
          COUNT(*) FILTER (
            WHERE eligible."verdict" = CAST(${SubmissionVerdict.ACCEPTED} AS "SubmissionVerdict")
          )::int AS "accepted"
        FROM eligible
        GROUP BY eligible."languageKey"
      `),
      this.prisma.$queryRaw<Array<{ date: Date; count: number | bigint }>>(
        Prisma.sql`
          ${eligibleSubmissionCte}
          SELECT
            DATE_TRUNC('day', eligible."submittedAt")::date AS "date",
            COUNT(*)::int AS "count"
          FROM eligible
          WHERE eligible."submittedAt" >= (CURRENT_DATE - INTERVAL '364 days')
          GROUP BY 1
          ORDER BY 1 ASC
        `,
      ),
      this.prisma.$queryRaw<
        Array<{
          total: number | bigint;
          accepted: number | bigint;
          distinctSolved: number | bigint;
          distinctAttempted: number | bigint;
          latestSubmissionAt: Date | null;
        }>
      >(Prisma.sql`
        ${eligibleSubmissionCte}
        SELECT
          COUNT(*)::int AS "total",
          COUNT(*) FILTER (
            WHERE eligible."verdict" = CAST(${SubmissionVerdict.ACCEPTED} AS "SubmissionVerdict")
          )::int AS "accepted",
          COUNT(DISTINCT eligible."problemId") FILTER (
            WHERE eligible."verdict" = CAST(${SubmissionVerdict.ACCEPTED} AS "SubmissionVerdict")
          )::int AS "distinctSolved",
          COUNT(DISTINCT eligible."problemId")::int AS "distinctAttempted",
          MAX(eligible."submittedAt") AS "latestSubmissionAt"
        FROM eligible
      `),
      this.prisma.$queryRaw<
        Array<{
          id: number;
          name: string;
          color: string;
          score: number | bigint;
          solvedCount: number | bigint;
        }>
      >(Prisma.sql`
        WITH solved AS (
          SELECT DISTINCT
            s."problemId"
          FROM "Submission" s
          INNER JOIN "Problem" p ON p."id" = s."problemId"
          WHERE s."userId" = ${user.id}
            AND s."verdict" = 'ACCEPTED'
            AND s."kind" = 'NORMAL'
            AND p."difficulty" IS NOT NULL
            AND p."deletedAt" IS NULL
            AND p."track" = CAST(${ProblemTrack.ALGORITHM} AS "ProblemTrack")
            AND p."createdById" <> s."userId"
            ${
              canViewPrivate
                ? Prisma.empty
                : Prisma.sql`AND p."visibility" = 'PUBLIC'`
            }
        )
        SELECT
          t."id",
          t."name",
          t."color",
          COUNT(*)::int AS "solvedCount",
          COALESCE(SUM(${problemScoreCase}), 0)::int AS "score"
        FROM solved
        INNER JOIN "Problem" p ON p."id" = solved."problemId"
        INNER JOIN "ProblemTagOnProblem" ptp ON ptp."problemId" = p."id"
        INNER JOIN "ProblemTag" t ON t."id" = ptp."tagId"
        GROUP BY t."id", t."name", t."color"
        ORDER BY "score" DESC, "solvedCount" DESC, t."name" ASC
        LIMIT 10
      `),
    ]);

    const verdictCounts = new Map(
      verdictRows.map((entry) => [entry.verdict, Number(entry.count)]),
    );
    const total = Number(summary?.total ?? 0);
    const accepted = Number(summary?.accepted ?? 0);
    const acceptanceRate = total > 0 ? Math.round((accepted / total) * 1000) / 10 : 0;

    const languages = languageRows
      .map((entry) => ({
        languageKey: entry.languageKey,
        total: Number(entry.total),
        accepted: Number(entry.accepted),
      }))
      .sort((left, right) => {
        if (right.total !== left.total) {
          return right.total - left.total;
        }

        if (right.accepted !== left.accepted) {
          return right.accepted - left.accepted;
        }

        return left.languageKey.localeCompare(right.languageKey);
      });

    return {
      stats: {
        total,
        accepted,
        wrong: verdictCounts.get('WRONG_ANSWER') ?? 0,
        timeLimitExceeded: verdictCounts.get('TIME_LIMIT_EXCEEDED') ?? 0,
        memoryLimitExceeded: verdictCounts.get('MEMORY_LIMIT_EXCEEDED') ?? 0,
        outputLimitExceeded: verdictCounts.get('OUTPUT_LIMIT_EXCEEDED') ?? 0,
        runtimeError: verdictCounts.get('RUNTIME_ERROR') ?? 0,
        compileError: verdictCounts.get('COMPILATION_ERROR') ?? 0,
        presentationError: verdictCounts.get('PRESENTATION_ERROR') ?? 0,
        systemError: verdictCounts.get('SYSTEM_ERROR') ?? 0,
        partial: verdictCounts.get('PARTIAL') ?? 0,
        distinctSolved: Number(summary?.distinctSolved ?? 0),
        distinctAttempted: Number(summary?.distinctAttempted ?? 0),
        acceptanceRate,
        latestSubmissionAt: summary?.latestSubmissionAt ?? null,
        languages,
        topTags: topTags.map((entry) => ({
          slug: String(entry.id),
          name: entry.name,
          color: entry.color,
          score: Number(entry.score),
          solvedCount: Number(entry.solvedCount),
        })),
        contributions: contributionRows.map((row) => ({
          date: new Date(row.date).toISOString().split('T')[0],
          count: Number(row.count),
        })),
      },
    };
  }

  private async loadVisibleUserCounts(
    userId: string,
    includePrivate: boolean,
  ) {
    const submissionProblemWhere: Prisma.ProblemWhereInput = {
      deletedAt: null,
      track: ProblemTrack.ALGORITHM,
      createdById: {
        not: userId,
      },
      ...(includePrivate
        ? {}
        : {
            visibility: ProblemVisibility.PUBLIC,
          }),
    };
    const acceptedWhere: Prisma.SubmissionWhereInput = {
      userId,
      kind: SubmissionKind.NORMAL,
      verdict: SubmissionVerdict.ACCEPTED,
      problem: submissionProblemWhere,
    };
    const submissionWhere: Prisma.SubmissionWhereInput = {
      userId,
      kind: SubmissionKind.NORMAL,
      verdict: {
        notIn: [
          SubmissionVerdict.SYSTEM_ERROR,
          CHECKER_ERROR_VERDICT,
        ],
      },
      problem: submissionProblemWhere,
    };
    const totalSolvedWhere: Prisma.SubmissionWhereInput = {
      userId,
      kind: SubmissionKind.NORMAL,
      verdict: SubmissionVerdict.ACCEPTED,
      problem: {
        deletedAt: null,
        track: ProblemTrack.ALGORITHM,
        createdById: {
          not: userId,
        },
      },
    };
    const publicSolvedWhere: Prisma.SubmissionWhereInput = {
      ...totalSolvedWhere,
      problem: {
        deletedAt: null,
        track: ProblemTrack.ALGORITHM,
        visibility: ProblemVisibility.PUBLIC,
        createdById: {
          not: userId,
        },
      },
    };

    const [submissionCount, acceptedCount, totalSolvedProblems, publicSolvedProblems] = await Promise.all([
      this.prisma.submission.count({
        where: submissionWhere,
      }),
      this.prisma.submission.count({
        where: acceptedWhere,
      }),
      this.prisma.submission.findMany({
        where: totalSolvedWhere,
        distinct: ['problemId'],
        select: {
          problemId: true,
        },
      }),
      this.prisma.submission.findMany({
        where: publicSolvedWhere,
        distinct: ['problemId'],
        select: {
          problemId: true,
        },
      }),
    ]);

    return {
      submissionCount,
      acceptedCount,
      solvedCount: includePrivate ? totalSolvedProblems.length : publicSolvedProblems.length,
      publicSolvedCount: publicSolvedProblems.length,
      totalSolvedCount: totalSolvedProblems.length,
    };
  }

  async updateMe(userId: string, dto: UpdateProfileDto) {
    try {
      const user = await this.prisma.user.update({
        where: { id: userId },
        data: {
          displayName: dto.displayName?.trim(),
          bio: dto.bio,
          school: dto.school,
          countryCode: dto.countryCode?.trim().toUpperCase(),
        },
        select: {
          id: true,
          handle: true,
          displayName: true,
          bio: true,
          avatarKey: true,
          school: true,
          countryCode: true,
          rating: true,
          duelRating: true,
          duelWins: true,
          duelLosses: true,
          duelDraws: true,
          solvedCount: true,
          acceptedCount: true,
          submissionCount: true,
        },
      });

      return { user: serializeSelfUser(user) };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Handle, email, or display name is already in use.');
      }

      throw error;
    }
  }

  async uploadAvatar(userId: string, file: UploadedImageFile | undefined) {
    if (!file) {
      throw new BadRequestException('Avatar image is required.');
    }

    const allowedMimeTypes = new Set([
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);

    if (!allowedMimeTypes.has(file.mimetype)) {
      throw new BadRequestException(
        'Only JPG, PNG, and WEBP images are allowed.',
      );
    }

    const currentUser = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        handle: true,
        avatarKey: true,
      },
    });

    if (!currentUser) {
      throw new NotFoundException('User does not exist.');
    }

    const extension = getAvatarExtension(file.mimetype);
    const avatarKey = `avatars/${userId}/${Date.now()}.${extension}`;

    await this.storage.putProblemBuffer(avatarKey, file.buffer, file.mimetype);

    let user: Prisma.UserGetPayload<{ select: typeof selfUserSelect }>;
    try {
      user = await this.prisma.user.update({
        where: { id: userId },
        data: {
          avatarKey,
        },
        select: selfUserSelect,
      });
    } catch (error) {
      await this.storage.deleteProblemObject(avatarKey).catch(() => undefined);
      throw error;
    }

    if (currentUser.avatarKey && currentUser.avatarKey !== avatarKey) {
      await this.storage
        .deleteProblemObject(currentUser.avatarKey)
        .catch(() => undefined);
    }

    return { user: serializeSelfUser(user) };
  }

  async deleteAvatar(userId: string) {
    const currentUser = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        avatarKey: true,
      },
    });

    if (!currentUser) {
      throw new NotFoundException('User does not exist.');
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        avatarKey: null,
      },
    });

    if (currentUser.avatarKey) {
      await this.storage
        .deleteProblemObject(currentUser.avatarKey)
        .catch(() => undefined);
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: selfUserSelect,
    });

    if (!user) {
      throw new NotFoundException('User does not exist.');
    }

    return { user: serializeSelfUser(user) };
  }

  async getAvatarByHandle(handle: string) {
    const user = await this.prisma.user.findUnique({
      where: { handle },
      select: {
        avatarKey: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User does not exist.');
    }

    if (!user.avatarKey) {
      throw new NotFoundException('Avatar does not exist.');
    }

    return this.storage.getProblemObject(user.avatarKey);
  }

  async getSettings(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        locale: true,
        preferredLanguage: true,
        emailNotificationsEnabled: true,
        submissionAlertsEnabled: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User does not exist.');
    }

    return { settings: user };
  }

  async updateSettings(userId: string, dto: UpdateSettingsDto) {
    const normalizedLocale =
      dto.locale === undefined ? undefined : normalizeLocale(dto.locale);
    const preferredLanguage =
      dto.preferredLanguage === undefined
        ? undefined
        : dto.preferredLanguage || DEFAULT_LANGUAGE_KEY;
    const normalizedEmail =
      dto.email === undefined ? undefined : dto.email.trim().toLowerCase();

    try {
      const user = await this.prisma.user.update({
        where: { id: userId },
        data: {
          email: normalizedEmail,
          locale: normalizedLocale,
          preferredLanguage,
          emailNotificationsEnabled: dto.emailNotificationsEnabled,
          submissionAlertsEnabled: dto.submissionAlertsEnabled,
        },
        select: {
          email: true,
          locale: true,
          preferredLanguage: true,
          emailNotificationsEnabled: true,
          submissionAlertsEnabled: true,
        },
      });

      return { settings: user };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Handle, email, or display name is already in use.');
      }
      throw error;
    }
  }

  async listAdminUsers(
    query: Record<string, string | undefined>,
    actor: AuthenticatedUser | undefined,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize ?? '20')));
    const search = query.search?.trim();
    const role = parseUserRole(query.role);

    const where = {
      role,
      OR: search
        ? [
            {
              handle: {
                contains: search,
                mode: 'insensitive' as const,
              },
            },
            {
              email: {
                contains: search,
                mode: 'insensitive' as const,
              },
            },
            {
              displayName: {
                contains: search,
                mode: 'insensitive' as const,
              },
            },
          ]
        : undefined,
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: adminUserListSelect,
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      items: items.map((item) => serializeAdminUser(item)),
      pagination: {
        page,
        pageSize,
        total,
      },
    };
  }

  async getAdminUser(id: string, actor: AuthenticatedUser | undefined) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        ...adminUserListSelect,
        bio: true,
        school: true,
        countryCode: true,
        locale: true,
        preferredLanguage: true,
        emailNotificationsEnabled: true,
        submissionAlertsEnabled: true,
        updatedAt: true,
        authoredProblems: {
          where: {
            deletedAt: null,
          },
          orderBy: [{ updatedAt: 'desc' }],
          take: 10,
          select: {
            id: true,
            number: true,
            title: true,
            visibility: true,
            updatedAt: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User does not exist.');
    }

    return {
      user: serializeAdminUser(user, {
        authoredProblems: user.authoredProblems,
      }),
    };
  }

  async updateAdminUser(
    id: string,
    actor: AuthenticatedUser | undefined,
    dto: UpdateAdminUserDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MODERATOR) {
      throw new ForbiddenException(
        'You do not have permission to manage users.',
      );
    }

    const target = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        handle: true,
        email: true,
        role: true,
        displayName: true,
        bio: true,
        school: true,
        countryCode: true,
        excludeFromRanking: true,
        excludeFromSubmissionStatus: true,
      },
    });

    if (!target) {
      throw new NotFoundException('User does not exist.');
    }

    if (actor.role === UserRole.MODERATOR && target.role !== UserRole.USER) {
      throw new ForbiddenException(
        'Moderators can only edit regular user profiles.',
      );
    }

    const data: Prisma.UserUpdateInput = {};
    const nextPayload: Record<string, Prisma.InputJsonValue | null> = {};

    if (dto.handle !== undefined) {
      const handle = dto.handle.trim();
      data.handle = handle;
      nextPayload.handle = handle;
    }

    if (dto.email !== undefined) {
      const email = dto.email.trim().toLowerCase();
      data.email = email;
      nextPayload.email = email;
    }

    if (dto.displayName !== undefined) {
      const displayName = dto.displayName.trim();
      if (!displayName) {
        throw new BadRequestException('Display name is required.');
      }
      data.displayName = displayName;
      nextPayload.displayName = displayName;
    }

    if (dto.bio !== undefined) {
      const bio = dto.bio?.trim() ? dto.bio.trim() : null;
      data.bio = bio;
      nextPayload.bio = bio;
    }

    if (dto.school !== undefined) {
      const school = dto.school?.trim() ? dto.school.trim() : null;
      data.school = school;
      nextPayload.school = school;
    }

    if (dto.countryCode !== undefined) {
      const countryCode = dto.countryCode?.trim()
        ? dto.countryCode.trim().toUpperCase()
        : null;
      data.countryCode = countryCode;
      nextPayload.countryCode = countryCode;
    }

    if (dto.excludeFromRanking !== undefined) {
      data.excludeFromRanking = dto.excludeFromRanking;
      nextPayload.excludeFromRanking = dto.excludeFromRanking;
    }

    if (dto.excludeFromSubmissionStatus !== undefined) {
      data.excludeFromSubmissionStatus = dto.excludeFromSubmissionStatus;
      nextPayload.excludeFromSubmissionStatus =
        dto.excludeFromSubmissionStatus;
    }

    if (Object.keys(data).length === 0) {
      throw new BadRequestException('No user fields were provided.');
    }

    const previousPayload: Prisma.InputJsonObject = {
      handle: target.handle,
      email: target.email,
      displayName: target.displayName,
      bio: target.bio,
      school: target.school,
      countryCode: target.countryCode,
      excludeFromRanking: target.excludeFromRanking,
      excludeFromSubmissionStatus: target.excludeFromSubmissionStatus,
    };
    const auditPayload: Prisma.InputJsonObject = {
      previous: previousPayload,
      next: nextPayload as Prisma.InputJsonObject,
    };

    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.user.update({
          where: { id },
          data,
          select: adminUserListSelect,
        });

        await tx.auditLog.create({
          data: {
            actorId: actor.sub,
            action: 'user.profile.updated',
            targetType: 'user',
            targetId: target.id,
            payload: auditPayload,
          },
        });

        return updated;
      });

      return { user: serializeAdminUser(user) };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Handle, email, or display name is already in use.');
      }
      throw error;
    }
  }

  async updateUserRole(
    id: string,
    actor: AuthenticatedUser | undefined,
    dto: UpdateUserRoleDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Only administrators can change roles.');
    }

    const target = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        handle: true,
        role: true,
      },
    });

    if (!target) {
      throw new NotFoundException('User does not exist.');
    }

    if (target.id === actor.sub) {
      throw new ForbiddenException('You cannot change your own role.');
    }

    const user = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: {
          role: dto.role,
        },
        select: adminUserListSelect,
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'user.role.updated',
          targetType: 'user',
          targetId: target.id,
          payload: {
            previousRole: target.role,
            nextRole: dto.role,
          },
        },
      });

      return updated;
    });

    return { user: serializeAdminUser(user) };
  }

  async updateUserRestriction(
    id: string,
    scope: RestrictionScope,
    actor: AuthenticatedUser | undefined,
    dto: UpdateUserRestrictionDto,
  ) {
    if (!actor) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const target = await this.prisma.user.findUnique({
      where: { id },
      select: {
        ...adminUserListSelect,
      },
    });

    if (!target) {
      throw new NotFoundException('User does not exist.');
    }

    if (target.id === actor.sub) {
      throw new ForbiddenException('You cannot change your own restrictions.');
    }

    if (actor.role === UserRole.MODERATOR && target.role !== UserRole.USER) {
      throw new ForbiddenException(
        'Moderators can only manage restriction settings for regular users.',
      );
    }

    if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MODERATOR) {
      throw new ForbiddenException(
        'You do not have permission to manage restrictions.',
      );
    }

    const reason = dto.reason?.trim() ? dto.reason.trim() : null;
    const until =
      dto.active && dto.durationSeconds && dto.durationSeconds > 0
        ? new Date(Date.now() + dto.durationSeconds * 1000)
        : null;

    const data = buildRestrictionUpdate(scope, dto.active, reason, until);

    const user = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data,
        select: adminUserListSelect,
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'user.restriction.updated',
          targetType: 'user',
          targetId: target.id,
          payload: {
            scope,
            active: dto.active,
            durationSeconds: dto.durationSeconds ?? null,
            reason,
            until,
          },
        },
      });

      return updated;
    });

    return { user: serializeAdminUser(user) };
  }

  async deleteMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        _count: {
          select: {
            authoredProblems: true,
            groupsOwned: true,
            contestHosts: true,
            duelMatchesAsPlayerA: true,
            duelMatchesAsPlayerB: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User does not exist.');
    }

    if (
      user._count.authoredProblems > 0 ||
      user._count.groupsOwned > 0 ||
      user._count.contestHosts > 0 ||
      user._count.duelMatchesAsPlayerA > 0 ||
      user._count.duelMatchesAsPlayerB > 0
    ) {
      throw new ForbiddenException(
        'This account owns protected resources and cannot be deleted automatically.',
      );
    }

    const affectedProblems = await this.prisma.submission.findMany({
      where: {
        userId,
        kind: 'NORMAL',
      },
      distinct: ['problemId'],
      select: {
        problemId: true,
      },
    });
    const affectedProblemIds = affectedProblems.map((item) => item.problemId);

    await this.prisma.$transaction(async (tx) => {
      await tx.integrationEventOutbox.create({
        data: {
          system: ExternalSystem.SOLVED_AC,
          eventType: 'user.deleted',
          aggregateType: 'user',
          aggregateId: userId,
          payload: {
            userId,
            deletedAt: new Date().toISOString(),
          },
        },
      });
      await tx.problemNote.deleteMany({ where: { userId } });
      await tx.comment.deleteMany({ where: { authorId: userId } });
      await tx.post.deleteMany({ where: { authorId: userId } });
      await tx.workbook.deleteMany({ where: { ownerId: userId } });
      await tx.notification.deleteMany({ where: { userId } });
      await tx.refreshToken.deleteMany({ where: { userId } });
      await tx.contestParticipant.deleteMany({ where: { userId } });
      await tx.groupMember.deleteMany({ where: { userId } });
      await tx.duelQueueEntry.deleteMany({ where: { userId } });
      await tx.auditLog.deleteMany({ where: { actorId: userId } });
      await tx.rejudgeTask.deleteMany({ where: { createdById: userId } });
      await tx.user.delete({ where: { id: userId } });

      for (const problemId of affectedProblemIds) {
        await syncProblemSubmissionStats(tx, problemId);
      }
    });

    return { deleted: true };
  }
}

@Controller()
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('users/me/settings')
  async getSettings(@CurrentUser() user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    return this.usersService.getSettings(user.sub);
  }

  @Patch('users/me/settings')
  async updateSettings(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateSettingsDto,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    return this.usersService.updateSettings(user.sub, dto);
  }

  @Patch('users/me')
  async updateMe(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateProfileDto,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    return this.usersService.updateMe(user.sub, dto);
  }

  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 5 * 1024 * 1024,
      },
    }),
  )
  @Post('users/me/avatar')
  async uploadAvatar(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @UploadedFile() file: UploadedImageFile | undefined,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    return this.usersService.uploadAvatar(user.sub, file);
  }

  @Delete('users/me/avatar')
  async deleteAvatar(@CurrentUser() user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    return this.usersService.deleteAvatar(user.sub);
  }

  @Delete('users/me')
  async deleteMe(@CurrentUser() user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    return this.usersService.deleteMe(user.sub);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Get('admin/users')
  async listAdminUsers(
    @Query() query: Record<string, string | undefined>,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.usersService.listAdminUsers(query, user);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Get('admin/users/:id')
  async getAdminUser(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.usersService.getAdminUser(id, user);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Patch('admin/users/:id')
  async updateAdminUser(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateAdminUserDto,
  ) {
    return this.usersService.updateAdminUser(id, user, dto);
  }

  @Roles('ADMIN')
  @Patch('admin/users/:id/role')
  async updateUserRole(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateUserRoleDto,
  ) {
    return this.usersService.updateUserRole(id, user, dto);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Patch('admin/users/:id/restrictions/:scope')
  async updateUserRestriction(
    @Param('id') id: string,
    @Param('scope') scopeParam: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateUserRestrictionDto,
  ) {
    return this.usersService.updateUserRestriction(
      id,
      parseRestrictionScope(scopeParam),
      user,
      dto,
    );
  }

  @Public()
  @Get('users/profile/:handle')
  async getProfile(
    @Param('handle') handle: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.usersService.getProfile(handle, user);
  }

  @Public()
  @Get('users/profile/:handle/stats')
  async getProfileStats(
    @Param('handle') handle: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.usersService.getProfileStats(handle, user);
  }

  @Public()
  @Get('users/profile/:handle/avatar')
  async getAvatar(
    @Param('handle') handle: string,
    @Res() response: Response,
  ) {
    const avatar = await this.usersService.getAvatarByHandle(handle);
    response.setHeader('Content-Type', avatar.contentType);
    response.setHeader('Cache-Control', 'public, max-age=60');
    response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    response.send(avatar.body);
  }
}

const adminUserListSelect = {
  id: true,
  handle: true,
  email: true,
  displayName: true,
  avatarKey: true,
  role: true,
  rating: true,
  duelRating: true,
  duelWins: true,
  duelLosses: true,
  duelDraws: true,
  solvedCount: true,
  acceptedCount: true,
  submissionCount: true,
  excludeFromRanking: true,
  excludeFromSubmissionStatus: true,
  lastActiveAt: true,
  createdAt: true,
  accountBlocked: true,
  accountBlockedUntil: true,
  accountBlockedReason: true,
  boardBlocked: true,
  boardBlockedUntil: true,
  boardBlockedReason: true,
  submissionBlocked: true,
  submissionBlockedUntil: true,
  submissionBlockedReason: true,
  _count: {
    select: {
      authoredProblems: {
        where: {
          deletedAt: null,
        },
      },
      posts: true,
      comments: true,
      workbooks: true,
      submissions: true,
    },
  },
} as const;

function serializeAdminUser(
  user: {
    id: string;
    handle: string;
    email: string;
    displayName: string;
    avatarKey?: string | null;
    role: UserRole;
    rating: number;
    duelRating: number;
    duelWins: number;
    duelLosses: number;
    duelDraws: number;
    solvedCount: number;
    acceptedCount: number;
    submissionCount: number;
    excludeFromRanking: boolean;
    excludeFromSubmissionStatus: boolean;
    lastActiveAt: Date | null;
    createdAt: Date;
    bio?: string | null;
    school?: string | null;
    countryCode?: string | null;
    locale?: string;
    preferredLanguage?: string;
    emailNotificationsEnabled?: boolean;
    submissionAlertsEnabled?: boolean;
    updatedAt?: Date;
    accountBlocked: boolean;
    accountBlockedUntil: Date | null;
    accountBlockedReason: string | null;
    boardBlocked: boolean;
    boardBlockedUntil: Date | null;
    boardBlockedReason: string | null;
    submissionBlocked: boolean;
    submissionBlockedUntil: Date | null;
    submissionBlockedReason: string | null;
    _count?: {
      authoredProblems: number;
      posts: number;
      comments: number;
      workbooks: number;
      submissions: number;
    };
  },
  extra?: {
    authoredProblems?: Array<{
      id: string;
      number: number;
      title: string;
      visibility: string;
      updatedAt: Date;
    }>;
  },
) {
  return {
    id: user.id,
    handle: user.handle,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: buildAvatarUrl(user.handle, user.avatarKey ?? null),
    role: user.role,
    rating: user.rating,
    duelRating: user.duelRating,
    duelWins: user.duelWins,
    duelLosses: user.duelLosses,
    duelDraws: user.duelDraws,
    solvedCount: user.solvedCount,
    acceptedCount: user.acceptedCount,
    submissionCount: user.submissionCount,
    excludeFromRanking: user.excludeFromRanking,
    excludeFromSubmissionStatus: user.excludeFromSubmissionStatus,
    bio: user.bio ?? null,
    school: user.school ?? null,
    countryCode: user.countryCode ?? null,
    locale: user.locale,
    preferredLanguage: user.preferredLanguage,
    emailNotificationsEnabled: user.emailNotificationsEnabled,
    submissionAlertsEnabled: user.submissionAlertsEnabled,
    lastActiveAt: user.lastActiveAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    restrictions: {
      account: getRestrictionSnapshot(user, 'account'),
      board: getRestrictionSnapshot(user, 'board'),
      submission: getRestrictionSnapshot(user, 'submission'),
    },
    counts: {
      authoredProblems: user._count?.authoredProblems ?? 0,
      posts: user._count?.posts ?? 0,
      comments: user._count?.comments ?? 0,
      workbooks: user._count?.workbooks ?? 0,
      submissions: user._count?.submissions ?? 0,
    },
    authoredProblems: extra?.authoredProblems ?? undefined,
  };
}

const selfUserSelect = {
  id: true,
  handle: true,
  displayName: true,
  bio: true,
  avatarKey: true,
  school: true,
  countryCode: true,
  rating: true,
  duelRating: true,
  duelWins: true,
  duelLosses: true,
  duelDraws: true,
  solvedCount: true,
  acceptedCount: true,
  submissionCount: true,
} as const;

function serializeSelfUser(user: {
  id: string;
  handle: string;
  displayName: string;
  bio: string | null;
  avatarKey: string | null;
  school: string | null;
  countryCode: string | null;
  rating: number;
  duelRating: number;
  duelWins: number;
  duelLosses: number;
  duelDraws: number;
  solvedCount: number;
  acceptedCount: number;
  submissionCount: number;
}) {
  const { avatarKey, ...rest } = user;
  return {
    ...rest,
    avatarUrl: buildAvatarUrl(user.handle, avatarKey),
  };
}

async function syncProblemSubmissionStats(
  tx: Prisma.TransactionClient,
  problemId: string,
) {
  const exists = await tx.problem.findUnique({
    where: { id: problemId },
    select: { id: true },
  });

  if (!exists) {
    return;
  }

  const { submissionCount, acceptedCount } =
    await countProblemAcceptanceStats(tx, problemId);

  await tx.problem.update({
    where: { id: problemId },
    data: {
      submissionCount,
      acceptedCount,
    },
  });
}

async function countProblemAcceptanceStats(
  tx: Prisma.TransactionClient,
  problemId: string,
) {
  const [stats] = await tx.$queryRaw<
    Array<{ submissionCount: number | bigint; acceptedCount: number | bigint }>
  >(Prisma.sql`
    WITH eligible AS (
      SELECT
        submissions."id",
        submissions."userId",
        submissions."verdict",
        ROW_NUMBER() OVER (
          PARTITION BY submissions."userId"
          ORDER BY submissions."submittedAt" ASC, submissions."id" ASC
        ) AS "submissionRank"
      FROM "Submission" submissions
      INNER JOIN "Problem" problems
        ON problems."id" = submissions."problemId"
      INNER JOIN "User" users
        ON users."id" = submissions."userId"
      WHERE submissions."problemId" = ${problemId}
        AND submissions."kind" = CAST(${SubmissionKind.NORMAL} AS "SubmissionKind")
        AND submissions."verdict" <> CAST(${SubmissionVerdict.SYSTEM_ERROR} AS "SubmissionVerdict")
        AND submissions."verdict" <> CAST(${CHECKER_ERROR_VERDICT} AS "SubmissionVerdict")
        AND submissions."userId" <> problems."createdById"
        AND users."role" = CAST(${UserRole.USER} AS "UserRole")
    ),
    ranked AS (
      SELECT
        eligible.*,
        MIN(
          CASE
            WHEN eligible."verdict" = CAST(${SubmissionVerdict.ACCEPTED} AS "SubmissionVerdict")
            THEN eligible."submissionRank"
            ELSE NULL
          END
        ) OVER (PARTITION BY eligible."userId") AS "firstAcceptedRank"
      FROM eligible
    )
    SELECT
      COUNT(*) FILTER (
        WHERE ranked."firstAcceptedRank" IS NULL
          OR ranked."submissionRank" <= ranked."firstAcceptedRank"
      )::int AS "submissionCount",
      COUNT(*) FILTER (
        WHERE ranked."verdict" = CAST(${SubmissionVerdict.ACCEPTED} AS "SubmissionVerdict")
          AND ranked."submissionRank" = ranked."firstAcceptedRank"
      )::int AS "acceptedCount"
    FROM ranked
  `);

  return {
    submissionCount: Number(stats?.submissionCount ?? 0),
    acceptedCount: Number(stats?.acceptedCount ?? 0),
  };
}

function serializePublicUser(user: {
  id: string;
  handle: string;
  displayName: string;
  bio: string | null;
  avatarKey: string | null;
  school: string | null;
  countryCode: string | null;
  role: UserRole;
  rating: number;
  duelRating: number;
  duelWins: number;
  duelLosses: number;
  duelDraws: number;
  solvedCount: number;
  publicSolvedCount?: number;
  totalSolvedCount?: number;
  acceptedCount: number;
  submissionCount: number;
  createdAt: Date;
}, canViewPrivate = false) {
  const { avatarKey, ...rest } = user;
  return {
    ...rest,
    publicSolvedCount: user.publicSolvedCount ?? user.solvedCount,
    totalSolvedCount: canViewPrivate
      ? user.totalSolvedCount ?? user.solvedCount
      : null,
    avatarUrl: buildAvatarUrl(user.handle, avatarKey),
  };
}

function canViewPrivateUserActivity(
  profileUserId: string,
  viewer?: AuthenticatedUser,
) {
  if (!viewer) {
    return false;
  }

  return (
    viewer.sub === profileUserId ||
    viewer.role === UserRole.ADMIN ||
    viewer.role === UserRole.MODERATOR
  );
}

function buildAvatarUrl(handle: string, avatarKey: string | null) {
  if (!avatarKey) {
    return null;
  }

  const baseUrl = apiConfig.urls.api.replace(/\/$/, '');
  return `${baseUrl}/users/profile/${handle}/avatar?v=${encodeURIComponent(avatarKey)}`;
}

function getAvatarExtension(mimeType: string) {
  if (mimeType === 'image/png') {
    return 'png';
  }

  if (mimeType === 'image/webp') {
    return 'webp';
  }

  return 'jpg';
}

function buildRestrictionUpdate(
  scope: RestrictionScope,
  active: boolean,
  reason: string | null,
  until: Date | null,
) {
  if (scope === 'account') {
    return {
      accountBlocked: active,
      accountBlockedUntil: active ? until : null,
      accountBlockedReason: active ? reason : null,
    };
  }

  if (scope === 'board') {
    return {
      boardBlocked: active,
      boardBlockedUntil: active ? until : null,
      boardBlockedReason: active ? reason : null,
    };
  }

  return {
    submissionBlocked: active,
    submissionBlockedUntil: active ? until : null,
    submissionBlockedReason: active ? reason : null,
  };
}

function parseRestrictionScope(value: string): RestrictionScope {
  if (value === 'account' || value === 'board' || value === 'submission') {
    return value;
  }

  throw new BadRequestException('Restriction scope is invalid.');
}

function parseUserRole(value: string | undefined): UserRole | undefined {
  if (!value?.trim()) {
    return undefined;
  }

  if (value === UserRole.USER || value === UserRole.MODERATOR || value === UserRole.ADMIN) {
    return value;
  }

  throw new BadRequestException('Role filter is invalid.');
}
