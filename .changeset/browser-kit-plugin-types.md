---
'@greypan/browser-kit': major
---

Tighten the public plugin composition types returned by tracker plugin factories (`defineTracker`, `defineBatchTrack`, `defineLastWords`, `defineOfflineRestore`, `definePageErrors`).

- Composing plugins with `.use()` now enforces capability compatibility, subtracts satisfied requirements, and models overridden members (such as `track` and `flush`) with last-wins types instead of intersections.
- Calling `.make()` on plugins with required context capabilities now requires passing the matching context argument.
