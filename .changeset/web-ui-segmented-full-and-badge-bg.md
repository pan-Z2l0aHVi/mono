---
'@greypan/web-ui': minor
---

- `web-ui-segmented`: add `full` boolean property to stretch to container width with equal-width `<web-ui-segmented-trigger>` items
- `web-ui-badge`: expose `--wui-badge-bg` CSS custom property for custom badge/dot background colors
- `web-ui-popover`: resolve interactive descendant trigger when `slot="trigger"` is a wrapper element (such as `<web-ui-badge>`) and reliably restore focus to inner shadow buttons on Escape
