---
'@greypan/interweave': minor
---

Add an independent, composable, ephemeral AI Filter (`AI 筛选`) driven by external agents via MCP:

- Extend the MCP UI filter contract (`library_filter_resources`, `library_get_view_state`, `library_set_view_state`) and Go search/bridge services with an in-memory `aiFilter` payload (`resourceIds`, optional `label` / `description`, and intrinsic `useAIOrder`) without writing temporary tags to SQLite or affecting the Map (`星图`).
- Share the same filtering and sorting core (`resource-filter.ts`) across Resource Library and Gallery: Gallery pre-filters renderable available media first, then intersects with `aiFilter` and structured filters.
- Display a closable `AI 筛选` pill chip in `ResourceFilterPanel` with result count and tooltip; selecting any deterministic sort or direction switches off `useAIOrder` while keeping `aiFilter` active.
- Regenerate Wails bindings and update `zh-CN` / `en` i18n catalogs and unit tests.
