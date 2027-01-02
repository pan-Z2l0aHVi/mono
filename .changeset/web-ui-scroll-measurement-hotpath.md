---
'@greypan/web-ui': patch
---

Optimize `web-ui-middle-ellipsis` text measurement hot path with batched microtask reads and offscreen Canvas 2D measurement (falling back to DOM Range when needed), and short-circuit `HeaderGlowScrollController` deep-scroll updates to avoid repeated `getBoundingClientRect()` calls during steady-state scrolling.
