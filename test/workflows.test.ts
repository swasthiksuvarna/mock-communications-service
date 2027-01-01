import { describe, expect, it } from 'vitest';
import type { CallRepository, PersistenceMarker } from '../src/application/ports';
import { AdvanceCall } from '../src/application/use-cases/advance-call';
import { PersistCalls } from '../src/application/use-cases/persist-calls';
import { ReconcileCalls } from '../src/application/use-cases/reconcile-calls';
import { clock, InMemoryCallStore, newCall, RecordingSpy, timing } from './fakes';

const outbox = (pending: PersistenceMarker[]) => {
  const acknowledged: PersistenceMarker[] = [];
  return {
    acknowledged,
    pending: async () => pending,
    acknowledge: async (markers: readonly PersistenceMarker[]) => void acknowledged.push(...markers),
  };
};

const repository = (save: CallRepository['saveAll']): CallRepository => ({
  saveAll: save,
  findById: async () => null,
});

describe('PersistCalls', () => {
  const marker = { id: newCall().id, version: 1 };

  it('acknowledges only after the write succeeds', async () => {
    const queue = outbox([marker]);
    const store = new InMemoryCallStore(newCall());
    await new PersistCalls(
      queue,
      store,
      repository(async () => undefined),
    ).execute();
    expect(queue.acknowledged).toEqual([marker]);
  });

  it('keeps the marker when the database fails', async () => {
    const queue = outbox([marker]);
    const failing = repository(async () => Promise.reject(new Error('db down')));
    await expect(
      new PersistCalls(queue, new InMemoryCallStore(newCall()), failing).execute(),
    ).rejects.toThrow();
    expect(queue.acknowledged).toEqual([]);
  });

  it('drains a backlog larger than one batch in a single run', async () => {
    let backlog = [marker, marker, marker];
    const queue = {
      pending: async (limit: number) => backlog.slice(0, limit),
      acknowledge: async (done: readonly PersistenceMarker[]) => void (backlog = backlog.slice(done.length)),
    };
    const persist = new PersistCalls(
      queue,
      new InMemoryCallStore(newCall()),
      repository(async () => undefined),
      2,
    );
    expect(await persist.execute()).toBe(3);
  });

  it('does nothing when there is no work', async () => {
    const persist = new PersistCalls(
      outbox([]),
      new InMemoryCallStore(newCall()),
      repository(async () => undefined),
    );
    expect(await persist.execute()).toBe(0);
  });
});

describe('ReconcileCalls', () => {
  it('re-schedules an overdue call', async () => {
    const store = new InMemoryCallStore(newCall());
    const spy = new RecordingSpy();
    const advance = new AdvanceCall(store, spy, spy, timing, clock);
    await new ReconcileCalls(store, advance, clock, 1000).execute();
    expect(spy.scheduled).toEqual(['QUEUED']);
  });
});
