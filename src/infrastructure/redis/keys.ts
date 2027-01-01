const PREFIX = 'comms';

export const keys = {
  call: (id: string) => `${PREFIX}:call:${id}`,
  history: (id: string) => `${PREFIX}:call:${id}:events`,
  activeByClient: (clientId: string) => `${PREFIX}:active:${clientId}`,
  rateByClient: (clientId: string) => `${PREFIX}:rate:${clientId}`,
  idempotency: (clientId: string, key: string) => `${PREFIX}:idem:${clientId}:${key}`,
  authFailures: (source: string) => `${PREFIX}:authfail:${source}`,
  requests: (clientId: string) => `${PREFIX}:requests:${clientId}`,
  active: `${PREFIX}:active`,
  recent: `${PREFIX}:recent`,
  due: `${PREFIX}:due`,
  outbox: `${PREFIX}:outbox`,
  totalCalls: `${PREFIX}:metrics:total`,
  uploads: `${PREFIX}:metrics:uploads`,
  events: `${PREFIX}:events`,
};
