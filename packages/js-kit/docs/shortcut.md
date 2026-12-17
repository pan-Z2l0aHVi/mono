# shortcut

English | [简体中文](./shortcut.CN.md)

Provides `safeCall` for fire-and-forget synchronous or asynchronous invocations that must never leak uncaught errors or unhandled promise rejections.

## Examples

### Safe fire-and-forget execution

```ts sandbox
import { safeCall } from '@greypan/js-kit'

// --- 1. Core API usage ---
const logs: string[] = []
const runSyncFail = () =>
  safeCall(
    () => {
      throw new Error('sync boom')
    },
    { onError: e => pushLog(`[sync] ${String(e)}`) }
  )

const runAsyncFail = () =>
  safeCall(async () => Promise.reject(new Error('async boom')), {
    onError: e => pushLog(`[async] ${String(e)}`)
  })

// --- 2. Sandbox interactive DOM ---
const out = document.createElement('pre')
function pushLog(msg: string) {
  logs.unshift(msg)
  out.textContent = logs.slice(0, 5).join('\n')
}
const btn = (label: string, fn: () => void, variant: 'secondary' | 'danger' = 'secondary') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })

document.body.append(
  btn('Trigger sync error', runSyncFail, 'danger'),
  ' ',
  btn('Trigger async error', runAsyncFail, 'secondary'),
  out
)
```

## API

| Function   | Signature                                                | Description                                                                                                             |
| ---------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `safeCall` | `(fn: () => unknown, options?: SafeCallOptions) => void` | Invokes `fn` and catches both synchronous throws and async rejections, optionally forwarding them to `options.onError`. |
