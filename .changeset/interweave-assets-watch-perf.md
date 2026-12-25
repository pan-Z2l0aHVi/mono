---
'@greypan/interweave': patch
---

Optimize asset serving, thumbnail caching, and file watcher hot paths: share loopback HTTP server lifecycle and pooled streaming copy buffers, use O(1) SHA-256 range proxy session lookup, unify thumbnail inflight deduplication into a generic flight group, switch cache index hot maps to 20%-evicting LRU caches, replace unbounded per-source locks with 64-stripe mutexes, and eliminate watcher lock nesting while bounding recent create tracking.
