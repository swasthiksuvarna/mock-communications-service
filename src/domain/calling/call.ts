import { CallOutcome, CallStatus } from './call-status';
import type { CallStateChanged } from './call-event';
import { InvalidCallTransitionError, InvalidPhoneNumberError } from './errors';
import { isE164 } from './phone-number';

/** State machine: the only legal successor of each status. */
const TRANSITIONS: Record<CallStatus, (outcome: CallOutcome) => CallStatus | null> = {
  [CallStatus.Queued]: () => CallStatus.Ringing,
  [CallStatus.Ringing]: (outcome) => outcome,
  [CallStatus.Answered]: () => CallStatus.Completed,
  [CallStatus.Unanswered]: () => CallStatus.Completed,
  [CallStatus.Completed]: () => null,
};

export interface CallProps {
  readonly id: string;
  readonly apiClientId: string;
  readonly from: string;
  readonly to: string;
  readonly metadata: Readonly<Record<string, unknown>>;
  /** Decided once at creation so that job retries can never flip the path. */
  readonly outcome: CallOutcome;
  readonly status: CallStatus;
  readonly version: number;
  readonly recordingKey: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export type NewCallProps = Pick<CallProps, 'id' | 'apiClientId' | 'from' | 'to' | 'metadata' | 'outcome'>;

/** Aggregate root. Immutable: every change returns a new instance with a higher version. */
export class Call {
  private constructor(private readonly props: CallProps) {}

  static initiate(input: NewCallProps, now: Date): Call {
    if (!isE164(input.from) || !isE164(input.to)) throw new InvalidPhoneNumberError();
    return new Call({
      ...input,
      status: CallStatus.Queued,
      version: 1,
      recordingKey: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  static rehydrate(props: CallProps): Call {
    return new Call(props);
  }

  get id(): string {
    return this.props.id;
  }
  get apiClientId(): string {
    return this.props.apiClientId;
  }
  get status(): CallStatus {
    return this.props.status;
  }
  get version(): number {
    return this.props.version;
  }
  get recordingKey(): string | null {
    return this.props.recordingKey;
  }

  get isCompleted(): boolean {
    return this.status === CallStatus.Completed;
  }

  get needsRecording(): boolean {
    return this.isCompleted && this.recordingKey === null;
  }

  advance(now: Date): Call {
    return new Call({ ...this.props, status: this.nextStatus(), version: this.version + 1, updatedAt: now });
  }

  /** The domain event describing the current state. */
  toStateChanged(): CallStateChanged {
    return {
      callId: this.id,
      status: this.status,
      version: this.version,
      occurredAt: this.props.updatedAt.toISOString(),
    };
  }

  toSnapshot(): CallProps {
    return { ...this.props };
  }

  private nextStatus(): CallStatus {
    const next = TRANSITIONS[this.status](this.props.outcome);
    if (!next) throw new InvalidCallTransitionError(this.id, this.status);
    return next;
  }
}
