import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import {
  ExternalSystem,
  IntegrationEventStatus,
  OAuthClient,
  Prisma,
  ProblemTrack,
  ProblemVisibility,
  SubmissionKind,
  SubmissionStatus,
  SubmissionVerdict,
} from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { compare, hash } from 'bcrypt';
import type { Request } from 'express';
import {
  CurrentUser,
  Public,
  Roles,
  type AuthenticatedUser,
} from '../common/auth';
import { apiConfig } from '../common/config';
import { MainPrismaService } from '../common/prisma.service';
import { getProblemScoring, getProblemTierMeta } from './scoring';
import {
  serializeSubmissionMemoryKb,
  serializeSubmissionRuntimeMs,
} from './submission-metrics';

const SOLVED_AC_SYSTEM = ExternalSystem.SOLVED_AC;
const OAUTH_CODE_TTL_MS = 10 * 60 * 1000;
const OAUTH_ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;
const OAUTH_REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const OAUTH_SUPPORTED_SCOPES = ['profile', 'solves:read', 'submissions:read'] as const;
const CHECKER_ERROR_VERDICT = 'CHECKER_ERROR' as SubmissionVerdict;

type OAuthScope = (typeof OAUTH_SUPPORTED_SCOPES)[number];

class CreateOAuthClientDto {
  @IsString()
  @Matches(/^[a-zA-Z0-9_.:-]{3,80}$/)
  id!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsArray()
  @IsUrl({ require_tld: false }, { each: true })
  redirectUris!: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedScopes?: string[];

  @IsOptional()
  @IsBoolean()
  confidential?: boolean;

  @IsOptional()
  @IsBoolean()
  trusted?: boolean;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

class UpdateOAuthClientDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsArray()
  @IsUrl({ require_tld: false }, { each: true })
  redirectUris?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedScopes?: string[];

  @IsOptional()
  @IsBoolean()
  confidential?: boolean;

  @IsOptional()
  @IsBoolean()
  trusted?: boolean;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  rotateSecret?: boolean;
}

class AuthorizeDto {
  @IsOptional()
  @IsString()
  responseType?: string;

  @IsOptional()
  @IsString()
  response_type?: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsString()
  client_id?: string;

  @IsOptional()
  @IsString()
  redirectUri?: string;

  @IsOptional()
  @IsString()
  redirect_uri?: string;

  @IsOptional()
  @IsString()
  scope?: string;

  @IsOptional()
  @IsString()
  state?: string;

  @IsOptional()
  @IsString()
  codeChallenge?: string;

  @IsOptional()
  @IsString()
  code_challenge?: string;

  @IsOptional()
  @IsString()
  codeChallengeMethod?: string;

  @IsOptional()
  @IsString()
  code_challenge_method?: string;
}

class TokenDto {
  @IsOptional()
  @IsString()
  grantType?: string;

  @IsOptional()
  @IsString()
  grant_type?: string;

  @IsOptional()
  @IsString()
  code?: string;

  @IsOptional()
  @IsString()
  refreshToken?: string;

  @IsOptional()
  @IsString()
  refresh_token?: string;

  @IsOptional()
  @IsString()
  redirectUri?: string;

  @IsOptional()
  @IsString()
  redirect_uri?: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsString()
  client_id?: string;

  @IsOptional()
  @IsString()
  clientSecret?: string;

  @IsOptional()
  @IsString()
  client_secret?: string;

  @IsOptional()
  @IsString()
  codeVerifier?: string;

  @IsOptional()
  @IsString()
  code_verifier?: string;
}

class UpsertExternalProblemMetadataDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(35)
  level?: number;

  @IsOptional()
  tagsJson?: unknown;

  @IsOptional()
  metadataJson?: unknown;

  @IsOptional()
  @IsString()
  externalProblemId?: string;

  @IsOptional()
  @IsString()
  externalUrl?: string;

  @IsOptional()
  @IsString()
  matchType?: string;

  @IsOptional()
  confidence?: number;
}

@Injectable()
export class SolvedAcIntegrationService implements OnModuleInit, OnModuleDestroy {
  private dispatcher: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: MainPrismaService) {}

  onModuleInit() {
    if (!apiConfig.solvedAc.webhookEnabled) {
      return;
    }

    this.dispatcher = setInterval(() => {
      void this.dispatchPendingEvents();
    }, 10_000);
    this.dispatcher.unref?.();
  }

  onModuleDestroy() {
    if (this.dispatcher) {
      clearInterval(this.dispatcher);
    }
  }

  getSupportedScopes() {
    return [...OAUTH_SUPPORTED_SCOPES];
  }

  async createClient(actor: AuthenticatedUser, dto: CreateOAuthClientDto) {
    const allowedScopes = normalizeScopes(dto.allowedScopes ?? ['profile']);
    const secret = dto.confidential === false ? null : generateToken(32);

    const client = await this.prisma.oAuthClient.create({
      data: {
        id: dto.id,
        name: dto.name.trim(),
        description: trimNullable(dto.description),
        redirectUris: normalizeRedirectUris(dto.redirectUris),
        allowedScopes,
        confidential: dto.confidential ?? true,
        trusted: dto.trusted ?? false,
        enabled: dto.enabled ?? true,
        createdById: actor.sub,
        secretHash: secret ? await hash(secret, 12) : null,
      },
    });

    return {
      client: serializeOAuthClient(client),
      clientSecret: secret,
    };
  }

  async listClients() {
    const clients = await this.prisma.oAuthClient.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return { clients: clients.map(serializeOAuthClient) };
  }

  async updateClient(id: string, dto: UpdateOAuthClientDto) {
    const secret = dto.rotateSecret ? generateToken(32) : null;
    const client = await this.prisma.oAuthClient.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined
          ? { description: trimNullable(dto.description) }
          : {}),
        ...(dto.redirectUris !== undefined
          ? { redirectUris: normalizeRedirectUris(dto.redirectUris) }
          : {}),
        ...(dto.allowedScopes !== undefined
          ? { allowedScopes: normalizeScopes(dto.allowedScopes) }
          : {}),
        ...(dto.confidential !== undefined ? { confidential: dto.confidential } : {}),
        ...(dto.trusted !== undefined ? { trusted: dto.trusted } : {}),
        ...(dto.enabled !== undefined ? { enabled: dto.enabled } : {}),
        ...(secret ? { secretHash: await hash(secret, 12) } : {}),
      },
    });

    return {
      client: serializeOAuthClient(client),
      clientSecret: secret,
    };
  }

  async getAuthorizeInfo(query: AuthorizeDto) {
    const client = await this.getValidClientForAuthorization(query);
    const scopes = normalizeScopesFromString(query.scope, client.allowedScopes);
    return {
      client: serializeOAuthClient(client),
      scopes,
      redirectUri: getRedirectUri(query),
      state: query.state ?? null,
    };
  }

  async authorize(user: AuthenticatedUser, dto: AuthorizeDto) {
    const client = await this.getValidClientForAuthorization(dto);
    const scopes = normalizeScopesFromString(dto.scope, client.allowedScopes);
    const code = generateToken(32);

    await this.prisma.oAuthAuthorizationCode.create({
      data: {
        codeHash: hashToken(code),
        clientId: client.id,
        userId: user.sub,
        redirectUri: getRedirectUri(dto),
        scopes,
        codeChallenge: trimNullable(getCodeChallenge(dto)),
        codeChallengeMethod: normalizeCodeChallengeMethod(getCodeChallengeMethod(dto)),
        state: trimNullable(dto.state),
        expiresAt: new Date(Date.now() + OAUTH_CODE_TTL_MS),
      },
    });

    const redirectUrl = new URL(getRedirectUri(dto));
    redirectUrl.searchParams.set('code', code);
    if (dto.state) {
      redirectUrl.searchParams.set('state', dto.state);
    }

    return {
      redirectUri: redirectUrl.toString(),
      codeExpiresIn: Math.floor(OAUTH_CODE_TTL_MS / 1000),
    };
  }

  async exchangeToken(dto: TokenDto, authorizationHeader: string | undefined, request: Request) {
    const clientCredentials = parseClientCredentials(dto, authorizationHeader);

    const grantType = getGrantType(dto);
    if (grantType === 'authorization_code') {
      return this.exchangeAuthorizationCode(dto, clientCredentials, request);
    }

    if (grantType === 'refresh_token') {
      return this.exchangeRefreshToken(dto, clientCredentials, request);
    }

    throw new BadRequestException('Unsupported grant_type.');
  }

  async authenticateOAuthRequest(authorizationHeader: string | undefined) {
    const token = extractBearerToken(authorizationHeader);
    if (!token) {
      throw new UnauthorizedException('OAuth access token is missing.');
    }

    const record = await this.prisma.oAuthToken.findUnique({
      where: { accessTokenHash: hashToken(token) },
      include: { user: true, client: true },
    });

    if (
      !record ||
      record.revokedAt ||
      record.accessTokenExpiresAt <= new Date() ||
      !record.client.enabled
    ) {
      throw new UnauthorizedException('OAuth access token is invalid or expired.');
    }

    return {
      token: record,
      user: record.user,
      client: record.client,
      scopes: record.scopes,
    };
  }

  async getUserInfo(authorizationHeader: string | undefined) {
    const auth = await this.authenticateOAuthRequest(authorizationHeader);
    this.assertScope(auth.scopes, 'profile');
    return {
      sub: auth.user.id,
      handle: auth.user.handle,
      displayName: auth.user.displayName,
      profileUrl: `${stripTrailingSlash(apiConfig.urls.app)}/profile/${encodeURIComponent(auth.user.handle)}`,
      linkedAt: auth.token.createdAt.toISOString(),
    };
  }

  async listProblems(query: {
    track?: string;
    page?: number;
    pageSize?: number;
    since?: string;
  }) {
    const page = clampPositiveInteger(query.page, 1);
    const pageSize = clampPositiveInteger(query.pageSize, 100, 200);
    const track = parseProblemTrack(query.track);
    const since = parseOptionalDate(query.since);

    const where: Prisma.ProblemWhereInput = {
      visibility: ProblemVisibility.PUBLIC,
      deletedAt: null,
      ...(track ? { track } : {}),
      ...(since ? { updatedAt: { gt: since } } : {}),
    };

    const [total, problems] = await Promise.all([
      this.prisma.problem.count({ where }),
      this.prisma.problem.findMany({
        where,
        orderBy: [{ updatedAt: 'asc' }, { number: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: problemIntegrationInclude,
      }),
    ]);

    return {
      page,
      pageSize,
      total,
      problems: problems.map(serializeProblemForSolvedAc),
    };
  }

  async getProblem(trackInput: string, number: number) {
    const track = parseRequiredProblemTrack(trackInput);
    const problem = await this.prisma.problem.findFirst({
      where: {
        track,
        trackNumber: number,
        visibility: ProblemVisibility.PUBLIC,
        deletedAt: null,
      },
      include: problemIntegrationInclude,
    });

    if (!problem) {
      throw new NotFoundException('Problem does not exist.');
    }

    return { problem: serializeProblemForSolvedAc(problem) };
  }

  async getMe(authorizationHeader: string | undefined) {
    const auth = await this.authenticateOAuthRequest(authorizationHeader);
    this.assertScope(auth.scopes, 'profile');
    return {
      user: {
        id: auth.user.id,
        handle: auth.user.handle,
        displayName: auth.user.displayName,
        solvedCount: auth.user.solvedCount,
        acceptedCount: auth.user.acceptedCount,
        submissionCount: auth.user.submissionCount,
        profileUrl: `${stripTrailingSlash(apiConfig.urls.app)}/profile/${encodeURIComponent(auth.user.handle)}`,
      },
      scopes: auth.scopes,
      client: {
        id: auth.client.id,
        name: auth.client.name,
      },
    };
  }

  async getSolved(authorizationHeader: string | undefined, query: { page?: number; pageSize?: number }) {
    const auth = await this.authenticateOAuthRequest(authorizationHeader);
    this.assertScope(auth.scopes, 'solves:read');

    const page = clampPositiveInteger(query.page, 1);
    const pageSize = clampPositiveInteger(query.pageSize, 500, 1000);

    const accepted = await this.prisma.submission.findMany({
      where: {
        userId: auth.user.id,
        kind: SubmissionKind.NORMAL,
        status: SubmissionStatus.COMPLETED,
        verdict: SubmissionVerdict.ACCEPTED,
        contestId: null,
        problem: {
          visibility: ProblemVisibility.PUBLIC,
          deletedAt: null,
        },
      },
      distinct: ['problemId'],
      orderBy: [{ finishedAt: 'asc' }, { submittedAt: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        problem: {
          include: problemIntegrationInclude,
        },
      },
    });

    const total = await this.prisma.submission
      .findMany({
        where: {
          userId: auth.user.id,
          kind: SubmissionKind.NORMAL,
          status: SubmissionStatus.COMPLETED,
          verdict: SubmissionVerdict.ACCEPTED,
          contestId: null,
          problem: {
            visibility: ProblemVisibility.PUBLIC,
            deletedAt: null,
          },
        },
        distinct: ['problemId'],
        select: { problemId: true },
      })
      .then((items) => items.length);

    return {
      page,
      pageSize,
      total,
      solved: accepted.map((submission) => ({
        solvedAt: submission.finishedAt?.toISOString() ?? submission.submittedAt.toISOString(),
        submissionId: submission.id,
        languageKey: submission.languageKey,
        problem: serializeProblemForSolvedAc(submission.problem),
      })),
    };
  }

  async getSubmissions(
    authorizationHeader: string | undefined,
    query: { page?: number; pageSize?: number; since?: string },
  ) {
    const auth = await this.authenticateOAuthRequest(authorizationHeader);
    this.assertScope(auth.scopes, 'submissions:read');
    const page = clampPositiveInteger(query.page, 1);
    const pageSize = clampPositiveInteger(query.pageSize, 100, 200);
    const since = parseOptionalDate(query.since);

    const where: Prisma.SubmissionWhereInput = {
      userId: auth.user.id,
      kind: SubmissionKind.NORMAL,
      contestId: null,
      ...(since ? { submittedAt: { gt: since } } : {}),
      problem: {
        visibility: ProblemVisibility.PUBLIC,
        deletedAt: null,
      },
    };

    const [total, submissions] = await Promise.all([
      this.prisma.submission.count({ where }),
      this.prisma.submission.findMany({
        where,
        orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          problem: {
            include: problemIntegrationInclude,
          },
        },
      }),
    ]);

    return {
      page,
      pageSize,
      total,
      submissions: submissions.map((submission) => ({
        id: submission.id,
        submittedAt: submission.submittedAt.toISOString(),
        finishedAt: submission.finishedAt?.toISOString() ?? null,
        languageKey: submission.languageKey,
        status: submission.status,
        verdict: submission.verdict,
        score: submission.score,
        runtimeMs: serializeSubmissionRuntimeMs(submission.runtimeMs, submission.verdict),
        memoryKb: serializeSubmissionMemoryKb(submission.memoryKb, submission.verdict),
        problem: serializeProblemForSolvedAc(submission.problem),
      })),
    };
  }

  async upsertExternalProblemMetadata(
    trackInput: string,
    trackNumber: number,
    dto: UpsertExternalProblemMetadataDto,
  ) {
    const track = parseRequiredProblemTrack(trackInput);
    const problem = await this.prisma.problem.findUnique({
      where: { track_trackNumber: { track, trackNumber } },
      select: { id: true },
    });

    if (!problem) {
      throw new NotFoundException('Problem does not exist.');
    }

    const [metadata, mapping] = await this.prisma.$transaction([
      this.prisma.externalProblemMetadata.upsert({
        where: {
          system_problemId: {
            system: SOLVED_AC_SYSTEM,
            problemId: problem.id,
          },
        },
        create: {
          system: SOLVED_AC_SYSTEM,
          problemId: problem.id,
          level: dto.level,
          tagsJson: dto.tagsJson as Prisma.InputJsonValue,
          metadataJson: dto.metadataJson as Prisma.InputJsonValue,
          syncedAt: new Date(),
        },
        update: {
          level: dto.level,
          tagsJson: dto.tagsJson as Prisma.InputJsonValue,
          metadataJson: dto.metadataJson as Prisma.InputJsonValue,
          syncedAt: new Date(),
        },
      }),
      dto.externalProblemId
        ? this.prisma.externalProblemMapping.upsert({
            where: {
              system_problemId: {
                system: SOLVED_AC_SYSTEM,
                problemId: problem.id,
              },
            },
            create: {
              system: SOLVED_AC_SYSTEM,
              problemId: problem.id,
              externalProblemId: dto.externalProblemId,
              externalUrl: trimNullable(dto.externalUrl),
              matchType: dto.matchType ?? 'NATIVE',
              confidence: dto.confidence,
            },
            update: {
              externalProblemId: dto.externalProblemId,
              externalUrl: trimNullable(dto.externalUrl),
              matchType: dto.matchType ?? 'NATIVE',
              confidence: dto.confidence,
            },
          })
        : this.prisma.externalProblemMapping.findFirst({
            where: { system: SOLVED_AC_SYSTEM, problemId: problem.id },
          }),
    ]);

    return { metadata, mapping };
  }

  async listEvents(query: {
    status?: string;
    page?: number;
    pageSize?: number;
  }) {
    const page = clampPositiveInteger(query.page, 1);
    const pageSize = clampPositiveInteger(query.pageSize, 50, 200);
    const status = parseIntegrationEventStatus(query.status);
    const where: Prisma.IntegrationEventOutboxWhereInput = {
      system: SOLVED_AC_SYSTEM,
      ...(status ? { status } : {}),
    };

    const [total, events] = await Promise.all([
      this.prisma.integrationEventOutbox.count({ where }),
      this.prisma.integrationEventOutbox.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return { page, pageSize, total, events };
  }

  async retryEvent(id: string) {
    const event = await this.prisma.integrationEventOutbox.update({
      where: { id },
      data: {
        status: IntegrationEventStatus.PENDING,
        nextAttemptAt: new Date(),
        lockedAt: null,
        lastError: null,
      },
    });
    return { event };
  }

  async appendEvent(
    tx: Prisma.TransactionClient,
    event: {
      eventType: string;
      aggregateType: string;
      aggregateId: string;
      payload: Prisma.InputJsonValue;
      payloadVersion?: number;
    },
  ) {
    await tx.integrationEventOutbox.create({
      data: {
        system: SOLVED_AC_SYSTEM,
        eventType: event.eventType,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        payload: event.payload,
        payloadVersion: event.payloadVersion ?? 1,
      },
    });
  }

  async dispatchPendingEvents(limit = 25) {
    if (!apiConfig.solvedAc.webhookEnabled) {
      return { dispatched: 0, disabled: true };
    }

    const events = await this.prisma.integrationEventOutbox.findMany({
      where: {
        system: SOLVED_AC_SYSTEM,
        status: { in: [IntegrationEventStatus.PENDING, IntegrationEventStatus.FAILED] },
        nextAttemptAt: { lte: new Date() },
      },
      orderBy: [{ nextAttemptAt: 'asc' }, { createdAt: 'asc' }],
      take: limit,
    });

    let dispatched = 0;
    for (const event of events) {
      const locked = await this.prisma.integrationEventOutbox.updateMany({
        where: {
          id: event.id,
          status: event.status,
          attempts: event.attempts,
        },
        data: {
          status: IntegrationEventStatus.SENDING,
          lockedAt: new Date(),
        },
      });
      if (locked.count !== 1) {
        continue;
      }

      try {
        await this.sendWebhook(event);
        await this.prisma.integrationEventOutbox.update({
          where: { id: event.id },
          data: {
            status: IntegrationEventStatus.SENT,
            sentAt: new Date(),
            lastError: null,
          },
        });
        dispatched += 1;
      } catch (error) {
        const attempts = event.attempts + 1;
        await this.prisma.integrationEventOutbox.update({
          where: { id: event.id },
          data: {
            status: IntegrationEventStatus.FAILED,
            attempts,
            lockedAt: null,
            lastError: error instanceof Error ? error.message : String(error),
            nextAttemptAt: new Date(Date.now() + getRetryDelayMs(attempts)),
          },
        });
      }
    }

    return { dispatched, disabled: false };
  }

  private async exchangeAuthorizationCode(
    dto: TokenDto,
    credentials: { clientId: string | null; clientSecret: string | null },
    request: Request,
  ) {
    const redirectUri = getTokenRedirectUri(dto);
    if (!dto.code || !redirectUri) {
      throw new BadRequestException('code and redirect_uri are required.');
    }

    const code = await this.prisma.oAuthAuthorizationCode.findUnique({
      where: { codeHash: hashToken(dto.code) },
      include: { client: true, user: true },
    });

    if (!code || code.consumedAt || code.expiresAt <= new Date()) {
      throw new BadRequestException('Authorization code is invalid or expired.');
    }

    if (redirectUri !== code.redirectUri) {
      throw new BadRequestException('redirect_uri does not match.');
    }

    await this.assertClientCredentials(code.client, credentials);
    this.assertPkce(code.codeChallenge, code.codeChallengeMethod, getCodeVerifier(dto));

    await this.prisma.oAuthAuthorizationCode.update({
      where: { id: code.id },
      data: { consumedAt: new Date() },
    });

    return this.issueOAuthTokens({
      client: code.client,
      userId: code.userId,
      scopes: code.scopes,
      request,
    });
  }

  private async exchangeRefreshToken(
    dto: TokenDto,
    credentials: { clientId: string | null; clientSecret: string | null },
    request: Request,
  ) {
    const refreshToken = getRefreshToken(dto);
    if (!refreshToken) {
      throw new BadRequestException('refresh_token is required.');
    }

    const token = await this.prisma.oAuthToken.findUnique({
      where: { refreshTokenHash: hashToken(refreshToken) },
      include: { client: true },
    });

    if (
      !token ||
      token.revokedAt ||
      !token.refreshTokenExpiresAt ||
      token.refreshTokenExpiresAt <= new Date()
    ) {
      throw new BadRequestException('Refresh token is invalid or expired.');
    }

    await this.assertClientCredentials(token.client, credentials);

    await this.prisma.oAuthToken.update({
      where: { id: token.id },
      data: { revokedAt: new Date() },
    });

    return this.issueOAuthTokens({
      client: token.client,
      userId: token.userId,
      scopes: token.scopes,
      request,
    });
  }

  private async issueOAuthTokens(input: {
    client: OAuthClient;
    userId: string;
    scopes: string[];
    request: Request;
  }) {
    const accessToken = generateToken(32);
    const refreshToken = generateToken(32);
    const now = Date.now();

    await this.prisma.oAuthToken.create({
      data: {
        accessTokenHash: hashToken(accessToken),
        refreshTokenHash: hashToken(refreshToken),
        clientId: input.client.id,
        userId: input.userId,
        scopes: input.scopes,
        accessTokenExpiresAt: new Date(now + OAUTH_ACCESS_TOKEN_TTL_MS),
        refreshTokenExpiresAt: new Date(now + OAUTH_REFRESH_TOKEN_TTL_MS),
        userAgent: input.request.headers['user-agent'] ?? null,
        ipAddress: getRequestIp(input.request),
      },
    });

    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: Math.floor(OAUTH_ACCESS_TOKEN_TTL_MS / 1000),
      refresh_token: refreshToken,
      refresh_token_expires_in: Math.floor(OAUTH_REFRESH_TOKEN_TTL_MS / 1000),
      scope: input.scopes.join(' '),
    };
  }

  private async getValidClientForAuthorization(query: AuthorizeDto) {
    if (getResponseType(query) !== 'code') {
      throw new BadRequestException('Only response_type=code is supported.');
    }

    const client = await this.prisma.oAuthClient.findUnique({
      where: { id: getClientId(query) },
    });

    if (!client || !client.enabled) {
      throw new BadRequestException('OAuth client is invalid.');
    }

    if (!client.redirectUris.includes(getRedirectUri(query))) {
      throw new BadRequestException('redirect_uri is not allowed.');
    }

    if (
      getCodeChallengeMethod(query) &&
      normalizeCodeChallengeMethod(getCodeChallengeMethod(query)) === null
    ) {
      throw new BadRequestException('Unsupported code_challenge_method.');
    }

    return client;
  }

  private async assertClientCredentials(
    client: OAuthClient,
    credentials: { clientId: string | null; clientSecret: string | null },
  ) {
    if (credentials.clientId && credentials.clientId !== client.id) {
      throw new UnauthorizedException('OAuth client does not match.');
    }

    if (!client.enabled) {
      throw new UnauthorizedException('OAuth client is disabled.');
    }

    if (!client.confidential) {
      return;
    }

    if (!credentials.clientSecret || !client.secretHash) {
      throw new UnauthorizedException('client_secret is required.');
    }

    const matches = await compare(credentials.clientSecret, client.secretHash);
    if (!matches) {
      throw new UnauthorizedException('client_secret is invalid.');
    }
  }

  private assertPkce(
    challenge: string | null,
    method: string | null,
    verifier: string | undefined,
  ) {
    if (!challenge) {
      return;
    }

    if (!verifier) {
      throw new BadRequestException('code_verifier is required.');
    }

    const expected =
      method === 'plain'
        ? verifier
        : createHash('sha256').update(verifier).digest('base64url');

    if (!safeEqual(expected, challenge)) {
      throw new BadRequestException('code_verifier is invalid.');
    }
  }

  private assertScope(scopes: string[], scope: OAuthScope) {
    if (!scopes.includes(scope)) {
      throw new ForbiddenException(`OAuth scope is required: ${scope}`);
    }
  }

  private async sendWebhook(event: {
    id: string;
    eventType: string;
    payloadVersion: number;
    payload: Prisma.JsonValue;
    createdAt: Date;
  }) {
    const url = apiConfig.solvedAc.webhookUrl;
    const secret = apiConfig.solvedAc.webhookSecret;
    if (!url || !secret) {
      throw new Error('solved.ac webhook is not configured.');
    }

    const body = JSON.stringify({
      id: event.id,
      type: event.eventType,
      version: event.payloadVersion,
      createdAt: event.createdAt.toISOString(),
      payload: event.payload,
    });
    const signature = createHmac('sha256', secret).update(body).digest('hex');
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-loj-event-id': event.id,
        'x-loj-signature': `sha256=${signature}`,
      },
      body,
    });

    if (!response.ok) {
      throw new Error(`Webhook failed with HTTP ${response.status}: ${await response.text()}`);
    }
  }
}

@Controller('oauth')
export class OAuthController {
  constructor(private readonly service: SolvedAcIntegrationService) {}

  @Public()
  @Get('authorize/info')
  getAuthorizeInfo(@Query() query: AuthorizeDto) {
    return this.service.getAuthorizeInfo(query);
  }

  @Post('authorize')
  authorize(@CurrentUser() user: AuthenticatedUser, @Body() dto: AuthorizeDto) {
    return this.service.authorize(user, dto);
  }

  @Public()
  @Post('token')
  token(
    @Body() dto: TokenDto,
    @Headers('authorization') authorization: string | undefined,
    @Req() request: Request,
  ) {
    return this.service.exchangeToken(dto, authorization, request);
  }

  @Public()
  @Get('userinfo')
  userInfo(@Headers('authorization') authorization: string | undefined) {
    return this.service.getUserInfo(authorization);
  }
}

@Controller('integrations/solved-ac')
export class SolvedAcIntegrationController {
  constructor(private readonly service: SolvedAcIntegrationService) {}

  @Public()
  @Get('problems')
  listProblems(
    @Query('track') track?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.service.listProblems({
      track,
      page: parseNumberQuery(page),
      pageSize: parseNumberQuery(pageSize),
    });
  }

  @Public()
  @Get('problems/changed')
  changedProblems(
    @Query('since') since?: string,
    @Query('track') track?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.service.listProblems({
      since,
      track,
      page: parseNumberQuery(page),
      pageSize: parseNumberQuery(pageSize),
    });
  }

  @Public()
  @Get('problems/:track/:number')
  getProblem(@Param('track') track: string, @Param('number') number: string) {
    return this.service.getProblem(track, parsePositiveIntegerParam(number));
  }

  @Public()
  @Get('me')
  me(@Headers('authorization') authorization: string | undefined) {
    return this.service.getMe(authorization);
  }

  @Public()
  @Get('me/solved')
  solved(
    @Headers('authorization') authorization: string | undefined,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.service.getSolved(authorization, {
      page: parseNumberQuery(page),
      pageSize: parseNumberQuery(pageSize),
    });
  }

  @Public()
  @Get('me/submissions')
  submissions(
    @Headers('authorization') authorization: string | undefined,
    @Query('since') since?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.service.getSubmissions(authorization, {
      since,
      page: parseNumberQuery(page),
      pageSize: parseNumberQuery(pageSize),
    });
  }
}

@Controller('admin/integrations/solved-ac')
@Roles('ADMIN')
export class SolvedAcAdminController {
  constructor(private readonly service: SolvedAcIntegrationService) {}

  @Get('oauth/clients')
  listClients() {
    return this.service.listClients();
  }

  @Post('oauth/clients')
  createClient(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateOAuthClientDto,
  ) {
    return this.service.createClient(user, dto);
  }

  @Patch('oauth/clients/:id')
  updateClient(@Param('id') id: string, @Body() dto: UpdateOAuthClientDto) {
    return this.service.updateClient(id, dto);
  }

  @Patch('problems/:track/:number/metadata')
  upsertMetadata(
    @Param('track') track: string,
    @Param('number') number: string,
    @Body() dto: UpsertExternalProblemMetadataDto,
  ) {
    return this.service.upsertExternalProblemMetadata(
      track,
      parsePositiveIntegerParam(number),
      dto,
    );
  }

  @Get('events')
  listEvents(
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.service.listEvents({
      status,
      page: parseNumberQuery(page),
      pageSize: parseNumberQuery(pageSize),
    });
  }

  @Post('events/:id/retry')
  retryEvent(@Param('id') id: string) {
    return this.service.retryEvent(id);
  }

  @Post('events/dispatch')
  dispatchEvents() {
    return this.service.dispatchPendingEvents();
  }
}

const problemIntegrationInclude = {
  tags: {
    include: {
      tag: true,
    },
  },
  externalMappings: {
    where: { system: SOLVED_AC_SYSTEM },
  },
  externalMetadata: {
    where: { system: SOLVED_AC_SYSTEM },
  },
} satisfies Prisma.ProblemInclude;

type ProblemForSolvedAc = Prisma.ProblemGetPayload<{
  include: typeof problemIntegrationInclude;
}>;

function serializeProblemForSolvedAc(problem: ProblemForSolvedAc) {
  const scoring = getProblemScoring(problem.difficulty);
  const tier =
    problem.difficulty === null ? null : getProblemTierMeta(problem.difficulty);
  const solvedAcMetadata = problem.externalMetadata[0] ?? null;
  const solvedAcMapping = problem.externalMappings[0] ?? null;
  const problemUrl =
    problem.track === ProblemTrack.AI_ML
      ? `${stripTrailingSlash(apiConfig.urls.app)}/ai-ml/problems/${problem.trackNumber}`
      : `${stripTrailingSlash(apiConfig.urls.app)}/problems/${problem.trackNumber}`;

  return {
    id: problem.id,
    number: problem.number,
    track: problem.track,
    trackNumber: problem.trackNumber,
    title: problem.title,
    url: problemUrl,
    summary: problem.summary,
    source: problem.source,
    difficulty: problem.difficulty,
    tier: tier
      ? {
          family: tier.family,
          label: tier.label,
        }
      : null,
    score: scoring.problemScore,
    tags: problem.tags.map((item) => ({
      id: item.tag.id,
      name: item.tag.name,
      color: item.tag.color,
    })),
    acceptedCount: problem.acceptedCount,
    submissionCount: problem.submissionCount,
    timeLimitMs: problem.timeLimitMs,
    memoryLimitKb: problem.memoryLimitKb,
    outputLimitKb: problem.outputLimitKb,
    judgeStrategy: problem.judgeStrategy,
    evaluationType:
      problem.track === ProblemTrack.AI_ML
        ? 'DETERMINISTIC_NUMERIC'
        : problem.judgeStrategy,
    firstPublishedAt: problem.firstPublishedAt?.toISOString() ?? null,
    updatedAt: problem.updatedAt.toISOString(),
    solvedAc: solvedAcMetadata
      ? {
          level: solvedAcMetadata.level,
          tags: solvedAcMetadata.tagsJson,
          metadata: solvedAcMetadata.metadataJson,
          syncedAt: solvedAcMetadata.syncedAt?.toISOString() ?? null,
        }
      : null,
    externalMapping: solvedAcMapping
      ? {
          externalProblemId: solvedAcMapping.externalProblemId,
          externalUrl: solvedAcMapping.externalUrl,
          matchType: solvedAcMapping.matchType,
          confidence: solvedAcMapping.confidence,
        }
      : null,
  };
}

function serializeOAuthClient(client: OAuthClient) {
  return {
    id: client.id,
    name: client.name,
    description: client.description,
    redirectUris: client.redirectUris,
    allowedScopes: client.allowedScopes,
    confidential: client.confidential,
    trusted: client.trusted,
    enabled: client.enabled,
    createdById: client.createdById,
    createdAt: client.createdAt.toISOString(),
    updatedAt: client.updatedAt.toISOString(),
  };
}

function normalizeScopes(scopes: string[]) {
  const result = [...new Set(scopes.map((scope) => scope.trim()).filter(Boolean))];
  for (const scope of result) {
    if (!OAUTH_SUPPORTED_SCOPES.includes(scope as OAuthScope)) {
      throw new BadRequestException(`Unsupported OAuth scope: ${scope}`);
    }
  }
  return result.length > 0 ? result : ['profile'];
}

function normalizeScopesFromString(scopeInput: string | undefined, allowedScopes: string[]) {
  const requested = normalizeScopes(scopeInput?.split(/\s+/) ?? ['profile']);
  const allowed = new Set(allowedScopes.length > 0 ? allowedScopes : ['profile']);

  for (const scope of requested) {
    if (!allowed.has(scope)) {
      throw new BadRequestException(`OAuth scope is not allowed for this client: ${scope}`);
    }
  }

  return requested;
}

function normalizeRedirectUris(values: string[]) {
  const normalized = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  if (normalized.length === 0) {
    throw new BadRequestException('At least one redirect URI is required.');
  }
  return normalized;
}

function normalizeCodeChallengeMethod(value: string | undefined) {
  if (!value) return null;
  if (value === 'S256' || value === 'plain') return value;
  return null;
}

function parseClientCredentials(dto: TokenDto, authorizationHeader: string | undefined) {
  const basic = parseBasicAuth(authorizationHeader);
  return {
    clientId: basic?.clientId ?? dto.clientId ?? dto.client_id ?? null,
    clientSecret: basic?.clientSecret ?? dto.clientSecret ?? dto.client_secret ?? null,
  };
}

function getResponseType(dto: AuthorizeDto) {
  return dto.responseType ?? dto.response_type ?? '';
}

function getClientId(dto: AuthorizeDto) {
  const clientId = dto.clientId ?? dto.client_id;
  if (!clientId) {
    throw new BadRequestException('client_id is required.');
  }
  return clientId;
}

function getRedirectUri(dto: AuthorizeDto) {
  const redirectUri = dto.redirectUri ?? dto.redirect_uri;
  if (!redirectUri) {
    throw new BadRequestException('redirect_uri is required.');
  }
  return redirectUri;
}

function getCodeChallenge(dto: AuthorizeDto) {
  return dto.codeChallenge ?? dto.code_challenge;
}

function getCodeChallengeMethod(dto: AuthorizeDto) {
  return dto.codeChallengeMethod ?? dto.code_challenge_method;
}

function getGrantType(dto: TokenDto) {
  return dto.grantType ?? dto.grant_type ?? '';
}

function getTokenRedirectUri(dto: TokenDto) {
  return dto.redirectUri ?? dto.redirect_uri;
}

function getRefreshToken(dto: TokenDto) {
  return dto.refreshToken ?? dto.refresh_token;
}

function getCodeVerifier(dto: TokenDto) {
  return dto.codeVerifier ?? dto.code_verifier;
}

function parseBasicAuth(authorizationHeader: string | undefined) {
  if (!authorizationHeader?.startsWith('Basic ')) {
    return null;
  }

  const decoded = Buffer.from(authorizationHeader.slice('Basic '.length), 'base64').toString('utf8');
  const separatorIndex = decoded.indexOf(':');
  if (separatorIndex < 0) {
    return null;
  }

  return {
    clientId: decodeURIComponent(decoded.slice(0, separatorIndex)),
    clientSecret: decodeURIComponent(decoded.slice(separatorIndex + 1)),
  };
}

function extractBearerToken(authorizationHeader: string | undefined) {
  if (!authorizationHeader?.startsWith('Bearer ')) {
    return null;
  }
  return authorizationHeader.slice('Bearer '.length).trim() || null;
}

function generateToken(bytes: number) {
  return randomBytes(bytes).toString('base64url');
}

function hashToken(token: string) {
  return `sha256:${createHash('sha256').update(token).digest('hex')}`;
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function parseProblemTrack(track: string | undefined) {
  if (!track) return undefined;
  return parseRequiredProblemTrack(track);
}

function parseRequiredProblemTrack(track: string) {
  const normalized = track.trim().toUpperCase().replace('-', '_');
  if (normalized === 'ALGORITHM') return ProblemTrack.ALGORITHM;
  if (normalized === 'AI_ML' || normalized === 'AIML') return ProblemTrack.AI_ML;
  throw new BadRequestException('Invalid problem track.');
}

function parseIntegrationEventStatus(status: string | undefined) {
  if (!status) return undefined;
  if (
    Object.values(IntegrationEventStatus).includes(
      status as IntegrationEventStatus,
    )
  ) {
    return status as IntegrationEventStatus;
  }
  throw new BadRequestException('Invalid event status.');
}

function parseOptionalDate(value: string | undefined) {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException('Invalid date.');
  }
  return date;
}

function parseNumberQuery(value: string | undefined) {
  if (!value) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    throw new BadRequestException('Invalid number.');
  }
  return parsed;
}

function parsePositiveIntegerParam(value: string) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new BadRequestException('Invalid numeric parameter.');
  }
  return parsed;
}

function clampPositiveInteger(value: number | undefined, fallback: number, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 1) {
    throw new BadRequestException('Invalid pagination parameter.');
  }
  return Math.min(value, max);
}

function trimNullable(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function stripTrailingSlash(value: string) {
  return value.replace(/\/+$/, '');
}

function getRequestIp(request: Request) {
  return (
    request.ip ||
    (typeof request.headers['x-forwarded-for'] === 'string'
      ? request.headers['x-forwarded-for'].split(',')[0]?.trim()
      : null) ||
    null
  );
}

function getRetryDelayMs(attempts: number) {
  return Math.min(60 * 60 * 1000, 2 ** Math.min(attempts, 8) * 1000);
}
