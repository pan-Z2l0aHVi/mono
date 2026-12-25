---
'@greypan/web-ui': minor
---

Add a `variant` property (`'icon' | 'box'`, defaulting to `'icon'`) and matching `WebUiSpinner.show({ variant })` option to `web-ui-spinner` (`SPINNER_VARIANTS` / `SpinnerVariant`). `variant="box"` renders an iOS HUD-style translucent dark rounded backdrop with centered light foreground and vertical description layout so spinners remain legible over images and busy surfaces, customizable via `--wui-spinner-box-bg` and `--wui-spinner-box-color`.
