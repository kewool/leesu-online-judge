import {
  BadRequestException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import {
  DuelMatchStatus,
  Prisma,
  ProblemJudgeDataStatus,
  ProblemTrack,
  ProblemVerificationStatus,
  ProblemVisibility,
  SubmissionKind,
  SubmissionVerdict,
} from '@prisma/client';
import { CurrentUser, type AuthenticatedUser } from '../common/auth';
import { RealtimeGateway } from '../common/realtime.gateway';
import {
  getRestrictionErrorMessage,
  getRestrictionSnapshot,
} from '../common/restrictions';
import { MainPrismaService } from '../common/prisma.service';
import {
  RANK_WEIGHT_EXPONENT,
  getDuelTier,
  getProblemScoring,
  getUserTierFamily,
} from './scoring';
import {
  serializeSubmissionMemoryKb,
  serializeSubmissionRuntimeMs,
} from './submission-metrics';

const DUEL_RATING_K = 32;
const MATCH_WINDOW_BASE = 150;
const MATCH_WINDOW_STEP = 50;
const MATCH_WINDOW_STEP_SECONDS = 30;
const MATCH_WINDOW_MAX = 700;
const MATCH_CANDIDATE_SLICE = 20;
const FORCED_MATCH_WAIT_SECONDS = 60;
const UNRATED_DUEL_DIFFICULTY_SNAPSHOT = -1;
const UNRATED_DUEL_PROBLEM_SCORE = getProblemScoring(0).problemScore ?? 100;
const CHECKER_ERROR_VERDICT = 'CHECKER_ERROR' as SubmissionVerdict;

@Injectable()
export class DuelsService {
  constructor(
    private readonly prisma: MainPrismaService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  async getMyState(user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const [
      profile,
      queueEntry,
      activeMatch,
      recentMatches,
      queueWaitingCount,
    ] = await Promise.all([
        this.prisma.user.findUnique({
          where: { id: user.sub },
          select: {
            id: true,
            handle: true,
            displayName: true,
            duelRating: true,
            duelWins: true,
            duelLosses: true,
            duelDraws: true,
          },
        }),
        this.prisma.duelQueueEntry.findUnique({
          where: { userId: user.sub },
        }),
        this.prisma.duelMatch.findFirst({
          where: {
            status: DuelMatchStatus.ACTIVE,
            OR: [{ playerAId: user.sub }, { playerBId: user.sub }],
          },
          include: duelMatchInclude,
        }),
        this.prisma.duelMatch.findMany({
          where: {
            status: DuelMatchStatus.COMPLETED,
            OR: [{ playerAId: user.sub }, { playerBId: user.sub }],
          },
          include: duelMatchInclude,
          orderBy: [{ finishedAt: 'desc' }, { startedAt: 'desc' }],
          take: 10,
        }),
        this.prisma.duelQueueEntry.count(),
      ]);

    if (!profile) {
      throw new UnauthorizedException('User does not exist.');
    }

    return {
      profile: serializeDuelProfile(profile),
      queueEntry: queueEntry ? serializeQueueEntry(queueEntry) : null,
      activeMatch: activeMatch
        ? serializeDuelMatch(activeMatch, user.sub)
        : null,
      recentMatches: recentMatches.map((match) =>
        serializeDuelMatch(match, user.sub),
      ),
      queueStats: {
        waitingCount: queueWaitingCount,
      },
    };
  }

  async getMatchSubmissions(
    matchId: string,
    user: AuthenticatedUser | undefined,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const match = await this.prisma.duelMatch.findUnique({
      where: { id: matchId },
      select: {
        id: true,
        playerAId: true,
        playerBId: true,
        problemId: true,
        startedAt: true,
        finishedAt: true,
      },
    });

    if (!match) {
      throw new BadRequestException('Duel match does not exist.');
    }

    if (match.playerAId !== user.sub && match.playerBId !== user.sub) {
      throw new ForbiddenException(
        'You do not have permission to view this duel match.',
      );
    }

    const submissions = await this.loadMatchSubmissions(match);
    const isPlayerA = match.playerAId === user.sub;
    const myUserId = isPlayerA ? match.playerAId : match.playerBId;
    const opponentUserId = isPlayerA ? match.playerBId : match.playerAId;

    return {
      submissions: {
        me: submissions
          .filter((submission) => submission.userId === myUserId)
          .map(serializeDuelSubmission),
        opponent: submissions
          .filter((submission) => submission.userId === opponentUserId)
          .map(serializeDuelSubmission),
      },
    };
  }

  async enqueue(user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    await this.assertCanParticipate(user.sub);
    await this.synchronizeOutstandingDuels(user.sub);

    await this.prisma.$transaction(
      async (tx) => {
        const [currentUser, existingActiveMatch] = await Promise.all([
          tx.user.findUnique({
            where: { id: user.sub },
            select: {
              id: true,
              duelRating: true,
            },
          }),
          tx.duelMatch.findFirst({
            where: {
              status: DuelMatchStatus.ACTIVE,
              OR: [{ playerAId: user.sub }, { playerBId: user.sub }],
            },
            select: { id: true },
          }),
        ]);

        if (!currentUser) {
          throw new UnauthorizedException('User does not exist.');
        }

        if (existingActiveMatch) {
          return;
        }

        const standardScore = await computeUserStandardScore(tx, user.sub);

        await tx.duelQueueEntry.upsert({
          where: { userId: user.sub },
          update: {
            duelRatingSnapshot: currentUser.duelRating,
            standardScoreSnapshot: standardScore,
          },
          create: {
            userId: user.sub,
            duelRatingSnapshot: currentUser.duelRating,
            standardScoreSnapshot: standardScore,
          },
        });
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    const matched = await this.tryMatchFromQueue(user.sub);
    if (!matched) {
      await this.emitDuelQueueUpdateToWaitingUsers();
    }
    return this.getMyState(user);
  }

  async cancelQueue(user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    await this.prisma.duelQueueEntry.deleteMany({
      where: {
        userId: user.sub,
      },
    });

    await this.emitDuelQueueUpdateToWaitingUsers();
    return this.getMyState(user);
  }

  async requestDraw(user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const affectedUserIds = await this.prisma.$transaction(async (tx) => {
      const match = await tx.duelMatch.findFirst({
        where: {
          status: DuelMatchStatus.ACTIVE,
          OR: [{ playerAId: user.sub }, { playerBId: user.sub }],
        },
        select: {
          id: true,
          playerAId: true,
          playerBId: true,
          drawRequestedByA: true,
          drawRequestedByB: true,
        },
      });

      if (!match) {
        throw new BadRequestException('Active duel match does not exist.');
      }

      const data =
        match.playerAId === user.sub
          ? match.drawRequestedByA
            ? {}
            : { drawRequestedByA: true }
          : match.drawRequestedByB
            ? {}
            : { drawRequestedByB: true };

      if (Object.keys(data).length > 0) {
        await tx.duelMatch.update({
          where: { id: match.id },
          data,
        });
      }

      return [match.playerAId, match.playerBId];
    });

    await this.synchronizeOutstandingDuels(user.sub);
    this.emitDuelUpdateForUsers(affectedUserIds);
    return this.getMyState(user);
  }

  async cancelDrawRequest(user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const affectedUserIds = await this.prisma.$transaction(async (tx) => {
      const match = await tx.duelMatch.findFirst({
        where: {
          status: DuelMatchStatus.ACTIVE,
          OR: [{ playerAId: user.sub }, { playerBId: user.sub }],
        },
        select: {
          id: true,
          playerAId: true,
          playerBId: true,
          drawRequestedByA: true,
          drawRequestedByB: true,
        },
      });

      if (!match) {
        throw new BadRequestException('Active duel match does not exist.');
      }

      const data =
        match.playerAId === user.sub
          ? match.drawRequestedByA
            ? { drawRequestedByA: false }
            : {}
          : match.drawRequestedByB
            ? { drawRequestedByB: false }
            : {};

      if (Object.keys(data).length > 0) {
        await tx.duelMatch.update({
          where: { id: match.id },
          data,
        });
      }

      return [match.playerAId, match.playerBId];
    });

    this.emitDuelUpdateForUsers(affectedUserIds);
    return this.getMyState(user);
  }

  async synchronizeOutstandingDuels(userId?: string) {
    const activeMatches = await this.prisma.duelMatch.findMany({
      where: {
        status: DuelMatchStatus.ACTIVE,
        ...(userId
          ? {
              OR: [{ playerAId: userId }, { playerBId: userId }],
            }
          : {}),
      },
      select: {
        id: true,
        status: true,
        playerAId: true,
        playerBId: true,
        problemId: true,
        playerARatingBefore: true,
        playerBRatingBefore: true,
        drawRequestedByA: true,
        drawRequestedByB: true,
        startedAt: true,
      },
      orderBy: { startedAt: 'asc' },
    });

    for (const match of activeMatches) {
      await this.finalizeMatchIfNeeded(match);
    }
  }

  private async tryMatchFromQueue(userId: string) {
    const matchedPayload = await this.prisma.$transaction(
      async (tx) => {
        const [queueEntry, activeMatch] = await Promise.all([
          tx.duelQueueEntry.findUnique({
            where: { userId },
          }),
          tx.duelMatch.findFirst({
            where: {
              status: DuelMatchStatus.ACTIVE,
              OR: [{ playerAId: userId }, { playerBId: userId }],
            },
            select: { id: true },
          }),
        ]);

        if (!queueEntry || activeMatch) {
          return;
        }

        const now = new Date();
        const candidates = await tx.duelQueueEntry.findMany({
          where: {
            userId: {
              not: userId,
            },
          },
          include: {
            user: {
              select: {
                id: true,
                duelRating: true,
              },
            },
          },
          orderBy: [{ joinedAt: 'asc' }],
        });

        const allCandidates = candidates
          .map((candidate) => {
            const ratingGap = Math.abs(
              queueEntry.duelRatingSnapshot - candidate.duelRatingSnapshot,
            );
            const standardScoreGap = Math.abs(
              queueEntry.standardScoreSnapshot -
                candidate.standardScoreSnapshot,
            );
            const window = Math.max(
              getMatchWindow(queueEntry.joinedAt, now),
              getMatchWindow(candidate.joinedAt, now),
            );

            return {
              candidate,
              ratingGap,
              standardScoreGap,
              window,
            };
          })
          .sort((left, right) => {
            if (left.ratingGap !== right.ratingGap) {
              return left.ratingGap - right.ratingGap;
            }

            if (left.standardScoreGap !== right.standardScoreGap) {
              return left.standardScoreGap - right.standardScoreGap;
            }

            return (
              left.candidate.joinedAt.getTime() -
              right.candidate.joinedAt.getTime()
            );
          });

        const preferredCandidates = allCandidates.filter(
          (item) => item.ratingGap <= item.window,
        );
        const waitedLongEnough =
          now.getTime() - queueEntry.joinedAt.getTime() >=
          FORCED_MATCH_WAIT_SECONDS * 1000;
        const rankedCandidates =
          preferredCandidates.length > 0
            ? preferredCandidates
            : waitedLongEnough
              ? allCandidates
              : [];

        for (const { candidate } of rankedCandidates) {
          const problem = await pickProblemForMatch(tx, {
            playerAId: userId,
            playerBId: candidate.userId,
            standardScoreA: queueEntry.standardScoreSnapshot,
            standardScoreB: candidate.standardScoreSnapshot,
          });

          if (!problem) {
            continue;
          }

          await tx.duelQueueEntry.deleteMany({
            where: {
              userId: {
                in: [userId, candidate.userId],
              },
            },
          });

          const createdMatch = await tx.duelMatch.create({
            data: {
              playerAId: userId,
              playerBId: candidate.userId,
              problemId: problem.id,
              playerAStandardScore: queueEntry.standardScoreSnapshot,
              playerBStandardScore: candidate.standardScoreSnapshot,
              playerARatingBefore: queueEntry.duelRatingSnapshot,
              playerBRatingBefore: candidate.duelRatingSnapshot,
              problemDifficultySnapshot:
                problem.difficulty ?? UNRATED_DUEL_DIFFICULTY_SNAPSHOT,
              problemScoreSnapshot: problem.problemScore,
            },
          });

          return {
            userIds: [userId, candidate.userId],
            matchId: createdMatch.id,
            problem: {
              number: problem.number,
              track: problem.track,
              trackNumber: problem.trackNumber,
              title: problem.title,
            },
          };
        }

        return null;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    if (!matchedPayload) {
      return false;
    }

    this.emitDuelMatchedForUsers(
      matchedPayload.userIds,
      matchedPayload.matchId,
      matchedPayload.problem,
    );
    this.emitDuelUpdateForUsers(matchedPayload.userIds);
    await this.emitDuelQueueUpdateToWaitingUsers();
    return true;
  }

  private async finalizeMatchIfNeeded(match: {
    id: string;
    status: DuelMatchStatus;
    playerAId: string;
    playerBId: string;
    problemId: string;
    playerARatingBefore: number;
    playerBRatingBefore: number;
    drawRequestedByA: boolean;
    drawRequestedByB: boolean;
    startedAt: Date;
  }) {
    if (match.status !== DuelMatchStatus.ACTIVE) {
      return;
    }

    const firstAccepted = await this.prisma.submission.findFirst({
      where: {
        problemId: match.problemId,
        userId: {
          in: [match.playerAId, match.playerBId],
        },
        verdict: SubmissionVerdict.ACCEPTED,
        submittedAt: {
          gte: match.startedAt,
        },
        AND: [
          {
            finishedAt: {
              not: null,
            },
          },
        ],
      },
      orderBy: [{ finishedAt: 'asc' }, { submittedAt: 'asc' }],
      select: {
        id: true,
        userId: true,
        finishedAt: true,
      },
    });

    if (!firstAccepted && !(match.drawRequestedByA && match.drawRequestedByB)) {
      return;
    }

    const winnerId = firstAccepted?.userId ?? null;
    const loserId = winnerId
      ? winnerId === match.playerAId
        ? match.playerBId
        : match.playerAId
      : null;
    const isDraw = !winnerId;
    const resultA = isDraw ? 0.5 : winnerId === match.playerAId ? 1 : 0;
    const deltaA = calculateDuelDelta(
      match.playerARatingBefore,
      match.playerBRatingBefore,
      resultA,
    );
    const deltaB = -deltaA;
    const playerARatingAfter = match.playerARatingBefore + deltaA;
    const playerBRatingAfter = match.playerBRatingBefore + deltaB;
    const finishedAt = firstAccepted?.finishedAt ?? new Date();

    await this.prisma.$transaction(async (tx) => {
      const completionFilter = winnerId
        ? {
            id: match.id,
            status: DuelMatchStatus.ACTIVE,
          }
        : {
            id: match.id,
            status: DuelMatchStatus.ACTIVE,
            drawRequestedByA: true,
            drawRequestedByB: true,
          };

      const completion = await tx.duelMatch.updateMany({
        where: completionFilter,
        data: {
          status: DuelMatchStatus.COMPLETED,
          winnerId,
          loserId,
          isDraw,
          playerARatingAfter,
          playerBRatingAfter,
          ratingDeltaA: deltaA,
          ratingDeltaB: deltaB,
          finishedAt,
        },
      });

      if (completion.count === 0) {
        return;
      }

      await tx.user.update({
        where: { id: match.playerAId },
        data: {
          duelRating: playerARatingAfter,
          duelWins: resultA === 1 ? { increment: 1 } : undefined,
          duelLosses: resultA === 0 ? { increment: 1 } : undefined,
          duelDraws: resultA === 0.5 ? { increment: 1 } : undefined,
        },
      });

      await tx.user.update({
        where: { id: match.playerBId },
        data: {
          duelRating: playerBRatingAfter,
          duelWins: resultA === 0 ? { increment: 1 } : undefined,
          duelLosses: resultA === 1 ? { increment: 1 } : undefined,
          duelDraws: resultA === 0.5 ? { increment: 1 } : undefined,
        },
      });
    });

    this.emitDuelUpdateForUsers([match.playerAId, match.playerBId]);
  }

  private async assertCanParticipate(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        accountBlocked: true,
        accountBlockedUntil: true,
        accountBlockedReason: true,
        submissionBlocked: true,
        submissionBlockedUntil: true,
        submissionBlockedReason: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('User does not exist.');
    }

    const accountRestriction = getRestrictionSnapshot(
      {
        ...user,
        boardBlocked: false,
        boardBlockedUntil: null,
        boardBlockedReason: null,
      },
      'account',
    );

    if (accountRestriction.active) {
      throw new ForbiddenException(
        getRestrictionErrorMessage(
          'account',
          accountRestriction.reason,
          accountRestriction.until,
        ),
      );
    }

    const submissionRestriction = getRestrictionSnapshot(
      {
        ...user,
        boardBlocked: false,
        boardBlockedUntil: null,
        boardBlockedReason: null,
      },
      'submission',
    );

    if (submissionRestriction.active) {
      throw new ForbiddenException(
        getRestrictionErrorMessage(
          'submission',
          submissionRestriction.reason,
          submissionRestriction.until,
        ),
      );
    }
  }

  private emitDuelUpdateForUsers(userIds: string[]) {
    const uniqueUserIds = [...new Set(userIds)];
    for (const userId of uniqueUserIds) {
      this.realtimeGateway.emitDuelUpdate(userId, {
        userId,
        at: new Date().toISOString(),
      });
    }
  }

  private async emitDuelQueueUpdateToWaitingUsers() {
    const waitingUsers = await this.prisma.duelQueueEntry.findMany({
      select: { userId: true },
    });

    this.emitDuelUpdateForUsers(waitingUsers.map((entry) => entry.userId));
  }

  private emitDuelMatchedForUsers(
    userIds: string[],
    matchId: string,
    problem: {
      number: number;
      track: ProblemTrack;
      trackNumber: number;
      title: string;
    },
  ) {
    const uniqueUserIds = [...new Set(userIds)];
    for (const userId of uniqueUserIds) {
      this.realtimeGateway.emitDuelMatched(userId, {
        matchId,
        problem,
        at: new Date().toISOString(),
      });
    }
  }

  private async loadMatchSubmissions(match: {
    playerAId: string;
    playerBId: string;
    problemId: string;
    startedAt: Date;
    finishedAt?: Date | null;
  }) {
    return this.prisma.submission.findMany({
      where: {
        userId: {
          in: [match.playerAId, match.playerBId],
        },
        problemId: match.problemId,
        kind: SubmissionKind.NORMAL,
        verdict: {
          notIn: [
            SubmissionVerdict.SYSTEM_ERROR,
            CHECKER_ERROR_VERDICT,
          ],
        },
        submittedAt: {
          gte: match.startedAt,
          ...(match.finishedAt ? { lte: match.finishedAt } : {}),
        },
      },
      orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
      take: 50,
      select: {
        id: true,
        userId: true,
        languageKey: true,
        status: true,
        verdict: true,
        score: true,
        runtimeMs: true,
        memoryKb: true,
        submittedAt: true,
        finishedAt: true,
      },
    });
  }
}

@Controller('duels')
export class DuelsController {
  constructor(private readonly duelsService: DuelsService) {}

  @Get('me')
  async me(@CurrentUser() user: AuthenticatedUser | undefined) {
    return this.duelsService.getMyState(user);
  }

  @Get(':id/submissions')
  async submissions(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.duelsService.getMatchSubmissions(id, user);
  }

  @Post('queue')
  async enqueue(@CurrentUser() user: AuthenticatedUser | undefined) {
    return this.duelsService.enqueue(user);
  }

  @Delete('queue')
  async cancelQueue(@CurrentUser() user: AuthenticatedUser | undefined) {
    return this.duelsService.cancelQueue(user);
  }

  @Post('draw-request')
  async requestDraw(@CurrentUser() user: AuthenticatedUser | undefined) {
    return this.duelsService.requestDraw(user);
  }

  @Delete('draw-request')
  async cancelDrawRequest(@CurrentUser() user: AuthenticatedUser | undefined) {
    return this.duelsService.cancelDrawRequest(user);
  }
}

const duelMatchInclude = {
  playerA: {
    select: {
      id: true,
      handle: true,
      displayName: true,
      duelRating: true,
    },
  },
  playerB: {
    select: {
      id: true,
      handle: true,
      displayName: true,
      duelRating: true,
    },
  },
  problem: {
    select: {
      id: true,
      number: true,
      track: true,
      trackNumber: true,
      title: true,
      difficulty: true,
    },
  },
} as const;

function serializeDuelProfile(profile: {
  id: string;
  handle: string;
  displayName: string;
  duelRating: number;
  duelWins: number;
  duelLosses: number;
  duelDraws: number;
}) {
  return {
    ...profile,
    duelTier: getDuelTier(profile.duelRating),
  };
}

function serializeQueueEntry(queueEntry: {
  id: string;
  joinedAt: Date;
  duelRatingSnapshot: number;
  standardScoreSnapshot: number;
}) {
  return {
    id: queueEntry.id,
    joinedAt: queueEntry.joinedAt,
    duelRatingSnapshot: queueEntry.duelRatingSnapshot,
    standardScoreSnapshot: queueEntry.standardScoreSnapshot,
  };
}

function serializeDuelMatch(
  match: {
    id: string;
    status: DuelMatchStatus;
    playerAId: string;
    playerBId: string;
    playerARatingBefore: number;
    playerBRatingBefore: number;
    playerARatingAfter: number | null;
    playerBRatingAfter: number | null;
    ratingDeltaA: number | null;
    ratingDeltaB: number | null;
    winnerId: string | null;
    loserId: string | null;
    isDraw: boolean;
    drawRequestedByA: boolean;
    drawRequestedByB: boolean;
    problemDifficultySnapshot: number;
    problemScoreSnapshot: number;
    startedAt: Date;
    finishedAt: Date | null;
    playerA: {
      id: string;
      handle: string;
      displayName: string;
      duelRating: number;
    };
    playerB: {
      id: string;
      handle: string;
      displayName: string;
      duelRating: number;
    };
    problem: {
      id: string;
      number: number;
      track: ProblemTrack;
      trackNumber: number;
      title: string;
      difficulty: number | null;
    };
  },
  viewerId: string,
) {
  const isPlayerA = match.playerAId === viewerId;
  const me = isPlayerA ? match.playerA : match.playerB;
  const opponent = isPlayerA ? match.playerB : match.playerA;
  const myRatingBefore = isPlayerA
    ? match.playerARatingBefore
    : match.playerBRatingBefore;
  const opponentRatingBefore = isPlayerA
    ? match.playerBRatingBefore
    : match.playerARatingBefore;
  const myRatingAfter = isPlayerA
    ? match.playerARatingAfter
    : match.playerBRatingAfter;
  const opponentRatingAfter = isPlayerA
    ? match.playerBRatingAfter
    : match.playerARatingAfter;
  const myRatingDelta = isPlayerA ? match.ratingDeltaA : match.ratingDeltaB;
  const opponentRatingDelta = isPlayerA
    ? match.ratingDeltaB
    : match.ratingDeltaA;
  const drawRequestedByMe = isPlayerA
    ? match.drawRequestedByA
    : match.drawRequestedByB;
  const drawRequestedByOpponent = isPlayerA
    ? match.drawRequestedByB
    : match.drawRequestedByA;

  return {
    id: match.id,
    status: match.status,
    startedAt: match.startedAt,
    finishedAt: match.finishedAt,
    isDraw: match.isDraw,
    drawRequestedByMe,
    drawRequestedByOpponent,
    winnerId: match.winnerId,
    loserId: match.loserId,
    didWin: match.winnerId === viewerId,
    didLose: match.loserId === viewerId,
    me: {
      id: me.id,
      handle: me.handle,
      displayName: me.displayName,
      duelRating: me.duelRating,
      duelTier: getDuelTier(myRatingAfter ?? myRatingBefore),
      ratingBefore: myRatingBefore,
      ratingAfter: myRatingAfter,
      ratingDelta: myRatingDelta,
    },
    opponent: {
      id: opponent.id,
      handle: opponent.handle,
      displayName: opponent.displayName,
      duelRating: opponent.duelRating,
      duelTier: getDuelTier(opponentRatingAfter ?? opponentRatingBefore),
      ratingBefore: opponentRatingBefore,
      ratingAfter: opponentRatingAfter,
      ratingDelta: opponentRatingDelta,
    },
    problem: {
      id: match.problem.id,
      number: match.problem.number,
      track: match.problem.track,
      trackNumber: match.problem.trackNumber,
      title: match.problem.title,
      difficulty: match.problemDifficultySnapshot,
      currentDifficulty: match.problem.difficulty,
      problemTier: getProblemScoring(match.problemDifficultySnapshot)
        .problemTier,
      problemScore: match.problemScoreSnapshot,
    },
  };
}

function serializeDuelSubmission(submission: {
  id: string;
  languageKey: string;
  status: string;
  verdict: string;
  score: number;
  runtimeMs: number | null;
  memoryKb: number | null;
  submittedAt: Date;
  finishedAt: Date | null;
}) {
  return {
    id: submission.id,
    languageKey: submission.languageKey,
    status: submission.status,
    verdict: submission.verdict,
    score: submission.score,
    runtimeMs: serializeSubmissionRuntimeMs(
      submission.runtimeMs,
      submission.verdict,
    ),
    memoryKb: serializeSubmissionMemoryKb(
      submission.memoryKb,
      submission.verdict,
    ),
    submittedAt: submission.submittedAt,
    finishedAt: submission.finishedAt,
  };
}

async function computeUserStandardScore(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  const solvedProblems = await tx.submission.findMany({
    where: {
      userId,
      verdict: SubmissionVerdict.ACCEPTED,
      problem: {
        deletedAt: null,
        track: ProblemTrack.ALGORITHM,
        visibility: ProblemVisibility.PUBLIC,
      },
    },
    distinct: ['problemId'],
    select: {
      problem: {
        select: {
          difficulty: true,
        },
      },
    },
  });

  const scores = solvedProblems
    .map((item) => getProblemScoring(item.problem.difficulty).problemScore)
    .filter((score): score is number => score !== null)
    .sort((left, right) => right - left)
    .slice(0, 100);

  return Math.round(
    scores.reduce(
      (total, score, index) =>
        total + score * Math.pow(index + 1, RANK_WEIGHT_EXPONENT),
      0,
    ),
  );
}

async function pickProblemForMatch(
  tx: Prisma.TransactionClient,
  payload: {
    playerAId: string;
    playerBId: string;
    standardScoreA: number;
    standardScoreB: number;
  },
) {
  const targetProblemScore = mapStandardScoreToTargetProblemScore(
    Math.round((payload.standardScoreA + payload.standardScoreB) / 2),
  );

  const problems = await tx.problem.findMany({
    where: {
      visibility: ProblemVisibility.PUBLIC,
      track: ProblemTrack.ALGORITHM,
      deletedAt: null,
      judgeDataStatus: ProblemJudgeDataStatus.READY,
      verificationStatus: ProblemVerificationStatus.VERIFIED,
      duelEligible: true,
    },
    select: {
      id: true,
      number: true,
      track: true,
      trackNumber: true,
      title: true,
      difficulty: true,
      submissions: {
        where: {
          verdict: SubmissionVerdict.ACCEPTED,
          userId: {
            in: [payload.playerAId, payload.playerBId],
          },
        },
        select: {
          userId: true,
        },
        take: 1,
      },
    },
  });

  if (problems.length === 0) {
    return null;
  }

  const rankedCandidates = problems
    .flatMap((problem) => {
      const scoring = getProblemScoring(problem.difficulty);
      const problemScore = scoring.problemScore ?? UNRATED_DUEL_PROBLEM_SCORE;
      const alreadySolved = problem.submissions.length > 0;
      const isHigherThanTarget = problemScore > targetProblemScore;

      return [
        {
          ...problem,
          difficulty: problem.difficulty,
          problemScore,
          alreadySolved,
          isHigherThanTarget,
          distance: Math.abs(problemScore - targetProblemScore),
        },
      ];
    })
    .sort((left, right) => {
      if (left.alreadySolved !== right.alreadySolved) {
        return Number(left.alreadySolved) - Number(right.alreadySolved);
      }

      if (left.isHigherThanTarget !== right.isHigherThanTarget) {
        return (
          Number(left.isHigherThanTarget) - Number(right.isHigherThanTarget)
        );
      }

      if (left.distance !== right.distance) {
        return left.distance - right.distance;
      }
      return left.number - right.number;
    });

  const limit = Math.min(MATCH_CANDIDATE_SLICE, rankedCandidates.length);
  const selected =
    rankedCandidates[Math.floor(Math.random() * limit)] ?? rankedCandidates[0];

  if (!selected) {
    return null;
  }

  return selected;
}

function getMatchWindow(joinedAt: Date, now: Date) {
  const waitSeconds = Math.max(
    0,
    Math.floor((now.getTime() - joinedAt.getTime()) / 1000),
  );
  const steps = Math.floor(waitSeconds / MATCH_WINDOW_STEP_SECONDS);
  return Math.min(
    MATCH_WINDOW_BASE + steps * MATCH_WINDOW_STEP,
    MATCH_WINDOW_MAX,
  );
}

function mapStandardScoreToTargetProblemScore(score: number) {
  const tier = getUserTierFamily(score);

  if (tier === 'Bronze') return 160;
  if (tier === 'Silver') return 270;
  if (tier === 'Gold') return 480;
  if (tier === 'Platinum') return 840;
  if (tier === 'Diamond') return 1440;
  if (tier === 'Mithril') return 1920;
  if (tier === 'Astra') return 2110;
  if (tier === 'Paragon') return 2320;
  return 2550;
}

function calculateDuelDelta(
  ratingA: number,
  ratingB: number,
  actualScoreA: number,
) {
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  const ratingGap = Math.abs(ratingA - ratingB);
  const kFactor =
    ratingGap >= 300
      ? DUEL_RATING_K + 8
      : ratingGap >= 150
        ? DUEL_RATING_K + 4
        : DUEL_RATING_K - 4;

  return Math.round(kFactor * (actualScoreA - expectedA));
}
