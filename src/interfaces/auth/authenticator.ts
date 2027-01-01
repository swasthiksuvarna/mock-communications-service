import type { ApiClientRepository, AuthThrottle } from '../../application/ports';
import type { ApiClient } from '../../domain/access/api-client';
import { hashApiKey } from './api-key';

export type AuthResult =
  | { readonly kind: 'ok'; readonly client: ApiClient }
  | { readonly kind: 'unauthorized' }
  | { readonly kind: 'throttled' };

export class Authenticator {
  constructor(
    private readonly clients: ApiClientRepository,
    private readonly throttle: AuthThrottle,
  ) {}

  /** A valid key is never throttled by other callers sharing its address. */
  async authenticate(header: string | undefined, source: string): Promise<AuthResult> {
    const apiKey = /^Bearer ([\x21-\x7e]{1,256})$/i.exec(header ?? '')?.[1];
    const client = apiKey ? await this.clients.findByKeyHash(hashApiKey(apiKey)) : null;
    if (client) return { kind: 'ok', client };

    if (await this.throttle.isBlocked(source)) return { kind: 'throttled' };
    await this.throttle.recordFailure(source);
    return { kind: 'unauthorized' };
  }
}
