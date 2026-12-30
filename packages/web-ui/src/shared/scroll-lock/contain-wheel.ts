/**
 * 阻止滚轮事件在可滚动容器到达顶部/底部或无溢出时继续穿透到外层滚动容器。
 * CSS `overscroll-behavior: contain` 在部分内核（如 macOS WKWebView 惯性滚轮）下
 * 仍可能将边界剩余量链式传递给祖先滚动容器。
 */
export function containWheelScroll(scrollEl: HTMLElement): (event: WheelEvent) => void {
  return (event: WheelEvent) => {
    if (event.ctrlKey) return
    const { deltaX, deltaY } = event
    if (deltaX === 0 && deltaY === 0) return

    const canScrollY = scrollEl.scrollHeight > scrollEl.clientHeight + 1
    const canScrollX = scrollEl.scrollWidth > scrollEl.clientWidth + 1

    if (deltaY !== 0 && Math.abs(deltaY) >= Math.abs(deltaX)) {
      if (!canScrollY) {
        event.preventDefault()
        return
      }
      const maxScrollTop = scrollEl.scrollHeight - scrollEl.clientHeight
      if (deltaY < 0 && scrollEl.scrollTop <= 0) {
        event.preventDefault()
        return
      }
      if (deltaY > 0 && scrollEl.scrollTop >= maxScrollTop - 1) {
        event.preventDefault()
        return
      }
      if (event.deltaMode === WheelEvent.DOM_DELTA_PIXEL) {
        if (deltaY < 0 && scrollEl.scrollTop + deltaY < 0) {
          scrollEl.scrollTop = 0
          event.preventDefault()
          return
        }
        if (deltaY > 0 && scrollEl.scrollTop + deltaY > maxScrollTop) {
          scrollEl.scrollTop = maxScrollTop
          event.preventDefault()
        }
      }
      return
    }

    if (deltaX !== 0 && !canScrollX) {
      event.preventDefault()
    }
  }
}

export function bindWheelScrollContainment(scrollEl: HTMLElement): () => void {
  const handler = containWheelScroll(scrollEl)
  scrollEl.addEventListener('wheel', handler, { passive: false })
  return () => {
    scrollEl.removeEventListener('wheel', handler)
  }
}
