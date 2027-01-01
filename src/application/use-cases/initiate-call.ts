import type { ApiClient } from '../../domain/access/api-client';
import { Call } from '../../domain/calling/call';
import { IdempotencyConflictError, RateLimitExceededError } from '../../domain/calling/errors';
import type {
  CallAdmission,
  Clock,
  IdempotencyToken,
  IdGenerator,
  OutcomePicker,
  TransitionScheduler,
} from '../ports';
import type { TimingPolicy } from '../timing-policy';

export interface InitiateCallCommand {
  readonly client: ApiClient;
  readonly from: string;
  readonly to: string;
  readonly metadata: Record<string, unknown>;
  readonly idempotency?: IdempotencyToken;
}

export interface InitiateCallResult {
  readonly callId: string;
  readonly replayed: boolean;
}

export class InitiateCall {
  constructor(
    private readonly admission: CallAdmission,
    private readonly scheduler: TransitionScheduler,
    private readonly timing: TimingPolicy,
    private readonly ids: IdGenerator,
    private readonly outcomes: OutcomePicker,
    private readonly clock: Clock,
    private readonly onScheduleError: (error: unknown, callId: string) => void,
  ) {}

  async execute(command: InitiateCallCommand): Promise<InitiateCallResult> {
    const now = this.clock.now();
    const call = Call.initiate(
      {
        id: this.ids.next(),
        apiClientId: command.client.id,
        from: command.from,
        to: command.to,
        metadata: command.metadata,
        outcome: this.outcomes.pick(),
      },
      now,
    );
    const delayMs = this.timing.delayFor(call);
    const result = await this.admission.admit(
      call,
      command.client.limits,
      new Date(now.getTime() + delayMs),
      command.idempotency,
    );

    switch (result.kind) {
      case 'rejected':
        throw new RateLimitExceededError(result.limit);
      case 'conflict':
        throw new IdempotencyConflictError();
      case 'duplicate':
        return { callId: result.callId, replayed: true };
      case 'admitted':
        // The call is already durable and counted; the reconciler recovers a lost job.
        await this.scheduler
          .schedule(call, delayMs)
          .catch((error: unknown) => this.onScheduleError(error, call.id));
        return { callId: call.id, replayed: false };
    }
  }
}
