import { DataSource } from 'typeorm';
import { ApiClientEntity } from './entities/api-client.entity';
import { CallEntity } from './entities/call.entity';

export interface DatabaseOptions {
  url: string;
  ssl: boolean;
  poolSize: number;
  statementTimeoutMs: number;
}

/** Alembic (`db/`) owns the schema; the entities only map to it, so `synchronize` stays off. */
export const createDataSource = (options: DatabaseOptions): DataSource =>
  new DataSource({
    type: 'postgres',
    url: options.url,
    ssl: options.ssl ? { rejectUnauthorized: true } : false,
    entities: [ApiClientEntity, CallEntity],
    synchronize: false,
    extra: {
      max: options.poolSize,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 700,
      statement_timeout: options.statementTimeoutMs,
    },
  });
