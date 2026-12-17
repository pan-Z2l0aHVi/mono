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
