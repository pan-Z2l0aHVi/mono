---
'@greypan/web-ui': minor
---

Restore hover and active background feedback on `web-ui-button` when `aria-expanded="true"`: the attribute now conveys expansion semantics only and no longer pins the resting background to `--wui-button-bg-active` or suppresses the hover/active state.
