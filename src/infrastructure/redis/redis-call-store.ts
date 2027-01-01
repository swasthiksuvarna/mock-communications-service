import type Redis from 'ioredis';
import type {
  AdmissionResult,
  CallAdmission,
  IdempotencyToken,
  LiveCallStore,
} from '../../application/ports';
import type { CallLimits } from '../../domain/access/api-client';
import type { Call } from '../../domain/calling/call';
import type { CallStateChanged } from '../../domain/calling/call-event';
import type { CallStatus } from '../../domain/calling/call-status';
import { fromHash, toHashFields } from './call-hash';
import { keys } from './keys';
import { ADMIT, ATTACH_RECORDING, TRANSITION } from './scripts';

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

/** Live call state. Every write is a single atomic script. */
export class RedisCallStore implements CallAdmission, LiveCallStore {
  constructor(private readonly redis: Redis) {}

  async admit(
    call: Call,
    limits: CallLimits,
    dueAt: Date,
    idempotency?: IdempotencyToken,
  ): Promise<AdmissionResult> {
    const scriptKeys = [
      keys.call(call.id),
      keys.history(call.id),
      keys.activeByClient(call.apiClientId),
      keys.rateByClient(call.apiClientId),
      keys.active,
      keys.recent,
      keys.due,
      keys.outbox,
      keys.totalCalls,
      ...(idempotency ? [keys.idempotency(call.apiClientId, idempotency.key)] : []),
    ];
    const [kind, detail] = (await this.redis.eval(
      ADMIT,
      scriptKeys.length,
      ...scriptKeys,
      call.id,
      limits.maxConcurrentCalls,
      limits.maxCallsPerSecond,
      dueAt.getTime(),
      JSON.stringify(call.toStateChanged()),
      keys.events,
      idempotency?.fingerprint ?? '',
      IDEMPOTENCY_TTL_MS,
      ...toHashFields(call),
    )) as [string, string?];

    if (kind === 'rejected') return { kind, limit: detail as 'cps' | 'concurrency' };
    if (kind === 'duplicate') return { kind, callId: detail! };
    return { kind: kind as 'admitted' | 'conflict' };
  }

  async findById(id: string): Promise<Call | null> {
    const hash = await this.redis.hgetall(keys.call(id));
    return hash.id ? fromHash(hash) : null;
  }

  async findByIds(ids: readonly string[]): Promise<Call[]> {
    if (ids.length === 0) return [];
    const results = await this.redis.pipeline(ids.map((id) => ['hgetall', keys.call(id)])).exec();
    return (results ?? []).flatMap(([error, value]) => {
      if (error) throw error;
      const hash = value as Record<string, string>;
      return hash.id ? [fromHash(hash)] : [];
    });
  }

  async commitTransition(next: Call, expected: CallStatus, dueAt: Date): Promise<boolean> {
    const applied = await this.redis.eval(
      TRANSITION,
      6,
      keys.call(next.id),
      keys.history(next.id),
      keys.activeByClient(next.apiClientId),
      keys.active,
      keys.due,
      keys.outbox,
      next.id,
      expected,
      next.status,
      next.version,
      next.toSnapshot().updatedAt.toISOString(),
      dueAt.getTime(),
      JSON.stringify(next.toStateChanged()),
      keys.events,
    );
    return applied === 1;
  }

  async attachRecording(callId: string, recordingKey: string, now: Date): Promise<boolean> {
    const applied = await this.redis.eval(
      ATTACH_RECORDING,
      4,
      keys.call(callId),
      keys.due,
      keys.outbox,
      keys.uploads,
      callId,
      recordingKey,
      now.toISOString(),
    );
    return applied === 1;
  }

  async history(callId: string): Promise<CallStateChanged[]> {
    const entries = await this.redis.lrange(keys.history(callId), 0, -1);
    return entries.map((entry) => JSON.parse(entry) as CallStateChanged);
  }

  findOverdue(before: Date, limit: number): Promise<string[]> {
    return this.redis.zrangebyscore(keys.due, '-inf', before.getTime(), 'LIMIT', 0, limit);
  }
}
