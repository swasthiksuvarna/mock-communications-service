# Architecture

## High-level view

```mermaid
flowchart LR
  Client([API client])

  subgraph API["API process (stateless)"]
    HTTP["REST: auth, limits, validation"]
    WS["WebSocket gateway"]
  end

  subgraph Worker["Worker process"]
    ADV["Transition worker"]
    REC["Recording worker"]
    PER["Persist and reconcile tasks"]
  end

  Redis[("Redis: live state, limits, queues, outbox")]
  PG[("PostgreSQL: call history, API clients")]
  S3[("S3 / S3Mock: recordings")]

  Client -- HTTPS --> HTTP
  Client -- WebSocket --> WS
  HTTP --> Redis
  HTTP --> PG
  Redis -- state events --> WS
  Redis -- jobs --> ADV
  Redis -- jobs --> REC
  ADV --> Redis
  REC --> S3
  REC --> Redis
  PER <--> Redis
  PER -- version-guarded upsert --> PG
```

Layering: `interfaces` and `infrastructure` depend on `application`, which depends on `domain`.

## Call lifecycle

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant A as API
  participant R as Redis
  participant W as Worker
  participant S as S3
  participant D as PostgreSQL

  C->>A: POST /calls (Bearer key)
  A->>A: Authenticate and validate
  A->>R: Admit atomically (concurrent, CPS, idempotency)
  alt Limit exceeded
    R-->>A: rejected
    A-->>C: 429 Rate limit exceeded
  else Admitted
    R-->>A: call stored as QUEUED
    A->>R: Schedule first transition
    A-->>C: 201 call_id, websocket_url
  end

  C->>A: Open WebSocket with ticket
  loop Until COMPLETED
    R-->>W: Delayed transition job
    W->>R: Compare-and-set status and bump version
    R-->>A: State event
    A-->>C: State change
  end

  W->>R: Enqueue recording job
  R-->>W: Recording job
  W->>S: Upload mock_recording.mp3
  W->>R: Attach object key

  loop Periodically
    W->>R: Read pending outbox markers
    W->>D: Upsert if version is newer
    W->>R: Acknowledge markers
  end

  C->>A: GET /calls/{id}
  A-->>C: Status and signed recording URL
```

A lost job is re-queued by the reconcile task. Every step is safe to repeat.
