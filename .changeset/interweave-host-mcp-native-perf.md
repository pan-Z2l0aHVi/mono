---
'@greypan/interweave': patch
---

Optimize Interweave host, MCP middleware, extension asset serving, and system proxy hot paths: compact serial dock dispatcher queue, parallelize independent shutdown stages, split web preview pure policy helpers, add lock-free snapshot fast-path for Linux gsettings proxy cache hits, add bounded LRU cache and ETag/304 responses for non-JS extension assets under ADR-0020, and pool MCP request body buffers with lightweight request ID parsing.
