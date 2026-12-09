# Client 运行时

[English](./client.md) | [简体中文](./client.CN.md)

Client 运行时（`@greypan/codeblock-sandbox/client`）运行在隔离的 `<iframe>` 内部。它在启动时一次性快照查询参数、按 ID 动态加载目标模块、通过 `ResizeObserver` 上报高度、捕获未处理异常，并按需将 `console` 调用转发给 Host。

## 使用 mountSandboxClient 引导

Vite 插件默认自动生成调用 `mountSandboxClient(manifest)` 的引导脚本。如需定制样式、挂载容器或模块执行方式，可在 Vite 配置中指定 `clientEntry`：

```ts
import { mountSandboxClient, type SandboxManifest } from '@greypan/codeblock-sandbox/client'
// 在 Vite 应用中可直接：import manifest from 'virtual:codeblock-sandbox/manifest'
const manifest: SandboxManifest = {
  counter: () => Promise.resolve({})
}

const handle = await mountSandboxClient(manifest, {
  extraStyle: 'body { font-family: Inter, sans-serif; }',
  execute: async (mod, ctx) => {
    const entry = (mod as { default?: (el: HTMLElement) => void | Promise<void> }).default
    if (typeof entry === 'function') {
      await entry(ctx.container)
    }
  }
})
```

## 核心不变量

- **启动参数一次性快照**：在入口处一次性捕获 `id`、`instance`、`theme`、`console` 与自定义参数，示例内调用 `history.pushState` 改写 URL 不会导致通信断联。
- **延迟 `ready` 握手**：仅在 `await loader()` 与 `execute()` 无错完成后才上报 `codeblock-sandbox:ready`，确保 Host 端 `withLoadTimeout` 覆盖完整异步加载链路。
- **防原型链穿透**：执行模块前使用 `Object.hasOwn(manifest, id)` 校验，拦截 `toString` 等原型键。

## Console 桥接按需协商

默认情况下，当 Host 在 iframe URL 中附带 `console=1` 时，`mountSandboxClient` 会自动激活 `withClientConsoleBridge`：

- 序列化阶段若触发 getter / `toJSON()` 导致重入 `console.*`，直接透传原始 `console` 方法，避免死循环。
- 通过 `serializeConsoleArgs` 的字符预算与真环检测保证大对象或循环引用不卡死、不抛错。
- 可显式传入 `consoleBridge: false` 强制禁用，或传入 `{ levels: ['warn', 'error'] }` 定制级别。

## 使用 defineSandboxClient 组合插件

```ts
import {
  type ClientPluginContext,
  defineSandboxClient,
  type SandboxManifest,
  withClientConsoleBridge
} from '@greypan/codeblock-sandbox/client'
import { definePlugin } from '@greypan/js-kit'

const manifest: SandboxManifest = {
  counter: () => Promise.resolve({})
}

const withCustomRpc = definePlugin<{ ping: () => string }, ClientPluginContext>(ctx => ({
  ping: () => ctx.getId()
}))

const client = await defineSandboxClient(manifest)
  .use(withClientConsoleBridge({ onlyIfRequested: true }))
  .use(withCustomRpc)
  .start()
```
