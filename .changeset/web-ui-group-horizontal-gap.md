---
'@greypan/web-ui': major
---

Replace the single checkbox/radio group gap tokens with symmetric direction-specific tokens, add a shared selection-control gap token, and improve button accessibility and truncation.

- Replace `--wui-checkbox-group-gap` with `--wui-checkbox-group-vertical-gap` (default `var(--wui-space-2)`, `8px`) and add `--wui-checkbox-group-horizontal-gap` (default `var(--wui-space-4)`, `16px`).
- Replace `--wui-radio-group-gap` with `--wui-radio-group-vertical-gap` (default `var(--wui-space-2)`, `8px`) and add `--wui-radio-group-horizontal-gap` (default `var(--wui-space-4)`, `16px`).
- The old `--wui-checkbox-group-gap` and `--wui-radio-group-gap` tokens are removed.
- Add `--wui-selection-control-gap` (default `var(--wui-space-2)`, `8px`) shared by checkbox and radio, tightening the indicator-to-label gap from `10px` to `8px`.
- All five tokens remain overridable on the control/group element or an ancestor inside `<web-ui-theme>`.
- `web-ui-button`: delegate `aria-pressed` to the internal native button, and truncate the label with an ellipsis when the host width is constrained while keeping prefix and suffix icons visible.
