# timer

[English](./timer.md) | 简体中文

时间控制工具：提供支持 `leading`/`trailing`/`both` 的 `debounce`、暂停时保留剩余周期的 `defineControllableInterval`，以及防闪烁延迟显隐控制器 `createDelayedVisibility`。

## 示例

### 防抖与可控定时器

```ts sandbox
import { debounce, defineControllableInterval } from '@greypan/js-kit'

// --- 1. 核心 API 用法 ---
let ticks = 0
let debouncedCount = 0
const debounced = debounce(
  (v: string) => {
    debouncedCount += 1
    render(`debounced: "${v}"`)
  },
  { waitMs: 350, timing: 'trailing' }
)

const timer = defineControllableInterval({
  callback: () => {
    ticks += 1
    render()
  },
  interval: 800
}).make()

// --- 2. 沙箱交互 DOM ---
const input = Object.assign(document.createElement('web-ui-input'), { placeholder: '输入观察防抖', value: '' })
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'secondary' | 'glass' | 'danger' = 'secondary') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })

function render(extra = '') {
  out.textContent = `ticks=${ticks} debouncedCount=${debouncedCount} ${extra}`
}

input.addEventListener('input', () => debounced.call(input.value))
render()
document.body.append(
  '防抖: ',
  input,
  ' ',
  btn('Start', () => timer.start(), 'primary'),
  btn('Pause', () => timer.pause(), 'secondary'),
  btn('Resume', () => timer.resume(), 'glass'),
  btn('Stop', () => timer.stop(), 'danger'),
  out
)
```

## API

| 导出                                                 | 说明                                                                                                                                                                                                                                                      |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `debounce(func, options)`                            | 返回包含 `.call()`、`.cancel()`、`.flush()`、`.isPending` 与 `.cachedValue` 的防抖控制器。`options` 支持 `waitMs`、`maxWaitMs`（小于 `waitMs` 时抛错；`timing: 'leading'` 不可传）与 `timing`（`'trailing' \| 'leading' \| 'both'`，默认 `'trailing'`）。 |
| `defineControllableInterval({ callback, interval })` | 可组合定时器插件，提供 `start()`、`pause()`、`resume()`、`stop()` 与 `tick(delay)`。                                                                                                                                                                      |
| `createDelayedVisibility(options?)`                  | 防闪烁延迟显隐控制器（默认 `showDelay: 250`、`minVisible: 300`，支持可选 `clock`），提供 `start()`、`done()`、`fail()`、`subscribe()`、`getSnapshot()` 与幂等 `dispose()`。                                                                               |
