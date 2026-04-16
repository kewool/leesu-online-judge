import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { apiConfig } from './config';

@Injectable()
export class AppRedisService implements OnModuleDestroy {
  readonly publisher: Redis;
  readonly subscriber: Redis;

  constructor() {
    this.publisher = new Redis(apiConfig.redisUrl, { maxRetriesPerRequest: null });
    this.subscriber = new Redis(apiConfig.redisUrl, { maxRetriesPerRequest: null });
  }

  async publishJson(channel: string, payload: unknown): Promise<number> {
    return this.publisher.publish(channel, JSON.stringify(payload));
  }

  async subscribeJson<T>(
    channel: string,
    handler: (payload: T) => Promise<void> | void,
  ): Promise<void> {
    await this.subscriber.subscribe(channel);
    this.subscriber.on('message', (incomingChannel, body) => {
      if (incomingChannel !== channel) {
        return;
      }

      void handler(JSON.parse(body) as T);
    });
  }

  async get(key: string): Promise<string | null> {
    return this.publisher.get(key);
  }

  async setWithTtl(
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<void> {
    await this.publisher.set(key, value, 'EX', ttlSeconds);
  }

  async delete(key: string): Promise<void> {
    await this.publisher.del(key);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([this.publisher.quit(), this.subscriber.quit()]);
  }
}
