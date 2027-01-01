import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { RedisCallStore } from '../src/infrastructure/redis/redis-call-store';
import { newCall, now } from './fakes';

// Flushes the selected database, so point it at a disposable one.
const url = process.env.TEST_REDIS_URL;

describe.skipIf(!url)('RedisCallStore', () => {
  const redis = new Redis(url ?? '', { lazyConnect: true });
  const store = new RedisCallStore(redis);
  const call = () => newCall({ id: randomUUID() });

  beforeEach(async () => {
    await redis.flushdb();
  });
  afterAll(async () => {
    await redis.quit();
  });

  const admitMany = (count: number, maxConcurrentCalls: number, maxCallsPerSecond: number) =>
    Promise.all(
      Array.from({ length: count }, () =>
        store.admit(call(), { maxConcurrentCalls, maxCallsPerSecond }, now),
      ),
    );

  it('holds the concurrency limit under parallel admission', async () => {
    const results = await admitMany(20, 3, 100);
    expect(results.filter((r) => r.kind === 'admitted')).toHaveLength(3);
  });

  it('holds the CPS limit under parallel admission', async () => {
    const results = await admitMany(20, 100, 2);
    expect(results.filter((r) => r.kind === 'admitted')).toHaveLength(2);
  });

  it('replays an idempotency key without consuming capacity', async () => {
    const limits = { maxConcurrentCalls: 1, maxCallsPerSecond: 1 };
    const first = call();
    const token = { key: 'k1', fingerprint: 'a' };
    await store.admit(first, limits, now, token);
    expect(await store.admit(call(), limits, now, token)).toEqual({ kind: 'duplicate', callId: first.id });
    expect(await store.admit(call(), limits, now, { key: 'k1', fingerprint: 'b' })).toEqual({
      kind: 'conflict',
    });
  });

  it('applies a transition only from the expected status', async () => {
    const queued = call();
    await store.admit(queued, { maxConcurrentCalls: 1, maxCallsPerSecond: 1 }, now);
    const ringing = queued.advance(now);
    expect(await store.commitTransition(ringing, 'QUEUED', now)).toBe(true);
    expect(await store.commitTransition(ringing, 'QUEUED', now)).toBe(false);
    expect((await store.history(queued.id)).map((e) => e.status)).toEqual(['QUEUED', 'RINGING']);
  });
});
