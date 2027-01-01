import { z } from 'zod';
import { resolveSecrets } from './secrets';

const ms = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const schema = z.object({
  PORT: z.coerce.number().int().default(3000),
  REDIS_URL: z.url(),
  DATABASE_URL: z.url(),
  DATABASE_SSL: z.stringbool().default(false),
  DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
  DATABASE_STATEMENT_TIMEOUT_MS: ms(700),
  REDIS_COMMAND_TIMEOUT_MS: ms(500),
  SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  S3_SERVER_SIDE_ENCRYPTION: z.enum(['AES256', 'aws:kms']).optional(),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  AUTH_FAILURES_PER_MINUTE: z.coerce.number().int().positive().default(20),
  MANAGEMENT_PORT: z.coerce.number().int().default(3001),
  API_REQUESTS_PER_MINUTE: z.coerce.number().int().positive().default(600),
  SHUTDOWN_DRAIN_MS: z.coerce.number().int().min(0).default(0),
  WS_MAX_CONNECTIONS: z.coerce.number().int().positive().default(10_000),
  PUBLIC_BASE_URL: z.url().default('http://localhost:3000'),
  WS_TICKET_SECRET: z.string().min(32),
  WS_TICKET_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  S3_ENDPOINT: z.url().optional(),
  S3_PUBLIC_ENDPOINT: z.url().optional(),
  S3_BUCKET: z.string().default('call-recordings'),
  AWS_REGION: z.string().default('us-east-1'),
  RECORDING_FILE: z.string().default('assets/mock_recording.mp3'),
  QUEUED_MIN_MS: ms(500),
  QUEUED_MAX_MS: ms(1500),
  RINGING_MIN_MS: ms(1000),
  RINGING_MAX_MS: ms(4000),
  TALK_MIN_MS: ms(3000),
  TALK_MAX_MS: ms(10000),
  UNANSWERED_LINGER_MS: ms(500),
  ANSWER_RATE: z.coerce.number().min(0).max(1).default(0.7),
  PERSIST_INTERVAL_MS: ms(2000),
  RECONCILE_INTERVAL_MS: ms(5000),
  LOG_LEVEL: z.string().default('info'),
});

export type Config = z.infer<typeof schema>;

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => schema.parse(resolveSecrets(env));
