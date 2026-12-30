---
'@greypan/interweave': patch
---

Apply the star map's dark theme and starfield background only when the canvas has data, so empty and loading Map states inherit the global light/dark theme instead of rendering dark surfaces in light mode.
