# @greypan/rss-gateway-server

## 0.1.1

### Patch Changes

- 3356e8a: Strip the injected `key` query parameter from RSSHub self-link URLs in `feedproxy` responses before running the fail-closed secret-echo scan, preventing RSSHub `<atom:link rel="self">` responses from being rejected with HTTP 502 while keeping unexpected secret leaks blocked. Also preserve Certbot ACME HTTP-01 challenge path in the sample Nginx config and document `container_name` and log rotation in README.

## 0.1.0

### Minor Changes

- 7c02638: Add incremental sync cursors (`after_id`, `changed_after`), lightweight `include_content=false` mode, and `has_more`/`max_entry_id` pagination metadata to `GET /v1/entries`.
- ee669dd: Add stateless shared RSS archive JSON gateway (`apps/rss-gateway-server`) wrapping Miniflux and RSSHub with an internal credential-injecting feed proxy, read/create-only Miniflux integration, bounded L1 LRU + optional Redis L2 caching, ETag/304 support, and image-only GHCR publishing.
- 001ab94: Add stateless source discovery endpoint `GET /v1/sources` backed by curated bilingual seeds (with optional read-only `CATALOG_SEED_DIR` override), periodic streaming RSSHub `/api/namespace` indexing with quality/safety filtering, and non-blocking Miniflux active feed merging.

### Patch Changes

- 1888358: Harden `apps/rss-gateway-server` reliability, security boundaries, and test coverage: close L1/singleflight race, add 404-driven `feedRegistry` self-healing, add bounded `CreateFeed` failure cooldown with context protection, add sanitized panic recovery in `feedproxy`, enforce strict `/v1/entries` query parameter validation with accurate remaining L1 `max-age`, and add unit tests for `cmd/server` and `internal/httpx`.
