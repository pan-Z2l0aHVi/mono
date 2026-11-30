---
'@greypan/interweave': patch
---

Unify the Interweave Go backend library write surface across GUI and MCP entrypoints, adding concurrent location-drift protection to source refreshes, coalescing watcher index resyncs and change events for batch imports, and consistently emitting library change events across all explicit resource, source, and tag mutations.
