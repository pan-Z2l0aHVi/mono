---
'@greypan/interweave': patch
---

Upgrade macOS native video thumbnail track loading to the modern asynchronous `AVAsset.loadTracksWithMediaType:completionHandler:` API to eliminate macOS 15+ deprecation warnings.
