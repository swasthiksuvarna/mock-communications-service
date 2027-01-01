import { describe, expect, it } from 'vitest';
import { CallStatus } from '../src/domain/calling/call-status';
import { InvalidCallTransitionError } from '../src/domain/calling/errors';
import { newCall, now } from './fakes';

describe('Call', () => {
  it.each([CallStatus.Answered, CallStatus.Unanswered] as const)('follows the %s path', (outcome) => {
    let call = newCall({ outcome });
    const seen = [call.status as string];
    while (!call.isCompleted) {
      call = call.advance(now);
      seen.push(call.status);
    }
    expect(seen).toEqual(['QUEUED', 'RINGING', outcome, 'COMPLETED']);
    expect(call.version).toBe(4);
    expect(() => call.advance(now)).toThrow(InvalidCallTransitionError);
  });
});
