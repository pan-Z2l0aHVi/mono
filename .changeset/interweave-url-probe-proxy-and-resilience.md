---
'@greypan/interweave': patch
---

Fix URL availability probing to honor system and environment proxy settings (`HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY` and macOS system proxy) with a configurable toggle, follow multi-hop redirects while preserving all-paths-301-to-homepage dead-link detection, retry transient network errors once, and preserve existing availability as `inconclusive` instead of overwriting healthy sources to `available: false` on network-layer failures.
