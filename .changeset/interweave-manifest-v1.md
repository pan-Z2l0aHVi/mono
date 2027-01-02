---
'@greypan/interweave-extension-sdk': minor
'@greypan/interweave-ext-code-editor': minor
'@greypan/interweave-ext-rich-text-editor': minor
'@greypan/interweave': minor
---

BREAKING: 升级扩展清单至 Manifest v1 统一规范：移除顶层重复文案字段（纯 `locales`）、淘汰 `builtin:` 伪入口与 `arg1~3` 改用强类型槽位字段（`preview.fileExtensions`、`settings.section`）、收紧 `logo` 与 `backend.entry` 校验并修复后端二进制路径与可执行权限处理。

- `@greypan/interweave-ext-code-editor` 与 `@greypan/interweave-ext-rich-text-editor` 升级为 Manifest v1、补齐基于 `host.context.locale` 的自包含中英文译文，并将 `code-editor` 样式转为组件内 scoped CSS 内联。
- `@greypan/interweave` 移除 `builtin-components.ts` 静态抢先加载路径、主前端不再打包两内置编辑器资产、修复 `interweave-demo` 相对 `base: './'` 下动态 `import()` 路径解析与开发期扩展资产路由。
