---
'@greypan/interweave': patch
---

Refine Interweave drawer headers and narrow-viewport filter copy:

- Move `ResourceAdvancedFilterDrawer` and `DetailDrawer` titles into `web-ui-drawer`'s native `slot="header"` so headers remain fixed during content scroll and participate in mobile bottom-sheet drag-to-close gestures.
- Shorten English tag match mode labels in `en.po` from `Match all (AND)` / `Match any (OR)` to `All (AND)` / `Any (OR)` to prevent row wrapping at 360px width.
