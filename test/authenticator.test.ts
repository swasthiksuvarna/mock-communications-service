import { describe, expect, it } from 'vitest';
import { Authenticator } from '../src/interfaces/auth/authenticator';

const client = { id: 'c1', name: 'demo', limits: { maxConcurrentCalls: 1, maxCallsPerSecond: 1 } };

const build = (known: boolean, blocked: boolean) =>
  new Authenticator(
    { findByKeyHash: async () => (known ? client : null) },
    { isBlocked: async () => blocked, recordFailure: async () => undefined },
  );

describe('Authenticator', () => {
  it.each([
    [true, false, 'Bearer key', 'ok'],
    [true, true, 'Bearer key', 'ok'],
    [false, false, 'Bearer key', 'unauthorized'],
    [false, true, 'Bearer key', 'throttled'],
    [true, false, 'Basic key', 'unauthorized'],
  ])('known=%s blocked=%s %s -> %s', async (known, blocked, header, kind) => {
    expect((await build(known, blocked).authenticate(header, '10.0.0.1')).kind).toBe(kind);
  });
});
