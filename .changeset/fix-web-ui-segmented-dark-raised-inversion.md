---
'@greypan/web-ui': patch
---

The dark-mode raised `<web-ui-segmented>` now mirrors the same bg swap equation as light mode: the track takes the concave variant's indicator surface (`#3a3a3c`) and the selected indicator takes the concave variant's track surface (`#2c2c2e`), so the indicator sits one step darker than the track — the light/dark direction is inverted while the cross-variant equation stays identical.
