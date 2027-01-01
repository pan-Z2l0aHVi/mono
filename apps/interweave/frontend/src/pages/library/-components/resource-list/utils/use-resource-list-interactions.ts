import type { WebUiContextMenu } from '@greypan/web-ui'
import { computed, type ComputedRef, onBeforeUnmount, onMounted, type Ref } from 'vue'

import { SweepScrollController } from '@/composables/sweep-scroll'
import { useLongPressClickGuard } from '@/composables/use-long-press-click-guard'
import { isPrimaryModifier } from '@/services/runtime'
import type { ResourceSourceView, ResourceView } from '@/stores/library'
import { hasActiveTextSelection, wallpaperCapableResource } from '@/utils/library/presentation'

import type { FocusNavigator } from './focus-navigator'
import { CONTEXT_MENU_LONG_PRESS_MS, createResourceContextMenu } from './resource-context-menu'

// 菜单打开时透明遮罩位于主题 overlay 中，不再属于列表的 DOM 子树。
function preventScrimContextMenu(event: MouseEvent) {
  if (event.composedPath().some(node => node instanceof Element && node.matches('[data-wui-menu-scrim]'))) {
    event.preventDefault()
  }
}

function rowIdAt(clientX: number, clientY: number) {
  const element = document.elementFromPoint(clientX, clientY)
  if (!(element instanceof Element)) return null
  // 整页滚动之后「命中列表之外」不能再靠 container.contains 判断：
  // 命中行元素本身就说明它属于这个列表。
  const row = element.closest<HTMLElement>('[data-resource-row]')
  return row?.dataset.resourceId ?? null
}

export interface UseResourceListInteractionsOptions {
  rowsRef: Ref<HTMLElement | null>
  contextMenuRef: Ref<WebUiContextMenu | undefined>
  resources: () => ResourceView[]
  activeResourceId: () => string | null
  activeIndex: ComputedRef<number>
  checkedIds: () => string[]
  checkedSet: ComputedRef<Set<string>>
  selectionMode: () => boolean
  navigator: FocusNavigator
  rowElementAt: (index: number) => HTMLElement | null
  resourceForRow: (row: HTMLElement) => ResourceView | null
  resolveDefaultOpenWith: (resource: ResourceView) => Promise<string>
  resolveDefaultOpenWithIcon: (resource: ResourceView | null) => Promise<string | null>
  onActivate: (resource: ResourceView) => void
  onSelect: (resource: ResourceView) => void
  onModifierSelect: (resource: ResourceView) => void
  onSetChecked: (resourceId: string, checked: boolean) => void
  onOpenDefault: (resource: ResourceView) => void
  onShowInFileManager: (source: ResourceSourceView) => void
  onCopy: (resource: ResourceView) => void
  onDownload: (resource: ResourceView) => void
  onConvertToLocal?: (resource: ResourceView) => void
  onCopyLocation: (source: ResourceSourceView) => void
  onSetWallpaper: (resource: ResourceView) => void
  onStartRename: (resource: ResourceView) => void
  onEditTags: (resource: ResourceView) => void
  onBatchAddTags?: () => void
  onBatchRemoveTags?: () => void
  onDelete: (resource: ResourceView) => void
  onDeleteSelected: () => void
  onDetail: (resource: ResourceView) => void
  onRecover: (source: ResourceSourceView) => void
  onReplaceSource?: (source: ResourceSourceView) => void
}

export function useResourceListInteractions(options: UseResourceListInteractionsOptions) {
  const { rowsRef, contextMenuRef, checkedSet, navigator } = options

  const sweep = new SweepScrollController({
    isEnabled: options.selectionMode,
    hitTest: rowIdAt,
    isRowChecked: id => options.checkedIds().includes(id),
    setChecked: options.onSetChecked,
    viewport: {
      innerHeight: () => window.innerHeight,
      scrollY: () => window.scrollY,
      maxScrollY: () => Math.max(document.documentElement.scrollHeight - window.innerHeight, 0),
      scrollTo: top => window.scrollTo({ top })
    },
    scheduler: {
      requestFrame: callback => requestAnimationFrame(callback),
      cancelFrame: handle => cancelAnimationFrame(handle),
      setTimeout: (callback, delay) => window.setTimeout(callback, delay),
      clearTimeout: handle => window.clearTimeout(handle as number)
    },
    gestureTarget: window,
    blockerTarget: document
  })

  const contextMenu = createResourceContextMenu({
    rowsElement: () => rowsRef.value,
    resolveForRow: options.resourceForRow,
    activate: options.onActivate,
    resolveDefaultOpenWith: resource => (resource ? options.resolveDefaultOpenWith(resource) : Promise.resolve('')),
    resolveDefaultOpenWithIcon: resource =>
      resource ? options.resolveDefaultOpenWithIcon(resource) : Promise.resolve(null),
    anchor: () => contextMenuRef.value ?? null,
    rowAnchor: options.rowElementAt,
    navigateToIndex: index => navigator.navigateToIndex(index),
    focusIndex: index => {
      void navigator.focusIndex(index)
    },
    activeIndex: () => options.activeIndex.value,
    activeResource: () => options.resources()[options.activeIndex.value] ?? null,
    activeResourceId: options.activeResourceId,
    suppressed: () => sweep.isContextMenuSuppressed(),
    canOpenForResource: resource => !options.selectionMode() || checkedSet.value.has(resource.id),
    resources: options.resources
  })

  // 与 <web-ui-context-menu> 的长按阈值对齐，避免 260–499ms 慢轻点既不开菜单又被误吞点击。
  const clickGuard = useLongPressClickGuard({ longPressMs: CONTEXT_MENU_LONG_PRESS_MS })

  let stopWindowSpaceMachine: (() => void) | null = null
  onMounted(() => {
    window.addEventListener('contextmenu', preventScrimContextMenu, true)
    stopWindowSpaceMachine = contextMenu.bindWindowSpaceMachine()
  })
  onBeforeUnmount(() => {
    window.removeEventListener('contextmenu', preventScrimContextMenu, true)
    stopWindowSpaceMachine?.()
    sweep.dispose()
  })

  function handleSweepStart(event: PointerEvent) {
    if (event.pointerType === 'touch' && event.target instanceof Element) {
      const row = event.target.closest<HTMLElement>('[data-resource-row]')
      if (!row || (options.selectionMode() && !checkedSet.value.has(row.dataset.resourceId ?? ''))) {
        event.stopPropagation()
      }
    }
    // 长按 menu 要用的 contextResource 在这里落定，早于 web-ui-context-menu 宿主监听器。
    contextMenu.onTouchPointerDown(event)
    sweep.handlePointerDown(event)
    if (!options.selectionMode()) {
      clickGuard.onPointerDown(event)
    }
  }

  function handlePointerMove(event: PointerEvent) {
    if (!options.selectionMode()) {
      clickGuard.onPointerMove(event)
    }
  }

  function handlePointerUp(event: PointerEvent) {
    if (!options.selectionMode()) {
      clickGuard.onPointerUp(event)
    }
  }

  function handlePointerCancel() {
    clickGuard.onPointerCancel()
  }

  function handleBlankContextMenu(event: MouseEvent) {
    if (!event.composedPath().some(node => node instanceof Element && node.matches('[data-resource-row]'))) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  function onRowSelect(resource: ResourceView, event?: MouseEvent) {
    if (sweep.consumeRowClick()) return
    if (!options.selectionMode() && (clickGuard.consumeSuppressedClick() || hasActiveTextSelection())) return
    if (event && isPrimaryModifier(event)) {
      event.preventDefault()
      options.onModifierSelect(resource)
      return
    }
    options.onSelect(resource)
  }

  const isBatchContextMenu = computed(() => options.selectionMode() && options.checkedIds().length > 0)
  const batchContextCount = computed(() => (options.selectionMode() ? options.checkedIds().length : 0))

  function runSingleAction<T>(value: T | null, action: (item: T) => void) {
    if (isBatchContextMenu.value) return
    if (value) action(value)
    contextMenu.close()
  }

  const handleOpenDefault = (resource: ResourceView | null) => runSingleAction(resource, options.onOpenDefault)
  const handleShowInFileManager = (source: ResourceSourceView | null) =>
    runSingleAction(source, options.onShowInFileManager)
  const handleCopy = (resource: ResourceView | null) => runSingleAction(resource, options.onCopy)
  const handleDownload = (resource: ResourceView | null) => runSingleAction(resource, options.onDownload)
  const handleConvertToLocal = (resource: ResourceView | null) => {
    if (options.onConvertToLocal) runSingleAction(resource, options.onConvertToLocal)
  }
  const handleCopyLocation = (source: ResourceSourceView | null) => runSingleAction(source, options.onCopyLocation)
  const handleSetWallpaper = (resource: ResourceView | null) =>
    runSingleAction(wallpaperCapableResource(resource), options.onSetWallpaper)
  const handleStartRename = (resource: ResourceView | null) => runSingleAction(resource, options.onStartRename)
  const handleTags = (resource: ResourceView | null) => runSingleAction(resource, options.onEditTags)
  function handleBatchAddTags() {
    if (!isBatchContextMenu.value) return
    options.onBatchAddTags?.()
    contextMenu.close()
  }
  function handleBatchRemoveTags() {
    if (!isBatchContextMenu.value) return
    options.onBatchRemoveTags?.()
    contextMenu.close()
  }
  const handleDetail = (resource: ResourceView | null) => runSingleAction(resource, options.onDetail)
  const handleRecover = (source: ResourceSourceView | null) => runSingleAction(source, options.onRecover)
  const handleReplaceSource = (source: ResourceSourceView | null) => {
    if (options.onReplaceSource) runSingleAction(source, options.onReplaceSource)
  }

  function handleDelete(resource: ResourceView | null) {
    if (isBatchContextMenu.value) {
      options.onDeleteSelected()
      contextMenu.close()
      return
    }
    if (resource) options.onDelete(resource)
    contextMenu.close()
  }

  return {
    contextResource: contextMenu.contextResource,
    defaultOpenWithName: contextMenu.defaultOpenWithName,
    defaultOpenWithIconUrl: contextMenu.defaultOpenWithIconUrl,
    openContextMenu: (resource: ResourceView, event: MouseEvent) => contextMenu.openFromRow(resource, event),
    handleRowsFocusin: (event: FocusEvent) => contextMenu.onRowsFocusin(event),
    batchContextCount,
    handleSweepStart,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleBlankContextMenu,
    onRowSelect,
    handleOpenDefault,
    handleShowInFileManager,
    handleCopy,
    handleDownload,
    handleConvertToLocal,
    handleCopyLocation,
    handleSetWallpaper,
    handleStartRename,
    handleTags,
    handleBatchAddTags,
    handleBatchRemoveTags,
    handleDelete,
    handleDetail,
    handleRecover,
    handleReplaceSource
  }
}
