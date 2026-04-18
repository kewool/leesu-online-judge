import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Injectable,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { Prisma, UserRole } from '@prisma/client';
import { compare, hash } from 'bcryptjs';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import type { Request, Response } from 'express';
import { CurrentUser, Public, type AuthenticatedUser } from '../common/auth';
import { apiConfig } from '../common/config';
import { SUPPORTED_LOCALES, normalizeLocale } from '../common/locales';
import { MainPrismaService } from '../common/prisma.service';
import { AppRedisService } from '../common/redis.service';
import {
  getRestrictionErrorMessage,
  getRestrictionSnapshot,
} from '../common/restrictions';

class RegisterDto {
  @IsString()
  @Matches(/^[a-z0-9_]{3,20}$/)
  handle!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(50)
  displayName!: string;

  @IsOptional()
  @IsString()
  @IsIn(SUPPORTED_LOCALES)
  locale?: string;
}

class LoginDto {
  @IsString()
  handleOrEmail!: string;

  @IsString()
  password!: string;

  @IsOptional()
  @IsBoolean()
  rememberMe?: boolean;
}

type AuthResponse = {
  user: {
    id: string;
    handle: string;
    email: string;
    displayName: string;
    avatarUrl: string | null;
    role: UserRole;
    duelRating: number;
    duelWins: number;
    duelLosses: number;
    duelDraws: number;
    solvedCount: number;
    acceptedCount: number;
    submissionCount: number;
    locale: string;
    preferredLanguage: string;
  };
};

type IssuedAuthResponse = AuthResponse & {
  accessToken: string;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: MainPrismaService,
    private readonly jwtService: JwtService,
    private readonly redis: AppRedisService,
  ) {}

  async register(
    dto: RegisterDto,
    requestMeta?: { ip?: string | null },
  ): Promise<{
    payload: AuthResponse;
    accessToken: string;
    refreshToken: string;
    rememberMe: boolean;
  }> {
    await this.assertPublicAuthRateLimit(
      'register',
      requestMeta?.ip ?? null,
      5,
      60 * 60,
    );

    const handle = dto.handle.trim();
    const email = dto.email.trim().toLowerCase();
    const displayName = dto.displayName.trim();
    const locale = normalizeLocale(dto.locale);

    if (!displayName) {
      throw new BadRequestException('Display name is required.');
    }

    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [{ handle }, { email }],
      },
    });

    if (existing) {
      throw new ConflictException('Registration could not be completed.');
    }

    let user;
    try {
      user = await this.prisma.user.create({
        data: {
          handle,
          email,
          displayName,
          locale,
          passwordHash: await hash(dto.password, 12),
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Registration could not be completed.');
      }
      throw error;
    }

    const tokens = await this.issueTokens(user.id, user.handle, user.role);
    return {
      payload: {
        user: serializeUser(user),
      },
      ...tokens,
      rememberMe: true,
    };
  }

  async login(
    dto: LoginDto,
    requestMeta?: { ip?: string | null },
  ): Promise<{
    payload: AuthResponse;
    accessToken: string;
    refreshToken: string;
    rememberMe: boolean;
  }> {
    const handleOrEmail = dto.handleOrEmail.trim();
    const normalizedIdentifier = handleOrEmail.toLowerCase();

    await this.assertPublicAuthRateLimit(
      'login:ip',
      requestMeta?.ip ?? null,
      30,
      60 * 10,
    );
    await this.assertPublicAuthRateLimit(
      `login:id:${normalizedIdentifier}`,
      requestMeta?.ip ?? null,
      10,
      60 * 10,
    );

    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { handle: handleOrEmail },
          { email: handleOrEmail.toLowerCase() },
        ],
      },
    });

    if (!user || !(await compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid credentials.');
    }

    assertAccountAvailable(user);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastActiveAt: new Date() },
    });

    const rememberMe = dto.rememberMe ?? false;
    const tokens = await this.issueTokens(
      user.id,
      user.handle,
      user.role,
      rememberMe,
    );
    return {
      payload: {
        user: serializeUser(user),
      },
      ...tokens,
      rememberMe,
    };
  }

  async refresh(
    rawRefreshToken: string | undefined,
    requestMeta?: { ip?: string | null },
  ): Promise<{
    payload: AuthResponse;
    accessToken: string;
    refreshToken: string;
    rememberMe: boolean;
  }> {
    await this.assertPublicAuthRateLimit(
      'refresh',
      requestMeta?.ip ?? null,
      60,
      60 * 10,
    );

    if (!rawRefreshToken) {
      throw new UnauthorizedException('Refresh token is missing.');
    }

    let refreshPayload: {
      sub: string;
      type: 'refresh';
      rememberMe?: boolean;
    };
    try {
      refreshPayload = await this.jwtService.verifyAsync<{
        sub: string;
        type: 'refresh';
        rememberMe?: boolean;
      }>(rawRefreshToken, {
        secret: apiConfig.jwt.refreshSecret,
      });
    } catch {
      throw new UnauthorizedException('Refresh token is invalid or expired.');
    }

    if (refreshPayload.type !== 'refresh') {
      throw new UnauthorizedException('Invalid refresh token.');
    }

    const now = new Date();
    const user = await this.prisma.$transaction(async (tx) => {
      const activeTokens = await tx.refreshToken.findMany({
        where: {
          userId: refreshPayload.sub,
          revokedAt: null,
          expiresAt: { gt: now },
        },
      });

      const matchedToken = await findMatchingRefreshToken(
        activeTokens,
        rawRefreshToken,
      );
      if (!matchedToken) {
        throw new UnauthorizedException('Refresh token is not recognized.');
      }

      const revoked = await tx.refreshToken.updateMany({
        where: {
          id: matchedToken.id,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { revokedAt: now },
      });

      if (revoked.count !== 1) {
        throw new UnauthorizedException('Refresh token is not recognized.');
      }

      const currentUser = await tx.user.findUnique({
        where: { id: refreshPayload.sub },
      });

      if (!currentUser) {
        throw new UnauthorizedException('User does not exist.');
      }

      assertAccountAvailable(currentUser);
      return currentUser;
    });

    const tokens = await this.issueTokens(
      user.id,
      user.handle,
      user.role,
      refreshPayload.rememberMe ?? true,
    );
    return {
      payload: {
        user: serializeUser(user),
      },
      ...tokens,
      rememberMe: refreshPayload.rememberMe ?? true,
    };
  }

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }

    try {
      const refreshPayload = await this.jwtService.verifyAsync<{
        sub: string;
      }>(rawRefreshToken, {
        secret: apiConfig.jwt.refreshSecret,
      });
      const activeTokens = await this.prisma.refreshToken.findMany({
        where: {
          userId: refreshPayload.sub,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
      });
      const matchedToken = await findMatchingRefreshToken(activeTokens, rawRefreshToken);
      if (matchedToken) {
        await this.prisma.refreshToken.updateMany({
          where: { id: matchedToken.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    } catch {
      return;
    }
  }

  async me(user: AuthenticatedUser | undefined): Promise<AuthResponse> {
    if (!user) {
      throw new UnauthorizedException('User is not authenticated.');
    }

    const currentUser = await this.prisma.user.findUnique({
      where: { id: user.sub },
    });
    if (!currentUser) {
      throw new UnauthorizedException('User does not exist.');
    }

    return { user: serializeUser(currentUser) };
  }

  private async issueTokens(
    userId: string,
    handle: string,
    role: UserRole,
    rememberMe = true,
  ) {
    const accessToken = await this.jwtService.signAsync(
      { sub: userId, handle, role },
      {
        secret: apiConfig.jwt.accessSecret,
        expiresIn: apiConfig.jwt.accessTtlSeconds,
      },
    );
    const refreshToken = await this.jwtService.signAsync(
      { sub: userId, type: 'refresh' as const, rememberMe },
      {
        secret: apiConfig.jwt.refreshSecret,
        expiresIn: apiConfig.jwt.refreshTtlSeconds,
      },
    );

    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: hashRefreshToken(refreshToken),
        expiresAt: new Date(
          Date.now() + apiConfig.jwt.refreshTtlSeconds * 1000,
        ),
      },
    });

    return {
      accessToken,
      refreshToken,
    };
  }

  private async assertPublicAuthRateLimit(
    scope: string,
    ipAddress: string | null | undefined,
    limit: number,
    ttlSeconds: number,
  ) {
    const count = await this.redis.incrementWithTtl(
      buildAuthRateLimitKey(scope, normalizeAuthIp(ipAddress)),
      ttlSeconds,
    );

    if (count > limit) {
      throw new HttpException(
        'Too many authentication requests. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<IssuedAuthResponse> {
    const { payload, accessToken, refreshToken } =
      await this.authService.register(dto, { ip: request.ip });
    writeAuthCookies(response, refreshToken, true);
    return { ...payload, accessToken };
  }

  @Public()
  @HttpCode(200)
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<IssuedAuthResponse> {
    const { payload, accessToken, refreshToken, rememberMe } =
      await this.authService.login(dto, { ip: request.ip });
    writeAuthCookies(response, refreshToken, rememberMe);
    return { ...payload, accessToken };
  }

  @Public()
  @HttpCode(200)
  @Post('refresh')
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: Record<string, never>,
  ): Promise<IssuedAuthResponse> {
    if (body && Object.keys(body).length > 0) {
      throw new BadRequestException('Refresh does not accept a request body.');
    }

    const { payload, accessToken, refreshToken, rememberMe } =
      await this.authService.refresh(request.cookies?.oj_refresh, {
        ip: request.ip,
      });
    writeAuthCookies(response, refreshToken, rememberMe);
    return { ...payload, accessToken };
  }

  @Public()
  @HttpCode(200)
  @Post('logout')
  async logout(
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ success: true }> {
    await this.authService.logout(response.req.cookies?.oj_refresh);
    clearAuthCookies(response);
    return { success: true };
  }

  @Get('me')
  async me(@CurrentUser() user: AuthenticatedUser | undefined) {
    return this.authService.me(user);
  }
}

function writeAuthCookies(
  response: Response,
  refreshToken: string,
  rememberMe: boolean,
): void {
  const refreshCookieOptions = rememberMe
    ? {
        ...baseCookieOptions(),
        maxAge: apiConfig.jwt.refreshTtlSeconds * 1000,
      }
    : baseCookieOptions();

  response.cookie('oj_refresh', refreshToken, refreshCookieOptions);
}

function clearAuthCookies(response: Response): void {
  response.clearCookie('oj_refresh', baseCookieOptions());
}

function baseCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: apiConfig.cookie.secure,
    path: '/',
    domain:
      apiConfig.cookie.domain === 'localhost'
        ? undefined
        : apiConfig.cookie.domain,
  };
}

function serializeUser(user: {
  id: string;
  handle: string;
  email: string;
  displayName: string;
  avatarKey?: string | null;
  role: UserRole;
  duelRating: number;
  duelWins: number;
  duelLosses: number;
  duelDraws: number;
  solvedCount: number;
  acceptedCount: number;
  submissionCount: number;
  locale: string;
  preferredLanguage: string;
}) {
  return {
    id: user.id,
    handle: user.handle,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: buildAvatarUrl(user.handle, user.avatarKey ?? null),
    role: user.role,
    duelRating: user.duelRating,
    duelWins: user.duelWins,
    duelLosses: user.duelLosses,
    duelDraws: user.duelDraws,
    solvedCount: user.solvedCount,
    acceptedCount: user.acceptedCount,
    submissionCount: user.submissionCount,
    locale: user.locale,
    preferredLanguage: user.preferredLanguage,
  };
}

function buildAvatarUrl(handle: string, avatarKey: string | null) {
  if (!avatarKey) {
    return null;
  }

  const baseUrl = apiConfig.urls.api.replace(/\/$/, '');
  return `${baseUrl}/users/profile/${handle}/avatar?v=${encodeURIComponent(avatarKey)}`;
}

function assertAccountAvailable(user: {
  accountBlocked: boolean;
  accountBlockedUntil: Date | null;
  accountBlockedReason: string | null;
  boardBlocked: boolean;
  boardBlockedUntil: Date | null;
  boardBlockedReason: string | null;
  submissionBlocked: boolean;
  submissionBlockedUntil: Date | null;
  submissionBlockedReason: string | null;
}) {
  const restriction = getRestrictionSnapshot(user, 'account');
  if (!restriction.active) {
    return;
  }

  throw new ForbiddenException(
    getRestrictionErrorMessage(
      'account',
      restriction.reason,
      restriction.until,
    ),
  );
}

async function findMatchingRefreshToken(
  tokens: Array<{ id: string; tokenHash: string }>,
  rawRefreshToken: string,
) {
  const hashedRefreshToken = hashRefreshToken(rawRefreshToken);

  const exactMatch = tokens.find((token) => token.tokenHash === hashedRefreshToken);
  if (exactMatch) {
    return exactMatch;
  }

  for (const token of tokens) {
    if (token.tokenHash.startsWith('sha256:')) {
      continue;
    }

    if (await compare(rawRefreshToken, token.tokenHash)) {
      return token;
    }
  }

  return undefined;
}

function hashRefreshToken(rawRefreshToken: string) {
  return `sha256:${createHash('sha256').update(rawRefreshToken).digest('hex')}`;
}

function normalizeAuthIp(ipAddress: string | null | undefined) {
  return ipAddress?.trim() || 'unknown';
}

function buildAuthRateLimitKey(scope: string, ipAddress: string) {
  return `oj:auth-rate:${scope}:${ipAddress}`;
}
