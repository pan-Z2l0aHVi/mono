# @greypan/interweave-ext-text-editor

Interweave 内置纯文本编辑器扩展（`manifest.id`: `builtin.document-editor`），作为独立 pnpm workspace 包构建与发布。

- 复用宿主 `peerDependencies`（`vue`、`@greypan/web-ui`、`@greypan/interweave-extension-sdk`），打包时外部化宿主共享运行时模块并内联 `@vueuse/core`。
- `package.json` 的 `version` 与 `manifest.json` 保持同步（由 `apps/interweave/scripts/sync-extension-versions.mjs` 校验）。
- 样式隔离策略由扩展自身负责；当前模板保留 Vue SFC 实现。

## 国际化说明

宿主内建路径通过 `apps/interweave/frontend/wuchale.config.js` 在编译期完成中英文提取与翻译；当前独立 `vp build` 产出的 `dist/index.mjs`（发布 ZIP）暂未接入独立的 wuchale 编译流程，文案保持源码中文。
