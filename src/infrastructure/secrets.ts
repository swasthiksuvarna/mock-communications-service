import { readFileSync } from 'node:fs';

/** Explicit allow-list: unrelated `*_FILE` variables in the host environment are ignored. */
const SECRET_NAMES = [
  'DATABASE_URL',
  'REDIS_URL',
  'WS_TICKET_SECRET',
  'APP_DB_PASSWORD',
  'SEED_API_KEY',
] as const;

/**
 * Resolves `NAME_FILE` (Docker/ECS secret mounts) into `NAME` at startup,
 * so secrets need not be baked into images or compose files.
 */
export const resolveSecrets = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
  ...env,
  ...Object.fromEntries(
    SECRET_NAMES.flatMap((name) => {
      const file = env[`${name}_FILE`];
      // Path comes from deployment configuration, never from a request.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      return file ? [[name, readFileSync(file, 'utf8').trim()]] : [];
    }),
  ),
});
