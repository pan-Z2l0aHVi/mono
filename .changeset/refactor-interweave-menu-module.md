---
'@greypan/interweave': patch
---

Consolidate top menu state deduplication, locale awareness, snapshot materialization, and system role dispatch into a single deep menu module in `internal/shell`, slimming `backend/menu.Service` to a thin Wails RPC facade and removing duplicated menu glue from `main.go`.
