# Mock Communications Service

Async REST + WebSocket service that simulates a calling platform.
Node.js 22, TypeScript, Express, BullMQ, Redis, PostgreSQL, S3 (S3Mock locally).

## Run

```bash
sh scripts/generate-env.sh
docker compose up --build
```

API on `http://localhost:3000`, mock S3 on `http://localhost:9090`.
The generated `SEED_API_KEY` in `.env` is the demo key (3 concurrent calls, 2 new calls/sec).

## Usage

```bash
KEY=$(grep ^SEED_API_KEY .env | cut -d= -f2)

curl -X POST localhost:3000/calls \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: order-42' \
  -d '{"from":"+14155550100","to":"+14155550101","metadata":{"campaign":"demo"}}'
# {"call_id":"...","websocket_url":"ws://localhost:3000/calls/.../events?ticket=..."}

npx wscat -c "<websocket_url>"
curl localhost:3000/calls/<call_id> -H "Authorization: Bearer $KEY"
curl localhost:3000/metrics -H "Authorization: Bearer $KEY"
curl 'localhost:3000/metrics?format=prometheus' -H "Authorization: Bearer $KEY"
```

## API

| Endpoint | Success | Errors |
|---|---|---|
| `POST /calls` | `201` (`200` on idempotent replay) | `400`, `401`, `422` key reused with another body, `429` |
| `GET /calls/{id}` | `200` | `401`, `404` (also for another key's call) |
| `GET /metrics` | `200` JSON or Prometheus text | `400`, `401` |
| `WS /calls/{id}/events` | replays history, then live; closes `1000` on completion | `401`, `404` |

Also: `405` wrong method, `415` non-JSON body, `429` after repeated failed authentication.

Rate limit `429` body: `{"error":"Rate limit exceeded"}`.

WebSocket message:

```json
{"type":"call.state_changed","call_id":"...","status":"RINGING","occurred_at":"..."}
```

## Architecture

```
src/domain          calling (Call aggregate, state machine) and access (API client). No I/O.
src/application     Use cases and ports.
src/infrastructure  Redis, PostgreSQL, BullMQ, S3 adapters.
src/interfaces      HTTP, WebSocket, queue workers.
src/main            Composition roots: api, worker, migrate.
```

Dependencies point inwards.

```
POST /calls -> Lua: limits + create (atomic) -> delayed job
worker      -> Lua: compare-and-set status -> pub/sub -> API -> WebSocket
COMPLETED   -> recording job -> S3 -> attach key
every 2s    -> outbox -> batched, version-guarded upsert into PostgreSQL
every 5s    -> reconciler re-queues overdue calls
```

## Decisions where the brief is open

| Topic | Decision |
|---|---|
| CPS | Sliding 1s window per key. Rejected requests consume nothing. |
| Concurrent | A call holds a slot from `QUEUED` until `COMPLETED`. Upload time is excluded. |
| WebSocket auth | Bearer header, or the short-lived per-call ticket in the returned URL (browsers cannot set headers). |
| Phone numbers | E.164 only. |
| Metadata | JSON object, 4096 characters max. |
| Metrics | Service-wide, visible to any valid key. |
| "Periodically persist" | Redis is the live source of truth; PostgreSQL trails by about 2s. |

## Failure behaviour

| Failure | Result |
|---|---|
| Job redelivered | Compare-and-set makes it a no-op. |
| Crash between commit and enqueue, or job lost | Reconciler re-queues it. |
| Crash during upload | Retried; deterministic object key, attached once. |
| PostgreSQL down | Markers stay in the outbox until the write succeeds. Authentication works only for cached keys. |
| Redis restart | AOF with `appendfsync always`: acknowledged writes survive a process restart. |
| Redis disk lost | Changes not yet flushed to PostgreSQL (about 2s) are lost. |

## Database and migrations

TypeORM with versioned, reversible migrations. `synchronize` is off, so the schema only changes through a migration.

| Stage | How |
|---|---|
| Author | Change the entity, add `migrations/<timestamp>-<name>.ts` with `up` and `down`, register it in `data-source.ts` |
| Apply | `npm run migrate` (Compose runs it before the API and worker start) |
| Revert | `npm run migrate:down` reverts the latest one. It drops data, so use it in development |
| Concurrency | A PostgreSQL advisory lock serialises deployers; each migration has its own transaction |
| Privileges | Migrations run as the owner; services connect as `comms_app` (no DDL, no delete) |

Zero-downtime changes use expand and contract across releases: add a nullable column, deploy code that writes
both, backfill in batches, switch reads, then drop the old column. On large tables, create indexes with
`CREATE INDEX CONCURRENTLY` in a migration that sets `transaction = false`.

Access paths: primary key on `calls.id`, unique index on `api_clients.key_hash`, `(api_client_id, created_at)`
for the foreign key. No joins and no per-row queries. PostgreSQL stores the latest state of each call; the
transition history lives in Redis until one hour after completion.

## Security

| Area | Control |
|---|---|
| Injection | Parameterised ORM queries; strict input schemas |
| Access control | Calls are scoped to the API key that created them |
| Secrets | No defaults in the repository; `NAME_FILE` reads mounted secrets at startup |
| Credentials | API keys stored hashed; log redaction |
| Brute force | Failed authentications throttled per address |
| Transport and headers | `helmet`, `no-store`, body and request time limits. Terminate TLS in front |
| Recordings | Private bucket, signed URLs (300s default), optional SSE |
| Containers | Non-root, read-only filesystem, no capabilities |

A signed URL is a bearer credential until it expires. S3 event notifications are not used: the worker performs the upload itself and gets a synchronous result. They become necessary if clients upload directly to S3.

## Limits and keys

Stored in `api_clients`; changes apply within 30s (auth cache).

```sql
-- run as the owner role
UPDATE api_clients SET max_concurrent_calls = 10, max_calls_per_second = 5 WHERE name = 'demo';

-- new key: store only its SHA-256
INSERT INTO api_clients (name, key_hash, max_concurrent_calls, max_calls_per_second)
VALUES ('acme', encode(sha256('a-long-random-key'::bytea), 'hex'), 3, 2);
```

## Quality and security

```bash
npm run check   # format, lint (incl. layer boundaries), typecheck, tests with coverage thresholds
```

CI (`.github/workflows/ci.yml`) adds duplication, OpenAPI lint, `npm audit`, CodeQL, Semgrep, gitleaks,
Trivy and a Compose smoke test.

- Design note (approach, DDD, security, compliance): `docs/design.md`
- API contract: `docs/openapi.yaml`
- Deployment (canary, blue/green, rollback): `docs/deployment.md`
- Probes: `/live` and `/ready` on the unpublished port `3001`
- General limit: 600 requests/minute per API key (`API_REQUESTS_PER_MINUTE`), with `RateLimit-*` headers

Errors are `{"error":"...","code":"..."}`; rate limit `429`s are exactly `{"error":"Rate limit exceeded"}`.

## Tests

```bash
npm ci
npm test                                          # unit
TEST_REDIS_URL=redis://localhost:6379/15 npm test  # adds Lua tests; FLUSHES that database
```

## Trade-offs and production gaps

- Lua scripts span several keys, so this needs a single Redis primary (ElastiCache, cluster mode off). Cluster support means hash-tagging by API key and moving global metrics out of the scripts.
- Every API instance receives every event and filters in memory. Beyond a few thousand events/sec, shard the channels.
- Failed-authentication throttling is per address; set `TRUST_PROXY_HOPS` behind a load balancer and add WAF rules.
- WebSocket tickets appear in the URL; exclude query strings from access logs and terminate TLS.
- `calls` grows without bound; add monthly partitioning and retention.
- AWS mapping: ECS Fargate (api, worker), ElastiCache, Aurora PostgreSQL, S3 (leave `S3_ENDPOINT` unset, use the task role), Secrets Manager.
