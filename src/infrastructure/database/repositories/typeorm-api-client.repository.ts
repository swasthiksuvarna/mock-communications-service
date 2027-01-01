import type { DataSource } from 'typeorm';
import type { ApiClientRepository } from '../../../application/ports';
import type { ApiClient } from '../../../domain/access/api-client';
import { ApiClientEntity } from '../entities/api-client.entity';

export class TypeOrmApiClientRepository implements ApiClientRepository {
  constructor(private readonly dataSource: DataSource) {}

  async findByKeyHash(keyHash: string): Promise<ApiClient | null> {
    const record = await this.dataSource
      .getRepository(ApiClientEntity)
      .findOneBy({ keyHash, isActive: true });
    if (!record) return null;
    const { id, name, maxConcurrentCalls, maxCallsPerSecond } = record;
    return { id, name, limits: { maxConcurrentCalls, maxCallsPerSecond } };
  }
}
