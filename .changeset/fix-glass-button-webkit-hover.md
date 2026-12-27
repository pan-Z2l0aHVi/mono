---
'@greypan/web-ui': patch
---

Scale back the state backdrop-filter brightness of `.wui-glass` surfaces on hover/active so WebKit's unclamped background brightening no longer washes out the state tint on white pages. Covers standalone and grouped glass buttons, selection controls (checkbox/radio), field controls and their inner clear/step/token buttons (input, textarea, input-number, select, multi-select, combobox), segmented tracks, and the image-preview toolbar. High-opacity overlay panels keep the base brightening because their measured WebKit deviation is below the perceptible threshold.
