---
'@greypan/interweave': patch
---

Replace per-read goroutine, channel, and timer allocation in the updater installer downloader with a single idle timer and context cancellation hook closing the response body, throttle native download progress callbacks to 60ms inside `progressWriter`, copy pooled MCP request body buffers before attaching them to `r.Body`, and add ETag cache invalidation coverage for modified static extension SVG assets.
