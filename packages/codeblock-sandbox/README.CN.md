# @greypan/codeblock-sandbox

[![npm version](https://img.shields.io/npm/v/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)
[![node version](https://img.shields.io/node/v/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)
[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)

> 框架无关的同源 iframe 代码块沙箱：跨平台协议核、无头 Host SDK、Guest 客户端运行时与 Vite 按需分包插件。

[English](./README.md) | 简体中文

**在线文档：** [Dev Kit Demo](https://pan-z2l0ahvi.github.io/mono/dev-kit-demo/codeblock-sandbox/getting-started)

## 特性

- **SDK 四层架构**：
  - `@greypan/codeblock-sandbox/core`：平台无关协议类型与守卫、URL 参数编解码、高度钳制与安全 console 序列化。
  - `@greypan/codeblock-sandbox`：无头 Host SDK（`createSandboxHost` / `defineSandboxHost`），提供一体化 `attach(frame)`、内置 `withAutoHeight`、`withLoadTimeout` 与 `withHostConsoleBridge`。
  - `@greypan/codeblock-sandbox/client`：Guest iframe 运行时（`mountSandboxClient` / `defineSandboxClient`），启动参数一次性快照、`ResizeObserver`、错误捕获与 `withClientConsoleBridge`。
  - `@greypan/codeblock-sandbox/vite`：Vite 按需分包与沙箱 HTML 生成插件（`codeblockSandbox`）。
- **基于 `@greypan/js-kit` `definePlugin` 插件化**：90% 场景用 `createSandboxHost` / `mountSandboxClient` 开箱即用，进阶场景用 `defineSandboxHost` / `defineSandboxClient` 自由组合。
- **Console 桥接按需协商**：Host 侧开启 `consoleBridge` 后自动注入 `console=1` 协商参数，Guest 侧按需激活拦截，未开启时零拦截副作用。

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

- [Host SDK](./docs/host.CN.md) — `createSandboxHost`、一体化 `attach`、`withLoadTimeout` 与 `withHostConsoleBridge`
- [Client 运行时](./docs/client.CN.md) — `mountSandboxClient`、延迟 `ready` 握手与 `withClientConsoleBridge`
- [Vite 插件](./docs/vite.CN.md) — 自定义 `entries`、`*.meta.js` 扫描与 `clientEntry` 路径规范化

## License

MIT
