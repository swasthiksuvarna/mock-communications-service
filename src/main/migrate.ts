import { z } from 'zod';
import { createDataSource } from '../infrastructure/database/data-source';
import { ApiClientEntity } from '../infrastructure/database/entities/api-client.entity';
import { resolveSecrets } from '../infrastructure/secrets';
import { hashApiKey } from '../interfaces/auth/api-key';

const LOCK_ID = 727_001;

const env = z
  .object({
    DATABASE_URL: z.url(),
    DATABASE_SSL: z.stringbool().default(false),
    APP_DB_PASSWORD: z.string().min(12).optional(),
    SEED_API_KEY: z.string().min(24).optional(),
    SEED_MAX_CONCURRENT_CALLS: z.coerce.number().int().positive().default(3),
    SEED_MAX_CPS: z.coerce.number().int().positive().default(2),
  })
  .parse(resolveSecrets(process.env));

/** `migrate` applies pending migrations; `migrate down` reverts the latest one. */
async function main(): Promise<void> {
  const dataSource = createDataSource({
    url: env.DATABASE_URL,
    ssl: env.DATABASE_SSL,
    poolSize: 2,
    statementTimeoutMs: 60_000,
  });
  await dataSource.initialize();
  const lock = dataSource.createQueryRunner();
  try {
    // Serialises concurrent deployers.
    await lock.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    if (process.argv[2] === 'down') {
      await dataSource.undoLastMigration();
      return;
    }
    const applied = await dataSource.runMigrations({ transaction: 'each' });
    console.log(`migrations applied: ${applied.map((m) => m.name).join(', ') || 'none'}`);
    await grantApplicationRole();
    await seedClient();
  } finally {
    await lock.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => undefined);
    await lock.release();
    await dataSource.destroy();
  }

  /** Least privilege: the running services cannot alter the schema or delete rows. */
  async function grantApplicationRole(): Promise<void> {
    if (!env.APP_DB_PASSWORD) return;
    const existing = await dataSource.query<unknown[]>("SELECT 1 FROM pg_roles WHERE rolname = 'comms_app'");
    // Role DDL takes no bind parameters; format(%L) does the quoting server-side.
    const [row] = await dataSource.query<{ statement: string }[]>(
      'SELECT format($1, $2::text) AS statement',
      [`${existing.length ? 'ALTER' : 'CREATE'} ROLE comms_app LOGIN PASSWORD %L`, env.APP_DB_PASSWORD],
    );
    await dataSource.query(row!.statement);
    await dataSource.query('GRANT USAGE ON SCHEMA public TO comms_app');
    await dataSource.query('GRANT SELECT ON api_clients TO comms_app');
    await dataSource.query('GRANT SELECT, INSERT, UPDATE ON calls TO comms_app');
  }

  /** Never overwrites limits that were changed in the database. */
  async function seedClient(): Promise<void> {
    if (!env.SEED_API_KEY) return;
    await dataSource
      .createQueryBuilder()
      .insert()
      .into(ApiClientEntity)
      .values({
        name: 'demo',
        keyHash: hashApiKey(env.SEED_API_KEY),
        maxConcurrentCalls: env.SEED_MAX_CONCURRENT_CALLS,
        maxCallsPerSecond: env.SEED_MAX_CPS,
      })
      .orIgnore()
      .updateEntity(false)
      .execute();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
