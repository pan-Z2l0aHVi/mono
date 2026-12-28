# @greypan/browser-kit

[![npm version](https://img.shields.io/npm/v/@greypan/browser-kit)](https://www.npmjs.com/package/@greypan/browser-kit)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/browser-kit)](https://www.npmjs.com/package/@greypan/browser-kit)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@greypan/browser-kit)](https://bundlephobia.com/package/@greypan/browser-kit)
[![node version](https://img.shields.io/node/v/@greypan/browser-kit)](https://www.npmjs.com/package/@greypan/browser-kit)
[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/@greypan/browser-kit)](https://www.npmjs.com/package/@greypan/browser-kit)

> 不绑框架的浏览器工具库，涵盖命名空间存储、可组合埋点、环境检测、DOM 指标、文件处理、剪贴板和同文档历史导航。

[English](./README.md) | 简体中文

**在线文档：** [Dev Kit Demo](https://greypan.com/mono/dev-kit-demo/browser-kit/getting-started)

- 支持现代浏览器（`Chrome >= 111`、`Edge >= 111`、`Safari / iOS >= 16.4`、`Firefox >= 128`）。
- 不绑定 React、Vue 或 Angular，任何前端项目都能直接用。
- 纯 ES Module 发布，声明 `"sideEffects": false`，支持按子路径导入（`@greypan/browser-kit/<module>`）。
- 根入口和所有子路径都自带完整的 `.d.ts` 类型声明。

## 安装

```npm
npm install @greypan/browser-kit
```

```pnpm
pnpm add @greypan/browser-kit
```

```bun
bun add @greypan/browser-kit
```

```yarn
yarn add @greypan/browser-kit
```

可从 `@greypan/browser-kit` 统一导入，或按子路径（如 `@greypan/browser-kit/storage`）直接引入单个模块。

## 快速开始

### 带命名空间与 TTL 的存储

`defineLocal(namespace?)` 和 `defineSession(namespace?)` 按命名空间返回缓存单例。写入的值会附带元信息，过期键在下次读取时自动删除并返回默认值。

```ts
import { defineLocal } from '@greypan/browser-kit/storage'

const storage = defineLocal('my-app')

storage.set('user', { name: 'Alice' })
storage.get<{ name: string }>('user') // { name: 'Alice' }

// 一小时后过期（单位 ms）
storage.set('token', 'abc123', 3_600_000)

// 监听同源其他标签页的变更
const unwatch = storage.watch<{ name: string }>('user', (next, prev) => {
  console.log('其他标签页更新了 user', next, prev)
})
unwatch()
```

### 可组合埋点上报

从 `defineTracker()` 出发，用 `.use()` 按需叠加插件。把 `defineBatchTrack()` 放在 `defineLastWords()` 和 `definePageErrors()` 之前，确保页面退出时会先冲刷批量缓冲，捕获的页面错误也会经过批量通道。

```ts
import {
  defineBatchTrack,
  defineLastWords,
  defineOfflineRestore,
  definePageErrors,
  defineTracker
} from '@greypan/browser-kit/tracker'

const tracker = defineTracker({
  url: '/api/track',
  persistenceKey: 'main-app'
})
  .use(defineBatchTrack({ defaultBatchDelay: 500, maxChunkKB: 64 }))
  .use(defineOfflineRestore())
  .use(defineLastWords())
  .use(definePageErrors({ maxErrors: 20, dedupeWindowMs: 5_000 }))
  .make()

tracker.track({ event: 'page_view', path: '/' })

// 实例销毁时移除全局监听（不会清空 outbox）
tracker.stop()
```

### 剪贴板与历史导航

```ts
import { copyToClipboard } from '@greypan/browser-kit/copy'
import { defineHistoryNav } from '@greypan/browser-kit/history-nav'

await copyToClipboard('https://example.com/share')
await copyToClipboard(new Blob(['<b>Copied</b>'], { type: 'text/html' }))

const nav = defineHistoryNav({ namespace: 'my-app' })
const stop = nav.onCurrentEntryChange(({ from, navigationType }) => {
  console.log(navigationType, from?.url, '->', nav.currentEntry?.url)
})

if (nav.canGoBack) {
  history.back()
}

stop()
```

## 模块总览

| 子路径                                 | 核心导出                                                                                           | 适用场景                                                                                     | 文档                                                   |
| -------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `@greypan/browser-kit/storage`         | `defineStorage`、`defineLocal`、`defineSession`、`local`、`session`                                | 可扩展的 `localStorage` / `sessionStorage`：命名空间、TTL 过期、配额清理与跨标签页 `watch()` | [`docs/storage.CN.md`](./docs/storage.CN.md)           |
| `@greypan/browser-kit/tracker`         | `defineTracker`、`defineBatchTrack`、`defineOfflineRestore`、`defineLastWords`、`definePageErrors` | 可组合埋点队列：批量聚合、64 KB 分片、离线恢复、页面退出冲刷与页面错误收集                   | [`docs/tracker.CN.md`](./docs/tracker.CN.md)           |
| `@greypan/browser-kit/env`             | `env`、`canUseDOM`、`isBrowserOrWorker`                                                            | DOM/Worker 运行时判断，以及按需读取的系统、浏览器、WebView、iframe、PWA 与 SSR 检测          | [`docs/env.CN.md`](./docs/env.CN.md)                   |
| `@greypan/browser-kit/dom`             | `getViewportSize`、`getRootScrollTop`、`getRootScrollLeft`                                         | 读取视口尺寸与根滚动偏移，带 SSR 降级                                                        | [`docs/dom.CN.md`](./docs/dom.CN.md)                   |
| `@greypan/browser-kit/expanding-field` | `bindExpandingField`（`ExpandingFieldBinding`、`ExpandingFieldHandle`）                            | 协调工具条展开式字段（搜索框、筛选框）的焦点归还、外点/失焦收起、同级控件点击与 Escape 退出  | -                                                      |
| `@greypan/browser-kit/file`            | `downloadFile`、`getImageInfo`、`isValidBase64`、`base64ToFile`、`fileToBase64`、`isSameFileType`  | 流式文件下载（含进度回调）、图片宽高读取、Base64 互转与文件头 Magic Number 类型校验          | [`docs/file.CN.md`](./docs/file.CN.md)                 |
| `@greypan/browser-kit/copy`            | `copyToClipboard`                                                                                  | 把字符串或 `Blob` 写入剪贴板，支持自定义 MIME 和兼容回退                                     | [`docs/copy.CN.md`](./docs/copy.CN.md)                 |
| `@greypan/browser-kit/history-nav`     | `defineHistoryNav`                                                                                 | 只读同文档导航栈跟踪（`canGoBack`、`canGoForward`、`entries()`）                             | [`docs/history-nav.CN.md`](./docs/history-nav.CN.md)   |
| `@greypan/browser-kit/section-hash`    | `createSectionHashController`、`resolveActiveSectionId`、`decodeHashId`、`encodeHashFragment`      | 防抖滚动章节 URL hash 同步与锚点定位恢复（支持异步挂载与布局偏移补偿）                       | [`docs/section-hash.CN.md`](./docs/section-hash.CN.md) |

## 兼容性与使用边界

- SSR 行为：`dom` 工具返回 `0` 或 `{ width: 0, height: 0 }`，`defineHistoryNav()` 返回空操作实例，所有 `env` 属性在缺少 `window` 或 `navigator` 时都能安全读取（`env.isSsr` 和 `env.isDesktop` 为 `true`，其余为 `false`）。`storage` 的读写和 `watch()` 会静默跳过不抛错，Tracker 生命周期插件（`defineLastWords`、`defineOfflineRestore`、`definePageErrors`）不做任何操作，但保留 `stop()` 方法。`file` 和 `copy` 仅限浏览器端使用。
- 受限存储与配额：在隐私模式或沙箱 iframe 中，访问 `localStorage` 或 `sessionStorage` 可能会抛出 `SecurityError`。此时 `storage.set()` 返回 `false`，`storage.get()` 返回默认值。遇到 `QuotaExceededError` 时，`storage.set()` 会自动清理当前命名空间下的过期键并重试一次。`defineTracker()` 在持久化失败时会退回内存队列（至少投递一次）。
- `storage.watch()` 只跨标签页触发：浏览器原生的 `storage` 事件只在同源的其他标签页触发，不会在当前调用 `set()` 的页面触发。同标签页内通信请用 `BroadcastChannel` 或应用状态。
- Tracker 传输与跨域：默认优先用 `navigator.sendBeacon()`，被拒收或出错时回退到 `fetch(url, { method: 'POST', keepalive: true, mode: 'no-cors' })`。两者都以 `text/plain` 发送 JSON 字符串来避开跨域预检，也可以通过 `defineTracker()` 的 `transport` 选项自行替换。
- 同源多 Tracker 隔离：同一个页面创建多个 Tracker 实例时，请传入不同的 `persistenceKey`，避免共用同一个 `localStorage` 队列键（`tracker:queue:<persistenceKey>`）。
- 剪贴板回退：`copyToClipboard()` 基于 `copy-to-clipboard`，安全上下文下优先用 `navigator.clipboard`，否则回退到 `document.execCommand('copy')`。传入 `Blob` 时会自动读取文本内容，并按 `options.format || blob.type || 'text/plain'` 决定 MIME 类型。
- 历史导航范围：`defineHistoryNav()` 是幂等单例，独立记录同文档内的导航变化（`pushState`、`replaceState`、`popstate`、`hashchange`），默认存到 `sessionStorage`（受限时退回内存），不会改动 `history.state`。它不负责跨文档整页跳转或 `'reload'` 检测。调用 `dispose()` 可以还原原生的 `history.pushState` 和 `history.replaceState`。

## 相关包

- [`@greypan/js-kit`](https://www.npmjs.com/package/@greypan/js-kit) — 框架无关的 TypeScript 工具函数与可组合插件构建器。
- [`@greypan/web-ui`](https://www.npmjs.com/package/@greypan/web-ui) — 基于 Lit 3 的跨框架 Web Components，支持 React、Vue 3 与原生 JS。
- [`@greypan/codeblock-sandbox`](https://www.npmjs.com/package/@greypan/codeblock-sandbox) — 框架无关的同源 iframe 代码块沙箱 SDK 与 Vite 插件。
- [`@greypan/deps-reload`](https://www.npmjs.com/package/@greypan/deps-reload) — 监听本地依赖构建产物变化并自动刷新页面的 Vite/Webpack 插件。

## License

MIT
