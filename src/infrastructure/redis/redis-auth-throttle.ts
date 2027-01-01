import type Redis from 'ioredis';
import type { AuthThrottle } from '../../application/ports';
import { keys } from './keys';

/** Fixed one-minute window of failed authentications per source address. */
export class RedisAuthThrottle implements AuthThrottle {
  constructor(
    private readonly redis: Redis,
    private readonly maxFailures: number,
  ) {}

  async isBlocked(source: string): Promise<boolean> {
    return Number(await this.redis.get(keys.authFailures(source))) >= this.maxFailures;
  }

  async recordFailure(source: string): Promise<void> {
    const key = keys.authFailures(source);
    await this.redis.multi().set(key, 0, 'EX', 60, 'NX').incr(key).exec();
  }
}
