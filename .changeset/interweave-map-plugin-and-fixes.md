---
'@greypan/interweave': patch
---

- Refactor map engine `GlowSpriteCache` and `MapCanvasRenderer` from classes into `definePlugin` factories (`defineGlowSpriteCache` / `defineMapCanvasRenderer`).
- Remove unedited auto-synced resources and emit `SyncBatchEvent` when adding sync folder exclusions while keeping manually edited items as `manual=true`.
- Add remote image URL fallback (`referrerpolicy="no-referrer"`) in `GalleryCard` and lightweight `<video preload="metadata">` first-frame cover fallback for remote video URLs across `ResourceThumbnail` and `GalleryCard`.
