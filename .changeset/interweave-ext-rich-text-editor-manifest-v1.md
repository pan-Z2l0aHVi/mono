---
'@greypan/interweave-ext-rich-text-editor': minor
---

BREAKING: upgrade manifest to Manifest v1 (`locales` only, `entry: "dist/index.mjs"`, `fileExtensions`), add self-contained `zh-CN`/`en` i18n driven by `host.context.locale`, and store `ImageNode` toolbar locale per editor instance via `WeakMap` for live locale switching.
