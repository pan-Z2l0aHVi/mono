---
'@greypan/web-ui': major
---

Unify surface `variant` (`'glass' | 'secondary' | 'ghost'`, default `'glass'`) across `web-ui-input`, `web-ui-textarea`, `web-ui-autocomplete`, `web-ui-select`, and `web-ui-input-number`, replacing `borderless` and splitting `web-ui-select`'s icon mode into a boolean `icon` attribute, and exposing `--wui-select-bg`, `--wui-select-bg-hover`, and `--wui-select-bg-active` CSS custom properties on `web-ui-select`.

Breaking changes:

- Remove `borderless` from `web-ui-input`, `web-ui-textarea`, and `web-ui-autocomplete`; migrate existing `borderless` usage to `variant="ghost"`.
- Replace `web-ui-select` `variant="label" | "icon"` with the boolean `icon` attribute (aligned with `web-ui-button icon`) so `variant` controls the trigger surface (`glass`, `secondary`, `ghost`); migrate existing `<web-ui-select variant="icon">` usage to `<web-ui-select icon>`.
