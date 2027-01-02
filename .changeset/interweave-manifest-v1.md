---
'@greypan/interweave': minor
---

BREAKING: upgrade extension host to Manifest v1, remove the `builtin-components.ts` static loader and `builtin:` pseudo-entry protocol, stop bundling built-in editor assets into the main frontend, and fix `import.go` backend binary path validation/permissions, `assets.go` module access control, `transformIndexHtml` importmap placement, and relative `base: './'` dynamic `import()` resolution in `interweave-demo`.
