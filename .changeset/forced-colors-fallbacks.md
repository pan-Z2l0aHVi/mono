---
'@greypan/web-ui': patch
---

Add forced-colors fallbacks so controls, overlays, and the glass ring stay distinguishable in Windows high-contrast mode: checked and active states use Highlight/HighlightText, panels and inputs keep a visible ButtonText outline, and slider/switch thumbs use Canvas.
