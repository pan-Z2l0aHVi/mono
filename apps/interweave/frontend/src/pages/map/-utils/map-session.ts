import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'

import type { RenderUniverse, UniverseFocusTarget } from '@/components/map/engine'
import type { CooccurringTagDTO, LibraryRuntime, StarDTO, UniverseDTO } from '@/services/library'
import { toResourceView, type ResourceKind, type ResourceView, type TagColor } from '@/stores/library'

export const MAP_DRAWER_FETCH_ALL_LIMIT = 0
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

export type MapSearchCandidate =
  | { kind: 'star'; id: string; name: string; color: TagColor; resourceCount: number }
  | { kind: 'planet'; id: string; title: string; resourceKind: ResourceKind; shared: boolean }
  | { kind: 'comet'; id: string; title: string; resourceKind: ResourceKind }

export interface MapSessionPorts {
  /** 是否存在任意打开的叠层（弹窗/抽屉）；为 true 时将新快照暂存至 pendingUniverse 直至全部关闭 */
  hasOpenOverlays: () => boolean
  /** 统一错误上报（由页面桥接到 toast / 日志） */
  reportError: (cause: unknown, fallback: string) => void
  /** 拉取到最新快照时通知页面，便于检查打开中的预览/详情抽屉是否对应已删资源 */
  onSnapshotFetched?: (snapshot: UniverseDTO) => void
  /** 背景事件刷新防抖时长（毫秒），默认 200ms */
  debounceMs?: number
}

export interface MapSession {
  loading: Ref<boolean>
  hasLoadedOnce: Ref<boolean>
  universe: Ref<UniverseDTO | null>
  pendingUniverse: Ref<UniverseDTO | null>
  focusedTarget: Ref<UniverseFocusTarget | null>
  stars: ComputedRef<StarDTO[]>
  totalResourceCount: ComputedRef<number>
  renderUniverse: ComputedRef<RenderUniverse>
  searchCandidates: ComputedRef<MapSearchCandidate[]>
  drawerOpen: Ref<boolean>
  drawerMode: Ref<MapDrawerMode | null>
  drawerLoading: Ref<boolean>
  drawerResources: Ref<ResourceView[]>
  drawerTotal: Ref<number>
  drawerCooccurring: Ref<CooccurringTagDTO[]>
  focusTarget(target: UniverseFocusTarget | null): void
  clearFocus(): void
  loadUniverse(opts?: { silent?: boolean }): Promise<boolean>
  refreshOpenDrawer(): Promise<void>
  refreshAllSilent(): Promise<void>
  scheduleBackgroundRefresh(): void
  openStarDrawer(tagId: string): void
  openGravityLinkDrawer(sourceId: string, targetId: string): void
  patchDrawerResource(updated: ResourceView): void
  removeDrawerResource(resourceId: string): void
  start(): void
  dispose(): void
}

function emptyUniverseDTO(): UniverseDTO {
  return {
    systems: [],
    stars: [],
    planets: [],
    comets: [],
    gravity_links: [],
    systems_envelope_radius: 0,
    max_spiral_t: 4.2,
    galactic_angular_speed: -0.008,
    total_resource_count: 0,
    bounds: { min_x: 0, max_x: 0, min_y: 0, max_y: 0 },
    topology_hash: ''
  }
}

export function toRenderUniverse(dto: UniverseDTO | null): RenderUniverse {
  const src = dto ?? emptyUniverseDTO()
  return {
    systems: src.systems.map(sys => ({
      id: sys.id,
      multiStar: sys.multi_star,
      armIndex: sys.arm_index,
      spiralT: sys.spiral_t,
      centerX: sys.center_x,
      centerY: sys.center_y,
      orbitRadius: sys.orbit_radius,
      initialAngle: sys.initial_angle,
      angularSpeed: sys.angular_speed,
      coreAngularSpeed: sys.core_angular_speed,
      boundingRadius: sys.bounding_radius,
      starIds: sys.star_ids
    })),
    stars: src.stars.map(st => ({
      id: st.tag_id,
      name: st.name,
      color: st.color,
      systemId: st.system_id,
      x: st.x,
      y: st.y,
      localX: st.local_x,
      localY: st.local_y,
      radius: st.radius,
      envelopeRadius: st.envelope_radius,
      tiltAngle: st.tilt_angle,
      degree: st.degree,
      resourceCount: st.resource_count,
      topPriority: st.top_priority
    })),
    planets: src.planets.map(pl => ({
      id: pl.resource_id,
      title: pl.title,
      kind: pl.kind,
      thumbnailUrl: pl.thumbnail_url ?? '',
      available: pl.available,
      systemId: pl.system_id,
      starIds: pl.star_ids,
      shared: pl.shared,
      x: pl.x,
      y: pl.y,
      radius: pl.radius,
      orbit: {
        kind: pl.orbit.kind === 'shared' ? 'shared' : 'exclusive',
        semiMajor: pl.orbit.semi_major,
        semiMinor: pl.orbit.semi_minor,
        focusShift: pl.orbit.focus_shift,
        rotation: pl.orbit.rotation,
        initialPhase: pl.orbit.initial_phase,
        angularSpeed: pl.orbit.angular_speed
      }
    })),
    comets: src.comets.map(cm => ({
      id: cm.resource_id,
      title: cm.title,
      kind: cm.kind,
      thumbnailUrl: cm.thumbnail_url ?? '',
      available: cm.available,
      x: cm.x,
      y: cm.y,
      radius: cm.radius,
      tailAngle: cm.tail_angle,
      orbit: {
        kind: 'comet' as const,
        semiMajor: cm.orbit.semi_major,
        semiMinor: cm.orbit.semi_minor,
        focusShift: cm.orbit.focus_shift,
        rotation: cm.orbit.rotation,
        initialPhase: cm.orbit.initial_phase,
        angularSpeed: cm.orbit.angular_speed
      }
    })),
    gravityLinks: src.gravity_links.map(gl => ({
      id: `${gl.source_tag_id}::${gl.target_tag_id}`,
      sourceId: gl.source_tag_id,
      targetId: gl.target_tag_id,
      systemId: gl.system_id,
      weight: gl.weight
    })),
    systemsEnvelopeRadius: src.systems_envelope_radius,
    maxSpiralT: src.max_spiral_t,
    galacticAngularSpeed: src.galactic_angular_speed,
    totalResourceCount: src.total_resource_count,
    bounds: {
      minX: src.bounds.min_x,
      maxX: src.bounds.max_x,
      minY: src.bounds.min_y,
      maxY: src.bounds.max_y
    },
    topologyHash: src.topology_hash
  }
}

function reconcileFocusTarget(target: UniverseFocusTarget | null, snapshot: UniverseDTO): UniverseFocusTarget | null {
  if (!target) return null
  if (target.kind === 'star') {
    return snapshot.stars.some(s => s.tag_id === target.id) ? target : null
  }
  if (target.kind === 'gravityLink') {
    const alive = snapshot.gravity_links.some(l => `${l.source_tag_id}::${l.target_tag_id}` === target.id)
    return alive ? target : null
  }
  // 资源在行星与彗星之间流转时按稳定 resource_id 无缝延续焦点
  if (snapshot.planets.some(p => p.resource_id === target.id)) {
    return { kind: 'planet', id: target.id }
  }
  if (snapshot.comets.some(c => c.resource_id === target.id)) {
    return { kind: 'comet', id: target.id }
  }
  return null
}

/**
 * 星系图谱会话：集中管理 GetUniverse 加载序列、叠层打开期间 pendingUniverse 暂存、
 * 焦点存续校验、统一搜索候选构建、探索抽屉刷新与双轨 200ms 防抖后台事件订阅。
 */
export function useMapSession(runtime: LibraryRuntime, ports: MapSessionPorts): MapSession {
  const debounceMs = ports.debounceMs ?? MAP_REFRESH_DEBOUNCE_MS

  const loading = ref(false)
  const hasLoadedOnce = ref(false)
  const universe = ref<UniverseDTO | null>(null)
  const pendingUniverse = ref<UniverseDTO | null>(null)
  const focusedTarget = ref<UniverseFocusTarget | null>(null)

  const stars = computed<StarDTO[]>(() => universe.value?.stars ?? [])
  const totalResourceCount = computed(() => universe.value?.total_resource_count ?? 0)
  const renderUniverse = computed<RenderUniverse>(() => toRenderUniverse(universe.value))

  const searchCandidates = computed<MapSearchCandidate[]>(() => {
    const dto = universe.value
    if (!dto) return []
    const items: MapSearchCandidate[] = []
    for (const s of dto.stars) {
      items.push({
        kind: 'star',
        id: s.tag_id,
        name: s.name,
        color: s.color,
        resourceCount: s.resource_count
      })
    }
    for (const p of dto.planets) {
      items.push({
        kind: 'planet',
        id: p.resource_id,
        title: p.title,
        resourceKind: p.kind,
        shared: p.shared
      })
    }
    for (const c of dto.comets) {
      items.push({
        kind: 'comet',
        id: c.resource_id,
        title: c.title,
        resourceKind: c.kind
      })
    }
    return items
  })

  const drawerOpen = ref(false)
  const drawerMode = ref<MapDrawerMode | null>(null)
  const drawerLoading = ref(false)
  const drawerResources = ref<ResourceView[]>([])
  const drawerTotal = ref(0)
  const drawerCooccurring = ref<CooccurringTagDTO[]>([])

  const internal: {
    universeReqSeq: number
    drawerReqSeq: number
    refreshDebounceTimer: ReturnType<typeof setTimeout> | null
    stopSyncBatch: (() => void) | null
    stopAvailability: (() => void) | null
    stopLibraryChanged: (() => void) | null
    started: boolean
    disposed: boolean
  } = {
    universeReqSeq: 0,
    drawerReqSeq: 0,
    refreshDebounceTimer: null,
    stopSyncBatch: null,
    stopAvailability: null,
    stopLibraryChanged: null,
    started: false,
    disposed: false
  }

  function applyUniverseSnapshot(data: UniverseDTO) {
    universe.value = data
    pendingUniverse.value = null
    hasLoadedOnce.value = true
    focusedTarget.value = reconcileFocusTarget(focusedTarget.value, data)
  }

  const stopOverlayWatch = watch(
    () => ports.hasOpenOverlays() || drawerOpen.value,
    open => {
      if (!open && pendingUniverse.value) {
        applyUniverseSnapshot(pendingUniverse.value)
      }
    }
  )

  function focusTarget(target: UniverseFocusTarget | null) {
    focusedTarget.value = target
  }

  function clearFocus() {
    focusedTarget.value = null
  }

  function isDrawerModeAliveIn(mode: MapDrawerMode, snapshot: UniverseDTO | null): boolean {
    const list = snapshot?.stars ?? []
    if (mode.kind === 'tag') {
      return list.some(s => s.tag_id === mode.tagId)
    }
    return list.some(s => s.tag_id === mode.tagAId) && list.some(s => s.tag_id === mode.tagBId)
  }

  async function loadUniverse(opts?: { silent?: boolean }): Promise<boolean> {
    if (!runtime.isAvailable || !runtime.map) {
      applyUniverseSnapshot(emptyUniverseDTO())
      return true
    }

    const seq = ++internal.universeReqSeq
    if (!opts?.silent && !hasLoadedOnce.value) loading.value = true
    try {
      const data = await runtime.map.getUniverse()
      if (internal.disposed || seq !== internal.universeReqSeq) return false

      ports.onSnapshotFetched?.(data)

      const overlaysOpen = ports.hasOpenOverlays() || drawerOpen.value
      if (hasLoadedOnce.value && overlaysOpen) {
        // 任意叠层打开期间暂存新快照，不立即切动画布；待全部叠层关闭后再应用
        pendingUniverse.value = data
      } else {
        applyUniverseSnapshot(data)
      }
      return true
    } catch (cause) {
      if (internal.disposed || seq !== internal.universeReqSeq) return false
      ports.reportError(cause, '加载星系图谱失败')
      return false
    } finally {
      if (!internal.disposed && seq === internal.universeReqSeq) loading.value = false
    }
  }

  function clearDrawerToEmptyState() {
    ++internal.drawerReqSeq
    drawerLoading.value = false
    drawerResources.value = []
    drawerTotal.value = 0
    drawerCooccurring.value = []
  }

  async function fetchDrawerAll(mode: MapDrawerMode) {
    if (!runtime.isAvailable || !runtime.map) return
    const seq = ++internal.drawerReqSeq
    drawerLoading.value = true

    try {
      if (mode.kind === 'tag') {
        const res = await runtime.map.getLocalMapPage(mode.tagId, MAP_DRAWER_FETCH_ALL_LIMIT, 0)
        if (internal.disposed || seq !== internal.drawerReqSeq) return
        drawerResources.value = res.resources.map(toResourceView)
        drawerTotal.value = res.total
        drawerCooccurring.value = res.cooccurring_tags
      } else {
        const res = await runtime.map.getBridgeResources(mode.tagAId, mode.tagBId, MAP_DRAWER_FETCH_ALL_LIMIT, 0)
        if (internal.disposed || seq !== internal.drawerReqSeq) return
        drawerResources.value = res.resources.map(toResourceView)
        drawerTotal.value = res.total
        drawerCooccurring.value = []
      }
    } catch (cause) {
      if (internal.disposed || seq !== internal.drawerReqSeq) return
      const latest = pendingUniverse.value ?? universe.value
      if (!isDrawerModeAliveIn(mode, latest)) {
        clearDrawerToEmptyState()
        return
      }
      ports.reportError(cause, '加载资源列表失败')
    } finally {
      if (!internal.disposed && seq === internal.drawerReqSeq) {
        drawerLoading.value = false
      }
    }
  }

  async function refreshOpenDrawer() {
    if (!drawerOpen.value || !drawerMode.value) return
    const mode = drawerMode.value
    const latest = pendingUniverse.value ?? universe.value
    if (!isDrawerModeAliveIn(mode, latest)) {
      clearDrawerToEmptyState()
      return
    }
    await fetchDrawerAll(mode)
  }

  async function refreshAllSilent() {
    const updated = await loadUniverse({ silent: true })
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

  function openStarDrawer(tagId: string) {
    const star = (pendingUniverse.value ?? universe.value)?.stars.find(s => s.tag_id === tagId)
    if (!star) return
    const mode: MapDrawerMode = {
      kind: 'tag',
      tagId: star.tag_id,
      tagName: star.name,
      tagColor: star.color
    }
    drawerMode.value = mode
    drawerResources.value = []
    drawerCooccurring.value = []
    drawerTotal.value = star.resource_count
    drawerOpen.value = true
    void fetchDrawerAll(mode)
  }

  function openGravityLinkDrawer(sourceId: string, targetId: string) {
    const list = (pendingUniverse.value ?? universe.value)?.stars ?? []
    const a = list.find(s => s.tag_id === sourceId)
    const b = list.find(s => s.tag_id === targetId)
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
    drawerOpen.value = true
    void fetchDrawerAll(mode)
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
    void loadUniverse()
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
    loading,
    hasLoadedOnce,
    universe,
    pendingUniverse,
    focusedTarget,
    stars,
    totalResourceCount,
    renderUniverse,
    searchCandidates,
    drawerOpen,
    drawerMode,
    drawerLoading,
    drawerResources,
    drawerTotal,
    drawerCooccurring,
    focusTarget,
    clearFocus,
    loadUniverse,
    refreshOpenDrawer,
    refreshAllSilent,
    scheduleBackgroundRefresh,
    openStarDrawer,
    openGravityLinkDrawer,
    patchDrawerResource,
    removeDrawerResource,
    start,
    dispose
  }
}
