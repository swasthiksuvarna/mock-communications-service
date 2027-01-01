import type { ApiClientRepository } from '../../../application/ports';
import type { ApiClient } from '../../../domain/access/api-client';

/**
 * Decorator that keeps authentication off the database on the hot path.
 * Only hits are cached, so unknown keys cannot grow the map. Revocation applies within ttlMs.
 */
export class CachingApiClientRepository implements ApiClientRepository {
  private readonly cache = new Map<string, { client: ApiClient; expiresAt: number }>();

  constructor(
    private readonly inner: ApiClientRepository,
    private readonly ttlMs = 30_000,
  ) {}

  async findByKeyHash(keyHash: string): Promise<ApiClient | null> {
    const hit = this.cache.get(keyHash);
    if (hit && hit.expiresAt > Date.now()) return hit.client;

    const client = await this.inner.findByKeyHash(keyHash);
    if (client) this.cache.set(keyHash, { client, expiresAt: Date.now() + this.ttlMs });
    else this.cache.delete(keyHash);
    return client;
  }
}
