<script setup lang="ts">
import type { ImagePreviewHandle, WebUiEditableText, WebUiEvent, WebUiTextarea } from '@greypan/web-ui'
import { imagePreview } from '@greypan/web-ui/components/image-preview'
import { toast } from '@greypan/web-ui/components/toast'
import { useElementSize } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onActivated,
  onDeactivated,
  onMounted,
  onScopeDispose,
  ref,
  watch,
  type ComponentPublicInstance
} from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'

import DetailDrawer from '@/components/detail-drawer/index.vue'
import PreviewDrawer from '@/components/preview-drawer/index.vue'
import ResourceAdvancedFilterDrawer from '@/components/resource-advanced-filter-drawer/index.vue'
import { createLibraryEventSync } from '@/composables/library-event-sync'
import {
  MENU_ADD_RESOURCE_EVENT,
  MENU_FOCUS_SEARCH_EVENT,
  MENU_IMPORT_FROM_CLIPBOARD_EVENT,
  MENU_IMPORT_FROM_LINK_EVENT,
  onMenuAction
} from '@/composables/menu-actions'
import { useBatchTagsDialog } from '@/composables/use-batch-tags-dialog'
import { useConfirmQueue } from '@/composables/use-confirm-queue'
import { useDeferredResourceDelete } from '@/composables/use-deferred-resource-delete'
import { selectLitEditor } from '@/composables/use-editor-focus-restore'
import { canGoBack, canGoForward } from '@/composables/use-history-nav'
import { useLibrarySelection } from '@/composables/use-library-selection'
import {
  mcpUiDrawerState,
  registerMcpUiDrawerController,
  setMcpUiDrawerState
} from '@/composables/use-mcp-ui-drawer-bridge'
import { openConvertToLocalConflict } from '@/composables/use-replace-resource-host'
import { useResourceActions } from '@/composables/use-resource-actions'
import { useRestoreDialogHost } from '@/composables/use-restore-dialog-host'
import { useWebPreviewSync } from '@/composables/use-web-preview-sync'
import { pendingWindowFileDrops, pendingWindowURLDrops } from '@/composables/window-file-drop'
import type AddDialogComponent from '@/pages/library/-components/add-dialog/index.vue'
import ResourceList from '@/pages/library/-components/resource-list/index.vue'
import Toolbar from '@/pages/library/-components/toolbar/index.vue'
import { createImportSession } from '@/pages/library/-utils/import-session'
import { useAsyncRef } from '@/pages/library/-utils/use-async-ref'
import type { LibraryQueueItem } from '@/services/library'
import { useLibraryStore } from '@/stores/library'
import type { ResourceSourceView, ResourceView } from '@/stores/library'
import { useUiStore } from '@/stores/ui'
import { resolveWebPreviewTarget } from '@/utils/library/preview'
import { createPreviewLease } from '@/utils/library/preview-lease'
import {
  createOptimisticRename,
  DRAWER_TITLE_EDITOR_KEY,
  normalizeRenameTitle,
  type NameEditorRef
} from '@/utils/library/rename'

definePage({
  meta: { keepAlive: true }
})

const router = useRouter()
const ui = useUiStore()
const store = useLibraryStore()

// 记住整页滚动位置：仅在页面处于激活态时记录 window.scrollY，
// 离开前锁定位置（早于 KeepAlive 摘除 DOM 导致短页把 scrollY 归零），再次激活或重挂后恢复。
let isLibraryActive = true
let restoreScrollFrame = 0

function recordLibraryScroll() {
  if (!isLibraryActive) return
  store.scrollY = window.scrollY
}

function scheduleRestoreLibraryScroll() {
  const targetY = store.scrollY
  if (targetY <= 0) return
  void nextTick(() => {
    if (!isLibraryActive) return
    window.scrollTo({ top: targetY, behavior: 'instant' })
    // 虚拟列表挂载首帧后总高可能经 ResizeObserver 调整，下一帧再核对一次避免被夹短。
    restoreScrollFrame = requestAnimationFrame(() => {
      restoreScrollFrame = 0
      if (!isLibraryActive) return
      if (Math.abs(window.scrollY - targetY) > 1) {
        window.scrollTo({ top: targetY, behavior: 'instant' })
      }
    })
  })
}

onBeforeRouteLeave(() => {
  if (isLibraryActive) store.scrollY = window.scrollY
  isLibraryActive = false
  batchTagsDialog.closeOnLeave()
  exitSelectionMode()
})

onDeactivated(() => {
  isLibraryActive = false
  batchTagsDialog.closeOnLeave()
  exitSelectionMode()
  if (restoreScrollFrame) {
    cancelAnimationFrame(restoreScrollFrame)
    restoreScrollFrame = 0
  }
})

onActivated(() => {
  isLibraryActive = true
  scheduleRestoreLibraryScroll()
})

onScopeDispose(() => {
  window.removeEventListener('scroll', recordLibraryScroll)
  if (restoreScrollFrame) {
    cancelAnimationFrame(restoreScrollFrame)
    restoreScrollFrame = 0
  }
})

const {
  runtime,
  pendingResourceIds,
  replacingSourceIds,
  convertingResourceIds,
  fileManagerIconUrl,
  reportError,
  renameResource,
  updateResourceNote,
  deleteResources,
  saveTags,
  batchAddTags,
  batchRemoveTags,
  replaceResourceSource,
  replaceScannedFileSource,
  restoreSources,
  resolveDefaultOpenWith,
  resolveDefaultOpenWithIcon,
  openExternal,
  openWebPreview,
  openResource,
  showInFileManager,
  copyResource,
  copyLocation: copyResourceLocation,
  downloadResource,
  convertResourceToLocalFile,
  setWallpaper: setWallpaperFor,
  saveSourceThumbnail,
  probeURLSourceOnOpen,
  probeURLSourceOnPlaybackError
} = useResourceActions()

const eventSync = createLibraryEventSync(runtime, store, { reportError })
const { isLoading, loadFailed, loadResources } = eventSync

// 页面级 overlay（详情/预览 drawer、各类 dialog）跟着壳的移动端判定走，不自己写断点。
const { mobile } = storeToRefs(ui)
const headerRef = ref<HTMLElement | null>(null)
const contentRef = ref<HTMLElement | null>(null)
const { height: headerHeight } = useElementSize(headerRef)
const filterOpen = computed({
  get: () => ui.libraryFilterOpen,
  set: open => ui.setLibraryFilterOpen(open)
})
const searchOpen = ref(false)
const activeResourceId = ref<string | null>(null)
const activeTagTarget = ref<ResourceView | LibraryQueueItem | null>(null)
const detailOpen = ref(false)
// 选择态进入时的详情关闭要带上 drawer 自己的收尾（编辑器复位、激活行清空）：
// 选择 composable 拿到的是这个可写视图，它的 detailOpen=false 写入等价于 setDetailOpen(false)。
const detailOpenView = computed({
  get: () => detailOpen.value,
  set: open => setDetailOpen(open)
})
const previewOpen = ref(false)
const tagsOpen = ref(false)
const advancedFilterOpen = ref(false)

function openAdvancedFilter() {
  advancedFilterOpen.value = true
}

// 添加队列与找回弹窗共用一本预览账本：token 结算、驱逐对账都只在 lease 里发生。
const previewLease = createPreviewLease(runtime)
const previewEntries = previewLease.entries
const confirmQueue = useConfirmQueue({ reportError })
const { open: confirmOpen, busy: confirmBusy, request: confirmRequest, buttonLabel: confirmButtonLabel } = confirmQueue

const importSession = createImportSession(runtime, previewLease, {
  confirm: confirmQueue.openDialog,
  upsertResources: resources => store.upsertResources(resources),
  reportError,
  notifyWarning: message => toast.warning(message, { position: 'top-center' })
})
const { open: addOpen, queue, duplicatePrompt, duplicatePrompts, submitting, progress: importProgress } = importSession

const {
  restoreSession,
  combinedReplacingSourceIds,
  handleReplaceSource,
  handleRecoverSource,
  handleBatchRestore: openBatchRestore
} = useRestoreDialogHost({
  runtime,
  replacingSourceIds,
  replaceResourceSource,
  replaceScannedFileSource,
  restoreSources,
  reportError,
  previewLease
})

const { scheduleDeleteResources } = useDeferredResourceDelete({ deleteResources })
const resourceListRef = ref<InstanceType<typeof ResourceList>>()
const AddDialog = defineAsyncComponent(() => import('@/pages/library/-components/add-dialog/index.vue'))
const ConfirmDialog = defineAsyncComponent(() => import('@/components/confirm-dialog/index.vue'))
const DuplicateConfirmDialog = defineAsyncComponent(
  () => import('@/pages/library/-components/duplicate-confirm-dialog/index.vue')
)
const BatchTagsDialog = defineAsyncComponent(() => import('@/components/batch-tags-dialog/index.vue'))
const EditTagsDialog = defineAsyncComponent(() => import('@/components/edit-tags-dialog/index.vue'))
const RestoreDialog = defineAsyncComponent(() => import('@/components/restore-dialog/index.vue'))

/** 菜单「导入来自 › 链接」要把 AddDialog 直接翻到链接输入，通过 useAsyncRef 兼容异步挂载时序。 */
const { target: addDialogRef, invoke: callAddDialog } = useAsyncRef<InstanceType<typeof AddDialogComponent>>()

watch(
  pendingWindowFileDrops,
  batches => {
    if (!batches.length) return
    pendingWindowFileDrops.value = []
    importSession.handleWindowFileDrops(batches)
  },
  { immediate: true }
)
watch(
  pendingWindowURLDrops,
  batches => {
    if (!batches.length) return
    pendingWindowURLDrops.value = []
    importSession.handleWindowURLDrops(batches)
  },
  { immediate: true }
)

/*
 * 菜单里落在资源库页上的动作。壳层负责切路由，页面负责执行领域逻辑：
 * 开添加对话框、从剪贴板或链接导入与聚焦搜索（筛选栏展开态由 `useUiStore` 统一管理）。
 */
const stopMenuActions = [
  onMenuAction(MENU_ADD_RESOURCE_EVENT, () => importSession.openDialog()),
  onMenuAction(MENU_IMPORT_FROM_CLIPBOARD_EVENT, () => {
    importSession.openDialog()
    void importSession.pasteFilePaths()
  }),
  onMenuAction(MENU_IMPORT_FROM_LINK_EVENT, openAddLinkDialog),
  onMenuAction(MENU_FOCUS_SEARCH_EVENT, () => {
    searchOpen.value = true
  })
]

onScopeDispose(() => {
  eventSync.dispose()
  stopMenuActions.forEach(stop => stop())
  importSession.dispose()
  void previewLease.clear()
  previewLease.dispose()
  closeRowImagePreview()
})

const visibleResources = computed(() => store.filteredResources)
const selectedResource = computed(
  () => store.activeResources.find(resource => resource.id === activeResourceId.value) ?? null
)
const {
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
} = useLibrarySelection({
  visibleResources,
  resources: computed(() => store.activeResources),
  detailOpen: detailOpenView,
  stopResourceRename,
  canExitOnEscape: () =>
    !(
      detailOpen.value ||
      previewOpen.value ||
      tagsOpen.value ||
      batchTagsDialog.open.value ||
      advancedFilterOpen.value ||
      confirmOpen.value ||
      addOpen.value ||
      Boolean(duplicatePrompt.value) ||
      restoreSession.open.value ||
      searchOpen.value
    )
})
const batchTagsDialog = useBatchTagsDialog({
  selectedResources,
  visibleResources,
  selectionMode,
  batchAddTags,
  batchRemoveTags,
  upsertResources: resources => store.upsertResources(resources)
})

// 标题与描述遵循同一判据，避免筛选无结果或服务未连接时出现自相矛盾的空态文案。
useWebPreviewSync({
  closeTriggers: [previewOpen, detailOpen, selectionMode]
})

const emptyTitle = computed(() => {
  if (!runtime.isAvailable) return '暂时无法打开资源库'
  return store.hasActiveFilter ? '没有匹配的资源' : '资源库还是空的'
})
const emptyDescription = computed(() => {
  if (!runtime.isAvailable) return '请在桌面应用中打开 Interweave 以访问本地资源。'
  return store.hasActiveFilter ? '试试更换搜索关键词。' : '点击右上角添加文件或链接，也可以直接拖入窗口。'
})
const allTagNames = computed(() =>
  [...new Set([...store.allTagNames, ...queue.value.flatMap(item => item.tags)])].sort()
)

const editingNameKey = ref<string | null>(null)
const resourceNameEditors = ref<Record<string, WebUiEditableText | null>>({})
const nameEditorRefCallbacks = new Map<string, NameEditorRef>()

function setNameEditorRef(id: string): NameEditorRef {
  let callback = nameEditorRefCallbacks.get(id)
  if (!callback) {
    callback = (element: Element | ComponentPublicInstance | null) => {
      resourceNameEditors.value[id] = element instanceof Element ? (element as WebUiEditableText) : null
    }
    nameEditorRefCallbacks.set(id, callback)
  }
  return callback
}

function startResourceRename(resource: ResourceView, surface: 'list' | 'drawer' = 'list') {
  const key = surface === 'drawer' ? DRAWER_TITLE_EDITOR_KEY : resource.id
  editingNameKey.value = key
  // 编辑器实例要等本轮渲染挂上；selectLitEditor 负责 updateComplete + WebKit 单帧等待。
  void nextTick(() => {
    const editor = resourceNameEditors.value[key]
    void selectLitEditor(editor, () => editingNameKey.value === key && resourceNameEditors.value[key] === editor)
  })
}

function stopResourceRename() {
  editingNameKey.value = null
}

function selectResource(resource: ResourceView) {
  // 选择态里这个分支只剩「手指点一下勾选框」会走到：鼠标和长按扫选都在 pointerdown
  // 就落定状态，随后的 click 被 ResourceList 吃掉了，不会翻回去。
  if (selectionMode.value) {
    toggleChecked(resource.id)
    return
  }
  previewResource(resource)
}

/*
 * 打开详情顺手验一下失效 URL：只在当前判为不可用时探测（策略见 probeURLSourceOnOpen）。
 * 左键进的是预览，不经过这里——预览不是「打开详情」，不该发出网络请求。
 */
function openResourceDetail(resource: ResourceView) {
  activeResourceId.value = resource.id
  if (detailOpen.value && previewOpen.value) {
    previewOpen.value = false
    return
  }
  detailOpen.value = true
  void probeURLSourceOnOpen(resource.preferred, resource.kind).then(updated => {
    if (updated) store.upsertResource(updated)
  })
}

function handleMediaPlaybackError(resource: ResourceView) {
  void probeURLSourceOnPlaybackError(resource.preferred).then(updated => {
    if (updated) store.upsertResource(updated)
  })
}

function previewResource(resource: ResourceView) {
  activeResourceId.value = resource.id
  const webTarget = resolveWebPreviewTarget(resource)
  if (webTarget) {
    previewOpen.value = false
    if (detailOpen.value) setDetailOpen(false)
    setMcpUiDrawerState('web_preview', resource.id)
    void openWebPreview(webTarget.url, webTarget.title)
    return
  }
  if (previewOpen.value && detailOpen.value) {
    setDetailOpen(false)
    return
  }
  previewOpen.value = true
}

/*
 * 列表行缩略图的高清预览：web-ui imagePreview 顶层模态，单图开合（多图画廊属导入弹窗的
 * 队列语义，资源库行与它无关）。页面卸载随手收掉，避免孤儿浮层。
 */
let rowImagePreview: ImagePreviewHandle | null = null

function closeRowImagePreview() {
  const handle = rowImagePreview
  rowImagePreview = null
  handle?.close()
}

function openRowImagePreview(resource: ResourceView) {
  const src = resource.preferred?.mediaUrl ?? null
  if (resource.kind !== 'image' || !src) return
  const width = resource.preferred?.width
  const height = resource.preferred?.height
  closeRowImagePreview()
  const handle = imagePreview({
    images: [
      {
        src,
        alt: resource.title,
        ...(resource.preferred?.thumbnailUrl ? { placeholder: resource.preferred.thumbnailUrl } : {}),
        ...(typeof width === 'number' && width > 0 && typeof height === 'number' && height > 0 ? { width, height } : {})
      }
    ],
    index: 0,
    toolbar: !mobile.value,
    swipe: mobile.value
  })
  rowImagePreview = handle
  void handle.closed.then(() => {
    if (rowImagePreview === handle) rowImagePreview = null
  })
}

/*
 * 右键「重命名」要把目标行置成激活行。
 *
 * 与另两条入口同一个理由：被操作的那一条就是当前工作对象。名字编辑器还占着焦点、
 * 且会被 clampEditingRowIntoView 钉在视口里，那一行也正是用户此刻看着的一行。
 */
function renameResourceFromMenu(resource: ResourceView) {
  activeResourceId.value = resource.id
  startResourceRename(resource)
}

function editResourceTags(resource: ResourceView) {
  activeResourceId.value = resource.id
  activeTagTarget.value = resource
  tagsOpen.value = true
}

function editQueueTags(item: LibraryQueueItem) {
  activeTagTarget.value = item
  tagsOpen.value = true
}

function setDetailOpen(open: boolean) {
  detailOpen.value = open
  if (!open) {
    if (editingNameKey.value === DRAWER_TITLE_EDITOR_KEY) stopResourceRename()
    if (!previewOpen.value) activeResourceId.value = null
  }
}

watch([previewOpen, detailOpen, activeResourceId], ([preview, detail, id]) => {
  const currentPath = router?.currentRoute?.value?.path
  if (currentPath && currentPath !== '/library') return
  if (detail && id) {
    setMcpUiDrawerState('detail', id)
  } else if (preview && id) {
    setMcpUiDrawerState('preview', id)
  } else if (mcpUiDrawerState.kind !== 'web_preview') {
    setMcpUiDrawerState('none')
  }
})

async function resolveLibraryResourceForMcp(resourceId: string): Promise<ResourceView | null> {
  if (!store.hasLoaded) {
    await loadResources()
  }
  const existing = store.activeResources.find(item => item.id === resourceId)
  if (existing) return existing
  try {
    const dto = await runtime.resources.get(resourceId)
    if (!dto) return null
    store.upsertResource(dto)
    return store.activeResources.find(item => item.id === resourceId) ?? null
  } catch {
    return null
  }
}

registerMcpUiDrawerController('library', {
  async openPreview(resourceId: string) {
    const resource = await resolveLibraryResourceForMcp(resourceId)
    if (!resource) return
    // 严格互斥：先关闭详情抽屉（避免 setDetailOpen(false) 清空刚赋值的 activeResourceId），再打开预览
    if (detailOpen.value) setDetailOpen(false)
    closeRowImagePreview()
    if (mcpUiDrawerState.kind === 'web_preview' && !resolveWebPreviewTarget(resource)) {
      setMcpUiDrawerState('none')
      void runtime.system.closeWebPreview?.()?.catch(() => {})
    }
    activeResourceId.value = resource.id
    previewResource(resource)
  },
  async openDetail(resourceId: string) {
    const resource = await resolveLibraryResourceForMcp(resourceId)
    if (!resource) return
    // 严格互斥：先关闭预览抽屉、行图预览与原生 WebPreview，再赋值 activeResourceId 并打开详情
    previewOpen.value = false
    closeRowImagePreview()
    if (mcpUiDrawerState.kind === 'web_preview') {
      setMcpUiDrawerState('none')
    }
    void runtime.system.closeWebPreview?.()?.catch(() => {})
    activeResourceId.value = resource.id
    detailOpen.value = true
    void probeURLSourceOnOpen(resource.preferred, resource.kind).then(updated => {
      if (updated) store.upsertResource(updated)
    })
  },
  closePreview() {
    previewOpen.value = false
    closeRowImagePreview()
    if (mcpUiDrawerState.kind === 'preview' || mcpUiDrawerState.kind === 'web_preview') {
      setMcpUiDrawerState('none')
    }
    void runtime.system.closeWebPreview?.()?.catch(() => {})
  },
  closeDetail() {
    setDetailOpen(false)
  }
})

function requestDeleteResource(resource: ResourceView) {
  const index = visibleResources.value.findIndex(item => item.id === resource.id)
  scheduleDeleteResources({
    resources: [resource],
    onAfterHide: acceptedIds => {
      const shouldFocus = !detailOpen.value
      finishDelete(acceptedIds)
      if (shouldFocus) {
        void nextTick(() => resourceListRef.value?.focusNearest(Math.max(index, 0)))
      }
    }
  })
}

function requestDeleteSelected() {
  const ids = [...checkedIds.value]
  if (!ids.length) return
  const idSet = new Set(ids)
  const targets = store.activeResources.filter(item => idSet.has(item.id))
  if (!targets.length) return
  const index = visibleResources.value.findIndex(item => idSet.has(item.id))
  scheduleDeleteResources({
    resources: targets,
    onAfterHide: acceptedIds => {
      const shouldFocus = !detailOpen.value
      finishDelete(acceptedIds)
      exitSelectionMode()
      if (shouldFocus) {
        void nextTick(() => resourceListRef.value?.focusNearest(Math.max(index, 0)))
      }
    }
  })
}

function finishDelete(deletedIds: string[]) {
  const deleted = new Set(deletedIds)
  checkedIds.value = checkedIds.value.filter(id => !deleted.has(id))
  if (activeResourceId.value && deleted.has(activeResourceId.value)) {
    setDetailOpen(false)
    previewOpen.value = false
  }
}

/*
 * 「导入来自 › 链接」打开添加对话框并直接翻开链接输入。
 *
 * 用户已经声明了要从链接导入，不该再让他在对话框里点一次「添加链接」；仍然保留外层
 * 对话框，是因为链接提交后它会被并入同一个待添加队列，用户还能在提交前改名称与标签。
 */
function openAddLinkDialog() {
  importSession.openDialog()
  // 同步调用是安全的：AddDialog 的 open watch 复位的是它自己的子面板状态，
  // 而 openLinkDialog 写的是同一个 ref，后写的这一次才是用户要的结果。
  callAddDialog(dialog => dialog.openLinkDialog())
}

function renameQueueItem(itemId: string, title: string) {
  importSession.renameItem(itemId, title)
}

const commitResourceRename = createOptimisticRename<Awaited<ReturnType<typeof renameResource>>>()

function handleRename(resource: ResourceView, nextTitle: string) {
  return commitResourceRename({
    id: resource.id,
    previousTitle: resource.title,
    nextTitle,
    applyTitle: title => store.patchResourceTitle(resource.id, title),
    persist: () => renameResource(resource.id, nextTitle),
    onSuccess: updated => store.upsertResource(updated)
  })
}

function handleResourceNameChange(resource: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>) {
  const nextTitle = normalizeRenameTitle(event.currentTarget, resource.title)
  if (nextTitle !== resource.title) void handleRename(resource, nextTitle)
  stopResourceRename()
}

async function handleResourceNoteChange(resource: ResourceView, note: string, editor: WebUiTextarea | null) {
  if (note === resource.note) return
  try {
    store.upsertResource(await updateResourceNote(resource.id, note))
  } catch {
    // 错误由 reportError 呈现。store 未更新，重新渲染不会把 input 拉回旧值，
    // 这里显式写回，否则失焦后文本停在未落库的状态上。
    // drawer 可能已经切到或关掉了：editor 为空说明字段已卸载，或它已经属于别的资源，
    // 这两种情况写回都会落到不该落的 input 上。
    const current = selectedResource.value
    if (!editor || current?.id !== resource.id) return
    // 回滚目标必须是 store 的活值，不是 `resource` 那个 emit 时的快照。备注可以连续
    // 提交：先失焦发出 A，再失焦发出 B，若 B 先成功落库而 A 后失败，写回快照会把
    // B 已保存的值抹成编辑前的值——界面上看着像没存上，store 里却是新值。
    if (editor.value !== current.note) editor.value = current.note
  }
}

async function handleSaveTags(resourceId: string, tagNames: string[]) {
  const target = activeTagTarget.value
  if (!target || target.id !== resourceId) return
  if (!('tagNames' in target)) {
    importSession.setItemTags(resourceId, tagNames)
    tagsOpen.value = false
    return
  }
  try {
    store.upsertResource(await saveTags(resourceId, tagNames))
    tagsOpen.value = false
  } catch {
    // 错误由 reportError 呈现；弹窗保持打开，草稿已在本地更新，用户可继续修改后再次保存。
  }
}

async function handleConvertToLocalFile(resource: ResourceView) {
  const result = await convertResourceToLocalFile(resource)
  if (result.status === 'converted') {
    store.upsertResource(result.resource)
    for (const displaced of result.displacedResources) {
      store.upsertResource(displaced)
    }
    return
  }
  if (result.status === 'conflict') {
    openConvertToLocalConflict(result)
  }
}

function handleBatchRestore() {
  if (!canRestore.value) return
  openBatchRestore(selectedResources.value)
}

function handleLocateDuplicate(resourceId: string) {
  importSession.resolveDuplicate(false)
  importSession.setOpen(false)
  activeResourceId.value = resourceId
  setDetailOpen(true)
  const index = visibleResources.value.findIndex(item => item.id === resourceId)
  if (index >= 0) {
    void nextTick(() => resourceListRef.value?.focusNearest(index))
  }
}

onMounted(() => {
  isLibraryActive = true
  window.addEventListener('scroll', recordLibraryScroll, { passive: true })
  void loadResources()
    .catch(() => {
      // 初次加载错误由 reportError 呈现，并保留重试入口。
    })
    .finally(() => {
      scheduleRestoreLibraryScroll()
    })
})
</script>

<template>
  <!--
    本页是 AppLayout 的 shell 子节点：根节点带 slot="header" 落进 layout 的 header slot，
    其余根节点走默认 slot 落进 main。多根 fragment 正是为了这两个 slot 各占一个直属子节点，
    Vue 的 slot 不跨组件边界，页面没法从 AppLayout 那边反向声明。
  -->
  <header ref="headerRef" slot="header" class="w-full">
    <Toolbar
      :search-query="store.searchQuery"
      :filter-source="store.filterSource"
      :filter-kinds="store.filterKinds"
      :filter-availability="store.filterAvailability"
      :filter-tags="store.filterTags"
      :exclude-tags="store.excludeTags"
      :untagged-only="store.untaggedOnly"
      :selected-formats="store.selectedFormats"
      :filter-ingestion-origins="store.filterIngestionOrigins"
      :ai-filter="store.aiFilter"
      :use-ai-order="store.useAiOrder"
      :filter-origin="store.filterOrigin"
      :tag-colors="store.tagColors"
      :protected-tag-names="store.protectedTagNames"
      :sort="store.sort"
      :sort-direction="store.sortDirection"
      :has-active-filter="store.hasActiveFilter"
      :filter-open="filterOpen"
      :search-open="searchOpen"
      :selection-mode="selectionMode"
      :selected-count="checkedIds.length"
      :visible-count="visibleResources.length"
      :all-visible-selected="allVisibleSelected"
      :mobile="mobile"
      :can-go-back="canGoBack"
      :can-go-forward="canGoForward"
      :can-restore="canRestore"
      :unavailable="!runtime.isAvailable || loadFailed"
      @update:search-query="(store.markUserFilterChange(), (store.searchQuery = $event))"
      @update:filter-source="(store.markUserFilterChange(), (store.filterSource = $event))"
      @update:filter-kinds="store.setFilterKinds($event)"
      @update:filter-availability="(store.markUserFilterChange(), (store.filterAvailability = $event))"
      @update:untagged-only="store.setUntaggedOnly($event)"
      @update:filter-ingestion-origins="store.setFilterIngestionOrigins($event)"
      @toggle-include-tag="store.toggleIncludeTag($event)"
      @toggle-exclude-tag="store.toggleExcludeTag($event)"
      @toggle-format="store.toggleFormat($event)"
      @clear-ai-filter="store.clearAiFilter()"
      @update:sort="store.setSort($event)"
      @update:sort-direction="store.setSortDirection($event)"
      @update:filter-open="filterOpen = $event"
      @update:search-open="searchOpen = $event"
      @open-advanced-filter="openAdvancedFilter"
      @add="importSession.openDialog()"
      @select="toggleSelectionMode"
      @select-all="toggleCheckAll"
      @delete-selected="requestDeleteSelected"
      @restore="handleBatchRestore"
      @reset="store.resetFilters()"
      @back="router.back()"
      @forward="router.forward()"
    />
  </header>

  <div
    class="flex min-h-0 flex-1"
    :style="{ minHeight: `calc(var(--wui-layout-viewport-height, 100dvh) - ${headerHeight}px)` }"
  >
    <!--
      整页滚动（body/document 滚动），不做内部滚动容器——用户裁决保留原样。因此这里没有
      overflow-y-auto 或 max-h-dvh。最小高度扣除实际 header 高度，让空态在可用内容区居中。

      底部留白用 max(64px, env(safe-area-inset-bottom))：无安全区的设备上就是 64px，
      与 pb-16 同值；设备有 home indicator 时自动变宽，把最后一行托到安全区上方。
      不能只写固定 px——env() 非零时浏览器不会把固定 px 撑开，base 的 pb-16 因此一直
      没有真正避开安全区（用户已确认接受由此产生的视觉差异）。
      桌面 Chromium 下 env() 解析为 0，两种写法都是 64px，视觉无差异；差异只在真机出现。

      虚拟滚动在整页滚动下由 ResourceList 内的 virtua WindowVirtualizer 负责：它自己沿
      offsetParent 链量出列表到文档顶的距离，本页只提供整页滚动的布局，不参与行定位。
    -->
    <div
      ref="contentRef"
      data-library-content
      class="flex flex-col flex-1 min-w-0 px-8 mobile:px-3 pb-[max(64px,env(safe-area-inset-bottom))] pt-2"
      @contextmenu.capture.prevent
    >
      <ResourceList
        ref="resourceListRef"
        :resources="visibleResources"
        :active-resource-id="activeResourceId"
        :checked-ids="checkedIds"
        :batch-available-count="batchTagsDialog.batchAvailableCount.value"
        :selection-mode="selectionMode"
        :editing-name-key="editingNameKey"
        :editor-ref="setNameEditorRef"
        :loading="isLoading"
        :runtime-available="runtime.isAvailable"
        :empty-title="emptyTitle"
        :empty-description="emptyDescription"
        :resolve-default-open-with="resolveDefaultOpenWith"
        :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
        :file-manager-icon-url="fileManagerIconUrl"
        :converting-resource-ids="convertingResourceIds"
        :replacing-source-ids="combinedReplacingSourceIds"
        @open-default="openResource"
        @show-in-file-manager="showInFileManager"
        @copy="copyResource"
        @download="downloadResource"
        @convert-to-local="handleConvertToLocalFile"
        @copy-location="copyResourceLocation"
        @set-wallpaper="setWallpaperFor"
        @select="selectResource"
        @thumbnail-preview="openRowImagePreview"
        @modifier-select="enterSelectionWith($event.id)"
        @detail="openResourceDetail"
        @start-rename="renameResourceFromMenu"
        @edit-tags="editResourceTags"
        @batch-add-tags="batchTagsDialog.openBatchAddTags"
        @batch-remove-tags="batchTagsDialog.openBatchRemoveTags"
        @delete="requestDeleteResource"
        @delete-selected="requestDeleteSelected"
        @replace-source="handleReplaceSource"
        @recover="handleRecoverSource"
        @toggle="toggleChecked"
        @set-checked="setResourceChecked"
        @select-all="selectAll"
        @exit-selection="exitSelectionMode"
        @rename-change="handleResourceNameChange"
        @cancel-rename="stopResourceRename"
        @activate="activeResourceId = $event.id"
      />
    </div>

    <DetailDrawer
      :open="detailOpen"
      :resource="selectedResource"
      :mobile="mobile"
      :editing-name-key="editingNameKey"
      :editor-ref="setNameEditorRef(DRAWER_TITLE_EDITOR_KEY)"
      :replacing-source-ids="combinedReplacingSourceIds"
      :converting-resource-ids="convertingResourceIds"
      :resolve-default-open-with="resolveDefaultOpenWith"
      :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
      :file-manager-icon-url="fileManagerIconUrl"
      @update:open="setDetailOpen"
      @open-default="openResource"
      @show-in-file-manager="showInFileManager"
      @copy="copyResource"
      @download="downloadResource"
      @convert-to-local="handleConvertToLocalFile"
      @start-rename="startResourceRename($event, 'drawer')"
      @rename-change="handleResourceNameChange"
      @cancel-rename="stopResourceRename"
      @note-change="handleResourceNoteChange"
      @edit-tags="editResourceTags"
      @delete="requestDeleteResource"
      @preview="previewResource"
      @replace-source="handleReplaceSource"
      @recover="handleRecoverSource"
    />
    <PreviewDrawer
      v-model:open="previewOpen"
      :resource="selectedResource"
      :mobile="mobile"
      :open-external="openExternal"
      :save-thumbnail="saveSourceThumbnail"
      :resolve-default-open-with="resolveDefaultOpenWith"
      :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
      :file-manager-icon-url="fileManagerIconUrl"
      @replace-source="handleReplaceSource"
      @recover="handleRecoverSource"
      @detail="openResourceDetail"
      @show-in-file-manager="showInFileManager"
      @copy="copyResource"
      @download="downloadResource"
      @copy-location="copyResourceLocation"
      @media-playback-error="handleMediaPlaybackError"
      @open-extensions="
        () => {
          previewOpen = false
          void router.push('/extensions')
        }
      "
    />
    <ResourceAdvancedFilterDrawer
      v-model:open="advancedFilterOpen"
      scope="library"
      :mobile="mobile"
      :include-tags="store.filterTags"
      :exclude-tags="store.excludeTags"
      :tag-match-mode="store.tagMatchMode"
      :untagged-only="store.untaggedOnly"
      :selected-formats="store.selectedFormats"
      :filter-ingestion-origins="store.filterIngestionOrigins"
      :all-tag-names="store.allTagNames"
      :tag-colors="store.tagColors"
      :protected-tag-names="store.protectedTagNames"
      :available-formats="store.availableFormats"
      :has-active-filter="store.hasActiveFilter"
      @update:tag-match-mode="(store.markUserFilterChange(), (store.tagMatchMode = $event))"
      @update:untagged-only="store.setUntaggedOnly($event)"
      @update:filter-ingestion-origins="store.setFilterIngestionOrigins($event)"
      @toggle-include-tag="store.toggleIncludeTag($event)"
      @toggle-exclude-tag="store.toggleExcludeTag($event)"
      @toggle-format="store.toggleFormat($event)"
      @reset="store.resetFilters()"
    />
  </div>

  <AddDialog
    ref="addDialogRef"
    :open="addOpen"
    :queue="queue"
    :busy="submitting"
    :mobile="mobile"
    :tag-colors="store.tagColors"
    :previews="previewEntries"
    :progress="importProgress"
    @pick-files="importSession.pickFiles()"
    @pick-files-only="importSession.pickFilesOnly()"
    @pick-directories="importSession.pickDirectories()"
    @add-url="importSession.requestAddURLs($event)"
    @request-file-paths="importSession.pasteFilePaths($event)"
    @remove="importSession.removeItem"
    @rename="renameQueueItem"
    @edit-tags="editQueueTags"
    @submit="importSession.submit()"
    @update:open="importSession.setOpen($event)"
    @closed="importSession.handleClosed()"
  />

  <!--
    逐项重复确认：入队链每命中一个库内已有位置就挂起一项，由这里裁决。
    添加 dialog 关闭时 importSession.handleClosed() 会把挂起的提示按「取消」结算，因此不会留下悬空弹窗。
  -->
  <DuplicateConfirmDialog
    :open="duplicatePrompts.length > 0"
    :prompt="duplicatePrompt"
    :prompts="duplicatePrompts"
    :can-locate="queue.length === 0"
    @cancel="importSession.resolveDuplicate(false)"
    @locate="handleLocateDuplicate"
  />

  <EditTagsDialog
    v-model:open="tagsOpen"
    :target="activeTagTarget"
    :all-tag-names="allTagNames"
    :tag-colors="store.tagColors"
    :busy="pendingResourceIds.includes(activeTagTarget?.id ?? '')"
    @save="handleSaveTags"
  />

  <BatchTagsDialog
    v-model:open="batchTagsDialog.open.value"
    :mode="batchTagsDialog.mode.value"
    :selected-resources="selectedResources"
    :hidden-selected-count="batchTagsDialog.hiddenSelectedAvailableCount.value"
    :all-tag-names="store.allTagNames"
    :busy="batchTagsDialog.busy.value"
    @submit="batchTagsDialog.handleSubmit"
  />

  <RestoreDialog
    :open="restoreSession.open.value"
    :mobile="mobile"
    :session="restoreSession"
    @update:open="restoreSession.setOpen($event)"
  />

  <ConfirmDialog
    :open="confirmOpen"
    :title="confirmRequest?.title ?? ''"
    :busy-title="confirmRequest?.busyTitle"
    :message="confirmRequest?.message ?? ''"
    :confirm-label="confirmButtonLabel"
    :danger="confirmRequest?.danger ?? false"
    :busy="confirmBusy"
    :busy-cancel-label="confirmRequest?.busyCancelLabel"
    :compact="confirmRequest?.compact ?? false"
    @confirm="confirmQueue.confirm()"
    @cancel="confirmQueue.cancel()"
  />

  <web-ui-back-top />
</template>
