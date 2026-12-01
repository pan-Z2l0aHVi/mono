<script setup lang="ts">
import type { WebUiContextMenu, WebUiDialog, WebUiEditableText, WebUiEvent, WebUiTextarea } from '@greypan/web-ui'
import { shake, toast } from '@greypan/web-ui'
import { codiconEye, lucideExternalLink, lucideInfo, lucideTags, radixIconsTrash } from '@greypan/web-ui/icons'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'

import ConfirmDialog from '@/components/library/ConfirmDialog.vue'
import DetailDrawer from '@/components/library/DetailDrawer.vue'
import EditTagsDialog from '@/components/library/EditTagsDialog.vue'
import {
  availableFileSource,
  fileManagerIcon,
  fileManagerLabel,
  primarySource
} from '@/components/library/presentation'
import PreviewDrawer from '@/components/library/PreviewDrawer.vue'
import { DRAWER_TITLE_EDITOR_KEY } from '@/components/library/rename'
import {
  buildUntaggedNodes,
  computeNodeRadius,
  type RenderTagEdge,
  type RenderTagNode,
  type UntaggedNodeDescriptor
} from '@/components/map/engine'
import MapCanvas from '@/components/map/MapCanvas.vue'
import MapHeader from '@/components/map/MapHeader.vue'
import MapResourceDrawer, { type MapDrawerMode } from '@/components/map/MapResourceDrawer.vue'
import { hasEditableFocus } from '@/composables/plainTextClipboard'
import { useLayoutMobile } from '@/composables/useLayoutMobile'
import { useMapActionStack } from '@/composables/useMapActionStack'
import { createLibraryRuntime, type GlobalMapDTO, type LibraryRuntime, type TagNodeDTO } from '@/services/library'
import { userMessage as userErrorMessage } from '@/services/library/userMessage'
import { wailsPlatformOS } from '@/services/runtime'
import {
  toResourceView,
  useLibraryStore,
  type ResourceSourceView,
  type ResourceView,
  type TagColor
} from '@/stores/library'

import { SourceProbeOutcome } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'

const PAGE_SIZE = 50
const UNTAGGED_FETCH_LIMIT = 300
const REFRESH_DEBOUNCE_MS = 200

const props = defineProps<{
  runtime?: LibraryRuntime
}>()

const router = useRouter()
const store = useLibraryStore()
const mobile = useLayoutMobile()
const rt = props.runtime ?? createLibraryRuntime()

const headerRef = ref<HTMLElement | null>(null)
const headerHeight = ref(60)
const headerCompRef = ref<InstanceType<typeof MapHeader> | null>(null)
const canvasCompRef = ref<InstanceType<typeof MapCanvas> | null>(null)

const loading = ref(false)
const hasLoadedOnce = ref(false)
const globalMap = ref<GlobalMapDTO | null>(null)
const untaggedDescriptors = ref<UntaggedNodeDescriptor[]>([])
const searchPreviewIds = ref<ReadonlySet<string>>(new Set())

// 后端基线节点与边
const rawNodes = computed<TagNodeDTO[]>(() => globalMap.value?.tag_nodes ?? [])
const unconnectedCount = computed(() => globalMap.value?.unconnected_resource_count ?? 0)
const totalResourceCount = computed(() => globalMap.value?.total_resource_count ?? 0)
const isolatedCount = computed(() => rawNodes.value.filter(n => n.isolated).length)

const renderEdges = computed<RenderTagEdge[]>(() =>
  (globalMap.value?.tag_edges ?? []).map(e => ({
    id: `${e.source_tag_id}::${e.target_tag_id}`,
    sourceId: e.source_tag_id,
    targetId: e.target_tag_id,
    weight: e.weight
  }))
)

const maxResourceCount = computed(() => {
  let max = 1
  for (const n of rawNodes.value) {
    if (n.resource_count > max) max = n.resource_count
  }
  return max
})

const baseTagNodes = computed(() => {
  const maxCount = maxResourceCount.value
  return rawNodes.value.map(n => ({
    ...n,
    baseX: n.x,
    baseY: n.y,
    radius: computeNodeRadius(n.resource_count, maxCount)
  }))
})

const untaggedBaseNodes = computed(() =>
  buildUntaggedNodes(baseTagNodes.value, unconnectedCount.value, untaggedDescriptors.value, new Map())
)

const topologyNodes = computed(() => [
  ...rawNodes.value.map(n => ({
    id: n.tag_id,
    componentHash: n.component_hash,
    isolated: n.isolated
  })),
  ...untaggedBaseNodes.value.map(n => ({
    id: n.id,
    componentHash: n.componentHash,
    isolated: false
  }))
])

const actionStack = useMapActionStack({
  nodes: () => topologyNodes.value,
  edges: () => renderEdges.value
})

const renderNodes = computed<RenderTagNode[]>(() => {
  const offsets = actionStack.nodeOffsets.value
  const tagNodes: RenderTagNode[] = baseTagNodes.value.map(n => {
    const off = offsets.get(n.tag_id)
    return {
      id: n.tag_id,
      name: n.name,
      color: n.color,
      resourceCount: n.resource_count,
      baseX: n.baseX,
      baseY: n.baseY,
      x: n.baseX + (off?.dx ?? 0),
      y: n.baseY + (off?.dy ?? 0),
      radius: n.radius,
      degree: n.degree,
      componentId: n.component_id,
      componentHash: n.component_hash,
      isolated: n.isolated,
      kind: 'tag'
    }
  })

  const untaggedNodes = buildUntaggedNodes(
    tagNodes.map(n => ({ baseX: n.x, baseY: n.y, radius: n.radius })),
    unconnectedCount.value,
    untaggedDescriptors.value,
    offsets
  )
  return [...tagNodes, ...untaggedNodes]
})

const searchCandidates = computed(() =>
  rawNodes.value.map(n => ({
    id: n.tag_id,
    name: n.name,
    color: n.color,
    resourceCount: n.resource_count,
    isolated: n.isolated
  }))
)

const allTagNames = computed(() => {
  const names = new Set<string>(store.allTagNames)
  for (const n of rawNodes.value) names.add(n.name)
  return [...names].sort()
})

const tagColorsMap = computed<Record<string, TagColor>>(() => {
  const map: Record<string, TagColor> = { ...store.tagColors }
  for (const n of rawNodes.value) map[n.name] = n.color
  return map
})

// ==================== 资源抽屉与叠层交互 ====================
const drawerOpen = ref(false)
const drawerMode = ref<MapDrawerMode | null>(null)
const drawerLoading = ref(false)
const drawerLoadingMore = ref(false)
const drawerResources = ref<ResourceView[]>([])
const drawerTotal = ref(0)
const drawerHasMore = ref(false)
const drawerCooccurring = ref<TagNodeDTO[]>([])

const previewResource = ref<ResourceView | null>(null)
const previewOpen = ref(false)
const detailResource = ref<ResourceView | null>(null)
const detailOpen = ref(false)
const detailEditingKey = ref<string | null>(null)
const editTagsTarget = ref<ResourceView | null>(null)
const editTagsOpen = ref(false)
const editTagsBusy = ref(false)

const deleteTarget = ref<ResourceView | null>(null)
const deleteDialogOpen = ref(false)
const deleteBusy = ref(false)

const selectedResourceId = ref<string | null>(null)
const contextMenuRef = ref<WebUiContextMenu | null>(null)
const contextResource = ref<ResourceView | null>(null)
const fileManagerIconUrl = ref<string | null>(null)
let contextMenuOpenVersion = 0

watch(drawerOpen, open => {
  if (!open) {
    selectedResourceId.value = null
    contextMenuOpenVersion++
    contextMenuRef.value?.close?.()
  }
})

// 离开守卫弹窗 + 可重入锁 + 先整页 shake 再弹出
const leaveDialogOpen = ref(false)
const leaveDialogShaking = ref(false)
let isShakingBeforeLeave = false
let leaveGuardPromise: Promise<boolean> | null = null
let resolveLeaveGuard: ((allow: boolean) => void) | null = null
let shakeTimer: ReturnType<typeof setTimeout> | null = null

const hasAnyModalOpen = computed(
  () =>
    leaveDialogOpen.value ||
    deleteDialogOpen.value ||
    editTagsOpen.value ||
    detailOpen.value ||
    previewOpen.value ||
    drawerOpen.value
)

let globalReqSeq = 0
let drawerReqSeq = 0
let pendingReconcile = false
let refreshDebounceTimer: ReturnType<typeof setTimeout> | null = null

watch(hasAnyModalOpen, open => {
  if (!open && pendingReconcile) {
    pendingReconcile = false
    actionStack.reconcileAfterRefresh()
  }
})

async function loadUntaggedDescriptors(seq: number, count: number) {
  if (!rt.isAvailable || !rt.map || count <= 0) {
    untaggedDescriptors.value = []
    return
  }
  try {
    const res = await rt.map.listUnconnectedResources(Math.min(count, UNTAGGED_FETCH_LIMIT), 0)
    if (seq !== globalReqSeq) return
    untaggedDescriptors.value = res.resources.map(r => ({
      id: r.id,
      name: r.title
    }))
  } catch {
    if (seq !== globalReqSeq) return
    // 名称拉取失败时清空旧描述，回退到占位灰色节点，不展示过期资源名称
    untaggedDescriptors.value = []
  }
}

async function loadGlobalMap(opts?: { silent?: boolean }): Promise<boolean> {
  if (!rt.isAvailable || !rt.map) {
    globalMap.value = {
      tag_nodes: [],
      tag_edges: [],
      unconnected_resource_count: 0,
      total_resource_count: 0,
      bounds: { min_x: 0, max_x: 0, min_y: 0, max_y: 0 },
      topology_hash: ''
    }
    untaggedDescriptors.value = []
    hasLoadedOnce.value = true
    return true
  }

  const seq = ++globalReqSeq
  if (!opts?.silent && !hasLoadedOnce.value) loading.value = true
  try {
    const data = await rt.map.getGlobalMap()
    if (seq !== globalReqSeq) return false
    globalMap.value = data
    hasLoadedOnce.value = true
    if (hasAnyModalOpen.value) {
      pendingReconcile = true
    } else {
      pendingReconcile = false
      actionStack.reconcileAfterRefresh()
    }
    void loadUntaggedDescriptors(seq, data.unconnected_resource_count)
    return true
  } catch (cause) {
    if (seq !== globalReqSeq) return false
    toast.error(userErrorMessage(cause, '加载关系图谱失败'))
    return false
  } finally {
    if (seq === globalReqSeq) loading.value = false
  }
}

function isDrawerModeAlive(mode: MapDrawerMode): boolean {
  if (mode.kind === 'tag') {
    return rawNodes.value.some(n => n.tag_id === mode.tagId)
  }
  if (mode.kind === 'bridge') {
    return rawNodes.value.some(n => n.tag_id === mode.tagAId) && rawNodes.value.some(n => n.tag_id === mode.tagBId)
  }
  return true
}

function clearDrawerToEmptyState() {
  ++drawerReqSeq
  drawerLoading.value = false
  drawerLoadingMore.value = false
  drawerResources.value = []
  drawerTotal.value = 0
  drawerHasMore.value = false
  drawerCooccurring.value = []
}

async function refreshOpenDrawer() {
  if (!drawerOpen.value || !drawerMode.value) return
  const mode = drawerMode.value
  if (!isDrawerModeAlive(mode)) {
    clearDrawerToEmptyState()
    return
  }
  const limit = Math.max(PAGE_SIZE, drawerResources.value.length)
  await fetchDrawerPage(mode, 0, false, limit)
}

function scheduleBackgroundRefresh() {
  if (refreshDebounceTimer) clearTimeout(refreshDebounceTimer)
  refreshDebounceTimer = setTimeout(() => {
    refreshDebounceTimer = null
    void (async () => {
      const updated = await loadGlobalMap({ silent: true })
      if (updated) await refreshOpenDrawer()
    })()
  }, REFRESH_DEBOUNCE_MS)
}

async function fetchDrawerPage(mode: MapDrawerMode, offset: number, append: boolean, limit = PAGE_SIZE) {
  if (!rt.isAvailable || !rt.map) return
  const seq = ++drawerReqSeq
  if (append) drawerLoadingMore.value = true
  else drawerLoading.value = true

  try {
    if (mode.kind === 'tag') {
      const res = await rt.map.getLocalMapPage(mode.tagId, limit, offset)
      if (seq !== drawerReqSeq) return
      const mapped = res.resources.map(toResourceView)
      drawerResources.value = append ? [...drawerResources.value, ...mapped] : mapped
      drawerTotal.value = res.total
      drawerHasMore.value = res.has_more
      drawerCooccurring.value = res.cooccurring_tags
    } else if (mode.kind === 'bridge') {
      const res = await rt.map.getBridgeResources(mode.tagAId, mode.tagBId, limit, offset)
      if (seq !== drawerReqSeq) return
      const mapped = res.resources.map(toResourceView)
      drawerResources.value = append ? [...drawerResources.value, ...mapped] : mapped
      drawerTotal.value = res.total
      drawerHasMore.value = res.has_more
      drawerCooccurring.value = []
    } else {
      const res = await rt.map.listUnconnectedResources(limit, offset)
      if (seq !== drawerReqSeq) return
      const mapped = res.resources.map(toResourceView)
      drawerResources.value = append ? [...drawerResources.value, ...mapped] : mapped
      drawerTotal.value = res.total
      drawerHasMore.value = res.has_more
      drawerCooccurring.value = []
    }
  } catch (cause) {
    if (seq !== drawerReqSeq) return
    if (!isDrawerModeAlive(mode)) {
      clearDrawerToEmptyState()
      return
    }
    toast.error(userErrorMessage(cause, '加载资源列表失败'))
  } finally {
    if (seq === drawerReqSeq) {
      drawerLoading.value = false
      drawerLoadingMore.value = false
    }
  }
}

function openNodeDrawer(tagId: string) {
  const node = rawNodes.value.find(n => n.tag_id === tagId)
  if (!node) return
  const mode: MapDrawerMode = {
    kind: 'tag',
    tagId: node.tag_id,
    tagName: node.name,
    tagColor: node.color
  }
  drawerMode.value = mode
  drawerResources.value = []
  drawerCooccurring.value = []
  drawerTotal.value = node.resource_count
  drawerHasMore.value = false
  drawerOpen.value = true
  void fetchDrawerPage(mode, 0, false)
}

function openEdgeDrawer(sourceId: string, targetId: string) {
  const a = rawNodes.value.find(n => n.tag_id === sourceId)
  const b = rawNodes.value.find(n => n.tag_id === targetId)
  if (!a || !b) return
  const mode: MapDrawerMode = {
    kind: 'bridge',
    tagAId: a.tag_id,
    tagAName: a.name,
    tagAColor: a.color,
    tagBId: b.tag_id,
    tagBName: b.name,
    tagBColor: b.color
  }
  drawerMode.value = mode
  drawerResources.value = []
  drawerCooccurring.value = []
  drawerTotal.value = 0
  drawerHasMore.value = false
  drawerOpen.value = true
  void fetchDrawerPage(mode, 0, false)
}

function openUnconnectedDrawer() {
  const mode: MapDrawerMode = { kind: 'unconnected' }
  drawerMode.value = mode
  drawerResources.value = []
  drawerCooccurring.value = []
  drawerTotal.value = unconnectedCount.value
  drawerHasMore.value = false
  drawerOpen.value = true
  void fetchDrawerPage(mode, 0, false)
}

function handleLoadMore() {
  if (!drawerMode.value || drawerLoadingMore.value || !drawerHasMore.value) return
  void fetchDrawerPage(drawerMode.value, drawerResources.value.length, true)
}

function handleSwitchTag(tagId: string) {
  actionStack.focusNode(tagId, { revealIsolated: true })
  canvasCompRef.value?.flyToNode(tagId)
  openNodeDrawer(tagId)
}

function handleCommitSearchTag(tagId: string) {
  actionStack.focusNode(tagId, { revealIsolated: true })
  canvasCompRef.value?.flyToNode(tagId)
}

function handleOpenInLibrary(tagName: string) {
  store.resetFilters()
  store.filterTag = tagName
  void router.push('/library')
}

// ==================== 资源操作（复用资料库叠层抽屉与弹窗） ====================
function openPreview(resource: ResourceView) {
  selectedResourceId.value = resource.id
  previewResource.value = resource
  if (previewOpen.value && detailOpen.value) {
    detailOpen.value = false
    return
  }
  previewOpen.value = true
}

async function probeURLSourceOnOpen(preferred: ResourceSourceView | null) {
  if (!rt.isAvailable) return
  if (!preferred || preferred.type !== 'url' || preferred.available) return
  try {
    const result = await rt.sources.probeOnOpen(preferred.id)
    if (result.outcome === SourceProbeOutcome.SourceProbeOutcomeInconclusive) {
      toast.error(userErrorMessage(result.message, '暂时无法检测该链接，请检查网络后重试'))
      return
    }
    if (result.resource) {
      store.upsertResource(result.resource)
      syncUpdatedResourceLocally(toResourceView(result.resource))
    }
  } catch (cause) {
    toast.error(userErrorMessage(cause, '操作失败，请稍后重试'))
  }
}

const thumbnailSaves = new Map<string, Promise<boolean>>()

function saveSourceThumbnail(thumbnailUrl: string, jpeg: Blob): Promise<boolean> {
  const inFlight = thumbnailSaves.get(thumbnailUrl)
  if (inFlight) return inFlight
  const save = rt.media
    .saveThumbnail(thumbnailUrl, jpeg)
    .then(() => true)
    .catch(() => false)
    .finally(() => {
      thumbnailSaves.delete(thumbnailUrl)
    })
  thumbnailSaves.set(thumbnailUrl, save)
  return save
}

function openDetail(resource: ResourceView) {
  detailResource.value = resource
  detailEditingKey.value = null
  void probeURLSourceOnOpen(resource.preferred)
  if (detailOpen.value && previewOpen.value) {
    previewOpen.value = false
    return
  }
  detailOpen.value = true
}

function openEditTags(resource: ResourceView) {
  editTagsTarget.value = resource
  editTagsOpen.value = true
}

function openDeleteConfirm(resource: ResourceView) {
  deleteTarget.value = resource
  deleteDialogOpen.value = true
}

async function handleRowContextMenu(resource: ResourceView, event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
  selectedResourceId.value = resource.id
  const { clientX, clientY } = event
  const version = ++contextMenuOpenVersion
  contextResource.value = resource
  await nextTick()
  requestAnimationFrame(() => {
    if (version === contextMenuOpenVersion) {
      contextMenuRef.value?.openAt?.(clientX, clientY)
    }
  })
}

function syncUpdatedResourceLocally(updated: ResourceView) {
  drawerResources.value = drawerResources.value.map(item => (item.id === updated.id ? updated : item))
  if (previewResource.value?.id === updated.id) previewResource.value = updated
  if (detailResource.value?.id === updated.id) detailResource.value = updated
  if (editTagsTarget.value?.id === updated.id) editTagsTarget.value = updated
}

async function handleSaveTags(resourceId: string, tagNames: string[]) {
  editTagsBusy.value = true
  try {
    const saved = await rt.resources.setTags(resourceId, tagNames)
    store.upsertResource(saved)
    syncUpdatedResourceLocally(toResourceView(saved))
    editTagsOpen.value = false
    const updated = await loadGlobalMap({ silent: true })
    if (updated) await refreshOpenDrawer()
  } catch (cause) {
    toast.error(userErrorMessage(cause, '保存标签失败'))
  } finally {
    editTagsBusy.value = false
  }
}

async function handleRenameChange(resource: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>) {
  const nextTitle = event.target.value.trim()
  detailEditingKey.value = null
  if (!nextTitle || nextTitle === resource.title) return
  try {
    const saved = await rt.resources.updateTitle(resource.id, nextTitle)
    store.upsertResource(saved)
    syncUpdatedResourceLocally(toResourceView(saved))
  } catch (cause) {
    toast.error(userErrorMessage(cause, '重命名失败'))
  }
}

async function handleNoteChange(resource: ResourceView, note: string, editor: WebUiTextarea | null) {
  if (note === resource.note) return
  try {
    const saved = await rt.resources.updateNote(resource.id, note)
    store.upsertResource(saved)
    syncUpdatedResourceLocally(toResourceView(saved))
  } catch (cause) {
    toast.error(userErrorMessage(cause, '保存备注失败'))
    const current = detailResource.value
    if (editor && current?.id === resource.id && editor.value !== current.note) {
      editor.value = current.note
    }
  }
}

async function handleConfirmDelete() {
  const target = deleteTarget.value
  if (!target) return
  deleteBusy.value = true
  try {
    await rt.resources.remove(target.id)
    store.removeResources([target.id])
    drawerResources.value = drawerResources.value.filter(item => item.id !== target.id)
    drawerTotal.value = Math.max(0, drawerTotal.value - 1)
    if (previewResource.value?.id === target.id) previewOpen.value = false
    if (detailResource.value?.id === target.id) detailOpen.value = false
    deleteDialogOpen.value = false
    const updated = await loadGlobalMap({ silent: true })
    if (updated) await refreshOpenDrawer()
  } catch (cause) {
    toast.error(userErrorMessage(cause, '删除资源失败'))
  } finally {
    deleteBusy.value = false
  }
}

async function handleOpenDefault(resource: ResourceView) {
  const src = primarySource(resource)
  if (!src) return
  try {
    await rt.system.openExternal(src.location)
  } catch (cause) {
    toast.error(userErrorMessage(cause, '无法打开资源'))
  }
}

async function handleShowInFileManager(source: ResourceSourceView) {
  try {
    await rt.system.showInFileManager(source.location)
  } catch (cause) {
    toast.error(userErrorMessage(cause, '无法在文件管理器中显示'))
  }
}

async function handleCopyResource(resource: ResourceView) {
  const source = resource.preferred?.available
    ? resource.preferred
    : (resource.sources.find(item => item.available) ?? primarySource(resource))
  if (!source || !source.location) return
  if (source.type === 'file' && !source.available) return
  try {
    if (source.type === 'file') {
      await rt.system.writeClipboardFilePath(source.location)
    } else {
      await rt.system.writeClipboardText(source.location)
    }
    toast.success('已复制到剪贴板', { position: 'top-center' })
  } catch {
    toast.warning('无法复制到剪贴板，请稍后重试', { position: 'top-center' })
  }
}

async function handleCopyLocation(source: ResourceSourceView) {
  if (!source.location) return
  try {
    await rt.system.writeClipboardText(source.location)
    toast.success('已复制到剪贴板')
  } catch {
    toast.warning('无法写入剪贴板，请重试')
  }
}

async function resolveDefaultOpenWith(resource: ResourceView): Promise<string> {
  const src = primarySource(resource)
  if (!src || !rt.isAvailable) return ''
  try {
    return await rt.system.defaultOpenWith(src.location)
  } catch {
    return ''
  }
}

async function resolveDefaultOpenWithIcon(resource: ResourceView): Promise<string | null> {
  const src = primarySource(resource)
  if (!src || !rt.isAvailable) return null
  try {
    return await rt.system.defaultOpenWithIcon(src.location)
  } catch {
    return null
  }
}

// ==================== 路由离开守卫（先 web-ui shake() 震完再弹确认弹窗） ====================
async function waitForPageShake(): Promise<void> {
  shake()
  const anim = document.documentElement.getAnimations?.().find(a => a.id === 'wui-shake')
  if (!anim) return
  try {
    await anim.finished
  } catch {
    // 动画被中断时直接继续弹出确认框
  }
}

function triggerLeaveDialogShake() {
  leaveDialogShaking.value = false
  if (shakeTimer) clearTimeout(shakeTimer)
  requestAnimationFrame(() => {
    leaveDialogShaking.value = true
    shakeTimer = setTimeout(() => {
      leaveDialogShaking.value = false
      shakeTimer = null
    }, 360)
  })
}

function settleLeaveGuard(allow: boolean) {
  leaveDialogOpen.value = false
  const resolve = resolveLeaveGuard
  resolveLeaveGuard = null
  resolve?.(allow)
}

function handleLeaveDialogOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open) {
    settleLeaveGuard(false)
  }
}

onBeforeRouteLeave(async () => {
  if (!actionStack.hasLayoutChanges.value) return true
  if (leaveGuardPromise) {
    triggerLeaveDialogShake()
    return false
  }
  if (isShakingBeforeLeave) return false

  isShakingBeforeLeave = true
  try {
    await waitForPageShake()
  } finally {
    isShakingBeforeLeave = false
  }

  if (!actionStack.hasLayoutChanges.value) return true

  leaveDialogOpen.value = true
  leaveGuardPromise = new Promise<boolean>(resolve => {
    resolveLeaveGuard = resolve
  })
  try {
    return await leaveGuardPromise
  } finally {
    leaveGuardPromise = null
    resolveLeaveGuard = null
  }
})

// ==================== 键盘快捷键与 Esc 守卫 ====================
function isPrimaryMod(event: KeyboardEvent): boolean {
  const os = wailsPlatformOS()
  const isMac = os === 'darwin' || (!os && /Macintosh|Mac OS X/.test(navigator.userAgent))
  return isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

function handleWindowKeydown(event: KeyboardEvent) {
  if (event.isComposing) return

  if (event.key === 'Escape') {
    if (hasAnyModalOpen.value) return
    if (headerCompRef.value?.closeDropdown()) {
      event.preventDefault()
      return
    }
    if (actionStack.focusedNodeId.value || actionStack.focusedEdgeId.value) {
      event.preventDefault()
      actionStack.clearFocus()
    }
    return
  }

  if (hasAnyModalOpen.value) return

  const key = event.key.toLowerCase()
  if (isPrimaryMod(event) && (key === 'k' || key === 'f')) {
    event.preventDefault()
    headerCompRef.value?.openSearch()
    return
  }

  if (hasEditableFocus()) return

  if (isPrimaryMod(event) && key === 'z') {
    event.preventDefault()
    if (event.shiftKey) actionStack.redo()
    else actionStack.undo()
    return
  }
  if (isPrimaryMod(event) && key === 'y') {
    event.preventDefault()
    actionStack.redo()
    return
  }
  if (!event.metaKey && !event.ctrlKey && !event.altKey && event.key === '0') {
    event.preventDefault()
    canvasCompRef.value?.fitView(true)
  }
}

let headerObserver: ResizeObserver | null = null
let stopSyncBatch: (() => void) | null = null
let stopAvailability: (() => void) | null = null
let stopLibraryChanged: (() => void) | null = null

onMounted(() => {
  void loadGlobalMap()

  if (rt.isAvailable) {
    void rt.system.fileManagerIcon().then(icon => {
      fileManagerIconUrl.value = icon
    })
  }

  stopSyncBatch = rt.events.onSyncBatchApplied(() => {
    scheduleBackgroundRefresh()
  })
  stopAvailability = rt.events.onSourceAvailability(() => {
    scheduleBackgroundRefresh()
  })
  stopLibraryChanged = rt.events.onLibraryChanged(event => {
    if (event.origin === 'gui') return
    scheduleBackgroundRefresh()
  })

  if (headerRef.value) {
    headerHeight.value = Math.round(headerRef.value.getBoundingClientRect().height) || 60
    headerObserver = new ResizeObserver(entries => {
      const h = entries[0]?.contentRect.height
      if (h && h > 0) headerHeight.value = Math.round(h)
    })
    headerObserver.observe(headerRef.value)
  }

  window.addEventListener('keydown', handleWindowKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleWindowKeydown)
  headerObserver?.disconnect()
  stopSyncBatch?.()
  stopAvailability?.()
  stopLibraryChanged?.()
  if (refreshDebounceTimer) clearTimeout(refreshDebounceTimer)
  if (shakeTimer) clearTimeout(shakeTimer)
  if (resolveLeaveGuard) settleLeaveGuard(false)
})

const noopEditorRef = () => {}
</script>

<template>
  <header ref="headerRef" slot="header" class="w-full">
    <MapHeader
      ref="headerCompRef"
      :nodes="searchCandidates"
      :can-undo="actionStack.canUndo.value"
      :can-redo="actionStack.canRedo.value"
      :isolated-visible="actionStack.isolatedVisible.value"
      :isolated-count="isolatedCount"
      :mobile="mobile"
      @undo="actionStack.undo()"
      @redo="actionStack.redo()"
      @zoom-out="canvasCompRef?.zoomBy(0.8)"
      @zoom-in="canvasCompRef?.zoomBy(1.25)"
      @fit-view="canvasCompRef?.fitView(true)"
      @toggle-isolated="actionStack.toggleIsolatedVisible()"
      @preview-change="searchPreviewIds = $event"
      @commit-tag="handleCommitSearchTag"
    />
  </header>

  <!--
    画布向上延伸至 sticky header 下方，让 web-ui-layout 的 header-glow 半透明渐变与模糊直接作用于画布内容，
    与资源库页保持完全一致的顶部光晕效果。
  -->
  <div
    class="relative w-full overflow-hidden"
    :style="{
      marginTop: `-${headerHeight}px`,
      height: 'var(--wui-layout-viewport-height, 100dvh)'
    }"
  >
    <div
      v-if="loading && !hasLoadedOnce"
      class="grid h-full place-items-center"
      :style="{ paddingTop: `${headerHeight}px` }"
    >
      <span class="text-sm text-[#8a8a94] dark:text-(--wui-color-text-secondary)">正在构建关系图谱…</span>
    </div>

    <div
      v-else-if="hasLoadedOnce && renderNodes.length === 0"
      class="grid h-full place-items-center p-8 mobile:p-4"
      :style="{ paddingTop: `${headerHeight}px` }"
    >
      <div class="flex flex-col items-center gap-4 text-center">
        <web-ui-empty
          title="关系图谱还是空的"
          description="先在资料库中导入资源并打上标签，关系图谱会自动为您编织主题网络。"
          :size="72"
        />
        <div v-if="totalResourceCount === 0" class="flex items-center gap-3">
          <web-ui-button variant="primary" @click="router.push('/library')"> 前往资料库导入 </web-ui-button>
        </div>
      </div>
    </div>

    <MapCanvas
      v-else
      ref="canvasCompRef"
      :nodes="renderNodes"
      :edges="renderEdges"
      :focused-node-id="actionStack.focusedNodeId.value"
      :focused-edge-id="actionStack.focusedEdgeId.value"
      :search-preview-ids="searchPreviewIds"
      :isolated-visible="actionStack.isolatedVisible.value"
      :unconnected-count="unconnectedCount"
      :top-inset="headerHeight"
      @focus-node="actionStack.focusNode($event)"
      @focus-edge="actionStack.focusEdge($event)"
      @clear-focus="actionStack.clearFocus()"
      @open-node-drawer="openNodeDrawer"
      @open-edge-drawer="openEdgeDrawer"
      @open-unconnected-drawer="openUnconnectedDrawer"
      @move-node="(id, dx, dy) => actionStack.recordNodeMove(id, dx, dy)"
    />

    <!-- 资源探索抽屉 -->
    <MapResourceDrawer
      v-model:open="drawerOpen"
      :mode="drawerMode"
      :mobile="mobile"
      :loading="drawerLoading"
      :loading-more="drawerLoadingMore"
      :resources="drawerResources"
      :total="drawerTotal"
      :has-more="drawerHasMore"
      :cooccurring-tags="drawerCooccurring"
      :active-resource-id="
        previewOpen
          ? (previewResource?.id ?? null)
          : detailOpen
            ? (detailResource?.id ?? null)
            : editTagsOpen
              ? (editTagsTarget?.id ?? null)
              : selectedResourceId
      "
      @load-more="handleLoadMore"
      @select-resource="openPreview"
      @contextmenu-resource="handleRowContextMenu"
      @thumbnail-preview="openPreview"
      @switch-tag="handleSwitchTag"
      @open-in-library="handleOpenInLibrary"
    />

    <!-- 叠层预览抽屉 -->
    <PreviewDrawer
      v-model:open="previewOpen"
      :resource="previewResource"
      :mobile="mobile"
      :open-external="target => rt.system.openExternal(target)"
      :save-thumbnail="saveSourceThumbnail"
      :resolve-default-open-with="resolveDefaultOpenWith"
      :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
      :file-manager-icon-url="fileManagerIconUrl"
      @detail="openDetail"
      @show-in-file-manager="handleShowInFileManager"
      @copy="handleCopyResource"
      @copy-location="handleCopyLocation"
    />

    <!-- 叠层详情抽屉 -->
    <DetailDrawer
      v-model:open="detailOpen"
      :resource="detailResource"
      :mobile="mobile"
      :editing-name-key="detailEditingKey"
      :editor-ref="noopEditorRef"
      :replacing-source-ids="[]"
      :resolve-default-open-with="resolveDefaultOpenWith"
      :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
      :file-manager-icon-url="fileManagerIconUrl"
      @start-rename="detailEditingKey = DRAWER_TITLE_EDITOR_KEY"
      @rename-change="handleRenameChange"
      @cancel-rename="detailEditingKey = null"
      @note-change="handleNoteChange"
      @edit-tags="openEditTags"
      @delete="openDeleteConfirm"
      @preview="openPreview"
      @open-default="handleOpenDefault"
      @show-in-file-manager="handleShowInFileManager"
      @copy="handleCopyResource"
    />

    <!-- 叠层编辑标签弹窗 -->
    <EditTagsDialog
      v-model:open="editTagsOpen"
      :target="editTagsTarget"
      :all-tag-names="allTagNames"
      :tag-colors="tagColorsMap"
      :busy="editTagsBusy"
      @save="handleSaveTags"
    />

    <!-- 删除确认弹窗 -->
    <ConfirmDialog
      :open="deleteDialogOpen"
      title="删除资源"
      :message="deleteTarget ? `确定删除「${deleteTarget.title}」吗？此操作无法撤销。` : ''"
      confirm-label="删除"
      :busy="deleteBusy"
      :danger="true"
      :compact="true"
      @confirm="handleConfirmDelete"
      @cancel="deleteDialogOpen = false"
      @closed="deleteTarget = null"
    />

    <!-- 资源行右键菜单 -->
    <web-ui-context-menu ref="contextMenuRef">
      <div class="contents" slot="context-menu-hidden">
        <web-ui-dropdown-item v-if="contextResource" @click="openPreview(contextResource)">
          <web-ui-icon slot="prefix" :icon="codiconEye" :size="14" />
          预览
        </web-ui-dropdown-item>
        <web-ui-dropdown-item v-if="contextResource" @click="openDetail(contextResource)">
          <web-ui-icon slot="prefix" :icon="lucideInfo" :size="14" />
          详情
        </web-ui-dropdown-item>
        <web-ui-dropdown-item
          v-if="contextResource"
          data-testid="map-context-tags"
          @click="openEditTags(contextResource)"
        >
          <web-ui-icon slot="prefix" :icon="lucideTags" :size="14" />
          标签
        </web-ui-dropdown-item>
        <web-ui-dropdown-item v-if="contextResource?.available" @click="handleOpenDefault(contextResource)">
          <web-ui-icon slot="prefix" :icon="lucideExternalLink" :size="14" />
          打开
        </web-ui-dropdown-item>
        <web-ui-dropdown-item
          v-if="contextResource && availableFileSource(contextResource)"
          @click="handleShowInFileManager(availableFileSource(contextResource)!)"
        >
          <web-ui-icon slot="prefix" :icon="fileManagerIcon()" :size="14" />
          {{ fileManagerLabel() }}
        </web-ui-dropdown-item>
        <web-ui-dropdown-item
          v-if="contextResource"
          style="color: var(--wui-color-danger, #dc2626); --wui-icon-color: var(--wui-color-danger, #dc2626)"
          @click="openDeleteConfirm(contextResource)"
        >
          <web-ui-icon
            slot="prefix"
            class="[--wui-icon-color:var(--wui-color-danger)]"
            :icon="radixIconsTrash"
            :size="16"
          />
          删除
        </web-ui-dropdown-item>
      </div>
    </web-ui-context-menu>

    <!-- 离开图谱未保存布局确认弹窗（顶层模态 + 重复触发抖动反馈） -->
    <web-ui-dialog
      :open="leaveDialogOpen"
      controlled
      no-backdrop-close
      :class="['[--wui-dialog-width:340px]', { 'map-leave-dialog-shake': leaveDialogShaking }]"
      data-testid="map-leave-confirm-dialog"
      @open-change="handleLeaveDialogOpenChange"
    >
      <div slot="header">离开关系图谱？</div>
      <p class="m-0 text-sm leading-6 text-(--wui-color-text-secondary)">
        您刚手动调整了节点位置，离开页面后临时排布会恢复默认布局。
      </p>
      <div slot="footer" class="flex gap-3">
        <web-ui-button full variant="secondary" data-testid="map-leave-cancel-btn" @click="settleLeaveGuard(false)">
          留在此页
        </web-ui-button>
        <web-ui-button full variant="primary" data-testid="map-leave-confirm-btn" @click="settleLeaveGuard(true)">
          离开
        </web-ui-button>
      </div>
    </web-ui-dialog>
  </div>
</template>

<style scoped>
@keyframes map-dialog-shake {
  0%,
  100% {
    transform: translateX(0);
  }

  20% {
    transform: translateX(-6px);
  }

  40% {
    transform: translateX(6px);
  }

  60% {
    transform: translateX(-4px);
  }

  80% {
    transform: translateX(4px);
  }
}

.map-leave-dialog-shake {
  animation: map-dialog-shake 0.34s ease-in-out;
}
</style>
