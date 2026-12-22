---
'@greypan/web-ui': patch
---

Consume stale pending user open-change state in `web-ui-collapse` when a controlled `open` update reverts within the same update cycle, preventing rapid accordion clicks from leaking duplicate `open-change` events or desyncing open state.
