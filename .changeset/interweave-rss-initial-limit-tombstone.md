---
'@greypan/interweave': patch
---

Record tombstones for historical RSS items truncated by `initialLimit` on the first successful poll so subsequent non-`304` incremental refreshes do not backfill skipped items.
