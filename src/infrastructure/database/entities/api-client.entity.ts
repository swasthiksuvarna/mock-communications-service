import { EntitySchema, type EntitySchemaOptions } from 'typeorm';

export interface ApiClientRecord {
  id: string;
  name: string;
  keyHash: string;
  maxConcurrentCalls: number;
  maxCallsPerSecond: number;
  isActive: boolean;
  createdAt: Date;
}

const options: EntitySchemaOptions<ApiClientRecord> = {
  name: 'ApiClient',
  tableName: 'api_clients',
  columns: {
    id: { type: 'uuid', primary: true, generated: 'uuid', primaryKeyConstraintName: 'api_clients_pkey' },
    name: { type: 'varchar', length: 100 },
    keyHash: { name: 'key_hash', type: 'char', length: 64 },
    maxConcurrentCalls: { name: 'max_concurrent_calls', type: 'integer' },
    maxCallsPerSecond: { name: 'max_calls_per_second', type: 'integer' },
    isActive: { name: 'is_active', type: 'boolean', default: true },
    createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
  },
  uniques: [{ name: 'api_clients_key_hash_key', columns: ['keyHash'] }],
  checks: [
    { name: 'api_clients_concurrency_check', expression: `"max_concurrent_calls" > 0` },
    { name: 'api_clients_cps_check', expression: `"max_calls_per_second" > 0` },
  ],
};

export const ApiClientEntity = new EntitySchema<ApiClientRecord>(options);
