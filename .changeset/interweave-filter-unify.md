---
'@greypan/interweave': patch
---

Unify Resource Library and Gallery filter panels and advanced filter drawers:

- Add a collapsible filter panel toggle button to Gallery toolbar (`ui.galleryFilterOpen` persisted, `CommandToggleFilterBar` enabled on `/gallery`) while keeping Gallery media kind tabs (`image` / `video` / `audio`) in the top segmented control.
- Replace Resource Library's single-select kind dropdown and exposed tag combobox with a multi-select resource kind picker (`web-ui-multi-select`), consolidating tag filtering into the shared Advanced Filter Drawer while preserving the availability filter.
- Unify sort options across Library and Gallery (adding `tagName` sorting to Gallery and Go MCP) and extend the Go MCP filter contract with multi-select `kinds` (backward-compatible with `kind`).
- Switch all `<web-ui-segmented>` controls inside Advanced Filter Drawer cards to `variant="raised"`.
