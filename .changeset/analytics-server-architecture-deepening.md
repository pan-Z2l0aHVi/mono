---
'@greypan/analytics-server': patch
---

Deepen internal module boundaries across `analytics-server`: centralize PostgreSQL advisory locks and partition lifecycle in `internal/pgcoord`, unify live worker and replay cleaning in `batchPipeline`, consolidate query validation/cursor/windowing/SQL into `internal/query`, harden `Recovery` and `BearerAuth` middleware, and simplify `IngestService` and `RouterDeps`.
