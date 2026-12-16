---
'@greypan/user-server': patch
---

Harden Go runtime safety and graceful shutdown: register signal handling before PostgreSQL bootstrap with detached migration timeouts, cap HTTP header and gRPC receive sizes, recover gRPC interceptor panics, bound Argon2id verification key lengths, and default local Compose Postgres binding to loopback.

Ops: Local `apps/user-server/compose.yaml` adds `POSTGRES_BIND_HOST` (default `127.0.0.1`); set `POSTGRES_BIND_HOST=0.0.0.0` to restore non-loopback local port binding if needed.
