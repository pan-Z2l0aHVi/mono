---
'@greypan/web-ui': patch
---

Consolidate shared native `<dialog>` modal lifecycle orchestration (`native-dialog-presence`, `open-overlay`, `scroll-lock`, selection clearing, and native close routing) into `defineModalDialog`, extract `trapNestedDialogTabKey` for nested modal tab trapping, and colocate single-consumer helpers (`nested-drawer-layers`, `element-height`, and `pinch-gesture`) into their owning components with no public API or behavior changes.
