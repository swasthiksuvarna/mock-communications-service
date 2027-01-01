import type Redis from 'ioredis';
import type { PersistenceMarker, PersistenceOutbox } from '../../application/ports';
import { keys } from './keys';
import { ACKNOWLEDGE } from './scripts';

const COMPLETED_RETENTION_MS = 60 * 60 * 1000;

/** Calls changed since they were last written to the database. */
export class RedisOutbox implements PersistenceOutbox {
  constructor(private readonly redis: Redis) {}

  async pending(limit: number): Promise<PersistenceMarker[]> {
    const flat = await this.redis.zrange(keys.outbox, 0, limit - 1, 'WITHSCORES');
    return Array.from({ length: flat.length / 2 }, (_, i) => ({
      id: flat[i * 2]!,
      version: Number(flat[i * 2 + 1]),
    }));
  }

  async acknowledge(markers: readonly PersistenceMarker[]): Promise<void> {
    const commands = markers.map(({ id, version }) => [
      'eval',
      ACKNOWLEDGE,
      3,
      keys.outbox,
      keys.call(id),
      keys.history(id),
      id,
      version,
      COMPLETED_RETENTION_MS,
    ]);
    const results = await this.redis.pipeline(commands).exec();
    const failure = results?.find(([error]) => error)?.[0];
    if (failure) throw failure;
  }
}
