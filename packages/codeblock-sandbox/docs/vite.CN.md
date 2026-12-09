# Vite 插件

[English](./vite.md) | [简体中文](./vite.CN.md)

Vite 插件（`@greypan/codeblock-sandbox/vite`）负责在构建与开发阶段生成独立的沙箱 HTML 入口，并将每个沙箱模块拆分为按需加载的动态 chunk。

## 自定义 entries 模式

传入 `entries`（静态数组或异步解析函数），即可将任意 Vite 项目中的模块暴露为沙箱入口：

```ts
// vite.config.ts
import codeblockSandbox from '@greypan/codeblock-sandbox/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    codeblockSandbox({
      entries: [
        { id: 'counter', importPath: '/src/sandboxes/counter.ts' },
        { id: 'timer', importPath: '/src/sandboxes/timer.ts' }
      ],
      sandboxHtmlFile: 'sandbox/index.html',
      title: '交互式沙箱',
      lang: 'zh-CN'
    })
  ]
})
```

## 生成物静态扫描模式

配合 `@greypan/md-to-meta`（或兼容的 `*.meta.js` 产物）使用时，省略 `entries` 并将 `generatedDir` 指向生成根目录（默认 `src/generated`）即可。插件会静态扫描带 `sandbox` 围栏标记（可通过 `flag` 定制）的非衍生代码块。

## clientEntry 路径规范化

传入自定义 `clientEntry` 时，插件会在 `configResolved` 后统一规范化相对路径（如 `./src/sandbox-client.ts`）、项目内绝对路径、root-relative 路径（`/src/...`）、裸包名 specifier（`@scope/pkg/client`）以及 `virtual:*` 虚拟模块，确保 `vite dev` 与 `vite build` 行为一致。
