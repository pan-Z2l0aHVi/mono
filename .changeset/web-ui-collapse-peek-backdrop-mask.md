---
'@greypan/web-ui': patch
---

Fix a horizontal band seam on rounded `<web-ui-collapse peek>` overlays in macOS Chromium by keeping `.wui-collapse-inner` at `overflow: visible` in peek mode so `.wui-collapse-mask` handles clipping without breaking `backdrop-filter` `mask-image` compositing.
