import {
  ConnectedSocket,
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Server, Socket } from 'socket.io';
import { apiConfig } from './config';

@Injectable()
@WebSocketGateway({
  namespace: '/realtime',
  cors: {
    origin: apiConfig.urls.corsOrigins,
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer()
  server!: Server;

  constructor(private readonly jwtService: JwtService) {}

  async handleConnection(@ConnectedSocket() socket: Socket): Promise<void> {
    const authToken =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : undefined;
    const authorizationHeader =
      typeof socket.handshake.headers.authorization === 'string'
        ? socket.handshake.headers.authorization
        : undefined;
    const bearerToken = authorizationHeader?.startsWith('Bearer ')
      ? authorizationHeader.slice('Bearer '.length)
      : undefined;
    const token = authToken ?? bearerToken;

    if (!token) {
      socket.disconnect(true);
      return;
    }

    try {
      const payload = await this.jwtService.verifyAsync<{
        sub: string;
      }>(token, {
        secret: apiConfig.jwt.accessSecret,
      });
      await socket.join(`user:${payload.sub}`);
    } catch {
      socket.disconnect(true);
    }
  }

  emitSubmissionUpdate(userId: string, payload: unknown): void {
    if (!this.server) return;
    this.server.to(`user:${userId}`).emit('submission.updated', payload);
  }

  emitNotification(userId: string, payload: unknown): void {
    if (!this.server) return;
    this.server.to(`user:${userId}`).emit('notification.created', payload);
  }

  emitDuelUpdate(userId: string, payload: unknown): void {
    if (!this.server) return;
    this.server.to(`user:${userId}`).emit('duel.updated', payload);
  }

  emitDuelMatched(userId: string, payload: unknown): void {
    if (!this.server) return;
    this.server.to(`user:${userId}`).emit('duel.matched', payload);
  }
}
