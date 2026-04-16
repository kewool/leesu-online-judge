import { Controller, Get, Injectable, Param, Query } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { Public } from '../common/auth';
import { apiConfig } from '../common/config';
import { MainPrismaService } from '../common/prisma.service';
import { DuelsService } from './duels.domain';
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
  acceptedCount: number;
  submissionCount: number;
  countryCode: string | null;
  score: number;
  scoredProblemCount: number;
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
};

@Injectable()
export class RankingsService {
  constructor(
    private readonly prisma: MainPrismaService,
    private readonly duelsService: DuelsService,
  ) {}

  async globalUsers(query: Record<string, string | undefined>) {
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? '20')));
    const search = query.search?.trim().toLowerCase();
    const currentHandle = query.currentHandle?.trim();
    const problemScoreCase = buildProblemScoreCase('p."difficulty"');
    const items = await this.prisma.$queryRaw<GlobalRankingRow[]>(Prisma.sql`
      WITH solved AS (
        SELECT DISTINCT
          s."userId",
          s."problemId",
          p."difficulty",
          ${problemScoreCase} AS "problemScore"
        FROM "Submission" s
        INNER JOIN "Problem" p ON p."id" = s."problemId"
        WHERE s."verdict" = 'ACCEPTED'
          AND p."visibility" = 'PUBLIC'
          AND p."difficulty" IS NOT NULL
      ),
      ranked AS (
        SELECT
          solved."userId",
          solved."problemId",
          solved."difficulty",
          solved."problemScore",
          ROW_NUMBER() OVER (
            PARTITION BY solved."userId"
            ORDER BY solved."problemScore" DESC, solved."difficulty" DESC, solved."problemId" ASC
          ) AS "problemRank"
        FROM solved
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
      )
      SELECT
        u."handle",
        u."displayName",
        u."avatarKey",
        u."rating",
        u."solvedCount",
        u."acceptedCount",
        u."submissionCount",
        u."countryCode",
        COALESCE(scores."score", 0)::int AS "score",
        COALESCE(scores."scoredProblemCount", 0)::int AS "scoredProblemCount"
      FROM "User" u
      LEFT JOIN scores ON scores."userId" = u."id"
      WHERE u."role" NOT IN ('ADMIN', 'MODERATOR')
      ORDER BY
        COALESCE(scores."score", 0) DESC,
        u."solvedCount" DESC,
        u."acceptedCount" DESC,
        u."submissionCount" ASC,
        u."handle" ASC
    `);

    const rankedItems = items.map((item, index) => ({
        ...item,
        avatarUrl: buildAvatarUrl(item.handle, item.avatarKey),
        userTier: getUserTier(item.score),
        rank: index + 1,
      }));

    const filteredItems = search
      ? rankedItems.filter((item) => {
          const displayName = item.displayName.toLowerCase();
          const handle = item.handle.toLowerCase();
          return displayName.includes(search) || handle.includes(search);
        })
      : rankedItems;

    const start = (page - 1) * pageSize;

    return {
      items: filteredItems.slice(start, start + pageSize),
      pagination: {
        page,
        pageSize,
        total: filteredItems.length,
      },
      current: currentHandle
        ? rankedItems.find((item) => item.handle === currentHandle) ?? null
        : null,
    };
  }

  async contest(slug: string) {
    const contest = await this.prisma.contest.findUnique({
      where: { slug },
      select: { id: true },
    });

    if (!contest) {
      return { items: [] };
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
    await this.duelsService.synchronizeOutstandingDuels();
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? '20')));
    const search = query.search?.trim().toLowerCase();
    const currentHandle = query.currentHandle?.trim();

    const items = await this.prisma.user.findMany({
      where: {
        role: UserRole.USER,
      },
      select: {
        handle: true,
        displayName: true,
        avatarKey: true,
        duelRating: true,
        duelWins: true,
        duelLosses: true,
        duelDraws: true,
        countryCode: true,
      },
      orderBy: [
        { duelRating: 'desc' },
        { duelWins: 'desc' },
        { duelLosses: 'asc' },
        { handle: 'asc' },
      ],
    });

    const rankedItems = items.map((item, index) => ({
        ...item,
        avatarUrl: buildAvatarUrl(item.handle, item.avatarKey),
        duelTier: getDuelTier(item.duelRating),
        rank: index + 1,
      }));

    const filteredItems = search
      ? rankedItems.filter((item) => {
          const displayName = item.displayName.toLowerCase();
          const handle = item.handle.toLowerCase();
          return displayName.includes(search) || handle.includes(search);
        })
      : rankedItems;

    const start = (page - 1) * pageSize;

    return {
      items: filteredItems.slice(start, start + pageSize),
      pagination: {
        page,
        pageSize,
        total: filteredItems.length,
      },
      current: currentHandle
        ? rankedItems.find((item) => item.handle === currentHandle) ?? null
        : null,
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
  async contest(@Param('slug') slug: string) {
    return this.rankingsService.contest(slug);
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
