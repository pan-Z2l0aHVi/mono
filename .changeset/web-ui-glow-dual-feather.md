---
'@greypan/web-ui': patch
---

Move dual-stage progressive blur feathering into the shared `.wui-glow` utility class across radial and all four directional modifiers, and reuse it directly in `web-ui-layout` without extra DOM.
