export type ErrorCode =
  | 'CALL_NOT_FOUND'
  | 'IDEMPOTENCY_CONFLICT'
  | 'INVALID_PHONE_NUMBER'
  | 'INVALID_TRANSITION'
  | 'RATE_LIMIT_EXCEEDED';

/** Every domain failure carries a stable code that adapters map exhaustively. */
export abstract class DomainError extends Error {
  abstract readonly code: ErrorCode;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidCallTransitionError extends DomainError {
  readonly code = 'INVALID_TRANSITION';

  constructor(callId: string, status: string) {
    super(`Call ${callId} cannot advance from ${status}`);
  }
}

export class InvalidPhoneNumberError extends DomainError {
  readonly code = 'INVALID_PHONE_NUMBER';

  constructor() {
    super('Phone numbers must be in E.164 format');
  }
}

export class CallNotFoundError extends DomainError {
  readonly code = 'CALL_NOT_FOUND';

  constructor() {
    super('Call not found');
  }
}

export class RateLimitExceededError extends DomainError {
  readonly code = 'RATE_LIMIT_EXCEEDED';

  constructor(readonly limit: 'cps' | 'concurrency') {
    super('Rate limit exceeded');
  }
}

export class IdempotencyConflictError extends DomainError {
  readonly code = 'IDEMPOTENCY_CONFLICT';

  constructor() {
    super('Idempotency-Key was already used with a different request');
  }
}
