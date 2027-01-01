import type { Clock, LiveCallStore } from '../ports';
import type { AdvanceCall } from './advance-call';

/** Re-queues work for calls whose job was lost (crash, exhausted retries, queue flush). */
export class ReconcileCalls {
  constructor(
    private readonly store: LiveCallStore,
    private readonly advanceCall: AdvanceCall,
    private readonly clock: Clock,
    private readonly graceMs: number,
    private readonly batchSize = 200,
  ) {}

  async execute(): Promise<number> {
    const before = new Date(this.clock.now().getTime() - this.graceMs);
    const ids = await this.store.findOverdue(before, this.batchSize);
    const calls = await this.store.findByIds(ids);
    await Promise.all(calls.map((call) => this.advanceCall.resume(call)));
    return ids.length;
  }
}
