---
'@greypan/browser-kit': patch
---

Refactor tracker batch collection to use the shared batch queue scheduler while preserving chunking, persistence shape, retry semantics, and synchronous stop flushing.
