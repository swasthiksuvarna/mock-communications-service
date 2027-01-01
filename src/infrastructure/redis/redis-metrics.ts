import type Redis from 'ioredis';
import type { MetricsReader, MetricsSnapshot } from '../../application/ports';
import { keys } from './keys';

export class RedisMetrics implements MetricsReader {
  constructor(private readonly redis: Redis) {}

  async read(): Promise<MetricsSnapshot> {
    const [seconds, micros] = await this.redis.time();
    const now = Number(seconds) * 1000 + Math.floor(Number(micros) / 1000);
    const [total, active, cps, uploads] = await Promise.all([
      this.redis.get(keys.totalCalls),
      this.redis.scard(keys.active),
      this.redis.zcount(keys.recent, now - 1000, '+inf'),
      this.redis.get(keys.uploads),
    ]);
    return {
      totalCalls: Number(total ?? 0),
      activeCalls: active,
      callsPerSecond: cps,
      recordingUploads: Number(uploads ?? 0),
    };
  }
}
