import { type ComputedRef, nextTick, onBeforeUnmount, type Ref } from 'vue'

import { isPrimaryModifier } from '@/services/runtime'
import type { ResourceView } from '@/stores/library'
import { hasActiveTextSelection } from '@/utils/library/presentation'

import { FocusNavigator, rowFocusTarget } from './focus-navigator'

const ROW_NAVIGATION_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End'])

/*
 * 容器自己也是 tab stop，所以键盘用户能停在「整个列表」这一层。进列表的键位里带
 * ContextMenu：焦点在容器上时先交给行，事件继续冒泡到宿主后 menu 既锚在行上、也讲这一行的事；
 * 方向键（ArrowDown / ArrowUp / Home / End）则直接激活并聚焦对应列表项。
 */
const ENTER_LIST_KEYS = new Set(['Enter', ' ', 'ContextMenu'])

export interface UseResourceListKeyboardOptions {
  rowsRef: Ref<HTMLElement | null>
  resources: () => ResourceView[]
  activeResourceId: () => string | null
  selectionMode: () => boolean
  checkedSet: ComputedRef<Set<string>>
  scrollIndexIntoView: (index: number) => void
  onActivate: (resource: ResourceView) => void
  onSelect: (resource: ResourceView) => void
  onThumbnailPreview?: (resource: ResourceView) => void
  onSelectAll: () => void
  onExitSelection: () => void
  onCopy: (resource: ResourceView) => void
}

function isThumbnailPreviewable(resource: ResourceView): boolean {
  return resource.kind === 'image' && resource.available && Boolean(resource.preferred?.mediaUrl)
}

export function useResourceListKeyboard(options: UseResourceListKeyboardOptions) {
  const { rowsRef, checkedSet, scrollIndexIntoView } = options

  function rowElementAt(index: number) {
    const container = rowsRef.value
    return container?.querySelector<HTMLElement>(`[data-resource-index="${index}"]`) ?? null
  }

  function indexOfRow(row: HTMLElement) {
    const raw = row.dataset.resourceIndex
    if (raw === undefined) return -1
    const index = Number(raw)
    return Number.isInteger(index) ? index : -1
  }

  function resourceForRow(row: HTMLElement) {
    const id = row.dataset.resourceId
    return id ? (options.resources().find(resource => resource.id === id) ?? null) : null
  }

  const navigator = new FocusNavigator({
    resourceAt: index => options.resources()[index] ?? null,
    activate: resource => options.onActivate(resource),
    afterRender: () => nextTick(),
    scrollIndexIntoView,
    rowElementAt
  })

  function focusNearest(index: number) {
    const list = options.resources()
    if (list.length) void navigator.navigateToIndex(Math.min(Math.max(index, 0), list.length - 1))
    else rowsRef.value?.focus()
  }

  function enterList(event: KeyboardEvent) {
    if (ROW_NAVIGATION_KEYS.has(event.key)) {
      const list = options.resources()
      if (!list.length) return
      const lastIndex = list.length - 1
      const active = list.findIndex(resource => resource.id === options.activeResourceId())
      const targetIndex =
        active >= 0
          ? rowFocusTarget(event.key, active, lastIndex)
          : event.key === 'ArrowUp' || event.key === 'End'
            ? lastIndex
            : 0
      event.preventDefault()
      void (active >= 0 && targetIndex === active
        ? navigator.focusIndex(active)
        : navigator.navigateToIndex(targetIndex))
      return
    }
    if (!ENTER_LIST_KEYS.has(event.key)) return
    if (event.key === ' ' && event.shiftKey) return
    const list = options.resources()
    if (!list.length) return
    const active = list.findIndex(resource => resource.id === options.activeResourceId())
    event.preventDefault()
    void (active >= 0 ? navigator.focusIndex(active) : navigator.navigateToIndex(0))
  }

  function moveRowFocus(event: KeyboardEvent, row: HTMLElement) {
    const index = indexOfRow(row)
    if (index < 0) return
    const next = rowFocusTarget(event.key, index, options.resources().length - 1)
    if (next === index) return
    event.preventDefault()
    void navigator.navigateToIndex(next)
  }

  function handleRowKeydown(event: KeyboardEvent, row: HTMLElement) {
    if (event.key.toLowerCase() === 'p' && !event.shiftKey) {
      if (event.repeat) return
      const resource = resourceForRow(row)
      if (!resource || !isThumbnailPreviewable(resource)) return
      event.preventDefault()
      const index = indexOfRow(row)
      if (index >= 0) void navigator.navigateToIndex(index)
      options.onThumbnailPreview?.(resource)
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      if (event.repeat || (event.key === ' ' && event.shiftKey)) return
      const resource = resourceForRow(row)
      if (!resource) return
      event.preventDefault()
      // Enter / Space：与点击一致，把焦点所在行设为当前行并走 select（弹出预览 drawer）
      const index = indexOfRow(row)
      if (index >= 0) void navigator.navigateToIndex(index)
      options.onSelect(resource)
      return
    }
    if (!ROW_NAVIGATION_KEYS.has(event.key)) return
    moveRowFocus(event, row)
  }

  function handleRowsKeydown(event: KeyboardEvent) {
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    const isListOrRow = target === rowsRef.value || target.closest('[data-resource-row]') === target
    if (!isListOrRow) return

    if (
      event.key.toLowerCase() === 'a' &&
      !event.shiftKey &&
      isPrimaryModifier(event) &&
      options.resources().length > 0
    ) {
      event.preventDefault()
      options.onSelectAll()
      return
    }

    if (event.key.toLowerCase() === 'c' && !event.shiftKey && isPrimaryModifier(event) && !hasActiveTextSelection()) {
      const resource =
        target === rowsRef.value
          ? (options.resources().find(item => item.id === options.activeResourceId()) ?? null)
          : resourceForRow(target)
      if (resource?.available) {
        event.preventDefault()
        options.onCopy(resource)
      }
      return
    }

    if (event.ctrlKey || event.metaKey || event.altKey) return

    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      if (options.selectionMode()) {
        const row = target.closest<HTMLElement>('[data-resource-row]')
        if (!row || !checkedSet.value.has(row.dataset.resourceId ?? '')) {
          event.preventDefault()
          event.stopPropagation()
          return
        }
      }
    }

    if (event.key === 'Escape' && options.selectionMode()) {
      event.preventDefault()
      event.stopPropagation()
      options.onExitSelection()
      return
    }

    if (target === rowsRef.value) {
      if (event.key.toLowerCase() === 'p' && !event.shiftKey && !event.repeat) {
        const list = options.resources()
        const active = list.findIndex(resource => resource.id === options.activeResourceId())
        const resource = active >= 0 ? list[active] : list[0]
        if (resource && isThumbnailPreviewable(resource)) {
          event.preventDefault()
          options.onThumbnailPreview?.(resource)
          return
        }
      }
      enterList(event)
      return
    }
    handleRowKeydown(event, target)
  }

  onBeforeUnmount(() => {
    navigator.cancel()
  })

  return {
    navigator,
    rowElementAt,
    resourceForRow,
    focusNearest,
    handleRowsKeydown
  }
}
