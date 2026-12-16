---
'@greypan/analytics-server': patch
---

Bound PostgreSQL startup ping, readiness probe, and HTTP query execution timeouts (returning 504 on server-side query timeout), guard memory store skip counter conversion, and align local Compose PostgreSQL to version 17 bound to loopback by default.

Ops: Local `apps/analytics-server/compose.yaml` adds `POSTGRES_BIND_HOST` (default `127.0.0.1`), upgrades Postgres from 16 to 17, and renames the local data volume from `analytics_server_pgdata` to `analytics_server_pg17_data` (existing PG16 local data in `analytics_server_pgdata` is no longer mounted; back up or remove the old volume as needed, and revert the image/volume name to roll back).
