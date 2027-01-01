---
title: "Mock Communications Service: design note"
---

Repository: [REPOSITORY_URL]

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

The brief's stack is Node.js, so TypeORM migrations play the role Alembic has in Python.

| Alembic | Here |
|---|---|
| Revision file with `upgrade` and `downgrade` | Timestamped migration with `up` and `down` |
| `alembic_version` table | `migrations` table |
| `upgrade head`, `downgrade -1` | `npm run migrate`, `npm run migrate:down` |

Migrations are committed, never edited after release, run once before a rollout under an advisory lock, and follow expand then contract. Apply, revert and re-apply were tested, with no difference between entities and schema.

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

# 11. Verification and limits

- Tests, lint and typecheck pass; an end-to-end run covered limits, WebSocket, upload and persistence against local Redis and PostgreSQL, with `moto` standing in for S3.
- Local load test before compression and request logging were added (50 concurrent, two CPU cores): 99th percentile under 120 ms.
- Docker Compose, the CI workflow and the AWS templates have not been run. The service is not deployed.
