import type { LiveCallStore, RecordingQueue, TransitionScheduler } from '../src/application/ports';
import { TimingPolicy } from '../src/application/timing-policy';
import { Call, type NewCallProps } from '../src/domain/calling/call';
import { CallStatus } from '../src/domain/calling/call-status';

export const now = new Date('2026-01-01T00:00:00Z');
export const clock = { now: () => now };
const fixed = { minMs: 10, maxMs: 10 };
export const timing = new TimingPolicy({ QUEUED: fixed, RINGING: fixed, ANSWERED: fixed, UNANSWERED: fixed });

export const newCall = (overrides: Partial<NewCallProps> = {}): Call =>
  Call.initiate(
    {
      id: '7f9c2c1e-0d55-4c1b-9d1b-3a4f5f6a7b8c',
      apiClientId: 'client-1',
      from: '+14155550100',
      to: '+14155550101',
      metadata: {},
      outcome: CallStatus.Answered,
      ...overrides,
    },
    now,
  );

export class InMemoryCallStore implements LiveCallStore {
  constructor(public call: Call) {}
  async findById() {
    return this.call;
  }
  async findByIds() {
    return [this.call];
  }
  async commitTransition(next: Call, expected: CallStatus) {
    if (this.call.status !== expected) return false;
    this.call = next;
    return true;
  }
  async attachRecording(_id: string, recordingKey: string) {
    if (this.call.recordingKey) return false;
    this.call = Call.rehydrate({ ...this.call.toSnapshot(), recordingKey });
    return true;
  }
  async history() {
    return [];
  }
  async findOverdue() {
    return [this.call.id];
  }
}

export class RecordingSpy implements TransitionScheduler, RecordingQueue {
  readonly scheduled: string[] = [];
  readonly enqueued: string[] = [];
  async schedule(call: Call) {
    this.scheduled.push(call.status);
  }
  async enqueue(callId: string) {
    this.enqueued.push(callId);
  }
}
