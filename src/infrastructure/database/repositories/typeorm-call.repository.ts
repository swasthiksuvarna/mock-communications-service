import type { DataSource } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import type { CallRepository } from '../../../application/ports';
import { Call, type CallProps } from '../../../domain/calling/call';
import { CallEntity } from '../entities/call.entity';

export class TypeOrmCallRepository implements CallRepository {
  constructor(private readonly dataSource: DataSource) {}

  /** One multi-row upsert. The version guard ignores stale or replayed writes. */
  async saveAll(calls: readonly Call[]): Promise<void> {
    if (calls.length === 0) return;
    await this.dataSource
      .createQueryBuilder()
      .insert()
      .into(CallEntity)
      // TypeORM's deep-partial type cannot express an opaque jsonb record.
      .values(calls.map((call) => call.toSnapshot()) as QueryDeepPartialEntity<CallProps>[])
      .orUpdate(['status', 'version', 'recording_key', 'updated_at'], ['id'], {
        overwriteCondition: { where: 'calls.version < EXCLUDED.version' },
      })
      .updateEntity(false)
      .execute();
  }

  async findById(id: string): Promise<Call | null> {
    const record = await this.dataSource.getRepository(CallEntity).findOneBy({ id });
    return record ? Call.rehydrate(record) : null;
  }
}
