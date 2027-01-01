import type { CallStatus } from './call-status';

export interface CallStateChanged {
  readonly callId: string;
  readonly status: CallStatus;
  readonly version: number;
  readonly occurredAt: string;
}
