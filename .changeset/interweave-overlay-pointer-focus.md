---
'@greypan/interweave': patch
---

Remove the extensions-page local focus-ring workaround (`suppressCardFocusRingId`) and align unlayered Light DOM `[data-wui-pointer-focus]:focus-visible` suppression in `global.css` so closing pointer-opened extension card context menus and detail drawers no longer flashes a focus ring.
