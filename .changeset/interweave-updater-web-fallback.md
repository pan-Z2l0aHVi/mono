---
'@greypan/interweave': patch
---

Fall back to GitHub's `releases.atom` feed and `expanded_assets` page when `api.github.com` returns HTTP 403 or 429 rate-limit responses during update checks.
