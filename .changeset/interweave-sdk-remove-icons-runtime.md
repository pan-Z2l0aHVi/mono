---
'@greypan/interweave-extension-sdk': minor
---

BREAKING: Remove `@greypan/icons` (`runtime/icons.js`) from `HOST_SHARED_RUNTIME_MODULES` so extensions bundle and tree-shake only the icons they use.
