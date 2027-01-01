import type Redis from 'ioredis';
import type { RequestAllowance, RequestLimiter } from '../../application/ports';
import { keys } from './keys';

const WINDOW_SECONDS = 60;

/** Fixed window per API key, shared by all API replicas. */
export class RedisRequestLimiter implements RequestLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly limit: number,
  ) {}

  async consume(clientId: string): Promise<RequestAllowance> {
    const key = keys.requests(clientId);
    const results = await this.redis
      .multi()
      .set(key, 0, 'EX', WINDOW_SECONDS, 'NX')
      .incr(key)
      .ttl(key)
      .exec();
    const [used, ttl] = [Number(results?.[1]?.[1]), Number(results?.[2]?.[1])];
    return {
      allowed: used <= this.limit,
      limit: this.limit,
      remaining: Math.max(this.limit - used, 0),
      resetSeconds: Math.max(ttl, 1),
    };
  }
}
