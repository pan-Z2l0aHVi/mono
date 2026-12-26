# 埋点上报

`defineTracker` 提供基于 `localStorage` 持久化与 `beaconTransport` 的可组合埋点队列。以核心实例为起点，按需叠加批量聚合、离线恢复、页面退出冲刷和页面错误采集插件。

## 插件如何组合

`defineTracker` 返回 `@greypan/js-kit` 的插件构建器。通过 `.use()` 逐层叠加插件，最后调用 `.make()` 生成实例。

插件通过核心的受控内部钩子接入，因此 **`.use()` 注册顺序完全无关**：

1. 以 `defineTracker(options)` 为起点，提供基础的 `track()`、`flush()`、`pause()`、`resume()`、`stop(options?)` 与 `localStorage` 持久化。
2. 按任意顺序组合 `defineBatchTrack()`、`defineOfflineRestore()`、`defineLastWords()`、`definePageErrors()`。无论注册先后，`defineLastWords()` 都会先清空批量缓冲再冲刷核心队列，`definePageErrors()` 捕获的异常也都会进入批量通道。
3. 销毁实例时调用 `tracker.stop()`，可同步取消批量定时器、释放全部监听器、暂停队列并将缓冲数据安全落盘（零网络请求）；如需在停止前发送完积压数据，调用 `await tracker.stop({ flush: true })`。

## 推荐完整组合

在测试或演示场景下，传入自定义 `transport` 即可把上报载荷拦截在内存中。同一个域名下存在多个 Tracker 时，为每个实例指定不同的 `persistenceKey`，避免共用同一个 `localStorage` 键（`tracker:queue:<persistenceKey>`）。

```ts sandbox
import { defineBatchTrack, defineTracker } from '@greypan/browser-kit'

// --- 1. 核心 API 用法 ---
const logs: string[] = []
const tracker = defineTracker({
  url: '/api/track',
  persistenceKey: 'demo:tracker-sandbox',
  transport: async payload => {
    logs.unshift(`sent: ${JSON.stringify(payload)}`)
    render()
  }
})
  .use(defineBatchTrack({ defaultBatchDelay: 400, maxChunkKB: 64 }))
  .make()

// --- 2. 沙箱交互 DOM ---
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'glass' = 'glass') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })
const render = () => {
  out.textContent = logs.slice(0, 4).join('\n') || '(待上报)'
}
render()
document.body.append(
  btn('批量埋点', () => tracker.track({ event: 'page_view', path: '/docs' }), 'glass'),
  btn('立即上报', () => tracker.track({ event: 'checkout_start' }, 0), 'primary'),
  btn('Flush', () => void tracker.flush(), 'glass'),
  out
)
```

## 按需组合与自定义传输

不需要一次性引入所有插件。如果只需要错误监控与自定义 `fetch` 通道，可以只组合 `defineTracker` 与 `definePageErrors`。

核心队列只有在 `transport` 返回的 Promise 成功后才会移出条目；如果抛错或 reject，条目会保留在队列中等待下次 `resume()` 或 `flush()` 重试。

```ts
import { definePageErrors, defineTracker } from '@greypan/browser-kit'

const tracker = defineTracker({
  url: '/api/events',
  persistenceKey: 'error-only',
  transform: data => ({ ...data, appVersion: '1.4.0' }),
  transport: async item => {
    const res = await fetch('/api/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(item)
    })
    if (!res.ok) throw new Error(`Upload failed: ${res.status}`)
  }
})
  .use(
    definePageErrors({
      maxErrors: 20,
      dedupeWindowMs: 5_000,
      metadata: () => ({ app: 'web', route: location.pathname })
    })
  )
  .make()

tracker.track({ event: 'boot' })
tracker.stop()
```

## 插件详解

### 核心创建器：defineTracker

核心队列插件。默认把待发送数据持久化到 `localStorage`（键名为 `tracker:queue:<persistenceKey>`），并通过 `beaconTransport` 发送。

- **默认传输（`beaconTransport`）。** 优先调用 `navigator.sendBeacon(url, JSON.stringify(data))`；浏览器拒绝排队时降级为 `fetch(url, { method: 'POST', keepalive: true, mode: 'no-cors', body })`。两条通道均以 `text/plain` 发送 JSON 字符串，避免跨域预检。
- **`transform` 必须幂等。** 不要在 `transform` 中修改原对象，也不要生成随调用变化的随机值。
- **受限存储降级。** 当 `localStorage` 抛出 `SecurityError` 或配额错误时，Tracker 会降级为内存模式继续工作，不会让 `track()` 抛错。
- **三态生命周期 `stop(options?)`。** 默认 `stop()` 同步取消批量定时器、释放监听器、暂停队列并将未发送缓冲落盘后冻结持久化（不发网络请求）；`await stop({ flush: true })` 会先冲刷并等待发送完成后再暂停并冻结持久化。

| 参数                 | 类型                                      | 默认值            | 说明                                                   |
| -------------------- | ----------------------------------------- | ----------------- | ------------------------------------------------------ |
| `url`                | `string`                                  | 必填              | `beaconTransport` 默认使用的上报地址                   |
| `transform`          | `(data: object) => object`                | 原样返回          | 发送前执行的幂等载荷变换                               |
| `transport`          | `(item: object) => Promise<void> \| void` | `beaconTransport` | 自定义单条传输函数；reject 时保留条目等待重试          |
| `persistenceKey`     | `string`                                  | `options.url`     | 持久化键后缀，用于隔离同源下的多个 Tracker             |
| `disablePersistence` | `boolean`                                 | `false`           | 为 `true` 时关闭 `localStorage` 持久化，仅使用内存队列 |

### 批量聚合插件：defineBatchTrack

把多次 `track(data, batchDelay?)` 调用按时间窗口聚合为数组后统一发送。

- 即使窗口内只有一条数据，也会包装为单元素数组（`object[]`），保证后端接收结构一致。
- 采用单次遍历预序列化，自动隔离循环引用/`BigInt` 等脏条目（通过 `onDrop` 通知，不连累同批合法事件），并按 `maxChunkItems` 与 `maxChunkKB` 线性切分。
- 单条本身超出 `maxChunkKB` 时默认仍按原样尽力发送；可传入 `dropOversized: true` 显式丢弃并触发 `onDrop`。
- 单次调用传入 `batchDelay <= 0`（如 `tracker.track(data, 0)`）可绕过批量窗口直接发送裸对象。

| 参数                | 类型                                                                      | 默认值      | 说明                                                                          |
| ------------------- | ------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------- |
| `defaultBatchDelay` | `number`                                                                  | `500`       | 默认批量等待窗口（毫秒）                                                      |
| `maxChunkKB`        | `number`                                                                  | `64`        | 单个传输分片体积目标上限（KB，对应 `sendBeacon` / `keepalive` 的 64 KB 限制） |
| `maxChunkItems`     | `number`                                                                  | `2000`      | 单个传输分片最大条数                                                          |
| `dropOversized`     | `boolean`                                                                 | `false`     | 单条超出 `maxChunkKB` 时是否丢弃而非尽力发送                                  |
| `onDrop`            | `(item: object, reason: 'unserializable' \| 'oversized', error?) => void` | `undefined` | 条目被丢弃时的回调                                                            |

### 离线恢复插件：defineOfflineRestore

自动监听 `window` 的 `offline` 与 `online` 事件。初始化时若 `navigator.onLine` 为 `false` 或触发 `offline`，立即暂停队列；网络恢复触发 `online` 时自动调用 `resume()`。SSR 环境下自动空转。

### 页面退出冲刷插件：defineLastWords

监听 `beforeunload`、`pagehide` 以及 `document` 的 `visibilitychange`（切到 `hidden` 时），在每个隐藏周期内尽力执行一次 `flush()`。页面重新可见后重置标记，下次离开时会再次触发。

### 页面错误采集插件：definePageErrors

监听 `window` 的 `error` 与 `unhandledrejection` 事件，并复用当前组合后的 `ctx.track()` 上报。内置同步重入保护，不采集静态资源加载失败、`console.error` 或已被框架捕获的错误。

| 参数               | 类型                       | 默认值      | 说明                                                           |
| ------------------ | -------------------------- | ----------- | -------------------------------------------------------------- |
| `maxErrors`        | `number`                   | `20`        | 单次页面生命周期内最多上报的错误条数                           |
| `dedupeWindowMs`   | `number`                   | `5000`      | 相同错误签名的去重时间窗口（`<= 0` 关闭去重）                  |
| `maxMessageLength` | `number`                   | `1000`      | `error.message` 的最大截断长度                                 |
| `maxStackLength`   | `number`                   | `8000`      | `error.stack` 的最大截断长度                                   |
| `metadata`         | `object \| (() => object)` | `undefined` | 每次上报扁平合入 `payload` 的额外上下文；不会覆盖 `error` 字段 |

上报的页面错误载荷遵循 `{ event, timestamp, payload }` 统一信封结构：

```ts
type PageErrorEvent = {
  event: 'page_error'
  timestamp: number
  payload: {
    error: {
      category: 'uncaught' | 'unhandled_rejection'
      message: string
      filename?: string
      lineno?: number
      colno?: number
      stack?: string
    }
    [key: string]: unknown
  }
}
```
