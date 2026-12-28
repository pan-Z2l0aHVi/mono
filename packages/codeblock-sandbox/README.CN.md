# @greypan/codeblock-sandbox

[![npm version](https://img.shields.io/npm/v/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@greypan/codeblock-sandbox)](https://bundlephobia.com/package/@greypan/codeblock-sandbox)
[![node version](https://img.shields.io/node/v/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)
[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)

> 不绑框架的同源 iframe 代码沙箱，包含共享协议、宿主 SDK、iframe 客户端运行时和 Vite 按需分包插件。

[English](./README.md) | 简体中文

**在线文档：** [Dev Kit Demo](https://greypan.com/mono/dev-kit-demo/codeblock-sandbox/getting-started)

## 特性

- 按职责拆分四个入口：
  - `@greypan/codeblock-sandbox/core`：跨平台通信协议、URL 参数编解码、高度限制和安全的 console 序列化。
  - `@greypan/codeblock-sandbox`：不带 UI 的宿主 SDK（`createSandboxHost` / `defineSandboxHost`），提供 `attach(frame)` 一键挂载，以及内置的自动调高、加载超时和控制台桥接插件。
  - `@greypan/codeblock-sandbox/client`：iframe 内运行的客户端（`mountSandboxClient` / `defineSandboxClient`），负责读取启动参数、监听尺寸变化、捕获错误和转发 console。
  - `@greypan/codeblock-sandbox/vite`：Vite 插件（`codeblockSandbox`），负责按需分包和生成沙箱 HTML。
- 基于 `@greypan/js-kit` 的 `definePlugin` 实现插件化。常见场景直接用 `createSandboxHost` 和 `mountSandboxClient` 即可，需要自定义能力时再改用 `defineSandboxHost` 和 `defineSandboxClient` 自由组合。
- 控制台转发按需开启。宿主端打开 `consoleBridge` 后会自动带上 `console=1` 参数，iframe 端收到后再拦截日志；没开启时不会改动原生的 `console`。

## 安装

```npm
npm install @greypan/codeblock-sandbox lit
```

```pnpm
pnpm add @greypan/codeblock-sandbox lit
```

```bun
bun add @greypan/codeblock-sandbox lit
```

```yarn
yarn add @greypan/codeblock-sandbox lit
```

`lit`（`^3.0.0`）为必需的 peer dependency；使用 `@greypan/codeblock-sandbox/vite` 时，`vite`（`>= 5.0.0`）为可选的 peer dependency。

## 快速开始

### 1. 注册 Vite 插件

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
      ]
    })
  ]
})
```

如果使用 `*.meta.js` 生成物（如 `@greypan/md-to-meta`），省略 `entries` 并将 `generatedDir` 指向生成目录即可（默认 `src/generated`）。

> 非 Vite 构建工具（如 Webpack）：`.`、`./core` 与 `./client` 均与打包器无关，可直接配置一个独立的沙箱 HTML 入口并调用 `@greypan/codeblock-sandbox/client` 的 `mountSandboxClient(manifest)` 接入。

### 2. 挂载 Host SDK

```ts
import { createSandboxHost } from '@greypan/codeblock-sandbox'

const host = createSandboxHost({
  baseUrl: import.meta.env.BASE_URL,
  sandboxId: 'counter',
  initialTheme: 'light',
  loadTimeout: { ms: 8000 },
  consoleBridge: {
    onConsole: entry => console.log(`[sandbox:${entry.level}]`, ...entry.args)
  }
})

const iframe = document.createElement('iframe')
iframe.src = host.getSnapshot().src
document.body.append(iframe)

const detach = host.attach(iframe)

// 无刷新切换明暗主题
host.setTheme('dark')

// 卸载时清理
// detach()
// host.dispose()
```

> 说明：`createSandboxHost` 默认开启 `autoHeight`（自动写 `frame.style.height`）。若宿主框架在模板上使用声明式 `:style` / `style` 绑定高度，请传入 `autoHeight: false` 并读取 `host.getSnapshot().height`。

### 3. 自定义插件组合（defineSandboxHost / defineSandboxClient）

```ts
import { defineSandboxHost, type HostPluginContext, withAutoHeight, withLoadTimeout } from '@greypan/codeblock-sandbox'
import { definePlugin } from '@greypan/js-kit'

const withPing = definePlugin<{ ping: () => string }, HostPluginContext>(ctx => ({
  ping: () => `instance:${ctx.getInstance()}`
}))

const host = defineSandboxHost({ sandboxId: 'counter' })
  .use(withAutoHeight())
  .use(withLoadTimeout(5000))
  .use(withPing)
  .make()

host.ping()
```

## 导出入口

| 子路径                              | 运行环境    | 主要导出                                                                                                                                    |
| ----------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `@greypan/codeblock-sandbox`        | Browser     | `createSandboxHost`、`defineSandboxHost`、`withAutoHeight`、`withLoadTimeout`、`withHostConsoleBridge`、常用 core 工具                      |
| `@greypan/codeblock-sandbox/core`   | Universal   | 协议类型与守卫、`buildSandboxSrc`、`parseSandboxParams`、`clampSandboxHeight`、`serializeConsoleArgs`、`hasSandboxFlag`、`resolveSandboxId` |
| `@greypan/codeblock-sandbox/client` | Browser     | `mountSandboxClient`、`defineSandboxClient`、`withClientConsoleBridge`                                                                      |
| `@greypan/codeblock-sandbox/vite`   | Node / Vite | `codeblockSandbox`（默认导出）、`extractSandboxEntriesFromMetaSource`、`SANDBOX_MANIFEST_ID`                                                |

## 文档导航

- [Host SDK](./docs/host.CN.md)：`createSandboxHost`、`attach` 生命周期、`withLoadTimeout` 与 `withHostConsoleBridge`
- [Client 运行时](./docs/client.CN.md)：`mountSandboxClient`、延迟 `ready` 握手与 `withClientConsoleBridge`
- [Vite 插件](./docs/vite.CN.md)：自定义 `entries`、`*.meta.js` 扫描与 `clientEntry` 路径规范化

## 相关包

- [`@greypan/web-ui`](https://www.npmjs.com/package/@greypan/web-ui) — 基于 Lit 3 的跨框架 Web Components，支持 React、Vue 3 与原生 JS。
- [`@greypan/js-kit`](https://www.npmjs.com/package/@greypan/js-kit) — 框架无关的 TypeScript 工具函数与可组合插件构建器。
- [`@greypan/browser-kit`](https://www.npmjs.com/package/@greypan/browser-kit) — 轻量级浏览器工具库，覆盖存储、埋点上报、剪贴板、文件与历史导航。
- [`@greypan/unplugin-web-components`](https://www.npmjs.com/package/@greypan/unplugin-web-components) — 按标签自动按需导入 Web Components 的 Vite/Webpack 插件。

## License

MIT
