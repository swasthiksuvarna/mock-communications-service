import { EntitySchema, type EntitySchemaOptions } from 'typeorm';
import type { CallProps } from '../../../domain/calling/call';

/** Persistence mapping, kept outside the domain so the aggregate has no ORM dependency. */
const options: EntitySchemaOptions<CallProps> = {
  name: 'Call',
  tableName: 'calls',
  columns: {
    id: { type: 'uuid', primary: true, primaryKeyConstraintName: 'calls_pkey' },
    apiClientId: { name: 'api_client_id', type: 'uuid' },
    from: { name: 'from_number', type: 'varchar', length: 16 },
    to: { name: 'to_number', type: 'varchar', length: 16 },
    metadata: { type: 'jsonb', default: {} },
    outcome: { type: 'varchar', length: 16 },
    status: { type: 'varchar', length: 16 },
    version: { type: 'integer' },
    recordingKey: { name: 'recording_key', type: 'varchar', length: 255, nullable: true },
    createdAt: { name: 'created_at', type: 'timestamptz' },
    updatedAt: { name: 'updated_at', type: 'timestamptz' },
  },
  indices: [{ name: 'calls_api_client_created_idx', columns: ['apiClientId', 'createdAt'] }],
  checks: [
    { name: 'calls_outcome_check', expression: `"outcome" IN ('ANSWERED', 'UNANSWERED')` },
    {
      name: 'calls_status_check',
      expression: `"status" IN ('QUEUED', 'RINGING', 'ANSWERED', 'UNANSWERED', 'COMPLETED')`,
    },
  ],
  foreignKeys: [
    {
      name: 'calls_api_client_fk',
      target: 'ApiClient',
      columnNames: ['apiClientId'],
      referencedColumnNames: ['id'],
    },
  ],
};

export const CallEntity = new EntitySchema<CallProps>(options);
