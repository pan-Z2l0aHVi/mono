# number

[English](./number.md) | 简体中文

提供数值范围夹逼与字节数可读格式化工具函数。

## 示例

### 范围夹逼与文件大小格式化

```ts sandbox
import { clamp, formatFileSize } from '@greypan/js-kit'

// --- 1. 核心 API 用法 ---
function computeMetrics(val: number, min: number, max: number, bytes: number) {
  return {
    clamped: clamp(val, min, max),
    size: formatFileSize(bytes, 2)
  }
}

// --- 2. 沙箱交互 DOM ---
const valInput = Object.assign(document.createElement('web-ui-input'), { type: 'number', value: '120' })
const bytesInput = Object.assign(document.createElement('web-ui-input'), { type: 'number', value: '1572864' })
const output = document.createElement('pre')

function render() {
  const res = computeMetrics(Number(valInput.value), 0, 100, Number(bytesInput.value))
  output.textContent = `clamp(val, 0, 100) => ${res.clamped}\nformatFileSize(bytes, 2) => ${res.size}`
}

valInput.addEventListener('input', render)
bytesInput.addEventListener('input', render)
render()
document.body.append('val: ', valInput, ' bytes: ', bytesInput, output)
```

## API

| 函数             | 签名                                                | 说明                                                                    |
| ---------------- | --------------------------------------------------- | ----------------------------------------------------------------------- |
| `clamp`          | `(val: number, min: number, max: number) => number` | 将 `val` 限制在 `[min, max]` 范围内；若 `min > max` 会自动交换上下界。  |
| `formatFileSize` | `(bytes: number, decimals?: number) => string`      | 将字节数格式化为 `B` / `KB` / `MB` / `GB` / `TB`（默认保留 2 位小数）。 |
