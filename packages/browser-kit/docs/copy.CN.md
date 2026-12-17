# copy

[English](./copy.md) | 简体中文

跨浏览器剪贴板复制工具，支持纯文本与 `Blob` 输入，内置完整降级链。

## 示例

### 复制文本或 Blob

```ts sandbox
import { copyToClipboard } from '@greypan/browser-kit'

// --- 1. 核心 API 用法 ---
async function copyText(text: string) {
  await copyToClipboard(text)
}

// --- 2. 沙箱交互 DOM ---
const input = Object.assign(document.createElement('web-ui-input'), {
  value: 'Hello from @greypan/browser-kit',
  placeholder: '待复制文本',
  clearable: true
})
input.style.setProperty('--wui-input-width', 'min(100%, 300px)')
const btn = Object.assign(document.createElement('web-ui-button'), {
  textContent: '复制文本',
  variant: 'primary' as const
})
const status = document.createElement('pre')

btn.addEventListener('click', async () => {
  try {
    await copyText(input.value)
    status.textContent = `已复制: "${input.value}"`
  } catch (e) {
    status.textContent = `复制失败: ${e instanceof Error ? e.message : String(e)}`
  }
})
document.body.append('文本: ', input, ' ', btn, status)
```

## API

| 函数              | 签名                                                                | 说明                             |
| ----------------- | ------------------------------------------------------------------- | -------------------------------- |
| `copyToClipboard` | `(content: string \| Blob, options?: CopyOptions) => Promise<void>` | 将文本或 `Blob` 写入系统剪贴板。 |

| 选项     | 类型      | 默认值         | 说明                                                           |
| -------- | --------- | -------------- | -------------------------------------------------------------- |
| `format` | `string`  | `'text/plain'` | 剪贴板 MIME 类型（传入 `Blob` 且未指定时自动取 `Blob.type`）。 |
| `debug`  | `boolean` | `false`        | 开启后在控制台输出复制失败诊断信息。                           |
