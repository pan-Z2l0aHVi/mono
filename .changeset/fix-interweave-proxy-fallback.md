---
'@greypan/interweave': patch
---

Fall back to a direct connection when the configured system or environment proxy is unreachable, so residual proxy settings from a stopped proxy app no longer break URL metadata fetching or update checks. Proxy HTTP responses (including authentication errors) are still honored.
