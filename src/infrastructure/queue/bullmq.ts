import { Queue, type ConnectionOptions } from 'bullmq';
import type { RecordingQueue, TransitionScheduler } from '../../application/ports';
import type { Call } from '../../domain/calling/call';
import type { CallStatus } from '../../domain/calling/call-status';

export const TRANSITION_QUEUE = 'call-transitions';
export const RECORDING_QUEUE = 'call-recordings';

export interface TransitionJob {
  callId: string;
  expected: CallStatus;
}

export interface RecordingJob {
  callId: string;
}

// Finished jobs are removed so the reconciler can re-add the same deterministic jobId.
const jobDefaults = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 500 },
  removeOnComplete: true,
  removeOnFail: true,
} as const;

export class BullTransitionScheduler implements TransitionScheduler {
  readonly queue: Queue<TransitionJob>;

  constructor(connection: ConnectionOptions) {
    this.queue = new Queue(TRANSITION_QUEUE, { connection, defaultJobOptions: jobDefaults });
  }

  async schedule(call: Call, delayMs: number): Promise<void> {
    await this.queue.add(
      'advance',
      { callId: call.id, expected: call.status },
      { delay: delayMs, jobId: `${call.id}-${call.status}` },
    );
  }
}

export class BullRecordingQueue implements RecordingQueue {
  readonly queue: Queue<RecordingJob>;

  constructor(connection: ConnectionOptions) {
    this.queue = new Queue(RECORDING_QUEUE, { connection, defaultJobOptions: jobDefaults });
  }

  async enqueue(callId: string): Promise<void> {
    await this.queue.add('upload', { callId }, { jobId: callId });
  }
}
