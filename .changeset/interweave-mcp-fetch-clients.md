---
'@greypan/interweave': patch
---

Allow MCP clients built on Node's fetch to connect to the embedded server: the browser-request guard now rejects only requests carrying `Sec-Fetch-Site` (sent by every browser request, never by fetch-based clients) instead of any `Sec-Fetch-*` header. `Sec-Fetch-Mode` and `Sec-Fetch-Dest` are injected by spec-compliant non-browser clients such as undici, so rejecting them refused connections from fetch-based agents while the same requests were never a browser signal.
