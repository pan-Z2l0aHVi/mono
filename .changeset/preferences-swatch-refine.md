---
'@greypan/web-ui': patch
---

Change the `web-ui-popover` narrow-viewport `max-width` from `min(90vw, 400px)` to `min(calc(100vw - 24px), 400px)` so small screens keep a fixed 12px horizontal margin on each side instead of losing extra space proportionally.
