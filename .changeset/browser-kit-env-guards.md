---
'@greypan/browser-kit': minor
---

Export dynamic `canUseDOM()` and `isBrowserOrWorker()` runtime environment guards from `@greypan/browser-kit/env` (and the root entry), and converge internal SSR/DOM checks to use them alongside `globalThis` feature detection.
