---
'@greypan/web-ui': minor
---

Improve mobile and iOS Safari compatibility across interactive components and overlays:

- Add `--wui-safe-area-top`, `--wui-safe-area-bottom`, `--wui-safe-area-left`, and `--wui-safe-area-right` theme tokens (defaulting to `env(safe-area-inset-*, 0px)`) with a `0px` override escape hatch, applied to `drawer` (non-headless), `image-preview`, `dialog`, `toast`, `back-top` (window mode), `context-menu`, and viewport-clamped dropdowns/selects.
- Remove default iOS tap highlight and long-press callouts on interactive controls, normalize `touch-action: manipulation` on tap targets, gate hover-only styles with `@media (hover: hover) and (pointer: fine)`, and expand coarse-pointer hit areas on small controls.
- Prevent iOS focus auto-zoom on `input`, `input-number`, `textarea`, `select`, `multi-select`, `combobox`, `autocomplete`, and `editable-text` under `@media (pointer: coarse)`, add `inputmode="decimal"` to `input-number`, and add IME composition guards (`isComposing` / `keyCode === 229`) in `autocomplete`, `editable-text`, and `select`.
- Improve touch and mobile viewport interactions: touch outside-tap dismissal on `popover` and `dropdown`, ignoring touch hover-pause on `toast`, scroll-cancels-long-press and CSS-resolved safe-area probe in `context-menu`, single-finger touch double-tap zoom and local iOS `gesture*` interception in `image-preview`, and `visualViewport`-aware overlay repositioning and available-height clamping (`100dvh` + `--wui-internal-overlay-available-height`).
