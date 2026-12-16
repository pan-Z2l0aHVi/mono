<div align="center">

# Dev Kit Demo

[English](./README.md) | 简体中文

这是 `@greypan/js-kit`、`@greypan/browser-kit`、`@greypan/codeblock-sandbox`、`@greypan/deps-reload` 与 `@greypan/unplugin-web-components` 的文档与交互示例站。

[![Dev Kit Demo 预览](https://pub-fe49512858e84a0c900227d3a9c9404a.r2.dev/markdown/Screenshot_JPG_localhost_2026-12-03_10-07-14.jpg)](https://pan-z2l0ahvi.github.io/mono/dev-kit-demo)

**在线演示：** [Dev Kit Demo](https://pan-z2l0ahvi.github.io/mono/dev-kit-demo)

</div>

公共 API 与类型以 [`packages/js-kit`](../../packages/js-kit/README.CN.md)、[`packages/browser-kit`](../../packages/browser-kit/README.CN.md)、[`packages/codeblock-sandbox`](../../packages/codeblock-sandbox/README.CN.md)、[`packages/deps-reload`](../../packages/deps-reload/README.CN.md) 与 [`packages/unplugin-web-components`](../../packages/unplugin-web-components/README.CN.md) 的源码、文档和测试为准，demo 行为不替代公共契约。

## 运行

在仓库根目录启动该 demo 及其 workspace 依赖：

```bash
pnpm dev:dev-kit-demo
```

## 语言与语料

- 站点支持 `zh-CN` 与 `en`，与 `web-ui` demo 共用 `localStorage['locale']`。
- 壳文案在 `.vue` 中写中文原文，经 `@greypan/wuchale-vue` 提取到 `src/locales/*.po`。
- 模块文档、CHANGELOG 与 README 来自 `packages/js-kit`、`packages/browser-kit`、`packages/codeblock-sandbox`、`packages/deps-reload` 与 `packages/unplugin-web-components`，由 `@greypan/md-to-meta` 生成到 `src/generated/`（`codeblock.moduleLangs` 保持默认空数组），不要手改；站内文档键统一带包命名空间。
- Markdown 围栏中带 `sandbox` 标记的交互示例通过 `@greypan/codeblock-sandbox` 在同源隔离 iframe 中运行，与代码高亮和 `check-codeblocks` 类型检查共用同一份 TypeScript 源码。
