---
'@greypan/web-ui': patch
---

Consolidate shared internal modules to remove duplication: move `clusterEnds` to `shared/text`, merge overlay property helpers into `shared/overlay/overlay-props`, introduce a box-partitioned shared `ResizeObserver` pool and migrate six size observers, clean up `toast` modal-layer lifecycle tracking, split `layout` sidebar resizing into a sibling module, and extract `getLayoutScale` and `isPointInRect` into `shared/gesture/physics`.
