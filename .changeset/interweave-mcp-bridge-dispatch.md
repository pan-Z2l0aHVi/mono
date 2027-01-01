---
'@greypan/interweave': patch
---

Consolidate `mcpUIViewBridge` command dispatching into a single internal `dispatch` helper and ensure `OpenDrawer` optimistically closes `Settings.Open` to match the frontend state machine.
