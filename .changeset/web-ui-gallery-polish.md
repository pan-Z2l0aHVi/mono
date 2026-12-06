---
'@greypan/web-ui': patch
---

Double the default `header-glow` blur radius on `web-ui-layout` to `8px`, add the `fluent:box-multiple-24-regular` icon export, and add an opt-in sibling backdrop layer (`--wui-segmented-backdrop-filter`) on `web-ui-segmented` so glass-surface tracks avoid creating a parent Backdrop Root over the pressed glass indicator.
