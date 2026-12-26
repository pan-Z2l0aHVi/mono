# Tracker

`defineTracker` builds a composable telemetry outbox backed by `localStorage` persistence and `beaconTransport`. Start with the core tracker, then attach only the plugins you need for batching, offline recovery, exit flushing, and page error reporting.

## How plugin composition works

`defineTracker` returns a plugin builder from `@greypan/js-kit`. Chain `.use()` calls to layer behavior on top of the core outbox, then call `.make()` to create the runtime instance.

Plugins connect to the core through controlled internal hooks, so **`.use()` registration order does not matter**:

1. Start with `defineTracker(options)`. It provides core `track()`, `flush()`, `pause()`, `resume()`, `stop(options?)`, and `localStorage` persistence.
2. Attach any combination of `defineBatchTrack()`, `defineOfflineRestore()`, `defineLastWords()`, and `definePageErrors()` in any order. `defineLastWords()` always flushes both the batch buffer and core outbox, and `definePageErrors()` always routes captured errors through the batched pipeline when `defineBatchTrack()` is attached.
3. Call `tracker.stop()` during teardown to cancel timers, release listeners, pause the outbox, and persist any buffered batch items without network requests. Call `await tracker.stop({ flush: true })` to flush pending items before stopping.

## Recommended full setup

Pass a custom `transport` in tests or demos to intercept payloads in memory. Pass a distinct `persistenceKey` when two trackers run on the same origin so their `localStorage` keys (`tracker:queue:<persistenceKey>`) do not collide.

```ts sandbox
import { defineBatchTrack, defineTracker } from '@greypan/browser-kit'

// --- 1. Core API usage ---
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

// --- 2. Sandbox interactive DOM ---
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'glass' = 'glass') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })
const render = () => {
  out.textContent = logs.slice(0, 4).join('\n') || '(idle)'
}
render()
document.body.append(
  btn('Track batch', () => tracker.track({ event: 'page_view', path: '/docs' }), 'glass'),
  btn('Track urgent', () => tracker.track({ event: 'checkout_start' }, 0), 'primary'),
  btn('Flush', () => void tracker.flush(), 'glass'),
  out
)
```

## Minimal setup and custom transport

You do not have to attach all plugins. If you only need persisted delivery with a custom `fetch` client and dynamic error metadata, compose only what you use.

The outbox removes an entry only when `transport` resolves. Throwing or returning a rejected promise keeps the entry in the outbox for the next `resume()` or `flush()`.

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

## Plugin reference

### Core factory: defineTracker

Core outbox plugin. By default it persists queued items to `localStorage` under `tracker:queue:<persistenceKey>` and delivers each item with `beaconTransport`.

- **Default transport (`beaconTransport`).** Calls `navigator.sendBeacon(url, JSON.stringify(data))` first. If the browser rejects the beacon, it falls back to `fetch(url, { method: 'POST', keepalive: true, mode: 'no-cors', body })`. Both send a string body as `text/plain` so cross-origin endpoints do not trigger a CORS preflight.
- **`transform` must be idempotent.** Avoid mutating input objects or generating fresh random IDs inside `transform`.
- **Restricted storage fallback.** If `localStorage` throws `SecurityError` or quota errors, the tracker switches to memory-only mode instead of failing `track()`.
- **Lifecycle `stop(options?)`.** Default `stop()` synchronously cancels batch timers, releases listeners, pauses the queue, and freezes persistence after persisting buffered items (zero network requests). `await stop({ flush: true })` flushes buffered and queued items before pausing and freezing persistence.

| Option               | Type                                      | Default           | Description                                                   |
| -------------------- | ----------------------------------------- | ----------------- | ------------------------------------------------------------- |
| `url`                | `string`                                  | Required          | Collector endpoint URL used by `beaconTransport`              |
| `transform`          | `(data: object) => object`                | Identity          | Pure payload transform applied before send                    |
| `transport`          | `(item: object) => Promise<void> \| void` | `beaconTransport` | Custom delivery function; reject to retain the item for retry |
| `persistenceKey`     | `string`                                  | `options.url`     | Stable `localStorage` key suffix to isolate multiple trackers |
| `disablePersistence` | `boolean`                                 | `false`           | Keep the outbox in memory only                                |

### Batching plugin: defineBatchTrack

Aggregates calls to `track(data, batchDelay?)` into arrays and sends them as a single payload after `batchDelay` ms.

- Always sends an array (`object[]`) to the core tracker for batched items, even for a single item, so your collector receives one consistent shape.
- Pre-serializes items in $O(N)$ to isolate unserializable entries (`Circular` / `BigInt`) via `onDrop` without losing valid sibling events, and chunks linearly by both `maxChunkItems` and `maxChunkKB`.
- A single item larger than `maxChunkKB` is still sent best-effort by default; set `dropOversized: true` to drop it and trigger `onDrop`.
- Pass `batchDelay <= 0` on a specific `track(data, 0)` call to skip batching and send the bare object immediately.

| Option              | Type                                                                      | Default     | Description                                                                                   |
| ------------------- | ------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------- |
| `defaultBatchDelay` | `number`                                                                  | `500`       | Wait window in milliseconds before flushing a batch                                           |
| `maxChunkKB`        | `number`                                                                  | `64`        | Target payload cap per transport chunk in KB (matches `sendBeacon` / `keepalive` 64 KB limit) |
| `maxChunkItems`     | `number`                                                                  | `2000`      | Maximum number of items per transport chunk                                                   |
| `dropOversized`     | `boolean`                                                                 | `false`     | Drop single items exceeding `maxChunkKB` instead of best-effort delivery                      |
| `onDrop`            | `(item: object, reason: 'unserializable' \| 'oversized', error?) => void` | `undefined` | Callback invoked when an item is dropped                                                      |

### Offline restore plugin: defineOfflineRestore

Listens to `window` `offline` and `online` events. It pauses the outbox immediately if `navigator.onLine` is `false` at startup or when `offline` fires, and calls `resume()` when `online` fires. In SSR environments it becomes a no-op.

### Page exit flush plugin: defineLastWords

Listens to `beforeunload`, `pagehide`, and `document` `visibilitychange` (`hidden`) and triggers a best-effort `flush()` once per hide cycle. When the page becomes visible again, the guard resets so the next hide flushes again.

### Page error plugin: definePageErrors

Captures uncaught `window` `error` events and `unhandledrejection` events and forwards them through `ctx.track()`. It includes a synchronous re-entrancy guard and does not intercept resource load failures, `console.error`, or framework-handled errors.

| Option             | Type                       | Default     | Description                                                                        |
| ------------------ | -------------------------- | ----------- | ---------------------------------------------------------------------------------- |
| `maxErrors`        | `number`                   | `20`        | Maximum errors reported during the page lifetime                                   |
| `dedupeWindowMs`   | `number`                   | `5000`      | Suppress identical error signatures within this window (`<= 0` disables)           |
| `maxMessageLength` | `number`                   | `1000`      | Maximum character length for `error.message`                                       |
| `maxStackLength`   | `number`                   | `8000`      | Maximum character length for `error.stack`                                         |
| `metadata`         | `object \| (() => object)` | `undefined` | Extra context merged flat into `payload`; never overwrites `payload.error` or root |

Reported error events align with the analytics envelope `{ event, timestamp, payload }`:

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
