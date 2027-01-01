import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1798761600000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE api_clients (
        id                    uuid NOT NULL DEFAULT gen_random_uuid() CONSTRAINT api_clients_pkey PRIMARY KEY,
        name                  varchar(100) NOT NULL,
        key_hash              char(64) NOT NULL CONSTRAINT api_clients_key_hash_key UNIQUE,
        max_concurrent_calls  integer NOT NULL CONSTRAINT api_clients_concurrency_check CHECK ("max_concurrent_calls" > 0),
        max_calls_per_second  integer NOT NULL CONSTRAINT api_clients_cps_check CHECK ("max_calls_per_second" > 0),
        is_active             boolean NOT NULL DEFAULT true,
        created_at            timestamptz NOT NULL DEFAULT now()
      )`);
    await runner.query(`
      CREATE TABLE calls (
        id             uuid NOT NULL CONSTRAINT calls_pkey PRIMARY KEY,
        api_client_id  uuid NOT NULL CONSTRAINT calls_api_client_fk REFERENCES api_clients (id),
        from_number    varchar(16) NOT NULL,
        to_number      varchar(16) NOT NULL,
        metadata       jsonb NOT NULL DEFAULT '{}',
        outcome        varchar(16) NOT NULL CONSTRAINT calls_outcome_check
                         CHECK ("outcome" IN ('ANSWERED', 'UNANSWERED')),
        status         varchar(16) NOT NULL CONSTRAINT calls_status_check
                         CHECK ("status" IN ('QUEUED', 'RINGING', 'ANSWERED', 'UNANSWERED', 'COMPLETED')),
        version        integer NOT NULL,
        recording_key  varchar(255),
        created_at     timestamptz NOT NULL,
        updated_at     timestamptz NOT NULL
      )`);
    // Backs the foreign key and per-client history in time order.
    await runner.query('CREATE INDEX calls_api_client_created_idx ON calls (api_client_id, created_at)');
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE calls');
    await runner.query('DROP TABLE api_clients');
  }
}
