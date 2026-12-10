---
'@greypan/web-ui': patch
---

Polish visual contrast, focus feedback, reduced-motion consistency, and tabular digit alignment across `@greypan/web-ui`:

- Adjust light `--wui-color-focus-ring` baseline from 40% to 55% accent opacity (synced across component fallbacks), dark `--wui-color-text-secondary` to `#a6a6ac`, and `--wui-color-text-placeholder` to `#828288` (light) / `#84848c` (dark).
- Unify `overlay-motion.css` reduced-motion behavior to follow `--wui-duration-float-enter` / `--wui-duration-float-exit` (`0ms` fallback) and `--wui-scale-enter` (`1` fallback).
- Render a keyboard focus ring on `web-ui-editable-text` when focus returns to the non-editing host, with mutually exclusive `Highlight` outlines in `forced-colors` mode.
- Add `font-variant-numeric: tabular-nums` to `web-ui-input-number` and `web-ui-badge`, deepen clear-button hover/keyboard-focus feedback on `web-ui-input` and `web-ui-textarea`, and deduplicate `web-ui-slider` pressed/dragging thumb rules.
