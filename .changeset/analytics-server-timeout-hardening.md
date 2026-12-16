---
'@greypan/analytics-server': patch
---

Bound PostgreSQL startup ping, readiness probe, and HTTP query execution timeouts (returning 504 on server-side query timeout), guard memory store skip counter conversion, and align local Compose PostgreSQL to version 17 bound to loopback by default.
