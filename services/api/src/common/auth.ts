import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { apiConfig } from './config';
import { MainPrismaService } from './prisma.service';
import {
  getRestrictionErrorMessage,
  getRestrictionSnapshot,
} from './restrictions';

export type AuthenticatedUser = {
  sub: string;
  handle: string;
  role: 'USER' | 'MODERATOR' | 'ADMIN';
};

const PUBLIC_KEY = 'isPublic';
const ROLES_KEY = 'roles';

export const Public = () => SetMetadata(PUBLIC_KEY, true);
export const Roles = (...roles: AuthenticatedUser['role'][]) =>
  SetMetadata(ROLES_KEY, roles);
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    (context.switchToHttp().getRequest<Request>() as Request & {
      user?: AuthenticatedUser;
    }).user,
);

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly prisma: MainPrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest<Request>() as Request & {
      user?: AuthenticatedUser;
      cookies?: Record<string, string>;
    };
    const token = extractAccessToken(request);

    if (isPublic && !token) {
      return true;
    }

    if (!token) {
      throw new UnauthorizedException('Access token is missing.');
    }

    let payload: AuthenticatedUser;
    try {
      payload = (await this.jwtService.verifyAsync(token, {
        secret: apiConfig.jwt.accessSecret,
      })) as AuthenticatedUser;
    } catch (error) {
      if (isPublic) {
        return true;
      }
      throw new UnauthorizedException('Access token is invalid or expired.');
    }

    if (isPublic) {
      request.user = {
        sub: payload.sub,
        handle: payload.handle,
        role: payload.role,
      };
      return true;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        handle: true,
        role: true,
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

    const accountRestriction = getRestrictionSnapshot(user, 'account');
    if (accountRestriction.active) {
      throw new ForbiddenException(
        getRestrictionErrorMessage(
          'account',
          accountRestriction.reason,
          accountRestriction.until,
        ),
      );
    }

    request.user = {
      sub: user.id,
      handle: user.handle,
      role: user.role,
    };

    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<
      AuthenticatedUser['role'][]
    >(ROLES_KEY, [context.getHandler(), context.getClass()]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>() as Request & {
      user?: AuthenticatedUser;
    };

    if (!request.user) {
      throw new UnauthorizedException('Authenticated user is missing.');
    }

    return requiredRoles.includes(request.user.role);
  }
}

export function extractAccessToken(
  request: Request & { cookies?: Record<string, string> },
): string | undefined {
  const authHeader = request.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length);
  }

  return request.cookies?.oj_access;
}

export function parseRawCookie(
  rawCookieHeader: string | undefined,
  name: string,
): string | undefined {
  if (!rawCookieHeader) {
    return undefined;
  }

  const target = rawCookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));

  if (!target) {
    return undefined;
  }

  return decodeURIComponent(target.slice(name.length + 1));
}
