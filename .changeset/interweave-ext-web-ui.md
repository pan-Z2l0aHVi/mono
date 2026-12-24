---
'@greypan/web-ui': patch
---

Make custom element registration idempotent via an internal `@customElement` decorator so re-importing the library under a shared host runtime logs a version-conflict warning instead of throwing `NotSupportedError`.
