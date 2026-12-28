# @greypan/unplugin-web-components

[![npm version](https://img.shields.io/npm/v/@greypan/unplugin-web-components)](https://www.npmjs.com/package/@greypan/unplugin-web-components)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/unplugin-web-components)](https://www.npmjs.com/package/@greypan/unplugin-web-components)
[![node version](https://img.shields.io/node/v/@greypan/unplugin-web-components)](https://www.npmjs.com/package/@greypan/unplugin-web-components)
[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/@greypan/unplugin-web-components)](https://www.npmjs.com/package/@greypan/unplugin-web-components)

> 在标签出现时自动导入 Web Components 的 Vite/Webpack 插件。

[English](./README.md) | 简体中文

**在线文档：** [Dev Kit Demo](https://greypan.com/mono/dev-kit-demo/unplugin-web-components/getting-started)

## 安装

```npm
npm install -D @greypan/unplugin-web-components
```

```pnpm
pnpm add -D @greypan/unplugin-web-components
```

```bun
bun add -D @greypan/unplugin-web-components
```

```yarn
yarn add -D @greypan/unplugin-web-components
```

## 快速开始

### Vite

```ts
// vite.config.ts
import unpluginWebComponents from '@greypan/unplugin-web-components/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    unpluginWebComponents({
      tagPrefix: 'web-ui',
      packageName: '@greypan/web-ui',
      sideEffects: true
    })
  ]
})
```

### Webpack

```ts
// webpack.config.ts
import unpluginWebComponents from '@greypan/unplugin-web-components/webpack'

export default {
  plugins: [
    unpluginWebComponents({
      tagPrefix: 'web-ui',
      packageName: '@greypan/web-ui',
      sideEffects: true
    })
  ]
}
```

在 Vue 模板、React JSX/TSX 或 Vite HTML 入口中使用 `<web-ui-button>` 时，会自动注入对应组件导入：

```vue
<!-- Vue -->
<template>
  <web-ui-button>点击我</web-ui-button>
</template>
```

```tsx
// React
function App() {
  return <web-ui-button>点击我</web-ui-button>
}
```

## API

### `unpluginWebComponents(options)`

| 参数                  | 类型      | 默认值  | 说明                                                                             |
| --------------------- | --------- | ------- | -------------------------------------------------------------------------------- |
| `options.tagPrefix`   | `string`  | -       | 组件标签前缀，例如 `'web-ui'`（内部自动转义正则元字符）。                        |
| `options.packageName` | `string`  | -       | 目标 npm 包名，例如 `'@greypan/web-ui'`。                                        |
| `options.sideEffects` | `boolean` | `false` | 为 `true` 时生成副作用导入（`import 'pkg/components/x'`），否则生成命名导入。    |
| `options.withStyle`   | `string`  | -       | 可选，随每个组件一并导入的样式文件名（`pkg/components/x/<file>`）。              |
| `options.ssr`         | `boolean` | `true`  | 是否在 SSR 构建阶段继续注入组件导入；设为 `false` 时在服务端构建中跳过自动注入。 |

### SSR

默认 `ssr: true` 会在客户端与服务端构建中均注入组件导入，避免 React/Vue SSR 中 PascalCase 标签缺少标识符绑定。

若目标 Web Components 库尚未适配 SSR，可设置 `ssr: false` 在服务端构建阶段跳过模块注入：

- Vite 6+ 在 `environment.config.consumer === 'server'` 时跳过。
- Vite 5 在 `transform` 收到 `options.ssr === true` 时跳过。
- Webpack 在 `target` 包含纯 Node 目标（`'node'`、`'async-node'` 及带版本号变体如 `'node18.12'` / `'async-node20'`，含数组形式）时跳过；浏览器或混合目标（`'web'`、`false`、`'node-webkit'`）仍正常注入。

### 支持的打包器

仅发布 `/vite` 和 `/webpack` 两个子路径：

| 入口       | 模块转换                              | HTML 注入                      |
| ---------- | ------------------------------------- | ------------------------------ |
| `/vite`    | Vue（`.vue`）、React（`.tsx`/`.jsx`） | Vite HTML 入口（`index.html`） |
| `/webpack` | Vue（`.vue`）、React（`.tsx`/`.jsx`） | -                              |

## 文档导航

- [模块转换](./docs/module-transforms.CN.md)：Vue SFC 与 React JSX/TSX 注入、指令序言保留与导入模式
- [HTML 注入](./docs/html-injection.CN.md)：Vite `transformIndexHtml` 注入规则、忽略区域与边界说明

## 相关包

- [`@greypan/web-ui`](https://www.npmjs.com/package/@greypan/web-ui) — 基于 Lit 3 的跨框架 Web Components，支持 React、Vue 3 与原生 JS。
- [`@greypan/deps-reload`](https://www.npmjs.com/package/@greypan/deps-reload) — 监听本地依赖构建产物变化并自动刷新页面的 Vite/Webpack 插件。
- [`@greypan/codeblock-sandbox`](https://www.npmjs.com/package/@greypan/codeblock-sandbox) — 框架无关的同源 iframe 代码块沙箱 SDK 与 Vite 插件。
- [`@greypan/js-kit`](https://www.npmjs.com/package/@greypan/js-kit) — 框架无关的 TypeScript 工具函数与可组合插件构建器。

## License

MIT
