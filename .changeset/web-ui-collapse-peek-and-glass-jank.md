---
'@greypan/web-ui': patch
---

Fix `web-ui-collapse` peek expansion freezing and teleporting by measuring `.wui-collapse-mask` scroll dimensions instead of the clamped inner container, skip no-op peek transitions when content fits within `peek`, inherit host `border-radius` down to internal clip/glow layers so collapsed peek corners do not bleed square edges, raise `.wui-glass::before` to `z-index: 1` so inner `backdrop-filter` layers do not blur the outer glass ring, and expose `data-wui-transitioning` on the host while a collapse transition is running.
