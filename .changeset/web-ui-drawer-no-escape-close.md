---
'@greypan/web-ui': minor
---

Add `no-escape-close` to `<web-ui-drawer>`. When set, Escape and the native `cancel` request no longer close the drawer, and the key press still stays with the drawer instead of reaching overlays underneath. Backdrop clicks, the close button, and drag-to-close keep working. Turning the attribute off at runtime brings Escape closing back right away.
