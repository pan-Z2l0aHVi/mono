import type { WindowVirtualizer } from 'virtua/vue'
import { computed, onActivated, onBeforeUnmount, onDeactivated, ref, type Ref, watch } from 'vue'

import { useEditorFocusRestore } from '@/composables/use-editor-focus-restore'
import type { ResourceView } from '@/stores/library'

export interface UseResourceListViewportOptions {
  rowsRef: Ref<HTMLElement | null>
  listSizerRef: Ref<HTMLElement | null>
  virtualizerRef: Ref<InstanceType<typeof WindowVirtualizer> | null>
  resources: () => ResourceView[]
  editingNameKey: () => string | null
  /** 列表上方 header 高度：高度变化会推动列表整体下移而 sizer 自身尺寸不变，需触发 listOffset 重测。 */
  headerHeight?: () => number
}

export function useResourceListViewport(options: UseResourceListViewportOptions) {
  const { rowsRef, listSizerRef, virtualizerRef } = options

  /*
   * 列表包裹层距文档顶部的距离。virtua 的 WindowVirtualizer 自己沿 offsetParent 链量出它到
   * 文档顶的 baseOffset，内部换算不需要外喂；这一份是给本组件自己的 scrollIndexIntoView
   * 把「列表内偏移」换算成文档坐标用的。
   *
   * 量的是 getBoundingClientRect().top 加当前 window.scrollY——rect.top 是视口坐标，
   * 文档坐标要加上已经滚过的那一段。纯滚动时 rect.top 与 scrollY 等量反相变化、和值恒定，
   * 因此仅监听 ResizeObserver、window resize 以及上方 headerHeight 变化，不在 scroll 热路径上重复读几何。
   */
  const listOffset = ref(0)
  // 懒建：模块顶层 new ResizeObserver 会早于测试的 stubLayout 执行，那一刻 jsdom 还没有这个全局。
  let listOffsetObserver: ResizeObserver | null = null

  function measureListOffset() {
    const sizer = listSizerRef.value
    if (!sizer) {
      listOffset.value = 0
      return
    }
    listOffset.value = Math.max(sizer.getBoundingClientRect().top + window.scrollY, 0)
  }

  let listOffsetFrame = 0
  function scheduleListOffsetMeasure() {
    if (listOffsetFrame) return
    listOffsetFrame = requestAnimationFrame(() => {
      listOffsetFrame = 0
      measureListOffset()
    })
  }

  watch(listSizerRef, (sizer, previous) => {
    if (previous && listOffsetObserver) listOffsetObserver.unobserve(previous)
    if (!sizer) {
      window.removeEventListener('resize', scheduleListOffsetMeasure)
      return
    }
    listOffsetObserver ??= new ResizeObserver(scheduleListOffsetMeasure)
    listOffsetObserver.observe(sizer)
    window.addEventListener('resize', scheduleListOffsetMeasure)
    measureListOffset()
  })

  if (options.headerHeight) {
    watch(options.headerHeight, () => {
      if (listSizerRef.value) scheduleListOffsetMeasure()
    })
  }

  onBeforeUnmount(() => {
    listOffsetObserver?.disconnect()
    listOffsetObserver = null
    window.removeEventListener('resize', scheduleListOffsetMeasure)
    if (listOffsetFrame) cancelAnimationFrame(listOffsetFrame)
  })

  /*
   * 编辑中的行要被钉在视口里（见下方 clampEditingRowIntoView）。
   */
  const editingIndex = computed(() => {
    const key = options.editingNameKey()
    return key ? options.resources().findIndex(resource => resource.id === key) : -1
  })

  /*
   * 把一个下标滚动到视口里，只在越界时把边界收到刚好装得下这一行；已在视口内则一个字节都不动。
   * 替代 virtua 的 scrollToIndex(align:'nearest')：本列表上方有 sticky header（baseOffset > 0），
   * virtua 内部比较未含 baseOffset 会误判并把页面拽到行首，因此按文档坐标自行计算。
   */
  function scrollIndexIntoView(index: number) {
    const virtualizer = virtualizerRef.value
    if (!virtualizer || index < 0) return
    const viewport = window.innerHeight
    if (!viewport) return
    const top = listOffset.value + virtualizer.getItemOffset(index)
    const bottom = top + virtualizer.getItemSize(index)
    const maxScrollY = Math.max(document.documentElement.scrollHeight - viewport, 0)
    if (window.scrollY > top) {
      window.scrollTo({ top: Math.min(top, maxScrollY) })
    } else if (window.scrollY + viewport < bottom) {
      window.scrollTo({ top: Math.min(bottom - viewport, maxScrollY) })
    }
  }

  function clampEditingRowIntoView() {
    scrollIndexIntoView(editingIndex.value)
  }

  useEditorFocusRestore(options.editingNameKey, {
    // 焦点仍在该行的名字编辑器里才归还给行宿主；target 只在 rowsRef 内部查找，天然要求行还在渲染窗内。
    heldFocus: key => {
      const active = document.activeElement
      if (!(active instanceof Element) || active.tagName !== 'WEB-UI-EDITABLE-TEXT') return false
      return active.closest<HTMLElement>('[data-resource-row]')?.dataset.resourceId === key
    },
    target: key => rowsRef.value?.querySelector<HTMLElement>(`[data-resource-id="${key}"]`),
    selector: ''
  })

  let isViewportActive = true
  let clampScrollBound = false
  function syncClampScrollListener(active: boolean) {
    if (active && !clampScrollBound) {
      window.addEventListener('scroll', clampEditingRowIntoView, { passive: true })
      clampScrollBound = true
    } else if (!active && clampScrollBound) {
      window.removeEventListener('scroll', clampEditingRowIntoView)
      clampScrollBound = false
    }
  }

  watch(
    editingIndex,
    index => {
      syncClampScrollListener(isViewportActive && index >= 0)
      if (isViewportActive) clampEditingRowIntoView()
    },
    { immediate: true }
  )
  watch(
    rowsRef,
    () => {
      if (isViewportActive) clampEditingRowIntoView()
    },
    { immediate: true }
  )
  onActivated(() => {
    isViewportActive = true
    syncClampScrollListener(editingIndex.value >= 0)
  })
  onDeactivated(() => {
    isViewportActive = false
    syncClampScrollListener(false)
  })
  onBeforeUnmount(() => {
    isViewportActive = false
    syncClampScrollListener(false)
  })

  return {
    scrollIndexIntoView
  }
}
