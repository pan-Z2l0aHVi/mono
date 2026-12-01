---
'@greypan/interweave': patch
---

Extract the MCP settings, status, and OS bridge adapters out of `apps/interweave/main.go` into `apps/interweave/mcp_bridge.go`, deduplicate settings snapshot projection, and add unit tests covering whitelist field mapping and error translation.
