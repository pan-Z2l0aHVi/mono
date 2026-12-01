import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'

import {
  buildUntaggedNodes,
  computeNodeRadius,
  type RenderTagEdge,
  type RenderTagNode,
  type UntaggedNodeDescriptor
} from '@/components/map/engine'
import { useMapActionStack } from '@/composables/useMapActionStack'
import type { GlobalMapDTO, LibraryRuntime, TagNodeDTO } from '@/services/library'
import { toResourceView, type ResourceView, type TagColor } from '@/stores/library'

export const MAP_DRAWER_PAGE_SIZE = 50
export const MAP_UNTAGGED_FETCH_LIMIT = 300
export const MAP_REFRESH_DEBOUNCE_MS = 200

export type MapDrawerMode =
  | { kind: 'tag'; tagId: string; tagName: string; tagColor: TagColor }
  | {
      kind: 'bridge'
      tagAId: string
      tagAName: string
      tagAColor: TagColor
      tagBId: string
      tagBName: string
      tagBColor: TagColor
    }
  | { kind: 'unconnected' }

export type MapActionStack = ReturnType<typeof useMapActionStack>

export interface MapSearchCandidate {
  id: string
  name: string
  color: TagColor
  resourceCount: number
  isolated: boolean
}

export interface MapSessionPorts {
  /** 是否存在任意打开的叠层（弹窗/抽屉）；为 true 时推迟布局 reconcile 直至全部关闭 */
  hasOpenOverlays: () => boolean
  /** 统一错误上报（由页面桥接到 toast / 日志） */
  reportError: (cause: unknown, fallback: string) => void
  /** 背景事件刷新防抖时长（毫秒），默认 200ms */
  debounceMs?: number
}

export interface MapSession {
  actionStack: MapActionStack
  loading: Ref<boolean>
  hasLoadedOnce: Ref<boolean>
  globalMap: Ref<GlobalMapDTO | null>
  rawNodes: ComputedRef<TagNodeDTO[]>
  unconnectedCount: ComputedRef<number>
  totalResourceCount: ComputedRef<number>
  isolatedCount: ComputedRef<number>
  renderEdges: ComputedRef<RenderTagEdge[]>
  renderNodes: ComputedRef<RenderTagNode[]>
  searchCandidates: ComputedRef<MapSearchCandidate[]>
  drawerOpen: Ref<boolean>
  drawerMode: Ref<MapDrawerMode | null>
  drawerLoading: Ref<boolean>
  drawerLoadingMore: Ref<boolean>
  drawerResources: Ref<ResourceView[]>
  drawerTotal: Ref<number>
  drawerHasMore: Ref<boolean>
  drawerCooccurring: Ref<TagNodeDTO[]>
  loadGlobalMap(opts?: { silent?: boolean }): Promise<boolean>
  refreshOpenDrawer(): Promise<void>
  refreshAllSilent(): Promise<void>
  scheduleBackgroundRefresh(): void
  openNodeDrawer(tagId: string): void
  openEdgeDrawer(sourceId: string, targetId: string): void
  openUnconnectedDrawer(): void
  loadMoreDrawer(): void
  patchDrawerResource(updated: ResourceView): void
  removeDrawerResource(resourceId: string): void
  start(): void
  dispose(): void
}

function emptyGlobalMap(): GlobalMapDTO {
  return {
    tag_nodes: [],
    tag_edges: [],
    unconnected_resource_count: 0,
    total_resource_count: 0,
    bounds: { min_x: 0, max_x: 0, min_y: 0, max_y: 0 },
    topology_hash: ''
  }
}

/**
 * 关系图谱会话：集中管理全局图谱加载序列、未标记占位合成、`useMapActionStack` 拓扑 reconcile、
 * 探索抽屉分页窗口刷新与后台事件防抖订阅，使页面壳保持纯交互与叠层编排。
 */
export function useMapSession(runtime: LibraryRuntime, ports: MapSessionPorts): MapSession {
  const debounceMs = ports.debounceMs ?? MAP_REFRESH_DEBOUNCE_MS

  const loading = ref(false)
  const hasLoadedOnce = ref(false)
  const globalMap = ref<GlobalMapDTO | null>(null)
  const untaggedDescriptors = ref<UntaggedNodeDescriptor[]>([])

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
      tag_id: n.tag_id,
      name: n.name,
      color: n.color,
      resource_count: n.resource_count,
      degree: n.degree,
      component_id: n.component_id,
      component_hash: n.component_hash,
      isolated: n.isolated,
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

  const searchCandidates = computed<MapSearchCandidate[]>(() =>
    rawNodes.value.map(n => ({
      id: n.tag_id,
      name: n.name,
      color: n.color,
      resourceCount: n.resource_count,
      isolated: n.isolated
    }))
  )

  const drawerOpen = ref(false)
  const drawerMode = ref<MapDrawerMode | null>(null)
  const drawerLoading = ref(false)
  const drawerLoadingMore = ref(false)
  const drawerResources = ref<ResourceView[]>([])
  const drawerTotal = ref(0)
  const drawerHasMore = ref(false)
  const drawerCooccurring = ref<TagNodeDTO[]>([])

  const internal: {
    globalReqSeq: number
    drawerReqSeq: number
    pendingReconcile: boolean
    refreshDebounceTimer: ReturnType<typeof setTimeout> | null
    stopSyncBatch: (() => void) | null
    stopAvailability: (() => void) | null
    stopLibraryChanged: (() => void) | null
    started: boolean
    disposed: boolean
  } = {
    globalReqSeq: 0,
    drawerReqSeq: 0,
    pendingReconcile: false,
    refreshDebounceTimer: null,
    stopSyncBatch: null,
    stopAvailability: null,
    stopLibraryChanged: null,
    started: false,
    disposed: false
  }

  const stopOverlayWatch = watch(
    () => ports.hasOpenOverlays() || drawerOpen.value,
    open => {
      if (!open && internal.pendingReconcile) {
        internal.pendingReconcile = false
        actionStack.reconcileAfterRefresh()
      }
    }
  )

  async function loadUntaggedDescriptors(seq: number, count: number) {
    if (!runtime.isAvailable || !runtime.map || count <= 0) {
      untaggedDescriptors.value = []
      return
    }
    try {
      const res = await runtime.map.listUnconnectedResources(Math.min(count, MAP_UNTAGGED_FETCH_LIMIT), 0)
      if (internal.disposed || seq !== internal.globalReqSeq) return
      untaggedDescriptors.value = res.resources.map(r => ({
        id: r.id,
        name: r.title
      }))
    } catch {
      if (internal.disposed || seq !== internal.globalReqSeq) return
      // 名称拉取失败时清空旧描述，回退到占位灰色节点，不展示过期资源名称
      untaggedDescriptors.value = []
    }
  }

  async function loadGlobalMap(opts?: { silent?: boolean }): Promise<boolean> {
    if (!runtime.isAvailable || !runtime.map) {
      globalMap.value = emptyGlobalMap()
      untaggedDescriptors.value = []
      hasLoadedOnce.value = true
      return true
    }

    const seq = ++internal.globalReqSeq
    if (!opts?.silent && !hasLoadedOnce.value) loading.value = true
    try {
      const data = await runtime.map.getGlobalMap()
      if (internal.disposed || seq !== internal.globalReqSeq) return false
      globalMap.value = data
      hasLoadedOnce.value = true
      if (ports.hasOpenOverlays() || drawerOpen.value) {
        internal.pendingReconcile = true
      } else {
        internal.pendingReconcile = false
        actionStack.reconcileAfterRefresh()
      }
      void loadUntaggedDescriptors(seq, data.unconnected_resource_count)
      return true
    } catch (cause) {
      if (internal.disposed || seq !== internal.globalReqSeq) return false
      ports.reportError(cause, '加载关系图谱失败')
      return false
    } finally {
      if (!internal.disposed && seq === internal.globalReqSeq) loading.value = false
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
    ++internal.drawerReqSeq
    drawerLoading.value = false
    drawerLoadingMore.value = false
    drawerResources.value = []
    drawerTotal.value = 0
    drawerHasMore.value = false
    drawerCooccurring.value = []
  }

  async function fetchDrawerPage(mode: MapDrawerMode, offset: number, append: boolean, limit = MAP_DRAWER_PAGE_SIZE) {
    if (!runtime.isAvailable || !runtime.map) return
    const seq = ++internal.drawerReqSeq
    if (append) drawerLoadingMore.value = true
    else drawerLoading.value = true

    try {
      if (mode.kind === 'tag') {
        const res = await runtime.map.getLocalMapPage(mode.tagId, limit, offset)
        if (internal.disposed || seq !== internal.drawerReqSeq) return
        const mapped = res.resources.map(toResourceView)
        drawerResources.value = append ? [...drawerResources.value, ...mapped] : mapped
        drawerTotal.value = res.total
        drawerHasMore.value = res.has_more
        drawerCooccurring.value = res.cooccurring_tags
      } else if (mode.kind === 'bridge') {
        const res = await runtime.map.getBridgeResources(mode.tagAId, mode.tagBId, limit, offset)
        if (internal.disposed || seq !== internal.drawerReqSeq) return
        const mapped = res.resources.map(toResourceView)
        drawerResources.value = append ? [...drawerResources.value, ...mapped] : mapped
        drawerTotal.value = res.total
        drawerHasMore.value = res.has_more
        drawerCooccurring.value = []
      } else {
        const res = await runtime.map.listUnconnectedResources(limit, offset)
        if (internal.disposed || seq !== internal.drawerReqSeq) return
        const mapped = res.resources.map(toResourceView)
        drawerResources.value = append ? [...drawerResources.value, ...mapped] : mapped
        drawerTotal.value = res.total
        drawerHasMore.value = res.has_more
        drawerCooccurring.value = []
      }
    } catch (cause) {
      if (internal.disposed || seq !== internal.drawerReqSeq) return
      if (!isDrawerModeAlive(mode)) {
        clearDrawerToEmptyState()
        return
      }
      ports.reportError(cause, '加载资源列表失败')
    } finally {
      if (!internal.disposed && seq === internal.drawerReqSeq) {
        drawerLoading.value = false
        drawerLoadingMore.value = false
      }
    }
  }

  async function refreshOpenDrawer() {
    if (!drawerOpen.value || !drawerMode.value) return
    const mode = drawerMode.value
    if (!isDrawerModeAlive(mode)) {
      clearDrawerToEmptyState()
      return
    }
    const limit = Math.max(MAP_DRAWER_PAGE_SIZE, drawerResources.value.length)
    await fetchDrawerPage(mode, 0, false, limit)
  }

  async function refreshAllSilent() {
    const updated = await loadGlobalMap({ silent: true })
    if (updated) await refreshOpenDrawer()
  }

  function scheduleBackgroundRefresh() {
    if (internal.disposed) return
    if (internal.refreshDebounceTimer) clearTimeout(internal.refreshDebounceTimer)
    internal.refreshDebounceTimer = setTimeout(() => {
      internal.refreshDebounceTimer = null
      void refreshAllSilent()
    }, debounceMs)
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

  function loadMoreDrawer() {
    if (!drawerMode.value || drawerLoadingMore.value || !drawerHasMore.value) return
    void fetchDrawerPage(drawerMode.value, drawerResources.value.length, true)
  }

  function patchDrawerResource(updated: ResourceView) {
    drawerResources.value = drawerResources.value.map(item => (item.id === updated.id ? updated : item))
  }

  function removeDrawerResource(resourceId: string) {
    drawerResources.value = drawerResources.value.filter(item => item.id !== resourceId)
    drawerTotal.value = Math.max(0, drawerTotal.value - 1)
  }

  function start() {
    if (internal.started || internal.disposed) return
    internal.started = true
    void loadGlobalMap()
    internal.stopSyncBatch = runtime.events.onSyncBatchApplied(() => {
      scheduleBackgroundRefresh()
    })
    internal.stopAvailability = runtime.events.onSourceAvailability(() => {
      scheduleBackgroundRefresh()
    })
    internal.stopLibraryChanged = runtime.events.onLibraryChanged(event => {
      if (event.origin === 'gui') return
      scheduleBackgroundRefresh()
    })
  }

  function dispose() {
    internal.disposed = true
    stopOverlayWatch()
    internal.stopSyncBatch?.()
    internal.stopSyncBatch = null
    internal.stopAvailability?.()
    internal.stopAvailability = null
    internal.stopLibraryChanged?.()
    internal.stopLibraryChanged = null
    if (internal.refreshDebounceTimer) {
      clearTimeout(internal.refreshDebounceTimer)
      internal.refreshDebounceTimer = null
    }
  }

  return {
    actionStack,
    loading,
    hasLoadedOnce,
    globalMap,
    rawNodes,
    unconnectedCount,
    totalResourceCount,
    isolatedCount,
    renderEdges,
    renderNodes,
    searchCandidates,
    drawerOpen,
    drawerMode,
    drawerLoading,
    drawerLoadingMore,
    drawerResources,
    drawerTotal,
    drawerHasMore,
    drawerCooccurring,
    loadGlobalMap,
    refreshOpenDrawer,
    refreshAllSilent,
    scheduleBackgroundRefresh,
    openNodeDrawer,
    openEdgeDrawer,
    openUnconnectedDrawer,
    loadMoreDrawer,
    patchDrawerResource,
    removeDrawerResource,
    start,
    dispose
  }
}
