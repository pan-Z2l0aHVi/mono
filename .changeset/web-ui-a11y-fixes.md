---
'@greypan/web-ui': patch
---

Fix accessibility defects across `web-ui-popover`, `web-ui-avatar`, and `web-ui-middle-ellipsis`:

- `web-ui-popover`: add `aria-label` and `aria-labelledby` (taking precedence over `aria-label`, with cross-shadow IDREF resolution and built-in localized fallback) for the dialog panel, sync dynamic updates in portal mode, and stop writing dangling cross-shadow `aria-controls` on the light DOM trigger.
- `web-ui-avatar`: set `alt=""` on the inner `<img>` because the outer `.avatar-inner` wrapper already exposes `role="img"` and `aria-label`.
- `web-ui-middle-ellipsis`: mark the off-screen `.measure` helper span `aria-hidden="true"`.
