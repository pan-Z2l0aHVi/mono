---
'@greypan/interweave': minor
---

- Add dynamic `?size=<px>` compressed thumbnail tiering (`160/320/640/960/1280`, shrink-only JPEG q82) across local resources, pending previews, and remote image URLs with multi-tier disk caching, descending local downsampling, shared 96 MiB inflight buffer capping, and `Cache-Control: no-store` on mismatched-tier fallbacks.
- Introduce shared adaptive thumbnail loading (`useAdaptiveThumbnailUrl` + `AdaptiveThumbnailSlots`) across `ResourceThumbnail`, `GalleryCard` (removing large-card original-image bypass), and Map Canvas (`renderer.ts`) based on rendered dimensions and DPR with dual-slot zero-flicker transitions.
- Remove the minimum screen-radius clamp on Universe Map stars so they scale naturally with the canvas, and add deterministic per-planet orbital angular speed variation in `maplayout`.
