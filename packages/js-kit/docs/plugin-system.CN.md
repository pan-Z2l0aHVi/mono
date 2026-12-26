# 插件系统

`definePlugin` 提供零依赖、带类型推导的插件构建器，是 `@greypan/js-kit` 与 `@greypan/browser-kit` 内部共享的组合底座。本模块同时提供基于它构建的四个常用插件：`defineBatchEmitter`、`defineBatchQueue`、`defineQueue` 和 `defineAckQueue`。

## 组合插件能力

向 `definePlugin` 传入工厂函数 `(ctx) => exports`。每次调用 `.use()` 会把新插件的返回值合并到累积上下文 `ctx` 上，最后调用 `.make()` 执行整条链并返回最终实例。

- **方法覆写。** 后注册的插件如果返回与前序插件同名的属性，会覆写最终实例上的该属性，同时仍可通过 `ctx` 调用旧实现。
- **提取实例类型。** 使用 `PluginMade<typeof defineMyPlugin>` 获取某个插件工厂 `.make()` 后的返回类型。

```ts sandbox
import { definePlugin } from '@greypan/js-kit'

// --- 1. 核心 API 用法 ---
const defineLogger = () => definePlugin(() => ({ log: (msg: string) => `[log] ${msg}` }))
const defineAuth = () =>
  definePlugin((ctx: { log: (msg: string) => string }) => ({
    authLog: (msg: string) => `${ctx.log(msg)} (token: demo)`
  }))
const app = defineLogger().use(defineAuth()).make()

// --- 2. 沙箱交互 DOM ---
const input = Object.assign(document.createElement('web-ui-input'), { value: 'request sent' })
const out = document.createElement('pre')
const render = () => {
  out.textContent = app.authLog(input.value)
}
input.addEventListener('input', render)
render()
document.body.append('message: ', input, out)
```

## 批量聚合调用

`defineBatchEmitter` 在指定延迟窗口内收集通过 `batchEmit(item, delay)` 写入的条目，到期后一次性调用 `onFlushed(items)`。调用 `flush()` 可立即冲刷当前缓冲。

```ts sandbox
import { defineBatchEmitter } from '@greypan/js-kit'

// --- 1. 核心 API 用法 ---
const batches: string[][] = []
const emitter = defineBatchEmitter<string>({
  onFlushed: items => {
    batches.unshift(items)
    render()
  }
}).make()

// --- 2. 沙箱交互 DOM ---
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'glass' = 'glass') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })
const render = () => {
  out.textContent = batches.map((b, i) => `#${batches.length - i}: ${JSON.stringify(b)}`).join('\n') || '(空)'
}
render()
document.body.append(
  btn('Emit click', () => void emitter.batchEmit('click', 300), 'glass'),
  btn('Emit scroll', () => void emitter.batchEmit('scroll', 300), 'glass'),
  btn('Flush', () => emitter.flush(), 'primary'),
  out
)
```

## 批量队列

`defineBatchQueue` 在调度窗口内合并 `enqueue` 条目，并在达到 `maxBatchSize` 时提前触发明批。`mode: 'result'` 要求 `onBatch` 返回与输入等长的结果数组，使每个 `enqueue` 各拿到对应结果；`mode: 'void'` 用于不关心结果的后台任务，错误交给 `onBatchError` 观察。

支持的调度模式为 `immediate`、`microtask`、`macrotask` 和 `delay(ms)`；单次 `enqueue` 可在开启新窗口时覆写调度。`maxInFlight` 限制并发批次数，`pause()`、`resume()` 与 `flush()` 控制排空。`flush()` 等待调用时已接受的全部工作；同步完成的批次会在同一调用栈内排空，且 flush 边界忽略之后的 `pause()` 但不解除暂停状态。不要在消费者内部等待同一队列的 `flush()`：同步调用会抛错，异步自等待可能死锁。

```ts
import { defineBatchQueue } from '@greypan/js-kit'

const queue = defineBatchQueue<number, string>({
  mode: 'result',
  schedule: { mode: 'delay', ms: 50 },
  maxBatchSize: 100,
  maxInFlight: 1,
  onBatch: items => items.map(String)
}).make()

const results = Promise.all([queue.enqueue(1), queue.enqueue(2)])
void results.then(console.log)
```

## 至少一次消费队列

`defineAckQueue` 按 FIFO 顺序逐条消费，只有在 `onConsume` 成功 resolve 后才移出队头条目。如果 `onConsume` 抛错或 reject，该条目会留在队头，等待下次 `resume()` 或 `flush()` 重试。

如果不需要失败保留与重试语义，可以直接使用 `defineQueue`。

```ts sandbox
import { defineAckQueue } from '@greypan/js-kit'

// --- 1. 核心 API 用法 ---
const logs: string[] = []
let seq = 0
const queue = defineAckQueue<string>({
  onConsume: async item => {
    logs.unshift(`consumed: ${item}`)
    render()
  }
}).make()

// --- 2. 沙箱交互 DOM ---
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'glass' | 'danger' = 'glass') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })
const render = () => {
  out.textContent = logs.slice(0, 5).join('\n') || '(待入队)'
}
render()
document.body.append(
  btn('Pause', () => queue.pause(), 'danger'),
  btn('Enqueue', () => void queue.enqueue(`job-${++seq}`), 'primary'),
  btn('Resume', () => void queue.resume(), 'glass'),
  out
)
```

## API

| 导出                                       | 说明                                                                |
| ------------------------------------------ | ------------------------------------------------------------------- |
| `definePlugin(setup)`                      | 创建可组合插件构建器，提供 `.use()` 与 `.make()`                    |
| `PluginMade<T>`                            | 提取插件工厂最终实例类型的工具类型                                  |
| `defineBatchEmitter({ onFlushed })`        | 在延迟窗口内聚合调用，提供 `batchEmit(item, delay)` 与 `flush()`    |
| `defineBatchQueue({ mode, onBatch, ... })` | 支持定时批量、逐项结果或 void 模式、并发上限与 `flush()` 的批量队列 |
| `defineQueue({ onConsume, ... })`          | FIFO 队列，支持 `enqueue`、`pause`、`resume`、`flush` 与可选持久化  |
| `defineAckQueue({ onConsume, ... })`       | 带确认语义的 FIFO 队列，消费失败时保留队头条目等待重试              |
