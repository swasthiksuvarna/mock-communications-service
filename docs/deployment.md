# Deployment

Template: `deploy/ecs-services.yaml` (validated with `cfn-lint`, not yet deployed). It expects an existing
cluster, ALB with two target groups, task definitions, roles and a rollback alarm.

## Release order

1. Build and scan the image, push with an immutable tag.
2. Run the `db/` image (`alembic upgrade head`) and then `node dist/main/bootstrap.js` as one-off tasks. A failure stops the release.
3. Update the stack. API: canary (10% for 10 minutes) or blue/green. Worker: rolling.

## Compatibility rules

Old and new versions run side by side during a shift.

| Surface | Rule |
|---|---|
| Schema | Expand, then contract in a later release. Never drop or rename in the same one. |
| Job payloads and Redis hashes | Additive changes only; readers tolerate unknown fields. |
| WebSocket | Draining closes with `1001`; clients reconnect and receive the history again. |

Workers are not behind the load balancer, so a canary cannot split their traffic.

## Settings

| Variable | Production value |
|---|---|
| `SHUTDOWN_DRAIN_MS` | At least the target group health check detection time; keep the task stop timeout above it |
| `TRUST_PROXY_HOPS` | `1` behind an ALB |
| `DATABASE_SSL` | `true` |

Target group health check: `GET /ready` on port `3001`, reachable only from the load balancer.
Rolling back code is safe under the rules above; `alembic downgrade` drops data and is for development.
