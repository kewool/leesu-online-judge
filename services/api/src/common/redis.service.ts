import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { apiConfig } from './config';

@Injectable()
export class AppRedisService implements OnModuleDestroy {
  readonly publisher: Redis;
  readonly subscriber: Redis;
  private static readonly RELEASE_LOCK_SCRIPT = `
    if redis.call('get', KEYS[1]) == ARGV[1] then
      return redis.call('del', KEYS[1])
    end
    return 0
  `;
  private static readonly INCREMENT_WITH_TTL_SCRIPT = `
    local current = redis.call('incr', KEYS[1])
    if current == 1 then
      redis.call('expire', KEYS[1], ARGV[1])
    end
    return current
  `;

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

      try {
        void Promise.resolve(handler(JSON.parse(body) as T)).catch(
          () => undefined,
        );
      } catch {
        // Ignore malformed pub/sub payloads; they should not break the subscriber.
      }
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

  async acquireLock(
    key: string,
    value: string,
    ttlMs: number,
  ): Promise<boolean> {
    const result = await this.publisher.set(key, value, 'PX', ttlMs, 'NX');
    return result === 'OK';
  }

  async releaseLock(key: string, value: string): Promise<void> {
    await this.publisher.eval(
      AppRedisService.RELEASE_LOCK_SCRIPT,
      1,
      key,
      value,
    );
  }

  async incrementWithTtl(key: string, ttlSeconds: number): Promise<number> {
    const result = await this.publisher.eval(
      AppRedisService.INCREMENT_WITH_TTL_SCRIPT,
      1,
      key,
      ttlSeconds,
    );
    return Number(result);
  }

  async delete(key: string): Promise<void> {
    await this.publisher.del(key);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([this.publisher.quit(), this.subscriber.quit()]);
  }
}
