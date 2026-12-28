---
'@greypan/interweave': minor
---

Refine Library settings subpages, the advanced filter drawer, and multi-select ingestion-origin filtering.

- Library settings subpages: use an inline title-bar back button (re-clicking the active Library tab also returns), keep RSS and sync-folder bottom actions fixed with disabled-aware add/remove icon buttons, confine list scrolling to the card, and switch the RSS empty state to the `iconaut:rss-duotone` icon.
- Advanced filter drawer: replace the tag combobox and right-click exclusion with a search input filtering the tag cloud, toggle tags with `web-ui-button` chips (`ghost` / `secondary`, danger + line-through for exclusion) and move the include/exclude switch above the cloud; show `web-ui-empty` when no tags match; render ingestion-origin and format filters as horizontal `web-ui-checkbox-group`s with the ingestion-origin card before the format card, drop the format section's `已选 N` count, and use plain `交集` / `并集` labels for tag matching.
- Ingestion-origin filter: remove the "all" option and make `manual` / `sync_folder` / `rss` multi-select with union (OR) semantics; drop the duplicated section-header summary and remove the "关键词" prefix from the search Chip.
- Filter chips: prefix selected format chips with a muted `格式` label, and drop background transitions on tag pills so visual state changes are immediate.
- Drawer spacing: remove trailing extra bottom padding from the advanced filter drawer and extension detail drawer, and tighten the last card spacing when an extension is not installed.
- Backend/MCP: add backward-compatible `origins` arrays (merged and deduplicated with `origin`) to search queries, UI filter criteria and state DTOs, `library_search_resources`, `ui_apply_filter`, and `ui_get_view_state`; storage applies OR semantics for multi-origin filters.
