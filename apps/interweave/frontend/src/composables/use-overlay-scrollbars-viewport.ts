import type { OverlayScrollbars } from 'overlayscrollbars'
import { ref } from 'vue'

/**
 * 为「OverlayScrollbarsComponent + virtua Virtualizer」组合提供 viewport 引用：
 * OverlayScrollbars 初始化时将真实滚动视口交还给 Virtualizer 的 `scroll-ref`。
 */
export function useOverlayScrollbarsViewport() {
  const viewport = ref<HTMLElement | undefined>(undefined)

  function onInitialized(instance: OverlayScrollbars) {
    viewport.value = instance.elements().viewport
  }

  function onDestroyed() {
    viewport.value = undefined
  }

  return {
    viewport,
    onInitialized,
    onDestroyed
  }
}
