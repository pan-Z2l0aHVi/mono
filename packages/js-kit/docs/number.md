# number

English | [简体中文](./number.CN.md)

Numeric helpers for clamping values into a range and formatting byte counts into human-readable file sizes.

## Examples

### Clamp and format file size

```ts sandbox
import { clamp, formatFileSize } from '@greypan/js-kit'

// --- 1. Core API usage ---
function computeMetrics(val: number, min: number, max: number, bytes: number) {
  return {
    clamped: clamp(val, min, max),
    size: formatFileSize(bytes, 2)
  }
}

// --- 2. Sandbox interactive DOM ---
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

| Function         | Signature                                           | Description                                                                         |
| ---------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `clamp`          | `(val: number, min: number, max: number) => number` | Clamps `val` to `[min, max]`, automatically swapping bounds if `min > max`.         |
| `formatFileSize` | `(bytes: number, decimals?: number) => string`      | Formats a byte count into `B` / `KB` / `MB` / `GB` / `TB` (default `decimals = 2`). |
