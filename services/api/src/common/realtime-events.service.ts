import { Injectable, OnModuleInit } from '@nestjs/common';
import { DuelMatchStatus } from '@prisma/client';
import { MainPrismaService } from './prisma.service';
import { AppRedisService } from './redis.service';
import { RealtimeGateway } from './realtime.gateway';

type OjEvent = {
  type?: string;
  userId?: string;
  payload?: {
    submissionId?: string;
    [key: string]: unknown;
  };
};

type EventHandler = (event: OjEvent) => void | Promise<void>;

@Injectable()
export class RealtimeEventsService implements OnModuleInit {
  private readonly submissionHandlers = new Map<string, Set<EventHandler>>();
  private readonly adminJudgeHandlers = new Set<EventHandler>();

  constructor(
    private readonly redis: AppRedisService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly prisma: MainPrismaService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.redis.subscribeJson<OjEvent>('oj.events', (event) =>
      this.handleEvent(event),
    );
  }

  subscribeSubmission(submissionId: string, handler: EventHandler) {
    const handlers = this.submissionHandlers.get(submissionId) ?? new Set();
    handlers.add(handler);
    this.submissionHandlers.set(submissionId, handlers);

    return () => {
      handlers.delete(handler);
      if (handlers.size === 0) {
        this.submissionHandlers.delete(submissionId);
      }
    };
  }

  subscribeAdminJudge(handler: EventHandler) {
    this.adminJudgeHandlers.add(handler);
    return () => {
      this.adminJudgeHandlers.delete(handler);
    };
  }

  private async handleEvent(event: OjEvent): Promise<void> {
    if (!event?.type) {
      return;
    }

    if (event.type === 'notification.created' && event.userId) {
      this.realtimeGateway.emitNotification(event.userId, event.payload);
      return;
    }

    if (
      event.type !== 'submission.updated' &&
      event.type !== 'submission.progress'
    ) {
      return;
    }

    const submissionId = event.payload?.submissionId;
    if (!submissionId) {
      return;
    }

    if (event.userId) {
      this.realtimeGateway.emitSubmissionUpdate(event.userId, event.payload);
    }

    await Promise.all([
      this.emitSubmissionEvent(submissionId, event),
      this.emitAdminJudgeEvent(event),
      this.emitDuelSubmissionEvent(submissionId, event),
    ]);
  }

  private async emitSubmissionEvent(submissionId: string, event: OjEvent) {
    const handlers = this.submissionHandlers.get(submissionId);
    if (!handlers?.size) {
      return;
    }

    await Promise.all([...handlers].map((handler) => handler(event)));
  }

  private async emitAdminJudgeEvent(event: OjEvent) {
    if (this.adminJudgeHandlers.size === 0) {
      return;
    }

    await Promise.all([...this.adminJudgeHandlers].map((handler) => handler(event)));
  }

  private async emitDuelSubmissionEvent(submissionId: string, event: OjEvent) {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      select: {
        userId: true,
        problemId: true,
        submittedAt: true,
      },
    });
    if (!submission) {
      return;
    }

    const match = await this.prisma.duelMatch.findFirst({
      where: {
        problemId: submission.problemId,
        startedAt: {
          lte: submission.submittedAt,
        },
        AND: [
          {
            OR: [
              { playerAId: submission.userId },
              { playerBId: submission.userId },
            ],
          },
          {
            OR: [
              { status: DuelMatchStatus.ACTIVE },
              {
                finishedAt: {
                  gte: submission.submittedAt,
                },
              },
            ],
          },
        ],
      },
      select: {
        id: true,
        playerAId: true,
        playerBId: true,
      },
      orderBy: { startedAt: 'desc' },
    });
    if (!match) {
      return;
    }

    const payload = {
      matchId: match.id,
      submissionId,
      sourceEvent: event.type,
      at: new Date().toISOString(),
    };
    this.realtimeGateway.emitDuelUpdate(match.playerAId, payload);
    this.realtimeGateway.emitDuelUpdate(match.playerBId, payload);
  }
}
