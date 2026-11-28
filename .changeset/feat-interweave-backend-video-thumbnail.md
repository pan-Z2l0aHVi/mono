---
'@greypan/interweave': minor
---

Move video and unsupported-image thumbnail generation to OS native backend APIs (macOS `AVFoundation`/`ImageIO` and pure-Go Windows `IShellItemImageFactory`) and remove the frontend offscreen `<video>` thumbnail queue:

- Generate local video thumbnails and Go-unsupported image thumbnails (HEIC/AVIF) natively in Go, register WebP decoding, and unify pending/formal thumbnail extraction via file-fingerprint `singleflight` with a bounded `pending-thumbnails` cache and lock-safe commit handoff.
- Add `GET/HEAD /pending-resource-thumbnail/<token>`, pure cache-only `HEAD` checks, strict JPEG upload validation, and versioned URL media thumbnail caching (`<sourceID>.url-<hash16>.jpg`) with stale cleanup and startup pruning across all sources.
- Simplify `ResourceThumbnail` to render backend `<img>` thumbnails across all list and dialog surfaces without spawning offscreen `<video>` elements, and add opportunistic first-frame capture in `PreviewDrawer` for remote URL videos and native-extraction fallbacks.
