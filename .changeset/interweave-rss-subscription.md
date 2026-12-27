---
'@greypan/interweave': minor
---

Add RSS, Atom, and JSON Feed subscription auto-ingestion with subscription-level protected tags and an orthogonal ingestion-origin filter.

- Add SQLite companion tables (`rss_feeds`, `rss_item_links`, `rss_item_tombstones`, `rss_resource_meta`, `protected_tags`) while keeping `sources.type` strictly `'file' | 'url'`.
- Implement SSRF-safe feed fetching and parsing (`gofeed/v2`), 1:1 item-to-resource mapping preferring media enclosures (`video > audio > image`) with link fallback, conditional GET (`ETag` / `Last-Modified` / `304`), backoff with `Retry-After`, initial backfill cap, and tombstones for deleted items.
- Enforce readonly protection for RSS subscription tags across user and MCP tag mutation flows, with locked tag pills and an isolated readonly section in `EditTagsDialog`.
- Upgrade the Settings dialog Library tab to a two-level drill-down (Auto-Sync Folders and RSS Subscriptions) with feed preview, add, enable/pause, manual refresh, and unsubscribe dialogs.
- Add an orthogonal Ingestion Origin (`all` / `manual` / `sync_folder` / `rss`) filter in the advanced filter drawer, library/gallery stores, and MCP `library_search_resources` / `ui_*` tools, alongside new MCP `rss_*` management tools.
