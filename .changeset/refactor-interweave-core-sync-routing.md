---
'@greypan/interweave': patch
---

Move sync ownership routing, directory exclusion filtering, and media 404 circuit-breaker resolution from `backend/library/runtime.go` down into `core` with targeted `SyncStore` queries and unified `SyncFolderEvent` emission, eliminating N+1 `ActiveSyncOwnershipSnapshot` lookups and redundant event hooks.
