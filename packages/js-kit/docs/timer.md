# Timer

English | [简体中文](./timer.CN.md)

Timing utilities: `debounce` with leading/trailing/both timing control, `defineControllableInterval` with remaining-time pause/resume preservation, and `createDelayedVisibility` for anti-flicker delayed visibility state.

## Examples

### Debounce and controllable interval

```ts sandbox
import { debounce, defineControllableInterval } from '@greypan/js-kit'

// --- 1. Core API usage ---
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

// --- 2. Sandbox interactive DOM ---
const input = Object.assign(document.createElement('web-ui-input'), { placeholder: 'Type to test debounce', value: '' })
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'secondary' | 'glass' | 'danger' = 'secondary') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })

function render(extra = '') {
  out.textContent = `ticks=${ticks} debouncedCount=${debouncedCount} ${extra}`
}

input.addEventListener('input', () => debounced.call(input.value))
render()
document.body.append(
  'debounce: ',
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

| Export                                               | Description                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `debounce(func, options)`                            | Returns a debouncer with `.call()`, `.cancel()`, `.flush()`, `.isPending`, and `.cachedValue`. `options` accepts `waitMs`, `maxWaitMs` (throws if `< waitMs`; disallowed when `timing: 'leading'`), and `timing` (`'trailing' \| 'leading' \| 'both'`, default `'trailing'`). |
| `defineControllableInterval({ callback, interval })` | Composable plugin providing `start()`, `pause()`, `resume()`, `stop()`, and `tick(delay)`.                                                                                                                                                                                    |
| `createDelayedVisibility(options?)`                  | Anti-flicker delayed visibility controller (default `showDelay: 250`, `minVisible: 300`, optional `clock`) with `start()`, `done()`, `fail()`, `subscribe()`, `getSnapshot()`, and idempotent `dispose()`.                                                                    |
