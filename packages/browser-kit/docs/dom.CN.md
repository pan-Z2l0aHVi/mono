# DOM 工具

提供 SSR 安全的视口尺寸与根文档滚动位置读取函数。

## 视口尺寸与根文档滚动偏移

`getViewportSize()`、`getRootScrollTop()` 与 `getRootScrollLeft()` 在无 `window` 或 `document` 环境下均安全返回 `0`。

```ts sandbox
import { getRootScrollLeft, getRootScrollTop, getViewportSize } from '@greypan/browser-kit'

// --- 1. 核心 API 用法 ---
function readMetrics() {
  return {
    viewport: getViewportSize(),
    rootScroll: { top: getRootScrollTop(), left: getRootScrollLeft() }
  }
}

// --- 2. 沙箱交互 DOM ---
const scroller = Object.assign(document.createElement('div'), {
  style: 'height:96px;overflow:auto;border:1px solid currentColor;padding:6px;margin-bottom:8px'
})
scroller.innerHTML = '<div style="height:240px">在此容器内滚动以观察局部 scrollTop / scrollLeft</div>'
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

| 函数                  | 返回值                              | 说明                                                 |
| --------------------- | ----------------------------------- | ---------------------------------------------------- |
| `getViewportSize()`   | `{ width: number; height: number }` | 当前视口宽高（SSR 下返回 `{ width: 0, height: 0 }`） |
| `getRootScrollTop()`  | `number`                            | 根文档纵向滚动偏移量                                 |
| `getRootScrollLeft()` | `number`                            | 根文档横向滚动偏移量                                 |
