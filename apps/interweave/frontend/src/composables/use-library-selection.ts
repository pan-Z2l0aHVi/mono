import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'

import type { ResourceView } from '@/stores/library'

const OPEN_OVERLAY_SELECTOR =
  'web-ui-dialog[open], web-ui-drawer[open], web-ui-context-menu[open], web-ui-select[open], web-ui-popover[open], web-ui-dropdown[open]'

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  return Boolean(target.closest('web-ui-input, web-ui-textarea, web-ui-editable-text, [contenteditable="true"]'))
}

/**
 * 列表选择态的唯一 owner。
 *
 * 勾选集合、全选判定与「能不能批量找回」都从这里派生；进入选择态时的依赖关闭
 * （详情 drawer、筛选 panel、行内重命名）也由它执行——判定与执行在同一处，
 * 页面只消费暴露的状态，不再自组这套联动。
 */
export interface LibrarySelectionDependencies {
  /** 筛选与排序后的可见资源：全选与「全部已选」只针对当前看得见的行。 */
  visibleResources: Ref<ResourceView[]>
  /** 全量资源：selectedResources 按 id 从这里取回，被筛掉的已选项仍参与统计。 */
  resources: Ref<ResourceView[]>
  /** 进入选择态时要一起收起的 overlay：详情 drawer。 */
  detailOpen: Ref<boolean>
  /** 详情 drawer 与列表行内可能挂着名字编辑器，进入选择态时统一收掉。 */
  stopResourceRename: () => void
  /** 可选：当前是否允许按 Escape 退出多选态（页面有更高层弹窗/抽屉或搜索框展开时返回 false）。 */
  canExitOnEscape?: () => boolean
}

export function useLibrarySelection(dependencies: LibrarySelectionDependencies) {
  const { visibleResources, resources, detailOpen, stopResourceRename, canExitOnEscape } = dependencies

  const selectionMode = ref(false)
  const checkedIds = ref<string[]>([])

  const allVisibleSelected = computed(
    () =>
      visibleResources.value.length > 0 &&
      visibleResources.value.every(resource => checkedIds.value.includes(resource.id))
  )
  const selectedResources = computed(() => resources.value.filter(resource => checkedIds.value.includes(resource.id)))
  const canRestore = computed(
    () =>
      selectedResources.value.length > 0 &&
      selectedResources.value.every(resource => resource.sources.some(source => !source.available))
  )

  function toggleSelectionMode() {
    if (!selectionMode.value && visibleResources.value.length === 0) return
    selectionMode.value = !selectionMode.value
    if (selectionMode.value) {
      stopResourceRename()
      detailOpen.value = false
    } else {
      checkedIds.value = []
    }
  }

  /** Cmd/Ctrl + 点击行：未在选择态时直接进入选择态并勾选该项，已在选择态时切换勾选。 */
  function enterSelectionWith(resourceId: string) {
    if (!selectionMode.value) {
      selectionMode.value = true
      stopResourceRename()
      detailOpen.value = false
      checkedIds.value = [resourceId]
      return
    }
    toggleChecked(resourceId)
  }

  function toggleChecked(resourceId: string) {
    checkedIds.value = checkedIds.value.includes(resourceId)
      ? checkedIds.value.filter(id => id !== resourceId)
      : [...checkedIds.value, resourceId]
  }

  // 扫选要的是「置成某个状态」而不是「翻一下」：一行被指针划过两次不能自己弹回去。
  function setResourceChecked(resourceId: string, checked: boolean) {
    const isChecked = checkedIds.value.includes(resourceId)
    if (isChecked === checked) return
    checkedIds.value = checked ? [...checkedIds.value, resourceId] : checkedIds.value.filter(id => id !== resourceId)
  }

  function toggleCheckAll() {
    const visibleIds = visibleResources.value.map(resource => resource.id)
    if (allVisibleSelected.value) {
      checkedIds.value = checkedIds.value.filter(id => !visibleIds.includes(id))
      return
    }
    checkedIds.value = [...new Set([...checkedIds.value, ...visibleIds])]
  }

  function exitSelectionMode() {
    if (!selectionMode.value) return
    selectionMode.value = false
    checkedIds.value = []
  }

  function selectAll() {
    const visibleIds = visibleResources.value.map(resource => resource.id)
    if (!visibleIds.length) return
    if (!selectionMode.value) {
      selectionMode.value = true
      stopResourceRename()
      detailOpen.value = false
    }
    checkedIds.value = [...new Set([...checkedIds.value, ...visibleIds])]
  }

  // 当前可见列表被删空或清空时自动退出多选态，避免滞留在空多选栏。
  watch(
    () => visibleResources.value.length,
    count => {
      if (count === 0 && selectionMode.value) {
        exitSelectionMode()
      }
    }
  )

  if (typeof window !== 'undefined') {
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !selectionMode.value) return
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (isEditableEventTarget(event.target)) return
      if (canExitOnEscape && !canExitOnEscape()) return
      if (typeof document !== 'undefined' && document.querySelector(OPEN_OVERLAY_SELECTOR)) return
      event.preventDefault()
      exitSelectionMode()
    }
    window.addEventListener('keydown', handleKeydown)
    onScopeDispose(() => {
      window.removeEventListener('keydown', handleKeydown)
    }, true)
  }

  return {
    selectionMode,
    checkedIds,
    allVisibleSelected,
    selectedResources,
    canRestore,
    toggleSelectionMode,
    exitSelectionMode,
    enterSelectionWith,
    toggleChecked,
    setResourceChecked,
    toggleCheckAll,
    selectAll
  }
}
