---
'@greypan/web-ui': patch
---

Inline the two built-in icons used by `web-ui-layout` (`iconmind:sidebar-outline-regular`) and `web-ui-empty` (`andrsrxn:inbox`) as module-private `IconifyIcon` constants (MIT licensed) and remove `@greypan/web-ui > @greypan/icons/iconmind` and `@greypan/web-ui > @greypan/icons/andrsrxn` from `webUiOptimizeDeps`. Public API is unchanged. Update icon docs and READMEs to recommend per-set imports and `@greypan/icons/vite`.
