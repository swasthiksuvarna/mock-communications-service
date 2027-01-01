import { describe, expect, it } from 'vitest';
import { InvalidPhoneNumberError } from '../src/domain/calling/errors';
import { newCall } from './fakes';

describe('Call numbers', () => {
  it.each(['12345', '+0123456789', '+1-415-555'])('rejects %s inside the domain', (from) => {
    expect(() => newCall({ from })).toThrow(InvalidPhoneNumberError);
  });
});
