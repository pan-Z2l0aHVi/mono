---
'@greypan/interweave-ext-rich-text-editor': minor
---

BREAKING: 升级清单至 Manifest v1（纯 `locales`、`entry: "dist/index.mjs"`、`fileExtensions`），补齐基于 `host.context.locale` 的自包含中英文译文，并将 `ImageNode` 工具栏语种改为实例级 `WeakMap` 支持运行期即时刷新。
