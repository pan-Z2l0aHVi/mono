---
'@greypan/interweave': patch
---

Fix the frontend MCP UI command event guard (`isUIFilterCommandEvent`) so `ui_navigate`, `ui_open_drawer`, and `ui_close_drawer` commands are accepted and executed instead of being silently dropped.
