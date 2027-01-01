---
title: "Mock Communications Service: design note"
---

Repository: https://github.com/swasthiksuvarna/mock-communications-service

# 1. Requirement and approach

An API client starts calls that progress on their own through `QUEUED → RINGING → ANSWERED or UNANSWERED → COMPLETED`, watches them live, and receives a recording. Limits per API key must hold across all instances.

| Requirement | Approach | Why | Cost |
|---|---|---|---|
| Async REST and WebSocket | Node.js, Express, `ws` | Non-blocking I/O suits many idle connections | CPU-heavy work must leave the event loop |
| Global limits and state | Redis Lua scripts | Check and write are atomic in one round trip | Needs one Redis primary, not Cluster |
| Timed transitions | BullMQ delayed jobs and a reconciler | Survives process restarts | Extra queue infrastructure |
| Durable record | Batched, version-guarded upsert into PostgreSQL | Keeps requests fast and writes cheap | Database trails Redis by about 2s |
| Recording upload | Separate queue, S3 | Never blocks a request or a transition | Eventually consistent URL |

# 2. Domain-driven design

| Term | Here |
|---|---|
| Bounded contexts | **Calling** (call lifecycle) and **Access** (API clients and limits) |
| Aggregate root | `Call`, immutable and versioned |
| Value rules | E.164 phone number, call status, call limits |
| Domain event | `CallStateChanged` |
| Domain errors | Typed, each with a stable code |
| Repositories and ports | `CallRepository`, `LiveCallStore`, `ApiClientRepository`, `RecordingStorage` |
| Application services | `InitiateCall`, `AdvanceCall`, `UploadRecording`, `PersistCalls`, `ReconcileCalls`, `GetCall` |
| Ubiquitous language | The status names of the brief are used in code, API and database |

Layers: domain, application, infrastructure, interfaces. Dependencies point inwards and lint rules enforce it.

# 3. Design principles and patterns

- **Single responsibility:** live store, outbox, metrics and throttle are separate adapters.
- **Open/closed, Liskov, interface segregation, dependency inversion:** use cases depend on small ports, so adapters and test fakes are interchangeable.
- **Patterns:** hexagonal architecture, repository, decorator (cached key lookup), state machine, outbox, compare-and-set, composition root.
- **Reliability:** idempotent jobs, `Idempotency-Key`, at-least-once delivery with version guards.

# 4. API standards and gateway

- Resource paths, correct verbs and status codes (`201` with `Location`, `405`, `415`, `422`, `429` with `Retry-After`).
- OpenAPI 3.1 contract in `docs/openapi.yaml`; strict input validation; errors as `{error, code}`, with the brief's exact body for limits.
- `RateLimit-*` headers, `X-Request-Id`, `ETag` with `304` on unchanged resources.
- Gaps: no `/v1` prefix (the brief fixes the paths) and errors are not RFC 9457 problem documents.

**Gateway:** use an Application Load Balancer with AWS WAF. It handles TLS and WebSocket upgrades on one entry point. API Gateway would split REST and WebSocket into two API types with different connection handling; consider it only if usage plans or a developer portal are needed. It is not provisioned by the supplied templates.

# 5. Payload and transfer cost

Responses of 1 KB or more are gzip or Brotli compressed. Most responses here are smaller and are sent as they are, so the saving is modest. Polling clients that send `If-None-Match` get `304`; a new signed URL changes the `ETag`. Recordings are downloaded from S3 directly, not through the API. WebSocket compression is off because these messages are tiny.

# 6. Recording storage

| Concern | Handling |
|---|---|
| Validation | Size limit and MP3 header checked before upload |
| Multipart | Automatic above 5 MiB; failed uploads abort their parts |
| Integrity | SHA-256 checksum verified by S3. An `ETag` is not treated as a content hash, because multipart and KMS objects differ |
| Duplicates | Deterministic key; the URL is attached once |
| Download | Signed URL, 300s, attachment, `no-store`; ownership checked first |
| Lifecycle | Expire after 90 days (configurable), drop old versions after 7, abort incomplete uploads after 1 (`deploy/data-protection.yaml`) |

S3 event notifications are not used, since the worker uploads and gets a direct result. After expiry a stored URL points to a missing object; a retention job should clear the key.

# 7. Secure communication and secrets

| Path | Production control |
|---|---|
| Client to load balancer | TLS 1.2 or later, HSTS; `wss` when `PUBLIC_BASE_URL` is `https` |
| Load balancer to tasks | Private subnets and security groups; add TLS if policy requires |
| Redis | `rediss://` with authentication |
| PostgreSQL | `DATABASE_SSL=true` with certificate verification (set `NODE_EXTRA_CA_CERTS` to the RDS bundle) |
| S3 | HTTPS; the bucket policy denies plain HTTP |

Secrets are never in code or images. In AWS, keep them in Secrets Manager under a customer-managed KMS key and inject them at task start through the task definition `secrets` field. Locally, a script writes random values to an untracked `.env` file, which is **not encrypted**. Mounted secret files (`NAME_FILE`) are also supported. Values are read at startup, so rotation needs a task restart. The template creates the ticket secret; database and Redis credentials belong to their own stacks, as do the task definitions.

# 8. Logging and observability

JSON logs with one line per request: request id, client id, method, path, status, duration. Keys, tickets, query strings and bodies are not logged. Failed jobs and background errors are logged. Prometheus counters and `/live` and `/ready` probes are provided. Not included: tracing, alerting and a tamper-evident audit log.

# 9. Schema versioning

Alembic owns the schema in `db/`, independently of the Node service.

| Revision | Change | Reverses with |
|---|---|---|
| `0001` | `api_clients` and its constraints | drop table |
| `0002` | `calls`, foreign key, checks and index | drop table |

Applied revisions are tracked in `alembic_version`. Compose runs `alembic upgrade head` before a bootstrap step that creates the application role and demo key. An advisory lock serialises deployers, each run is one transaction, and changes follow expand then contract.

Trade-off: Alembic adds a Python toolchain to a Node project, and TypeORM entities must be kept in step by hand. In return, schema history is explicit and separate from application releases.

# 10. HIPAA and GDPR

**The service is not certified or claimed compliant with either.** It is a mock with technical controls that help. This is an engineering view, not legal advice.

Phone numbers, metadata and recordings are personal data, and health information if the calls concern care.

| Area | In place | Still needed |
|---|---|---|
| Access control | Per-client keys, ownership checks, least-privilege database role | Individual identities and MFA for operators |
| Encryption | TLS options, S3 with KMS in the template | Encryption at rest for Aurora, Redis and logs |
| Retention | S3 lifecycle rule | Database purge, log retention, backup expiry |
| Data subject rights | None | Export and erasure across PostgreSQL, Redis, S3 and backups |
| Governance | None | Lawful basis, recording consent, processing records, impact assessment, breach process |
| HIPAA specifics | None | Business associate agreement, eligible services only, risk analysis, audit trail |
| Residency | Region is a setting | A decision per tenant |

# 11. Codebase map

| Path | Responsibility |
|---|---|
| `src/domain/calling` | `Call` aggregate, status transition table, E.164 rule, domain event, typed errors |
| `src/domain/access` | API client and its call limits |
| `src/application/ports.ts` | Contracts the use cases depend on |
| `src/application/use-cases` | One class per business operation |
| `src/application/timing-policy.ts` | How long a call stays in each state |
| `src/infrastructure/redis` | Live store, Lua scripts, outbox, metrics, event stream, limiter, auth throttle |
| `src/infrastructure/database` | TypeORM data source, mappings, repositories |
| `src/infrastructure/queue` | BullMQ scheduler and recording queue |
| `src/infrastructure/storage` | S3 upload, file validation, signed URLs |
| `src/interfaces/http` | App, routes, middleware, schemas, presenters, probes |
| `src/interfaces/ws`, `worker`, `auth` | WebSocket gateway and tickets, job consumers, authentication |
| `src/main` | Composition roots: `api`, `worker`, `bootstrap` |
| `db` | Alembic environment and revisions |

# 12. Request and job flows

**Create a call**

1. Security headers, request id, request logger and compression are applied.
2. The Bearer key is hashed and looked up (cached for 30s); the per-key request limit is checked.
3. The body and `Idempotency-Key` are validated.
4. `InitiateCall` builds the `Call` and decides the outcome once, so retries cannot change the path.
5. One Lua script checks idempotency, CPS and concurrency, writes the call and its first event, marks it for persistence and publishes.
6. The next transition is queued. If queuing fails, the reconciler picks the call up.

**Advance a call:** `AdvanceCall` loads it, asks the aggregate for the next state, commits with compare-and-set on the expected status, then queues what comes next. A retry after a crash only queues the follow-up.

**Watch a call:** the gateway verifies the ticket or key, subscribes, replays history, then sends live events in version order. Slow consumers and dead sockets are closed.

**Record a call:** on completion a job validates the file, uploads it and attaches the key once.

**Persist:** every 2s changed calls are read in a pipeline, upserted in one statement where the stored version is older, then acknowledged. A backlog is drained in up to 20 rounds of 500.

# 13. Data model and indexing

| Store | Contents |
|---|---|
| PostgreSQL `api_clients` | Name, key hash (unique), limits, active flag |
| PostgreSQL `calls` | Numbers, metadata, outcome, status, version, recording key, timestamps |
| Redis per call | State hash and event list |
| Redis per API key | Active calls set, one-second rate window, request counter, idempotency keys |
| Redis global | Due index, persistence outbox, counters, event channel |

Reads are by primary key or unique key. There are no joins and no per-row queries. The index on `(api_client_id, created_at)` backs the foreign key.

# 14. Concurrency, consistency and failure handling

| Risk | Strategy |
|---|---|
| Parallel requests exceed a limit | Check and create in one Lua script |
| Client retries a request | `Idempotency-Key` with a body fingerprint, kept 24h |
| Job delivered twice | Deterministic job id and compare-and-set |
| Crash between commit and queue | Reconciler every 5s re-queues overdue calls |
| Job fails | 5 attempts with exponential backoff, then the reconciler |
| Older write overwrites newer | Version guard on the upsert |
| Database unavailable | Markers stay in the outbox |
| Slow dependency | Redis command timeout 500ms, statement timeout 700ms, bounded pool |
| Deployment stops a task | Readiness turns 503, sockets close with `1001`, workers finish jobs |

Consistency is strong for live state in Redis and eventual for PostgreSQL.

# 15. SOLID applied

| Principle | Example |
|---|---|
| Single responsibility | `RedisOutbox`, `RedisMetrics` and `RedisCallStore` each change for one reason |
| Open/closed | A new storage or repository implements a port; use cases stay unchanged |
| Liskov substitution | `CachingApiClientRepository` replaces the plain repository transparently |
| Interface segregation | `CallAdmission`, `LiveCallStore`, `PersistenceOutbox` and `MetricsReader` are separate |
| Dependency inversion | Use cases receive ports through constructors; `src/main` wires them |

Also used: separation of concerns, DRY (one E.164 rule shared by domain and schema), immutability, fail-fast configuration validation and least privilege.

# 16. Scaling

API instances are stateless apart from their open sockets and a short key cache. Workers scale by instance count; each runs 50 transition and 10 upload jobs at once. The limits are the single Redis primary, every API instance receiving every event, and growth of the `calls` table. Next steps would be sharded event channels, cluster-safe keys and monthly partitioning.

# 17. Testing and delivery

- Unit tests for the aggregate, use cases, authentication, tickets, schemas and file validation.
- HTTP tests for status codes, error bodies, limits, logging and `ETag`.
- Redis integration tests for parallel admission, idempotency and compare-and-set.
- 49 tests in total. Tests for the later changes were written first; the rest were written after the code.
- CI runs format, lint, typecheck, coverage, duplication, OpenAPI lint, dependency audit, CodeQL, Semgrep, gitleaks, Trivy and a Compose smoke test.
- Releases: migrate, then canary or blue/green for the API with alarm rollback, and rolling updates for the worker.

# 18. Verification and limits

- Tests, lint and typecheck pass; an end-to-end run covered limits, WebSocket, upload and persistence against local Redis and PostgreSQL, with `moto` standing in for S3.
- Local load test before compression and request logging were added (50 concurrent, two CPU cores): 99th percentile under 120 ms.
- Docker Compose was run end to end: all services healthy, a call reached `COMPLETED`, and its recording was uploaded to S3Mock and returned as a signed URL.
- The CI workflow and the AWS templates have not been verified. The service is not deployed.
