import { DataSource } from 'typeorm';
import { ApiClientEntity } from './entities/api-client.entity';
import { CallEntity } from './entities/call.entity';
import { InitialSchema1798761600000 } from './migrations/1798761600000-initial-schema';

export interface DatabaseOptions {
  url: string;
  ssl: boolean;
  poolSize: number;
  statementTimeoutMs: number;
}

/** Schema changes go through migrations only; `synchronize` stays off. */
export const createDataSource = (options: DatabaseOptions): DataSource =>
  new DataSource({
    type: 'postgres',
    url: options.url,
    ssl: options.ssl ? { rejectUnauthorized: true } : false,
    entities: [ApiClientEntity, CallEntity],
    migrations: [InitialSchema1798761600000],
    synchronize: false,
    extra: {
      max: options.poolSize,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 700,
      statement_timeout: options.statementTimeoutMs,
    },
  });
