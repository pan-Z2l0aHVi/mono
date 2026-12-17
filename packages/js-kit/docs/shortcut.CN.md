# shortcut

[English](./shortcut.md) | 简体中文

提供 `safeCall` 封装，用于不会向调用方泄漏同步异常或未捕获 Promise rejection 的 fire-and-forget 调用。

## 示例

### 安全执行同步与异步函数

```ts sandbox
import { safeCall } from '@greypan/js-kit'

// --- 1. 核心 API 用法 ---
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

// --- 2. 沙箱交互 DOM ---
const out = document.createElement('pre')
function pushLog(msg: string) {
  logs.unshift(msg)
  out.textContent = logs.slice(0, 5).join('\n')
}
const btn = (label: string, fn: () => void, variant: 'secondary' | 'danger' = 'secondary') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })

document.body.append(
  btn('触发同步异常', runSyncFail, 'danger'),
  ' ',
  btn('触发异步异常', runAsyncFail, 'secondary'),
  out
)
```

## API

| 函数       | 签名                                                     | 说明                                                                                |
| ---------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `safeCall` | `(fn: () => unknown, options?: SafeCallOptions) => void` | 执行 `fn` 并兜底捕获同步抛错与异步 rejection，可选通过 `options.onError` 接收错误。 |
