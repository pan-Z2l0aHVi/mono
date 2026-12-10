# 事件简写

`on` 与 `off` 是面向 `Window` 和 `Document` 的强类型 `addEventListener` / `removeEventListener` 封装，自动根据 `WindowEventMap` 与 `DocumentEventMap` 推导事件参数类型。

## 强类型全局事件监听

注册带完整事件类型推导的监听器，并在适当时机通过 `off`（或 `AbortSignal`）解绑。

```ts sandbox
import { off, on } from '@greypan/browser-kit'

// --- 1. 核心 API 用法 ---
const logs: string[] = []
const handleKeydown = (event: KeyboardEvent) => {
  logs.unshift(`key=${event.key} code=${event.code}`)
  out.textContent = logs.slice(0, 5).join('\n')
}
on(window, 'keydown', handleKeydown)

// --- 2. 沙箱交互 DOM ---
const pad = Object.assign(document.createElement('div'), {
  tabIndex: 0,
  textContent: '点击此处聚焦后按任意键（支持解绑测试）',
  className:
    'mb-2 rounded-lg border border-dashed border-(--wui-color-border) px-3 py-2 text-xs text-(--wui-color-text-secondary)'
})
const btn = Object.assign(document.createElement('web-ui-button'), { textContent: '解绑监听' })
const out = document.createElement('pre')
btn.addEventListener('click', () => {
  off(window, 'keydown', handleKeydown)
  out.textContent = '已解绑 window keydown 监听'
})
document.body.append(pad, btn, out)
```

## API

| 函数  | 签名                                                             | 说明                                    |
| ----- | ---------------------------------------------------------------- | --------------------------------------- |
| `on`  | `(target: Window \| Document, type, listener, options?) => void` | 带类型推导的 `addEventListener` 封装    |
| `off` | `(target: Window \| Document, type, listener, options?) => void` | 带类型推导的 `removeEventListener` 封装 |
