---
'@greypan/interweave': patch
---

Optimize Interweave library and gallery scroll hotpaths: remove scroll-time DOM geometry measurement and lazily bind edit-mode scroll clamping, switch list row checked lookups to O(1) `Set.has`, deduplicate gallery masonry scroll signals, apply `contain: layout style` to list rows and gallery cards, trailing-throttle page scroll position recording with synchronous leave flush, and skip ResizeObserver/DOM reads for fixed-size thumbnails.
