import type { Call } from '../../domain/calling/call';
import type { CallStatus } from '../../domain/calling/call-status';
import type { Clock, LiveCallStore, RecordingQueue, TransitionScheduler } from '../ports';
import type { TimingPolicy } from '../timing-policy';

export class AdvanceCall {
  constructor(
    private readonly store: LiveCallStore,
    private readonly scheduler: TransitionScheduler,
    private readonly recordings: RecordingQueue,
    private readonly timing: TimingPolicy,
    private readonly clock: Clock,
  ) {}

  /**
   * Safe to repeat. If a previous attempt committed the transition but crashed before
   * scheduling the follow-up, the retry only schedules the follow-up.
   */
  async execute(callId: string, expected: CallStatus): Promise<void> {
    const call = await this.store.findById(callId);
    if (!call) return;

    let current = call;
    if (call.status === expected && !call.isCompleted) {
      const now = this.clock.now();
      const next = call.advance(now);
      const delayMs = this.timing.delayFor(next);
      const dueAt = new Date(now.getTime() + delayMs);
      if (!(await this.store.commitTransition(next, expected, dueAt))) return;
      current = next;
      // The queued delay must match the due time the reconciler watches.
      await this.resume(current, delayMs);
      return;
    }
    await this.resume(current);
  }

  /** Queues whatever the call is waiting for. */
  async resume(call: Call, delayMs = this.timing.delayFor(call)): Promise<void> {
    if (!call.isCompleted) {
      await this.scheduler.schedule(call, delayMs);
    } else if (call.needsRecording) {
      await this.recordings.enqueue(call.id);
    }
  }
}
