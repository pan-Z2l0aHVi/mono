---
'@greypan/interweave': patch
---

Optimize Interweave SQLite storage, file path indexing, and concurrent library operations:

- Configure SQLite WAL connection pragmas (`synchronous(NORMAL)`, `temp_store(MEMORY)`, bounded `cache_size`, `journal_size_limit`, `_txlock=immediate`), cap `MaxOpenConns`, add missing hot-path indexes, and drop redundant `idx_taggings_resource_id`.
- Add bounded chunked `IN (...)` query helpers across storage stores, single-transaction `DeleteExcept`, and `WithReadTx` snapshots for map/search reads.
- Introduce operation-scoped `filePathIndex` with directory-level symlink caching to eliminate repeated path resolution and full-table scans during sync moves and conflict checks.
- Parallelize `CreateResourcesBounded` media probing and `FingerprintRecorder` backfill stat/hashing, eliminate N+1 queries across sync/recovery/backfill paths, and fix the `batchID` cancellation entry race in `ResourceService`.
