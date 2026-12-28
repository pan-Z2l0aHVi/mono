---
'@greypan/rss-gateway-server': minor
---

Add stateless shared RSS archive JSON gateway (`apps/rss-gateway-server`) wrapping Miniflux and RSSHub with an internal credential-injecting feed proxy, read/create-only Miniflux integration, bounded L1 LRU + optional Redis L2 caching, ETag/304 support, and image-only GHCR publishing.
