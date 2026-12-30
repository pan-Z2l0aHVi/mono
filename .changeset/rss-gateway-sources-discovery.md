---
'@greypan/rss-gateway-server': minor
---

Add stateless source discovery endpoint `GET /v1/sources` backed by curated bilingual seeds (with optional read-only `CATALOG_SEED_DIR` override), periodic streaming RSSHub `/api/namespace` indexing with quality/safety filtering, and non-blocking Miniflux active feed merging.
