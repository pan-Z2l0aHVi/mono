# Plugin System

`definePlugin` provides a typed, zero-dependency plugin builder used across `@greypan/js-kit` and `@greypan/browser-kit`. This module also includes four ready-to-use plugins built on top of it: `defineBatchEmitter`, `defineBatchQueue`, `defineQueue`, and `defineAckQueue`.

## Composing plugins

Pass a setup function `(ctx) => exports` to `definePlugin`. Each `.use()` call merges the new plugin's exports onto the accumulated `ctx`, and `.make()` executes the chain once to return the final object.

- **Overriding methods.** If a later plugin returns a property with the same name as an earlier one, it overrides that property on the final instance while still able to call the previous implementation through `ctx`.
- **Typing the final instance.** Use `PluginMade<typeof defineMyPlugin>` to extract the concrete return type of a plugin factory.

```ts sandbox
import { definePlugin } from '@greypan/js-kit'

// --- 1. Core API usage ---
const defineLogger = () => definePlugin(() => ({ log: (msg: string) => `[log] ${msg}` }))
const defineAuth = () =>
  definePlugin((ctx: { log: (msg: string) => string }) => ({
    authLog: (msg: string) => `${ctx.log(msg)} (token: demo)`
  }))
const app = defineLogger().use(defineAuth()).make()

// --- 2. Sandbox interactive DOM ---
const input = Object.assign(document.createElement('web-ui-input'), { value: 'request sent' })
const out = document.createElement('pre')
const render = () => {
  out.textContent = app.authLog(input.value)
}
input.addEventListener('input', render)
render()
document.body.append('message: ', input, out)
```

## Batching calls

`defineBatchEmitter` collects items emitted via `batchEmit(item, delay)` and invokes `onFlushed(items)` once the delay window elapses. Call `flush()` to drain buffered items immediately.

```ts sandbox
import { defineBatchEmitter } from '@greypan/js-kit'

// --- 1. Core API usage ---
const batches: string[][] = []
const emitter = defineBatchEmitter<string>({
  onFlushed: items => {
    batches.unshift(items)
    render()
  }
}).make()

// --- 2. Sandbox interactive DOM ---
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'glass' = 'glass') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })
const render = () => {
  out.textContent = batches.map((b, i) => `#${batches.length - i}: ${JSON.stringify(b)}`).join('\n') || '(empty)'
}
render()
document.body.append(
  btn('Emit click', () => void emitter.batchEmit('click', 300), 'glass'),
  btn('Emit scroll', () => void emitter.batchEmit('scroll', 300), 'glass'),
  btn('Flush', () => emitter.flush(), 'primary'),
  out
)
```

## Batch queues

`defineBatchQueue` coalesces `enqueue` calls within a schedule window and starts a batch early when `maxBatchSize` is reached. Use `mode: 'result'` when `onBatch` returns an array aligned with the input so every `enqueue` resolves with its own result; use `mode: 'void'` for fire-and-forget work where errors go to `onBatchError`.

Supported schedules are `immediate`, `microtask`, `macrotask`, and `delay(ms)`. Each `enqueue` can override the schedule for a new window. `maxInFlight` limits concurrent batches, while `pause()`, `resume()`, and `flush()` control draining. `flush()` waits for all work accepted at call time; batches that complete synchronously drain within the same call stack, and a flush boundary ignores later `pause()` calls without clearing the paused state. Do not wait for the same queue's `flush()` from inside its consumer: synchronous calls throw, and asynchronous self-waits can deadlock.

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

## At-least-once delivery queue

`defineAckQueue` consumes items in FIFO order and removes the head item only after `onConsume` resolves. If `onConsume` throws or rejects, the item stays at the head of the queue so a later `resume()` or `flush()` can retry it.

Use `defineQueue` instead when you want fire-and-forget FIFO draining without retaining failed items.

```ts sandbox
import { defineAckQueue } from '@greypan/js-kit'

// --- 1. Core API usage ---
const logs: string[] = []
let seq = 0
const queue = defineAckQueue<string>({
  onConsume: async item => {
    logs.unshift(`consumed: ${item}`)
    render()
  }
}).make()

// --- 2. Sandbox interactive DOM ---
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'glass' | 'danger' = 'glass') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })
const render = () => {
  out.textContent = logs.slice(0, 5).join('\n') || '(pending)'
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

| Export                                     | Description                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `definePlugin(setup)`                      | Create a composable plugin builder with `.use()` and `.make()`                              |
| `PluginMade<T>`                            | Utility type that extracts the instance type produced by a plugin factory                   |
| `defineBatchEmitter({ onFlushed })`        | Coalesce calls over a delay window with `batchEmit(item, delay)` and `flush()`              |
| `defineBatchQueue({ mode, onBatch, ... })` | Scheduled batch queue with per-item results or void mode, concurrency limits, and `flush()` |
| `defineQueue({ onConsume, ... })`          | FIFO queue with `enqueue`, `pause`, `resume`, `flush`, and optional persistence             |
| `defineAckQueue({ onConsume, ... })`       | Acknowledged FIFO queue that retains items on `onConsume` rejection until retried           |
