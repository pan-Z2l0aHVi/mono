# @greypan/interweave-extension-sdk

[![npm version](https://img.shields.io/npm/v/@greypan/interweave-extension-sdk)](https://www.npmjs.com/package/@greypan/interweave-extension-sdk)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/interweave-extension-sdk)](https://www.npmjs.com/package/@greypan/interweave-extension-sdk)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@greypan/interweave-extension-sdk)](https://bundlephobia.com/package/@greypan/interweave-extension-sdk)
[![node version](https://img.shields.io/node/v/@greypan/interweave-extension-sdk)](https://www.npmjs.com/package/@greypan/interweave-extension-sdk)
[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/@greypan/interweave-extension-sdk)](https://www.npmjs.com/package/@greypan/interweave-extension-sdk)

> 面向 Interweave 扩展开发的 TypeScript 契约、主题 CSS token 与宿主 importmap 共享运行时常量包。

[English](./README.md) | 简体中文

## 核心能力

- **不限制框架与能力范围**：既可直接通过 `peerDependencies` 复用宿主框架（例如 Vue 宿主下直接 `export default` Vue 组件），也可导出具名 `mount(container, host)` 接入 React、Preact、Svelte、Web Components 或原生 JS。
- **宿主主题与布局令牌**：`EXTENSION_THEME_TOKENS` 暴露 `--wui-color-*` 与 `--interweave-divider` 等 CSS 变量，自动响应宿主浅/深色与强调色设置。
- **宿主共享运行时白名单**：`HOST_SHARED_RUNTIME_MODULES` 列出宿主 `<script type="importmap">` 提供的共享模块（`vue`、`@greypan/web-ui`、`@greypan/interweave-extension-sdk`）。扩展构建时可将其设为 `external`，白名单外的第三方依赖由扩展自行打包。
- **文本大小上限常量**：`MAX_TEXT_FILE_BYTES`（`512 * 1024`）与 Go 宿主 `MaxTextFileBytes` 保持一致。

## 安装

```bash
pnpm add @greypan/interweave-extension-sdk
```

## 快速开始

```ts
import {
  EXTENSION_THEME_TOKENS,
  HOST_SHARED_RUNTIME_MODULES,
  MAX_TEXT_FILE_BYTES,
  type ExtensionMountFn
} from '@greypan/interweave-extension-sdk'

export const mount: ExtensionMountFn = (container, host) => {
  container.style.color = EXTENSION_THEME_TOKENS.text
  container.textContent = `Slot: ${host.context.slot} (limit: ${MAX_TEXT_FILE_BYTES} B)`

  return () => {
    container.textContent = ''
  }
}

// 在扩展构建配置中将宿主共享模块声明为 external
export const externalSpecifiers = HOST_SHARED_RUNTIME_MODULES.map(item => item.specifier)
```

## 样式隔离约定

样式隔离完全由扩展自行决定（如 Web Component 的 Shadow DOM、Vue `<style scoped>`、CSS Modules、CSS-in-JS 或自定义命名空间），宿主不强制约束。

## 相关包

- [`@greypan/web-ui`](https://www.npmjs.com/package/@greypan/web-ui) — 基于 Lit 3 的跨框架 Web Components，支持 React、Vue 3 与原生 JS。
- [`@greypan/js-kit`](https://www.npmjs.com/package/@greypan/js-kit) — 框架无关的 TypeScript 工具函数与可组合插件构建器。
- [`@greypan/browser-kit`](https://www.npmjs.com/package/@greypan/browser-kit) — 轻量级浏览器工具库，覆盖存储、埋点上报、剪贴板、文件与历史导航。
- [`@greypan/unplugin-web-components`](https://www.npmjs.com/package/@greypan/unplugin-web-components) — 按标签自动按需导入 Web Components 的 Vite/Webpack 插件。

## License

MIT
