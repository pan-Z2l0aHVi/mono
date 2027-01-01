// jsdom 不实现 window.scrollTo 与 HTMLCanvasElement#getContext，默认会向 stderr 输出 Not implemented 噪声。
// 这里仅挂在 jsdom project（不影响 browser project 的真实 Chromium 实现），真实渲染与滚动由浏览器测试覆盖。
Object.defineProperty(window, 'scrollTo', {
  configurable: true,
  writable: true,
  value: () => {}
})

if (typeof HTMLCanvasElement !== 'undefined') {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    writable: true,
    value: () => null
  })
}
