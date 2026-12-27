---
'@greypan/interweave': patch
---

Switch desktop auto-updater to fetch `interweave/latest.json` and installers from the Cloudflare R2 custom domain (`https://cdn.greypan.com`) first, with automatic GitHub Releases fallback, fail-closed SHA-256 cross-checking, and strong-ETag HTTP Range resumable downloads.
