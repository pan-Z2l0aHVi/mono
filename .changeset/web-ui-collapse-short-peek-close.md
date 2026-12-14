---
'@greypan/web-ui': patch
---

Skip no-op peek collapse transitions when content is shorter than `peek` so `web-ui-collapse` settles immediately without toggling `data-wui-transitioning`.
