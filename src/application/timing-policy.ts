import type { Call } from '../domain/calling/call';
import { CallStatus } from '../domain/calling/call-status';

export interface DelayRange {
  readonly minMs: number;
  readonly maxMs: number;
}

/** How long a call stays in its current state before it advances. */
export class TimingPolicy {
  constructor(
    private readonly ranges: Record<Exclude<CallStatus, 'COMPLETED'>, DelayRange>,
    private readonly random: () => number = Math.random,
  ) {}

  delayFor(call: Call): number {
    if (call.status === CallStatus.Completed) return 0;
    const { minMs, maxMs } = this.ranges[call.status];
    return Math.round(minMs + this.random() * (maxMs - minMs));
  }
}
