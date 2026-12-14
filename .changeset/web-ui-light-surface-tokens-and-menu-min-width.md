---
'@greypan/web-ui': patch
---

Tune light-mode sidebar, secondary, and state-layer surface tokens while preserving dark-mode hover/active weights, add semantic `--wui-color-surface-secondary-hover/active` tokens, and forward `--wui-overlay-min-width` to menu portals.

- Use `display: inline-flex` on `<web-ui-dropdown>` host and `.dropdown-trigger` so trigger buttons align vertically with sibling controls.
