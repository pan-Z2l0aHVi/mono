---
'@greypan/interweave-ext-code-editor': minor
---

BREAKING: upgrade manifest to Manifest v1 (`locales` only, `entry: "dist/index.mjs"`, `fileExtensions`), add self-contained `zh-CN`/`en` i18n driven by `host.context.locale`, and migrate template styles to scoped CSS inlined into the entry bundle.
