# @greypan/analytics-server

## 0.1.1

### Patch Changes

- 2a3ed73: Deepen internal module boundaries across `analytics-server`: centralize PostgreSQL advisory locks and partition lifecycle in `internal/pgcoord`, unify live worker and replay cleaning in `batchPipeline`, consolidate query validation/cursor/windowing/SQL into `internal/query`, harden `Recovery` and `BearerAuth` middleware, and simplify `IngestService` and `RouterDeps`.

## 0.1.0

### Minor Changes

- 9953629: Migrate `@greypan/analytics-server` container releases to Changesets pure SemVer (`X.Y.Z` + `latest`), annotated Git tags (`analytics-server/vX.Y.Z`), and GitHub Releases with one-click `Deploy Backend` workflow support.
