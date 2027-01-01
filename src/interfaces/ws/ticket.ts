import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Browsers cannot set an Authorization header on a WebSocket, so the returned URL carries a
 * short-lived ticket bound to one call. The long-lived API key never appears in a URL.
 */
export class StreamTickets {
  constructor(
    private readonly secret: string,
    private readonly ttlSeconds: number,
    private readonly nowSeconds: () => number = () => Math.floor(Date.now() / 1000),
  ) {}

  issue(callId: string): string {
    const expiresAt = this.nowSeconds() + this.ttlSeconds;
    return `${expiresAt}.${this.sign(callId, expiresAt)}`;
  }

  verify(callId: string, ticket: string): boolean {
    const [expiry, signature] = ticket.split('.');
    const expiresAt = Number(expiry);
    if (!signature || !Number.isInteger(expiresAt) || expiresAt < this.nowSeconds()) return false;

    const expected = Buffer.from(this.sign(callId, expiresAt));
    const actual = Buffer.from(signature);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  private sign(callId: string, expiresAt: number): string {
    return createHmac('sha256', this.secret).update(`${callId}.${expiresAt}`).digest('base64url');
  }
}
