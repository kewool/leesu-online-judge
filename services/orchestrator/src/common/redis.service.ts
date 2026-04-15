import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { orchestratorConfig } from './config';

@Injectable()
export class OrchestratorRedisService implements OnModuleDestroy {
  readonly appPublisher: Redis;
  readonly judgeConnection: Redis;

  constructor() {
    this.appPublisher = new Redis(orchestratorConfig.redis.app, {
      maxRetriesPerRequest: null,
    });
    this.judgeConnection = new Redis(orchestratorConfig.redis.judge, {
      maxRetriesPerRequest: null,
    });
  }

  async publishEvent(payload: unknown): Promise<number> {
    return this.appPublisher.publish('oj.events', JSON.stringify(payload));
  }

  async setMetric(key: string, value: number | string): Promise<'OK'> {
    return this.appPublisher.set(key, String(value));
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([this.appPublisher.quit(), this.judgeConnection.quit()]);
  }
}
