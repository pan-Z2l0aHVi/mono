---
'@greypan/interweave': patch
---

Guard `mcpUIViewBridge.dispatch` against overwriting already-ACKed frontend state, guard map detail rename after async open, and remove redundant `openWebPreview` and `navigateSettings` leftovers.
