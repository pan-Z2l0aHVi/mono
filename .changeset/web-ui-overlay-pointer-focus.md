---
'@greypan/web-ui': patch
---

Suppress stale focus rings when pointer-opened overlays (`web-ui-dialog`, `web-ui-drawer`, `web-ui-image-preview`, `web-ui-context-menu`, `web-ui-dropdown`, and `web-ui-popover`) close and return focus after exceeding the 1000ms pointer window, and add Light DOM `[data-wui-pointer-focus]:focus-visible` suppression in `@greypan/web-ui/classes.css` while preserving keyboard focus rings and `@media (forced-colors: active)` outlines.
