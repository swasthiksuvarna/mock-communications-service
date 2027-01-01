import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import pino from 'pino';
import type { Clock, IdGenerator, OutcomePicker } from '../application/ports';
import { TimingPolicy } from '../application/timing-policy';
import { CallStatus } from '../domain/calling/call-status';
import type { Config } from '../infrastructure/config';
import { createDataSource } from '../infrastructure/database/data-source';
import { TypeOrmCallRepository } from '../infrastructure/database/repositories/typeorm-call.repository';
import { BullRecordingQueue, BullTransitionScheduler } from '../infrastructure/queue/bullmq';
import { RedisCallStore } from '../infrastructure/redis/redis-call-store';
import { RedisMetrics } from '../infrastructure/redis/redis-metrics';
import { RedisOutbox } from '../infrastructure/redis/redis-outbox';
import { S3RecordingStorage } from '../infrastructure/storage/s3-recording-storage';
import { createManagementApp } from '../interfaces/http/management';

/** Wiring shared by the API and worker processes. */
export async function buildContainer(config: Config) {
  const logger = pino({
    level: config.LOG_LEVEL,
    redact: ['*.authorization', '*.headers.authorization', '*.apiKey', '*.password', '*.ticket'],
  });
  const redis = new Redis(config.REDIS_URL, {
    enableAutoPipelining: true,
    commandTimeout: config.REDIS_COMMAND_TIMEOUT_MS,
  });
  redis.on('error', (error) => logger.error({ error }, 'redis error'));
  const dataSource = await createDataSource({
    url: config.DATABASE_URL,
    ssl: config.DATABASE_SSL,
    poolSize: config.DATABASE_POOL_SIZE,
    statementTimeoutMs: config.DATABASE_STATEMENT_TIMEOUT_MS,
  }).initialize();
  // BullMQ manages its own connections and requires unlimited retries on blocking ones.
  const queueConnection = { url: config.REDIS_URL, maxRetriesPerRequest: null };

  const clock: Clock = { now: () => new Date() };
  const ids: IdGenerator = { next: randomUUID };
  const outcomes: OutcomePicker = {
    pick: () => (Math.random() < config.ANSWER_RATE ? CallStatus.Answered : CallStatus.Unanswered),
  };
  const timing = new TimingPolicy({
    QUEUED: { minMs: config.QUEUED_MIN_MS, maxMs: config.QUEUED_MAX_MS },
    RINGING: { minMs: config.RINGING_MIN_MS, maxMs: config.RINGING_MAX_MS },
    ANSWERED: { minMs: config.TALK_MIN_MS, maxMs: config.TALK_MAX_MS },
    UNANSWERED: { minMs: config.UNANSWERED_LINGER_MS, maxMs: config.UNANSWERED_LINGER_MS },
  });

  return {
    config,
    logger,
    redis,
    dataSource,
    queueConnection,
    clock,
    ids,
    outcomes,
    timing,
    store: new RedisCallStore(redis),
    outbox: new RedisOutbox(redis),
    metrics: new RedisMetrics(redis),
    repository: new TypeOrmCallRepository(dataSource),
    scheduler: new BullTransitionScheduler(queueConnection),
    recordings: new BullRecordingQueue(queueConnection),
    storage: new S3RecordingStorage({
      bucket: config.S3_BUCKET,
      region: config.AWS_REGION,
      recordingFile: config.RECORDING_FILE,
      endpoint: config.S3_ENDPOINT,
      publicEndpoint: config.S3_PUBLIC_ENDPOINT,
      urlTtlSeconds: config.SIGNED_URL_TTL_SECONDS,
      serverSideEncryption: config.S3_SERVER_SIDE_ENCRYPTION,
    }),
  };
}

export type Container = Awaited<ReturnType<typeof buildContainer>>;

export async function closeContainer(container: Container): Promise<void> {
  await Promise.all([container.scheduler.queue.close(), container.recordings.queue.close()]);
  await container.redis.quit();
  await container.dataSource.destroy();
}

/** Serves probes; the returned function flips readiness to 503. */
export function startManagement(container: Container): () => void {
  let draining = false;
  const server = createManagementApp(
    [() => container.redis.ping(), () => container.dataSource.query('SELECT 1')],
    () => draining,
  ).listen(container.config.MANAGEMENT_PORT);
  server.unref();
  return () => {
    draining = true;
  };
}

export function onShutdown(logger: Container['logger'], stop: () => Promise<void>): void {
  let stopping = false;
  ['SIGTERM', 'SIGINT'].forEach((signal) =>
    process.on(signal, () => {
      if (stopping) return;
      stopping = true;
      logger.info({ signal }, 'shutting down');
      setTimeout(() => process.exit(1), 15_000).unref();
      stop().then(
        () => process.exit(0),
        (error: unknown) => {
          logger.error({ error }, 'shutdown failed');
          process.exit(1);
        },
      );
    }),
  );
}
