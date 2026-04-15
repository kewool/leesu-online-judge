import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { orchestratorConfig } from './config';

@Injectable()
export class InternalGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const token = request.header('x-internal-token');
    if (token !== orchestratorConfig.internalServiceToken) {
      throw new UnauthorizedException('Invalid internal service token.');
    }

    return true;
  }
}
