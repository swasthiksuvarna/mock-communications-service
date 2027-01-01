import { describe, expect, it } from 'vitest';
import { createCallSchema } from '../src/interfaces/http/schemas';
import { StreamTickets } from '../src/interfaces/ws/ticket';

describe('StreamTickets', () => {
  let time = 1000;
  const tickets = new StreamTickets('s'.repeat(32), 60, () => time);

  it('is bound to one call and expires', () => {
    const ticket = tickets.issue('call-a');
    expect(tickets.verify('call-a', ticket)).toBe(true);
    expect(tickets.verify('call-b', ticket)).toBe(false);
    time += 61;
    expect(tickets.verify('call-a', ticket)).toBe(false);
  });
});

describe('createCallSchema', () => {
  const valid = { from: '+14155550100', to: '+14155550101' };

  it('accepts optional metadata', () => {
    expect(createCallSchema.parse(valid).metadata).toEqual({});
  });

  it.each([
    { ...valid, from: '12345' },
    { ...valid, unknown: true },
    { ...valid, metadata: { note: '\u0000' } },
  ])('rejects %o', (body) => {
    expect(createCallSchema.safeParse(body).success).toBe(false);
  });
});
