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
