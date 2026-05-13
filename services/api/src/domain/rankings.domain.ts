import { Controller, Get, Injectable, NotFoundException, Param, Query } from '@nestjs/common';
import { ContestVisibility, Prisma, ProblemTrack, UserRole } from '@prisma/client';
import { CurrentUser, Public, type AuthenticatedUser } from '../common/auth';
import { apiConfig } from '../common/config';
import { MainPrismaService } from '../common/prisma.service';
import {
  RANK_WEIGHT_EXPONENT,
  RANKED_PROBLEM_LIMIT,
  buildProblemScoreCase,
  getDuelTier,
  getUserTier,
} from './scoring';

type GlobalRankingRow = {
  handle: string;
  displayName: string;
  avatarKey: string | null;
  rating: number;
  solvedCount: number;
  countryCode: string | null;
  score: number;
  scoredProblemCount: number;
  rank: number;
};

type DuelRankingRow = {
  handle: string;
  displayName: string;
  avatarKey: string | null;
  duelRating: number;
  duelWins: number;
  duelLosses: number;
  duelDraws: number;
  countryCode: string | null;
  rank: number;
};

@Injectable()
export class RankingsService {
  constructor(private readonly prisma: MainPrismaService) {}

  async globalUsers(query: Record<string, string | undefined>) {
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? '20')));
    const search = query.search?.trim().toLowerCase();
    const currentHandle = query.currentHandle?.trim();
    const track = parseRankingProblemTrack(query.track);
    const problemScoreCase = buildProblemScoreCase('p."difficulty"');
    const searchFilter = buildRankingSearchFilter('ranked_users', search);
    const rankingCte = Prisma.sql`
      WITH public_solved AS (
        SELECT DISTINCT
          s."userId",
          s."problemId"
        FROM "Submission" s
        INNER JOIN "Problem" p ON p."id" = s."problemId"
        WHERE s."verdict" = 'ACCEPTED'
          AND s."kind" = 'NORMAL'
          AND p."deletedAt" IS NULL
          AND p."visibility" = 'PUBLIC'
          AND p."track" = CAST(${track} AS "ProblemTrack")
          AND p."createdById" <> s."userId"
      ),
      public_solved_counts AS (
        SELECT
          public_solved."userId",
          COUNT(*)::int AS "solvedCount"
        FROM public_solved
        GROUP BY public_solved."userId"
      ),
      latest_submissions AS (
        SELECT
          s."userId",
          MAX(s."submittedAt") AS "latestSubmissionAt"
        FROM "Submission" s
        INNER JOIN "Problem" p ON p."id" = s."problemId"
        WHERE s."kind" = 'NORMAL'
          AND s."verdict" <> 'SYSTEM_ERROR'
          AND s."verdict" <> 'CHECKER_ERROR'
          AND p."deletedAt" IS NULL
          AND p."track" = CAST(${track} AS "ProblemTrack")
        GROUP BY s."userId"
      ),
      scored_solved AS (
        SELECT DISTINCT
          s."userId",
          s."problemId",
          p."difficulty",
          ${problemScoreCase} AS "problemScore"
        FROM "Submission" s
        INNER JOIN "Problem" p ON p."id" = s."problemId"
        WHERE s."verdict" = 'ACCEPTED'
          AND s."kind" = 'NORMAL'
          AND p."deletedAt" IS NULL
          AND p."visibility" = 'PUBLIC'
          AND p."track" = CAST(${track} AS "ProblemTrack")
          AND p."difficulty" IS NOT NULL
          AND p."createdById" <> s."userId"
      ),
      ranked AS (
        SELECT
          scored_solved."userId",
          scored_solved."problemId",
          scored_solved."difficulty",
          scored_solved."problemScore",
          ROW_NUMBER() OVER (
            PARTITION BY scored_solved."userId"
            ORDER BY scored_solved."problemScore" DESC, scored_solved."difficulty" DESC, scored_solved."problemId" ASC
          ) AS "problemRank"
        FROM scored_solved
      ),
      scores AS (
        SELECT
          ranked."userId",
          ROUND(
            COALESCE(
              SUM(
                ranked."problemScore" * POWER(ranked."problemRank", ${RANK_WEIGHT_EXPONENT})
              ) FILTER (WHERE ranked."problemRank" <= ${RANKED_PROBLEM_LIMIT}),
              0
            )
          )::int AS "score",
          COUNT(*) FILTER (WHERE ranked."problemRank" <= ${RANKED_PROBLEM_LIMIT})::int AS "scoredProblemCount"
        FROM ranked
        GROUP BY ranked."userId"
      ),
      ranked_users AS (
        SELECT
          u."handle",
          u."displayName",
          u."avatarKey",
          u."rating",
          COALESCE(public_solved_counts."solvedCount", 0)::int AS "solvedCount",
          u."countryCode",
          COALESCE(scores."score", 0)::int AS "score",
          COALESCE(scores."scoredProblemCount", 0)::int AS "scoredProblemCount",
          ROW_NUMBER() OVER (
            ORDER BY
              COALESCE(scores."score", 0) DESC,
              COALESCE(public_solved_counts."solvedCount", 0) DESC,
              latest_submissions."latestSubmissionAt" ASC NULLS LAST,
              u."createdAt" ASC,
              u."handle" ASC
          )::int AS "rank"
        FROM "User" u
        LEFT JOIN public_solved_counts ON public_solved_counts."userId" = u."id"
        LEFT JOIN latest_submissions ON latest_submissions."userId" = u."id"
        LEFT JOIN scores ON scores."userId" = u."id"
        WHERE u."role" NOT IN ('ADMIN', 'MODERATOR')
          AND u."excludeFromRanking" = false
      )
    `;

    const itemsPromise = this.prisma.$queryRaw<GlobalRankingRow[]>(Prisma.sql`
        ${rankingCte}
        SELECT
          ranked_users."handle",
          ranked_users."displayName",
          ranked_users."avatarKey",
          ranked_users."rating",
          ranked_users."solvedCount",
          ranked_users."countryCode",
          ranked_users."score",
          ranked_users."scoredProblemCount",
          ranked_users."rank"
        FROM ranked_users
        WHERE 1 = 1
          ${searchFilter}
        ORDER BY ranked_users."rank" ASC
        OFFSET ${(page - 1) * pageSize}
        LIMIT ${pageSize}
      `);
    const totalPromise = this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
        ${rankingCte}
        SELECT COUNT(*)::int AS "total"
        FROM ranked_users
        WHERE 1 = 1
          ${searchFilter}
      `);
    const currentPromise = currentHandle
      ? this.prisma.$queryRaw<GlobalRankingRow[]>(Prisma.sql`
            ${rankingCte}
            SELECT
              ranked_users."handle",
              ranked_users."displayName",
              ranked_users."avatarKey",
              ranked_users."rating",
              ranked_users."solvedCount",
              ranked_users."countryCode",
              ranked_users."score",
              ranked_users."scoredProblemCount",
              ranked_users."rank"
            FROM ranked_users
            WHERE ranked_users."handle" = ${currentHandle}
            LIMIT 1
          `)
      : Promise.resolve([] as GlobalRankingRow[]);

    const [items, totalRows, currentRows] = await Promise.all([
      itemsPromise,
      totalPromise,
      currentPromise,
    ]);

    const rankedItems = items.map((item: GlobalRankingRow) => ({
      ...item,
      avatarUrl: buildAvatarUrl(item.handle, item.avatarKey),
      userTier: getUserTier(item.score),
    }));
    const current = currentRows[0]
      ? {
          ...currentRows[0],
          avatarUrl: buildAvatarUrl(currentRows[0].handle, currentRows[0].avatarKey),
          userTier: getUserTier(currentRows[0].score),
        }
      : null;

    return {
      items: rankedItems,
      pagination: {
        page,
        pageSize,
        total: totalRows[0]?.total ?? 0,
      },
      current,
    };
  }

  async contest(slug: string, currentUser?: AuthenticatedUser) {
    const contest = await this.prisma.contest.findUnique({
      where: { slug },
      select: {
        id: true,
        visibility: true,
        hostId: true,
        group: {
          select: {
            ownerId: true,
            members: {
              where: {
                userId: currentUser?.sub,
              },
              select: {
                userId: true,
              },
              take: 1,
            },
          },
        },
        participants: {
          where: {
            userId: currentUser?.sub,
          },
          select: {
            userId: true,
          },
          take: 1,
        },
      },
    });

    if (!contest) {
      return { items: [] };
    }

    const canView =
      contest.visibility === ContestVisibility.PUBLIC ||
      (!!currentUser &&
        (currentUser.role === UserRole.ADMIN ||
          currentUser.role === UserRole.MODERATOR ||
          contest.hostId === currentUser.sub ||
          contest.participants.length > 0 ||
          (contest.visibility === ContestVisibility.GROUP_ONLY &&
            !!contest.group &&
            (contest.group.ownerId === currentUser.sub ||
              contest.group.members.length > 0))));

    if (!canView) {
      throw new NotFoundException('Contest does not exist.');
    }

    const items = await this.prisma.contestParticipant.findMany({
      where: {
        contestId: contest.id,
        user: {
          role: UserRole.USER,
        },
      },
      include: {
        user: {
          select: {
            handle: true,
            displayName: true,
          },
        },
      },
      orderBy: [{ totalScore: 'desc' }, { penalty: 'asc' }, { joinedAt: 'asc' }],
    });

    return {
      items: items.map((item, index) => ({
        ...item,
        rank: index + 1,
      })),
    };
  }

  async duelUsers(query: Record<string, string | undefined>) {
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? '20')));
    const search = query.search?.trim().toLowerCase();
    const currentHandle = query.currentHandle?.trim();
    const searchFilter = buildRankingSearchFilter('ranked_users', search);
    const rankingCte = Prisma.sql`
      WITH solved AS (
        SELECT DISTINCT
          s."userId",
          s."problemId",
          p."difficulty"
        FROM "Submission" s
        INNER JOIN "Problem" p ON p."id" = s."problemId"
        WHERE s."verdict" = 'ACCEPTED'
          AND s."kind" = 'NORMAL'
          AND p."deletedAt" IS NULL
          AND p."visibility" = 'PUBLIC'
          AND p."track" = CAST(${ProblemTrack.ALGORITHM} AS "ProblemTrack")
          AND p."difficulty" IS NOT NULL
          AND p."createdById" <> s."userId"
      ),
      highest_difficulties AS (
        SELECT
          solved."userId",
          MAX(solved."difficulty")::int AS "highestSolvedDifficulty"
        FROM solved
        GROUP BY solved."userId"
      ),
      highest_tier_counts AS (
        SELECT
          solved."userId",
          COUNT(*)::int AS "highestTierSolvedCount"
        FROM solved
        INNER JOIN highest_difficulties
          ON highest_difficulties."userId" = solved."userId"
         AND highest_difficulties."highestSolvedDifficulty" = solved."difficulty"
        GROUP BY solved."userId"
      ),
      ranked_users AS (
        SELECT
          u."handle",
          u."displayName",
          u."avatarKey",
          u."duelRating",
          u."duelWins",
          u."duelLosses",
          u."duelDraws",
          u."countryCode",
          ROW_NUMBER() OVER (
            ORDER BY
              u."duelRating" DESC,
              u."duelWins" DESC,
              COALESCE(highest_difficulties."highestSolvedDifficulty", -1) DESC,
              COALESCE(highest_tier_counts."highestTierSolvedCount", 0) DESC,
              u."handle" ASC
          )::int AS "rank"
        FROM "User" u
        LEFT JOIN highest_difficulties ON highest_difficulties."userId" = u."id"
        LEFT JOIN highest_tier_counts ON highest_tier_counts."userId" = u."id"
        WHERE u."role" = 'USER'
          AND u."excludeFromRanking" = false
      )
    `;

    const itemsPromise = this.prisma.$queryRaw<DuelRankingRow[]>(Prisma.sql`
        ${rankingCte}
        SELECT
          ranked_users."handle",
          ranked_users."displayName",
          ranked_users."avatarKey",
          ranked_users."duelRating",
          ranked_users."duelWins",
          ranked_users."duelLosses",
          ranked_users."duelDraws",
          ranked_users."countryCode",
          ranked_users."rank"
        FROM ranked_users
        WHERE 1 = 1
          ${searchFilter}
        ORDER BY ranked_users."rank" ASC
        OFFSET ${(page - 1) * pageSize}
        LIMIT ${pageSize}
      `);
    const totalPromise = this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
        ${rankingCte}
        SELECT COUNT(*)::int AS "total"
        FROM ranked_users
        WHERE 1 = 1
          ${searchFilter}
      `);
    const currentPromise = currentHandle
      ? this.prisma.$queryRaw<DuelRankingRow[]>(Prisma.sql`
            ${rankingCte}
            SELECT
              ranked_users."handle",
              ranked_users."displayName",
              ranked_users."avatarKey",
              ranked_users."duelRating",
              ranked_users."duelWins",
              ranked_users."duelLosses",
              ranked_users."duelDraws",
              ranked_users."countryCode",
              ranked_users."rank"
            FROM ranked_users
            WHERE ranked_users."handle" = ${currentHandle}
            LIMIT 1
          `)
      : Promise.resolve([] as DuelRankingRow[]);

    const [items, totalRows, currentRows] = await Promise.all([
      itemsPromise,
      totalPromise,
      currentPromise,
    ]);

    const rankedItems = items.map((item: DuelRankingRow) => ({
      ...item,
      avatarUrl: buildAvatarUrl(item.handle, item.avatarKey),
      duelTier: getDuelTier(item.duelRating),
    }));
    const current = currentRows[0]
      ? {
          ...currentRows[0],
          avatarUrl: buildAvatarUrl(currentRows[0].handle, currentRows[0].avatarKey),
          duelTier: getDuelTier(currentRows[0].duelRating),
        }
      : null;

    return {
      items: rankedItems,
      pagination: {
        page,
        pageSize,
        total: totalRows[0]?.total ?? 0,
      },
      current,
    };
  }
}

@Controller('rankings')
export class RankingsController {
  constructor(private readonly rankingsService: RankingsService) {}

  @Public()
  @Get('users')
  async globalUsers(@Query() query: Record<string, string | undefined>) {
    return this.rankingsService.globalUsers(query);
  }

  @Public()
  @Get('contests/:slug')
  async contest(
    @Param('slug') slug: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.rankingsService.contest(slug, user);
  }

  @Public()
  @Get('duels')
  async duelUsers(@Query() query: Record<string, string | undefined>) {
    return this.rankingsService.duelUsers(query);
  }
}

function buildAvatarUrl(handle: string, avatarKey: string | null) {
  if (!avatarKey) {
    return null;
  }

  const baseUrl = apiConfig.urls.api.replace(/\/$/, '');
  return `${baseUrl}/users/profile/${handle}/avatar?v=${encodeURIComponent(avatarKey)}`;
}

function buildRankingSearchFilter(alias: string, search: string | undefined) {
  if (!search) {
    return Prisma.empty;
  }

  const keyword = `%${search}%`;
  return Prisma.sql`
    AND (
      LOWER(${Prisma.raw(`"${alias}"."displayName"`)}) LIKE ${keyword}
      OR LOWER(${Prisma.raw(`"${alias}"."handle"`)}) LIKE ${keyword}
    )
  `;
}

function parseRankingProblemTrack(value: string | undefined) {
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

  return ProblemTrack.ALGORITHM;
}
