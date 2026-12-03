---
'@greypan/web-ui': patch
---

Render the `web-ui-layout` sidebar toggle with the `codex:sidebar` icon in both the desktop collapse button and the mobile header toggle, replacing `ic:round-menu-open` and `radix-icons:panel-left-minimized`. The icon is pinned to 18px because its 24 canvas keeps a ~5px inset, so the default 16px reads one step smaller than a full-bleed icon of the same size. The collapse state no longer mirrors the glyph horizontally: the panel shape carries no direction, and a mirrored divider reads as a right-hand sidebar.
