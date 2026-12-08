# DOM

SSR-safe helpers for reading the current viewport dimensions and root document scroll offsets.

## Viewport size and root scroll offsets

`getViewportSize()`, `getRootScrollTop()`, and `getRootScrollLeft()` safely return zeros when `window` or `document` is unavailable.

```ts sandbox
import { getRootScrollLeft, getRootScrollTop, getViewportSize } from '@greypan/browser-kit'

// --- 1. Core API usage ---
function readMetrics() {
  return {
    viewport: getViewportSize(),
    rootScroll: { top: getRootScrollTop(), left: getRootScrollLeft() }
  }
}

// --- 2. Sandbox interactive DOM ---
const scroller = Object.assign(document.createElement('div'), {
  style: 'height:96px;overflow:auto;border:1px solid currentColor;padding:6px;margin-bottom:8px'
})
scroller.innerHTML = '<div style="height:240px">Scroll inside this box to observe scrollTop / scrollLeft</div>'
const out = document.createElement('pre')

const render = () => {
  const m = readMetrics()
  out.textContent = `viewport=${m.viewport.width}x${m.viewport.height} root=(${m.rootScroll.top},${m.rootScroll.left}) box=(${Math.round(scroller.scrollTop)},${Math.round(scroller.scrollLeft)})`
}

scroller.addEventListener('scroll', render)
window.addEventListener('resize', render)
render()
document.body.append(scroller, out)
```

## API

| Function              | Return type                         | Description                                                       |
| --------------------- | ----------------------------------- | ----------------------------------------------------------------- |
| `getViewportSize()`   | `{ width: number; height: number }` | Current `window.innerWidth` / `window.innerHeight` (zeros in SSR) |
| `getRootScrollTop()`  | `number`                            | Current vertical scroll offset of the root document               |
| `getRootScrollLeft()` | `number`                            | Current horizontal scroll offset of the root document             |
