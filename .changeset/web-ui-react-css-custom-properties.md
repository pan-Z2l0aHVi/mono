---
'@greypan/web-ui': patch
---

Add `WebUiCSSProperties` to `@greypan/web-ui/types/react` so `--wui-*` CSS custom properties are accepted on custom element `style` props while preserving standard `React.CSSProperties` assignability, and standardize internal browser timer handles in `web-ui-segmented` and `web-ui-spinner` to `window.setTimeout` / `window.clearTimeout` with `number` IDs.
