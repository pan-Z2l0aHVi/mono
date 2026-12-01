---
'@greypan/web-ui': patch
---

Extract internal `defineLabelledbyBridge` shared primitive to consolidate cross-Shadow-DOM `aria-labelledby` resolution, native `ariaLabelledByElements` fast-path binding, AccName text computation, and shared per-root observer lifecycle across `web-ui-input-number`, `web-ui-slider`, and `web-ui-autocomplete`.
