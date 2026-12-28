# @greypan/js-kit

[![npm version](https://img.shields.io/npm/v/@greypan/js-kit)](https://www.npmjs.com/package/@greypan/js-kit)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/js-kit)](https://www.npmjs.com/package/@greypan/js-kit)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@greypan/js-kit)](https://bundlephobia.com/package/@greypan/js-kit)
[![node version](https://img.shields.io/node/v/@greypan/js-kit)](https://www.npmjs.com/package/@greypan/js-kit)
[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/@greypan/js-kit)](https://www.npmjs.com/package/@greypan/js-kit)

> 不绑框架的 JavaScript/TypeScript 工具库和可组合插件构建器，浏览器、Node.js 和 Worker 都能用。

[English](./README.md) | 简体中文

**在线文档：** [Dev Kit Demo](https://greypan.com/mono/dev-kit-demo/js-kit/getting-started)

- 不依赖 DOM 或任何前端框架，可在浏览器、Node.js（`>=20.11.0`）和 Worker 中直接运行。
- 纯 ES Module 发布，声明 `"sideEffects": false`，支持按子路径导入单个模块。
- 完整的 TypeScript 类型推导，覆盖插件链组合、`Result` 错误处理和编译期类型工具。

## 安装

```npm
npm install @greypan/js-kit
```

```pnpm
pnpm add @greypan/js-kit
```

```bun
bun add @greypan/js-kit
```

```yarn
yarn add @greypan/js-kit
```

## 快速开始

### 组合插件

`definePlugin` 返回一个惰性构建器。用 `.use()` 逐层叠加能力，每个插件都能通过 `ctx` 访问前面插件的输出，也可以覆写同名方法，最后调用 `.make()` 生成实例。

```ts
import { definePlugin } from '@greypan/js-kit/plugin-system'

const defineLogger = () =>
  definePlugin(() => ({
    log: (message: string) => console.log(`[app] ${message}`)
  }))

const definePrefix = (prefix: string) =>
  definePlugin((ctx: { log: (message: string) => void }) => ({
    log: (message: string) => ctx.log(`${prefix}: ${message}`)
  }))

const app = defineLogger().use(definePrefix('auth')).make()
app.log('token refreshed') // [app] auth: token refreshed
```

### 用 Result 处理异步错误

如果想把失败当成普通返回值处理、避免到处写 `try/catch`，可以从 `@greypan/js-kit/rust` 导入 `Result` 工具。`to()` 会把任意 `Promise` 包装成 `Promise<Result<T, E>>`，`andThen()` 用来串联后续步骤，遇到 `Err` 时直接返回错误。

```ts
import { andThen, err, ok, to } from '@greypan/js-kit/rust'

const fetched = await to(Promise.resolve('{"port": 8080}'))
const port = await andThen(fetched, raw => {
  const data = JSON.parse(raw) as { port?: number }
  return typeof data.port === 'number' ? ok(data.port) : err(new Error('Missing port'))
})

if (port.ok) {
  console.log('Listening on', port.value) // Listening on 8080
} else {
  console.error(port.error)
}
```

## 子路径导入

你可以直接从根入口 `@greypan/js-kit` 导入全部模块，也可以按子路径按需引入，减小打包体积：

```ts
// 根入口：全部模块 + `rust` 命名空间
import { definePlugin, parseUrl, rust } from '@greypan/js-kit'
// 顶层 `Result` 工具函数，无需 `rust.` 前缀
import { andThen, err, ok, to } from '@greypan/js-kit/rust'
import { debounce, defineControllableInterval } from '@greypan/js-kit/timer'
// 按模块子路径导入
import { parseUrl, stringifyUrl } from '@greypan/js-kit/url'
```

全部模块目录（`plugin-system`、`url`、`date`、`number`、`string`、`timer`、`paradigm`、`shortcut`、`utility-types`）均可通过 `@greypan/js-kit/<module>` 导入。

## 模块总览

| 模块                                          | 子路径                          | 解决什么问题                                             | 核心导出                                                                                                                                                                                       |
| --------------------------------------------- | ------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`plugin-system`](./docs/plugin-system.CN.md) | `@greypan/js-kit/plugin-system` | 可组合插件构建器、批量调度与队列交付                     | `definePlugin`、`defineBatchQueue`、`defineConsumeQueue`、`defineAckQueue`、`Plugin`、`PluginMade`、`BatchQueueOptions`、`BatchQueueController`、`SingleQueueOptions`、`SingleQueueController` |
| [`paradigm`](./docs/paradigm.CN.md)           | `@greypan/js-kit/paradigm`      | Rust 风格 `Result<T, E>` 错误处理（另提供 `/rust`）      | `rust`（`ok`、`err`、`isOk`、`isErr`、`to`、`andThen`、`unwrap`、`Ok`、`Err`、`Result`）                                                                                                       |
| [`url`](./docs/url.CN.md)                     | `@greypan/js-kit/url`           | 解析与序列化完整 URL、站内相对路径及协议相对地址         | `parseUrl`、`stringifyUrl`                                                                                                                                                                     |
| [`date`](./docs/date.CN.md)                   | `@greypan/js-kit/date`          | Unix 秒/毫秒时间戳归一化与中英文 12 小时制相对时间格式化 | `formatRelativeTime`、`timestampMilliseconds`、`FormatRelativeTimeOptions`、`RelativeTimeLocale`                                                                                               |
| [`timer`](./docs/timer.CN.md)                 | `@greypan/js-kit/timer`         | 防抖器、可暂停定时器插件与防闪烁延迟显隐控制器           | `debounce`、`defineControllableInterval`、`createDelayedVisibility`                                                                                                                            |
| [`shortcut`](./docs/shortcut.CN.md)           | `@greypan/js-kit/shortcut`      | 捕获同步异常与异步 rejection 的安全调用                  | `safeCall`、`SafeCallOptions`                                                                                                                                                                  |
| [`number`](./docs/number.CN.md)               | `@greypan/js-kit/number`        | 数值区间钳制与可读文件大小格式化                         | `clamp`、`formatFileSize`                                                                                                                                                                      |
| [`string`](./docs/string.CN.md)               | `@greypan/js-kit/string`        | 带边界校验的小写文件扩展名提取                           | `getFileExtension`                                                                                                                                                                             |
| [`utility-types`](./docs/utility-types.CN.md) | `@greypan/js-kit/utility-types` | 零运行时开销的 TypeScript 工具类型                       | `DeepPartial`、`DeepRequired`、`ValueOf`、`ArrayItem`、`ArgumentType`、`Equal`、`ClassPropertyTypes`                                                                                           |

## 关键行为说明

- 队列与批量调度：`defineBatchQueue` 支持微任务、宏任务和延迟窗口，也支持 `maxBatchSize`、`maxInFlight`、逐项返回结果，以及通过 `onBatchError` 处理错误的无返回模式。`defineConsumeQueue` 是单条 FIFO 队列，把任务交给消费者就算完成；`defineAckQueue` 会等 `onConsume` 成功后才移除条目，单条失败时保留失败状态但不阻塞后面的任务，调用 `resume()` 或 `flush()` 时再重试。两种单条队列都支持同步 `onPersist` 持久化，会先落盘再更新内存状态。
- 相对路径 URL：`parseUrl` 和 `stringifyUrl` 同时支持完整 URL、站内相对路径（`/api/items?page=1`）和协议相对地址（`//cdn.example.com/a.js`），缺少 origin 时不会抛错。`stringifyUrl` 默认跳过 `null` 和 `undefined` 参数（`omitNil = true`）。
- 定时器：`debounce(fn, options)` 返回控制对象（`{ call, cancel, flush, isPending, cachedValue }`），支持 `waitMs`、`maxWaitMs` 和 `timing`（`'trailing' | 'leading' | 'both'`）。`defineControllableInterval` 返回插件，`.make()` 之后提供 `start()`、`pause()`、`resume()`、`stop()` 和 `tick(delay)`，暂停期间会保留剩余时间。
- 安全调用：`safeCall(fn, { onError })` 会同时捕获同步异常和异步 rejection，即使 `onError` 自己抛错也会吞掉，适合清理钩子和事件监听。
- 纯编译期类型：从 `@greypan/js-kit/utility-types` 导入不会生成任何运行时代码。

## 相关包

- [`@greypan/browser-kit`](https://www.npmjs.com/package/@greypan/browser-kit) — 轻量级浏览器工具库，覆盖存储、埋点上报、剪贴板、文件与历史导航。
- [`@greypan/web-ui`](https://www.npmjs.com/package/@greypan/web-ui) — 基于 Lit 3 的跨框架 Web Components，支持 React、Vue 3 与原生 JS。
- [`@greypan/codeblock-sandbox`](https://www.npmjs.com/package/@greypan/codeblock-sandbox) — 框架无关的同源 iframe 代码块沙箱 SDK 与 Vite 插件。
- [`@greypan/unplugin-web-components`](https://www.npmjs.com/package/@greypan/unplugin-web-components) — 按标签自动按需导入 Web Components 的 Vite/Webpack 插件。

## License

MIT
