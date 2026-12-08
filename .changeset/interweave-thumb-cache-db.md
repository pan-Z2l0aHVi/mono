---
'@greypan/interweave': patch
---

Add a persistent `thumbnails/cache.db` metadata index with two-stage LRU disk
quota management (`1 GiB` high water to `850 MiB` low water), persistent
deterministic remote failure caching, and optimistic stale-while-revalidate
(`7d` to `30d`) revalidation for remote image thumbnails.
