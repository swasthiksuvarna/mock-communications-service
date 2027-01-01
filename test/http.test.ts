import pino, { type Logger } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { RequestLimiter } from '../src/application/ports';
import { GetCall } from '../src/application/use-cases/get-call';
import { InitiateCall } from '../src/application/use-cases/initiate-call';
import { createApp } from '../src/interfaces/http/app';
import { createManagementApp } from '../src/interfaces/http/management';
import { Authenticator } from '../src/interfaces/auth/authenticator';
import { StreamTickets } from '../src/interfaces/ws/ticket';
import { clock, InMemoryCallStore, newCall, RecordingSpy, timing } from './fakes';

const client = { id: 'client-1', name: 'demo', limits: { maxConcurrentCalls: 3, maxCallsPerSecond: 2 } };
const storage = { upload: async () => 'key', urlFor: async () => 'https://signed' };
const AUTH = { authorization: 'Bearer test-key' };
const body = { from: '+14155550100', to: '+14155550101' };

function build(options: { remaining?: number; admit?: 'admitted' | 'rejected'; logger?: Logger } = {}) {
  const store = new InMemoryCallStore(newCall());
  const remaining = options.remaining ?? 10;
  const limiter: RequestLimiter = {
    consume: async () => ({
      allowed: remaining >= 0,
      limit: 600,
      remaining: Math.max(remaining, 0),
      resetSeconds: 30,
    }),
  };
  const admission = {
    admit: async () =>
      options.admit === 'rejected'
        ? ({ kind: 'rejected', limit: 'cps' } as const)
        : ({ kind: 'admitted' } as const),
  };
  return createApp({
    authenticator: new Authenticator(
      { findByKeyHash: async () => client },
      { isBlocked: async () => false, recordFailure: async () => undefined },
    ),
    limiter,
    initiateCall: new InitiateCall(
      admission,
      new RecordingSpy(),
      timing,
      { next: () => newCall().id },
      { pick: () => 'ANSWERED' },
      clock,
      () => undefined,
    ),
    getCall: new GetCall(store, store, storage),
    metrics: {
      read: async () => ({ totalCalls: 1, activeCalls: 1, callsPerSecond: 0, recordingUploads: 0 }),
    },
    tickets: new StreamTickets('s'.repeat(32), 60),
    publicBaseUrl: 'http://localhost:3000',
    trustProxyHops: 0,
    logger: options.logger ?? pino({ level: 'silent' }),
  });
}

describe('HTTP API', () => {
  it('creates a call', async () => {
    const res = await request(build()).post('/calls').set(AUTH).send(body).expect(201);
    expect(res.headers.location).toBe(`/calls/${res.body.call_id}`);
    expect(res.body.websocket_url).toContain('ws://localhost:3000/calls/');
  });

  it('returns the required body on a call limit violation', async () => {
    const res = await request(build({ admit: 'rejected' }))
      .post('/calls')
      .set(AUTH)
      .send(body)
      .expect(429);
    expect(res.body).toEqual({ error: 'Rate limit exceeded' });
  });

  it('limits the request rate per API key on every route', async () => {
    const res = await request(build({ remaining: -1 }))
      .get('/metrics')
      .set(AUTH)
      .expect(429);
    expect(res.headers['retry-after']).toBe('30');
    expect(res.headers['ratelimit-remaining']).toBe('0');
  });

  it('reports validation failures with a typed code', async () => {
    const res = await request(build()).post('/calls').set(AUTH).send({ from: '1' }).expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('serves the owner their call', async () => {
    const res = await request(build()).get(`/calls/${newCall().id}`).set(AUTH).expect(200);
    expect(res.body.status).toBe('QUEUED');
  });
});

describe('HTTP protocol handling', () => {
  it.each([
    ['delete', '/calls', 405],
    ['get', '/unknown', 404],
    ['get', '/calls/not-a-uuid', 400],
    ['get', '/metrics?format=xml', 400],
  ] as const)('%s %s -> %i', async (method, path, status) => {
    await request(build())[method](path).set(AUTH).expect(status);
  });

  it('rejects non-JSON and malformed bodies', async () => {
    await request(build()).post('/calls').set(AUTH).send('x').expect(415);
    await request(build()).post('/calls').set(AUTH).type('json').send('{bad').expect(400);
  });

  it('requires a valid key', async () => {
    const res = await request(build()).get('/metrics').expect(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('serves metrics as JSON or Prometheus text', async () => {
    expect((await request(build()).get('/metrics').set(AUTH)).body).toMatchObject({ total_calls: 1 });
    const text = await request(build()).get('/metrics?format=prometheus').set(AUTH);
    expect(text.text).toContain('comms_calls_total 1');
  });
});

describe('transfer and logging', () => {
  it('answers 304 when the client already has the representation', async () => {
    const app = build();
    const first = await request(app).get(`/calls/${newCall().id}`).set(AUTH).expect(200);
    await request(app)
      .get(`/calls/${newCall().id}`)
      .set(AUTH)
      .set('If-None-Match', first.headers.etag!)
      .expect(304);
  });

  it('compresses large responses', async () => {
    const res = await request(build()).get(`/calls/${newCall().id}`).set(AUTH).set('Accept-Encoding', 'gzip');
    expect(res.headers.vary).toContain('Accept-Encoding');
  });

  it('logs one line per request without query strings or keys', async () => {
    const lines: string[] = [];
    const app = build({
      logger: pino({ level: 'info' }, { write: (line: string) => void lines.push(line) }),
    });
    await request(app).get('/metrics?format=json').set(AUTH).expect(200);
    await new Promise((resolve) => setImmediate(resolve));
    expect(JSON.parse(lines[0]!)).toMatchObject({
      method: 'GET',
      path: '/metrics',
      status: 200,
      clientId: 'client-1',
    });
    expect(lines.join('')).not.toMatch(/test-key|format=/);
  });
});

describe('management probes', () => {
  it('is live, and ready only while dependencies answer', async () => {
    await request(createManagementApp([async () => undefined], () => false))
      .get('/live')
      .expect(200);
    await request(createManagementApp([async () => undefined], () => false))
      .get('/ready')
      .expect(200);
    await request(createManagementApp([async () => Promise.reject(new Error('down'))], () => false))
      .get('/ready')
      .expect(503);
    await request(createManagementApp([], () => true))
      .get('/ready')
      .expect(503);
  });
});
