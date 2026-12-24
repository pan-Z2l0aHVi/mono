---
'@greypan/web-ui': patch
---

Fix three edge-case bugs in `web-ui-multi-select` and shared token selection:

- Scroll the active option into view during keyboard navigation and keyboard-triggered overlay open in `web-ui-multi-select`.
- Enforce the `max-tags` upper bound (clamping negative values to `0`) in `resolveEffectiveVisibleCount` even when a previous layout measurement is cached.
- Align `web-ui-multi-select` portal dynamic node migration with initial content migration by migrating all child elements (`Array.from(this.children)`).
