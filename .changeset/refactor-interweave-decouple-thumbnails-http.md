---
'@greypan/interweave': patch
---

Decouple `media.ThumbnailStore` from `net/http` by returning opened `*ThumbnailAsset` handles (`OpenFileThumbnail`, `OpenURLThumbnail`, `OpenPendingThumbnail`, `OpenCachedThumbnail`, `GetOrBuildThumbnail`, `GetOrBuildPendingThumbnail`) while keeping offline cache CAS self-healing encapsulated inside the store and centralizing HTTP response headers and `http.ServeContent` in `media.Handler`.
