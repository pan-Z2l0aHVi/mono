# @greypan/analytics-server

## 0.1.2

### Patch Changes

- 4ea7eb5: Upgrade vulnerable Go third-party dependencies (`github.com/quic-go/quic-go` to `v0.59.1`, `golang.org/x/net` to `v0.64.0`) to remediate known CVEs (`GO-2026-5676`, `GO-2026-7052`, `GO-2026-6617`, `GO-2026-6612`, `GO-2026-6611`, `GO-2026-6603`).
- 3ca7ca1: Bound PostgreSQL startup ping, readiness probe, and HTTP query execution timeouts (returning 504 on server-side query timeout), guard memory store skip counter conversion, and align local Compose PostgreSQL to version 17 bound to loopback by default.
  
  Ops: Local `apps/analytics-server/compose.yaml` adds `POSTGRES_BIND_HOST` (default `127.0.0.1`), upgrades Postgres from 16 to 17, and renames the local data volume from `analytics_server_pgdata` to `analytics_server_pg17_data` (existing PG16 local data in `analytics_server_pgdata` is no longer mounted; back up or remove the old volume as needed, and revert the image/volume name to roll back).

## 0.1.1

### Patch Changes

- 2a3ed73: Deepen internal module boundaries across `analytics-server`: centralize PostgreSQL advisory locks and partition lifecycle in `internal/pgcoord`, unify live worker and replay cleaning in `batchPipeline`, consolidate query validation/cursor/windowing/SQL into `internal/query`, harden `Recovery` and `BearerAuth` middleware, and simplify `IngestService` and `RouterDeps`.

## 0.1.0

### Minor Changes

- 9953629: Migrate `@greypan/analytics-server` container releases to Changesets pure SemVer (`X.Y.Z` + `latest`), annotated Git tags (`analytics-server/vX.Y.Z`), and GitHub Releases with one-click `Deploy Backend` workflow support.
