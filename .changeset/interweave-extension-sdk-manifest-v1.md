---
'@greypan/interweave-extension-sdk': minor
---

BREAKING: 升级 `ExtensionManifest` 为 Manifest v1：移除顶层重复 `name`/`summary`/`description`（纯 `locales`）、移除 `FrontendSlotConfig`（`arg1~3`）改用强类型槽位（`preview.fileExtensions`、`settings.section`）、去除 `backend` 的 `| null` 并移除 `ExtensionHost.context` 的遗留 `arg1~3`。
