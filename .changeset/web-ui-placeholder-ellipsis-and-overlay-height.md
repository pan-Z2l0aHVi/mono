---
'@greypan/web-ui': minor
---

- Export `webUiCodeSplittingGroups()` and `WebUiCodeSplittingGroup` from `@greypan/web-ui/vite` to merge initial-entry Lit runtime, icon, and shared chunks in Vite 8+ (Rolldown) builds without pulling lazy route modules into the initial bundle.
- Export `navigatePopoverLinks` directly from `@greypan/web-ui/components/popover` so on-demand consumers can import it without pulling the root barrel.
- Support single-line placeholder ellipsis on `web-ui-input`, `web-ui-textarea`, and `web-ui-input-number`, unify the default overlay scroll `max-height` to `240px` across `web-ui-select`, `web-ui-autocomplete`, `web-ui-dropdown`, and `web-ui-context-menu`, refine default panel shadows, and add `loading="lazy"` and `decoding="async"` to `web-ui-avatar` images.
