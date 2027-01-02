import { computed, ref, shallowRef, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue'

import type { CooccurringTagDTO, LibraryRuntime, PlanetDTO, StarDTO, UniverseDTO } from '@/services/library'

type UniverseSkeletonLike = Omit<UniverseDTO, 'planets' | 'comets'> & {
  total_comet_count: number
}
import { toResourceView, type ResourceKind, type ResourceView, type TagColor } from '@/stores/library'
import type { RenderPlanet, RenderUniverse, UniverseFocusTarget } from '@/utils/map-engine'

export const MAP_DRAWER_FETCH_ALL_LIMIT = 0
export const MAP_UNTAGGED_DRAWER_PAGE_LIMIT = 100
export const MAP_REFRESH_DEBOUNCE_MS = 200
export const MAP_PLANETS_FETCH_DEBOUNCE_MS = 60
export const MAP_MAX_CACHED_SYSTEMS = 24
export const MAP_MAX_CACHED_PLANETS = 12000
export const MAP_SYSTEM_PLANETS_BATCH_LIMIT = 4000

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
  | { kind: 'untagged'; totalCount: number }

export type MapSearchCandidate =
  | { kind: 'star'; id: string; name: string; color: TagColor; resourceCount: number }
  | { kind: 'planet'; id: string; title: string; resourceKind: ResourceKind; shared: boolean; systemId?: number }
  | { kind: 'comet'; id: string; title: string; resourceKind: ResourceKind; untagged?: boolean }

export interface MapSessionPorts {
  /** 是否存在任意打开的叠层（弹窗/抽屉）；为 true 时将新快照暂存至 pendingUniverse 直至全部关闭 */
  hasOpenOverlays: () => boolean
  /** 统一错误上报（由页面桥接到 toast / 日志） */
  reportError: (cause: unknown, fallback: string) => void
  /** 拉取到最新快照时通知页面，便于检查打开中的预览/详情抽屉是否对应已删资源 */
  onSnapshotFetched?: (snapshot: UniverseDTO) => void
  /** 待删除（可撤销窗口内）的资源 ID 集合，用于派生层乐观隐藏 */
  hiddenResourceIds?: () => ReadonlySet<string>
  /** 背景事件刷新防抖时长（毫秒），默认 200ms */
  debounceMs?: number
}

export interface MapSession {
  loading: Ref<boolean>
  hasLoadedOnce: Ref<boolean>
  universe: ShallowRef<UniverseDTO | null>
  pendingUniverse: ShallowRef<UniverseDTO | null>
  focusedTarget: Ref<UniverseFocusTarget | null>
  stars: ComputedRef<StarDTO[]>
  totalResourceCount: ComputedRef<number>
  totalCometCount: ComputedRef<number>
  renderUniverse: ComputedRef<RenderUniverse>
  searchCandidates: ComputedRef<MapSearchCandidate[]>
  drawerOpen: Ref<boolean>
  drawerMode: Ref<MapDrawerMode | null>
  drawerLoading: Ref<boolean>
  drawerResources: ComputedRef<ResourceView[]>
  drawerTotal: ComputedRef<number>
  drawerCooccurring: Ref<CooccurringTagDTO[]>
  focusTarget(target: UniverseFocusTarget | null): void
  clearFocus(): void
  loadUniverse(opts?: { silent?: boolean }): Promise<boolean>
  requestSystemsPlanets(systemIds: readonly number[]): void
  ensureSystemPlanetsLoaded(systemId: number): Promise<boolean>
  searchResources(query: string, limit?: number): Promise<MapSearchCandidate[]>
  refreshOpenDrawer(): Promise<void>
  refreshAllSilent(): Promise<void>
  scheduleBackgroundRefresh(): void
  openStarDrawer(tagId: string): void
  openGravityLinkDrawer(sourceId: string, targetId: string): void
  openUntaggedDrawer(): void
  patchDrawerResource(updated: ResourceView): void
  removeDrawerResource(resourceId: string): void
  pruneCommittedResources(ids: readonly string[]): void
  start(): void
  dispose(): void
}

function emptyUniverseDTO(): UniverseDTO {
  return {
    systems: [],
    stars: [],
    nodes: [],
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

function skeletonToUniverseDTO(skeleton: UniverseSkeletonLike): UniverseDTO {
  return {
    systems: skeleton.systems,
    stars: skeleton.stars,
    nodes: skeleton.nodes,
    planets: [],
    comets: [],
    gravity_links: skeleton.gravity_links,
    systems_envelope_radius: skeleton.systems_envelope_radius,
    max_spiral_t: skeleton.max_spiral_t,
    galactic_angular_speed: skeleton.galactic_angular_speed,
    total_resource_count: skeleton.total_resource_count,
    bounds: skeleton.bounds,
    topology_hash: skeleton.topology_hash
  }
}

export function toRenderPlanet(pl: PlanetDTO): RenderPlanet {
  return {
    id: pl.resource_id,
    title: pl.title,
    kind: pl.kind,
    thumbnailUrl: pl.thumbnail_url ?? '',
    available: pl.available,
    systemId: pl.system_id,
    anchorNodeId: pl.anchor_node_id,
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
  }
}

export function toRenderUniverse(dto: UniverseDTO | null, totalCometCount?: number): RenderUniverse {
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
      nodeId: st.node_id,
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
    nodes: (src.nodes ?? []).map(node => ({
      id: node.id,
      systemId: node.system_id,
      parentId: node.parent_id,
      kind: node.kind === 'cluster' ? 'cluster' : 'leaf',
      starId: node.star_id,
      leftId: node.left_id,
      rightId: node.right_id,
      mass: node.mass,
      envelopeRadius: node.envelope_radius,
      localX: node.local_x,
      localY: node.local_y,
      angularSpeed: node.angular_speed,
      x: node.x,
      y: node.y
    })),
    planets: src.planets.map(toRenderPlanet),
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
    totalCometCount: totalCometCount ?? src.comets.length,
    bounds: {
      minX: src.bounds.min_x,
      maxX: src.bounds.max_x,
      minY: src.bounds.min_y,
      maxY: src.bounds.max_y
    },
    topologyHash: src.topology_hash
  }
}

function reconcileFocusTarget(
  target: UniverseFocusTarget | null,
  snapshot: UniverseDTO,
  skeletonMode: boolean,
  loadedPlanetsBySystem: ReadonlyMap<number, RenderPlanet[]>
): UniverseFocusTarget | null {
  if (!target) return null
  if (target.kind === 'star') {
    return snapshot.stars.some(s => s.tag_id === target.id) ? target : null
  }
  if (target.kind === 'gravityLink') {
    const alive = snapshot.gravity_links.some(l => `${l.source_tag_id}::${l.target_tag_id}` === target.id)
    return alive ? target : null
  }
  if (skeletonMode) {
    if (target.kind === 'planet') {
      for (const bucket of loadedPlanetsBySystem.values()) {
        if (bucket.some(p => p.id === target.id)) return target
      }
    }
    return null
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

const EMPTY_ID_SET: ReadonlySet<string> = new Set()

function filterUniverseByExcludedIds(dto: UniverseDTO | null, excludedIds: ReadonlySet<string>): UniverseDTO | null {
  if (!dto || excludedIds.size === 0) return dto
  const hiddenByStar = new Map<string, number>()
  let hiddenCount = 0
  const planets = dto.planets.filter(planet => {
    if (excludedIds.has(planet.resource_id)) {
      hiddenCount += 1
      for (const starId of planet.star_ids) {
        hiddenByStar.set(starId, (hiddenByStar.get(starId) ?? 0) + 1)
      }
      return false
    }
    return true
  })
  const comets = dto.comets.filter(comet => {
    if (excludedIds.has(comet.resource_id)) {
      hiddenCount += 1
      return false
    }
    return true
  })
  if (hiddenCount === 0) return dto
  const stars: StarDTO[] =
    hiddenByStar.size === 0
      ? dto.stars
      : dto.stars.map(star => {
          const decrement = hiddenByStar.get(star.tag_id)
          if (!decrement) return star
          return {
            tag_id: star.tag_id,
            node_id: star.node_id,
            name: star.name,
            color: star.color,
            system_id: star.system_id,
            x: star.x,
            y: star.y,
            local_x: star.local_x,
            local_y: star.local_y,
            radius: star.radius,
            envelope_radius: star.envelope_radius,
            tilt_angle: star.tilt_angle,
            degree: star.degree,
            resource_count: Math.max(0, star.resource_count - decrement),
            top_priority: star.top_priority
          }
        })
  return {
    systems: dto.systems,
    stars,
    nodes: dto.nodes,
    planets,
    comets,
    gravity_links: dto.gravity_links,
    systems_envelope_radius: dto.systems_envelope_radius,
    max_spiral_t: dto.max_spiral_t,
    galactic_angular_speed: dto.galactic_angular_speed,
    total_resource_count: Math.max(0, dto.total_resource_count - hiddenCount),
    bounds: dto.bounds,
    topology_hash: dto.topology_hash
  }
}

/**
 * 星系图谱会话：
 * - 优先走二层架构（GetUniverseSkeleton 首屏骨架 + GetUniverseSystemPlanets 按需星系行星 LRU 缓存 + SearchMapResources 后端搜索），
 *   避免 Vue 深代理与全量 10 万条行星/彗星 IPC；
 * - 对未实现新接口的旧 mock / demo 自动回退至 GetUniverse 保持兼容。
 */
export function useMapSession(runtime: LibraryRuntime, ports: MapSessionPorts): MapSession {
  const debounceMs = ports.debounceMs ?? MAP_REFRESH_DEBOUNCE_MS
  const supportsSkeletonApi = Boolean(
    runtime.isAvailable &&
    typeof runtime.map?.getUniverseSkeleton === 'function' &&
    typeof runtime.map?.getUniverseSystemPlanets === 'function'
  )

  const loading = ref(false)
  const hasLoadedOnce = ref(false)
  const universe = shallowRef<UniverseDTO | null>(null)
  const pendingUniverse = shallowRef<UniverseDTO | null>(null)
  const skeletonCometCount = shallowRef(0)
  const pendingCometCount = shallowRef<number | null>(null)
  const focusedTarget = ref<UniverseFocusTarget | null>(null)

  // 原生 Map 按星系 ID 维护按需加载的 RenderPlanet[] LRU 缓存（脱离 Vue 深代理）
  const loadedPlanetsBySystem = new Map<number, RenderPlanet[]>()
  const inFlightSystemIds = new Set<number>()
  let lastRequestedVisibleIds: ReadonlySet<number> = new Set()
  const planetsCacheVersion = ref(0)

  const hiddenIds = computed<ReadonlySet<string>>(() => ports.hiddenResourceIds?.() ?? EMPTY_ID_SET)
  const visibleUniverse = computed<UniverseDTO | null>(() =>
    supportsSkeletonApi ? universe.value : filterUniverseByExcludedIds(universe.value, hiddenIds.value)
  )

  const stars = computed<StarDTO[]>(() => visibleUniverse.value?.stars ?? [])
  const totalResourceCount = computed(() => visibleUniverse.value?.total_resource_count ?? 0)
  const totalCometCount = computed(() =>
    supportsSkeletonApi ? skeletonCometCount.value : (visibleUniverse.value?.comets.length ?? 0)
  )

  // 骨架几何仅在 universe 变更时转换一次；按需行星增减时不重复映射 systems/stars/nodes/gravityLinks。
  const renderSkeletonBase = computed<RenderUniverse>(() =>
    toRenderUniverse(visibleUniverse.value, totalCometCount.value)
  )

  const renderUniverse = computed<RenderUniverse>(() => {
    const base = renderSkeletonBase.value
    if (!supportsSkeletonApi) return base
    // 读取版本号触发按需行星更新
    const cacheVersion = planetsCacheVersion.value
    if (cacheVersion < 0 || loadedPlanetsBySystem.size === 0) return base

    const hidden = hiddenIds.value
    const mergedPlanets: RenderPlanet[] = []
    for (const bucket of loadedPlanetsBySystem.values()) {
      for (let i = 0; i < bucket.length; i++) {
        const pl = bucket[i]!
        if (hidden.size > 0 && hidden.has(pl.id)) continue
        mergedPlanets.push(pl)
      }
    }
    return {
      ...base,
      planets: mergedPlanets
    }
  })

  // 骨架模式下仅保留内存恒星作为同步搜索候选，避免前端构造 10 万条大数组；资源搜索走后端防抖接口。
  const searchCandidates = computed<MapSearchCandidate[]>(() => {
    const dto = visibleUniverse.value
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
    if (!supportsSkeletonApi) {
      for (const p of dto.planets) {
        items.push({
          kind: 'planet',
          id: p.resource_id,
          title: p.title,
          resourceKind: p.kind,
          shared: p.shared,
          systemId: p.system_id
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
    }
    return items
  })

  const drawerOpen = ref(false)
  const drawerMode = ref<MapDrawerMode | null>(null)
  const drawerLoading = ref(false)
  const rawDrawerResources = ref<ResourceView[]>([])
  const rawDrawerTotal = ref(0)
  const drawerCooccurring = ref<CooccurringTagDTO[]>([])

  const drawerResources = computed<ResourceView[]>(() => {
    const hidden = hiddenIds.value
    if (hidden.size === 0) return rawDrawerResources.value
    return rawDrawerResources.value.filter(item => !hidden.has(item.id))
  })

  const drawerTotal = computed<number>(() => {
    const hidden = hiddenIds.value
    if (hidden.size === 0) return rawDrawerTotal.value
    let hiddenInDrawer = 0
    for (const item of rawDrawerResources.value) {
      if (hidden.has(item.id)) hiddenInDrawer += 1
    }
    return Math.max(0, rawDrawerTotal.value - hiddenInDrawer)
  })

  const internal: {
    universeReqSeq: number
    drawerReqSeq: number
    refreshDebounceTimer: ReturnType<typeof setTimeout> | null
    planetsFetchTimer: ReturnType<typeof setTimeout> | null
    queuedSystemIds: Set<number>
    stopSyncBatch: (() => void) | null
    stopAvailability: (() => void) | null
    stopLibraryChanged: (() => void) | null
    started: boolean
    disposed: boolean
  } = {
    universeReqSeq: 0,
    drawerReqSeq: 0,
    refreshDebounceTimer: null,
    planetsFetchTimer: null,
    queuedSystemIds: new Set(),
    stopSyncBatch: null,
    stopAvailability: null,
    stopLibraryChanged: null,
    started: false,
    disposed: false
  }

  function clearPlanetsCache() {
    loadedPlanetsBySystem.clear()
    inFlightSystemIds.clear()
    internal.queuedSystemIds.clear()
    if (internal.planetsFetchTimer) {
      clearTimeout(internal.planetsFetchTimer)
      internal.planetsFetchTimer = null
    }
    planetsCacheVersion.value += 1
  }

  function touchSystemLRU(sysId: number, planets: RenderPlanet[]) {
    if (loadedPlanetsBySystem.has(sysId)) {
      loadedPlanetsBySystem.delete(sysId)
    }
    loadedPlanetsBySystem.set(sysId, planets)
  }

  function evictPlanetsLRU() {
    let totalPlanets = 0
    for (const bucket of loadedPlanetsBySystem.values()) {
      totalPlanets += bucket.length
    }
    if (loadedPlanetsBySystem.size <= MAP_MAX_CACHED_SYSTEMS && totalPlanets <= MAP_MAX_CACHED_PLANETS) {
      return
    }
    for (const [sysId, bucket] of loadedPlanetsBySystem) {
      if (loadedPlanetsBySystem.size <= MAP_MAX_CACHED_SYSTEMS && totalPlanets <= MAP_MAX_CACHED_PLANETS) {
        break
      }
      if (lastRequestedVisibleIds.has(sysId)) continue
      loadedPlanetsBySystem.delete(sysId)
      totalPlanets -= bucket.length
    }
  }

  function applyUniverseSnapshot(data: UniverseDTO, cometCount?: number) {
    const prevHash = universe.value?.topology_hash ?? ''
    const nextHash = data.topology_hash
    if (supportsSkeletonApi && prevHash !== nextHash) {
      clearPlanetsCache()
    }
    universe.value = data
    pendingUniverse.value = null
    if (cometCount !== undefined) {
      skeletonCometCount.value = cometCount
    }
    pendingCometCount.value = null
    hasLoadedOnce.value = true
    focusedTarget.value = reconcileFocusTarget(focusedTarget.value, data, supportsSkeletonApi, loadedPlanetsBySystem)
  }

  const stopOverlayWatch = watch(
    () => ports.hasOpenOverlays() || drawerOpen.value,
    open => {
      if (!open && pendingUniverse.value) {
        applyUniverseSnapshot(pendingUniverse.value, pendingCometCount.value ?? undefined)
      }
    }
  )

  const stopHiddenWatch = watch(hiddenIds, hidden => {
    const current = focusedTarget.value
    if (current && (current.kind === 'planet' || current.kind === 'comet') && hidden.has(current.id)) {
      clearFocus()
    }
  })

  function focusTarget(target: UniverseFocusTarget | null) {
    focusedTarget.value = target
  }

  function clearFocus() {
    focusedTarget.value = null
  }

  function isDrawerModeAliveIn(mode: MapDrawerMode, snapshot: UniverseDTO | null): boolean {
    if (mode.kind === 'untagged') {
      return totalCometCount.value > 0
    }
    const list = snapshot?.stars ?? []
    if (mode.kind === 'tag') {
      return list.some(s => s.tag_id === mode.tagId)
    }
    return list.some(s => s.tag_id === mode.tagAId) && list.some(s => s.tag_id === mode.tagBId)
  }

  async function loadUniverse(opts?: { silent?: boolean }): Promise<boolean> {
    if (!runtime.isAvailable || !runtime.map) {
      applyUniverseSnapshot(emptyUniverseDTO(), 0)
      return true
    }

    const seq = ++internal.universeReqSeq
    if (!opts?.silent && !hasLoadedOnce.value) loading.value = true
    try {
      let data: UniverseDTO
      let cometCount: number | undefined
      if (supportsSkeletonApi && runtime.map.getUniverseSkeleton) {
        const skeleton = await runtime.map.getUniverseSkeleton()
        data = skeletonToUniverseDTO(skeleton)
        cometCount = skeleton.total_comet_count
      } else {
        data = await runtime.map.getUniverse()
        cometCount = data.comets.length
      }
      if (internal.disposed || seq !== internal.universeReqSeq) return false

      ports.onSnapshotFetched?.(data)

      const overlaysOpen = ports.hasOpenOverlays() || drawerOpen.value
      if (hasLoadedOnce.value && overlaysOpen) {
        // 任意叠层打开期间暂存新快照，不立即切动画布；待全部叠层关闭后再应用
        pendingUniverse.value = data
        pendingCometCount.value = cometCount ?? null
      } else {
        applyUniverseSnapshot(data, cometCount)
      }
      return true
    } catch (cause) {
      if (internal.disposed || seq !== internal.universeReqSeq) return false
      ports.reportError(cause, '加载星图失败')
      return false
    } finally {
      if (!internal.disposed && seq === internal.universeReqSeq) loading.value = false
    }
  }

  async function fetchSystemsPlanetsNow(systemIds: readonly number[]): Promise<boolean> {
    if (!supportsSkeletonApi || !runtime.map?.getUniverseSystemPlanets || internal.disposed) return false
    const currentHash = universe.value?.topology_hash ?? ''
    if (!currentHash) return false

    const toFetch: number[] = []
    for (const sid of systemIds) {
      if (loadedPlanetsBySystem.has(sid)) {
        // 命中缓存刷新 LRU 顺序
        touchSystemLRU(sid, loadedPlanetsBySystem.get(sid)!)
        continue
      }
      if (inFlightSystemIds.has(sid)) continue
      inFlightSystemIds.add(sid)
      toFetch.push(sid)
    }
    if (toFetch.length === 0) return true

    try {
      const res = await runtime.map.getUniverseSystemPlanets(currentHash, toFetch, MAP_SYSTEM_PLANETS_BATCH_LIMIT, 0)
      if (internal.disposed) return false

      if (res.stale) {
        // 服务端拓扑已变更：静默刷新骨架并放弃过期切片
        void loadUniverse({ silent: true })
        return false
      }
      // 期间若拓扑已切换则丢弃旧结果
      if ((universe.value?.topology_hash ?? '') !== currentHash) return false

      const grouped = new Map<number, RenderPlanet[]>()
      for (const sid of toFetch) {
        grouped.set(sid, [])
      }
      for (const pl of res.planets) {
        const bucket = grouped.get(pl.system_id)
        if (bucket) {
          bucket.push(toRenderPlanet(pl))
        }
      }
      for (const [sid, list] of grouped) {
        touchSystemLRU(sid, list)
      }
      evictPlanetsLRU()
      planetsCacheVersion.value += 1
      return true
    } catch (cause) {
      if (!internal.disposed) {
        ports.reportError(cause, '加载星系行星失败')
      }
      return false
    } finally {
      for (const sid of toFetch) {
        inFlightSystemIds.delete(sid)
      }
    }
  }

  function requestSystemsPlanets(systemIds: readonly number[]) {
    if (!supportsSkeletonApi || internal.disposed) return
    lastRequestedVisibleIds = new Set(systemIds)
    let hasMissing = false
    for (const sid of systemIds) {
      if (loadedPlanetsBySystem.has(sid)) {
        touchSystemLRU(sid, loadedPlanetsBySystem.get(sid)!)
        continue
      }
      if (!inFlightSystemIds.has(sid)) {
        internal.queuedSystemIds.add(sid)
        hasMissing = true
      }
    }
    if (!hasMissing) return
    if (internal.planetsFetchTimer) clearTimeout(internal.planetsFetchTimer)
    internal.planetsFetchTimer = setTimeout(() => {
      internal.planetsFetchTimer = null
      if (internal.queuedSystemIds.size === 0) return
      const batch = [...internal.queuedSystemIds]
      internal.queuedSystemIds.clear()
      void fetchSystemsPlanetsNow(batch)
    }, MAP_PLANETS_FETCH_DEBOUNCE_MS)
  }

  async function ensureSystemPlanetsLoaded(systemId: number): Promise<boolean> {
    if (!supportsSkeletonApi) return true
    if (loadedPlanetsBySystem.has(systemId)) {
      touchSystemLRU(systemId, loadedPlanetsBySystem.get(systemId)!)
      return true
    }
    return fetchSystemsPlanetsNow([systemId])
  }

  async function searchResources(query: string, limit = 10): Promise<MapSearchCandidate[]> {
    const trimmed = query.trim()
    if (!trimmed) return []
    if (!runtime.isAvailable || !runtime.map?.searchMapResources) return []
    try {
      const hits = await runtime.map.searchMapResources(trimmed, limit)
      const hidden = hiddenIds.value
      const out: MapSearchCandidate[] = []
      for (const hit of hits) {
        if (hidden.has(hit.resource_id)) continue
        if (hit.untagged) {
          out.push({
            kind: 'comet',
            id: hit.resource_id,
            title: hit.title,
            resourceKind: hit.kind,
            untagged: true
          })
        } else {
          out.push({
            kind: 'planet',
            id: hit.resource_id,
            title: hit.title,
            resourceKind: hit.kind,
            shared: hit.star_ids.length >= 2,
            systemId: hit.system_id
          })
        }
      }
      return out
    } catch {
      return []
    }
  }

  function clearDrawerToEmptyState() {
    ++internal.drawerReqSeq
    drawerLoading.value = false
    rawDrawerResources.value = []
    rawDrawerTotal.value = 0
    drawerCooccurring.value = []
  }

  async function fetchDrawerAll(mode: MapDrawerMode, options?: { keepStaleOnError?: boolean }) {
    if (!runtime.isAvailable || !runtime.map) return
    const seq = ++internal.drawerReqSeq
    drawerLoading.value = true

    try {
      if (mode.kind === 'tag') {
        const res = await runtime.map.getLocalMapPage(mode.tagId, MAP_DRAWER_FETCH_ALL_LIMIT, 0)
        if (internal.disposed || seq !== internal.drawerReqSeq) return
        rawDrawerResources.value = res.resources.map(toResourceView)
        rawDrawerTotal.value = res.total
        drawerCooccurring.value = res.cooccurring_tags
      } else if (mode.kind === 'bridge') {
        const res = await runtime.map.getBridgeResources(mode.tagAId, mode.tagBId, MAP_DRAWER_FETCH_ALL_LIMIT, 0)
        if (internal.disposed || seq !== internal.drawerReqSeq) return
        rawDrawerResources.value = res.resources.map(toResourceView)
        rawDrawerTotal.value = res.total
        drawerCooccurring.value = []
      } else if (runtime.map.getUntaggedResources) {
        const res = await runtime.map.getUntaggedResources(MAP_UNTAGGED_DRAWER_PAGE_LIMIT, 0)
        if (internal.disposed || seq !== internal.drawerReqSeq) return
        rawDrawerResources.value = res.resources.map(toResourceView)
        rawDrawerTotal.value = res.total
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
      // 切换目标后内容仍是上一个标签的旧列表：失败时不能把错配内容留在新标题下。
      if (!options?.keepStaleOnError) clearDrawerToEmptyState()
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
    await fetchDrawerAll(mode, { keepStaleOnError: true })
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
    // 抽屉已打开时切换标签保留旧列表直到新数据返回，避免先清空再填充造成闪烁与高度跳变。
    const preserveContent = drawerOpen.value && rawDrawerResources.value.length > 0
    drawerMode.value = mode
    if (!preserveContent) {
      rawDrawerResources.value = []
      drawerCooccurring.value = []
      rawDrawerTotal.value = star.resource_count
    }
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
    const preserveContent = drawerOpen.value && rawDrawerResources.value.length > 0
    drawerMode.value = mode
    if (!preserveContent) {
      rawDrawerResources.value = []
      drawerCooccurring.value = []
      rawDrawerTotal.value = 0
    }
    drawerOpen.value = true
    void fetchDrawerAll(mode)
  }

  function openUntaggedDrawer() {
    const count = totalCometCount.value
    const mode: MapDrawerMode = {
      kind: 'untagged',
      totalCount: count
    }
    const preserveContent = drawerOpen.value && rawDrawerResources.value.length > 0
    drawerMode.value = mode
    if (!preserveContent) {
      rawDrawerResources.value = []
      drawerCooccurring.value = []
      rawDrawerTotal.value = count
    }
    drawerOpen.value = true
    void fetchDrawerAll(mode)
  }

  function patchDrawerResource(updated: ResourceView) {
    rawDrawerResources.value = rawDrawerResources.value.map(item => (item.id === updated.id ? updated : item))
  }

  function removeDrawerResource(resourceId: string) {
    const before = rawDrawerResources.value.length
    rawDrawerResources.value = rawDrawerResources.value.filter(item => item.id !== resourceId)
    if (rawDrawerResources.value.length < before) {
      rawDrawerTotal.value = Math.max(0, rawDrawerTotal.value - 1)
    }
  }

  function pruneCommittedResources(ids: readonly string[]) {
    if (internal.disposed || ids.length === 0) return
    const idSet = new Set(ids)
    internal.universeReqSeq += 1
    internal.drawerReqSeq += 1
    if (supportsSkeletonApi) {
      let prunedAny = false
      for (const [sysId, bucket] of loadedPlanetsBySystem) {
        const filtered = bucket.filter(pl => !idSet.has(pl.id))
        if (filtered.length !== bucket.length) {
          loadedPlanetsBySystem.set(sysId, filtered)
          prunedAny = true
        }
      }
      if (prunedAny) planetsCacheVersion.value += 1
    } else {
      universe.value = filterUniverseByExcludedIds(universe.value, idSet)
      pendingUniverse.value = filterUniverseByExcludedIds(pendingUniverse.value, idSet)
    }
    if (universe.value) {
      focusedTarget.value = reconcileFocusTarget(
        focusedTarget.value,
        universe.value,
        supportsSkeletonApi,
        loadedPlanetsBySystem
      )
    }
    const beforeDrawer = rawDrawerResources.value.length
    if (beforeDrawer > 0) {
      rawDrawerResources.value = rawDrawerResources.value.filter(item => !idSet.has(item.id))
      const removedDrawerCount = beforeDrawer - rawDrawerResources.value.length
      if (removedDrawerCount > 0) {
        rawDrawerTotal.value = Math.max(0, rawDrawerTotal.value - removedDrawerCount)
      }
    }
    void refreshAllSilent()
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
    stopHiddenWatch()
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
    if (internal.planetsFetchTimer) {
      clearTimeout(internal.planetsFetchTimer)
      internal.planetsFetchTimer = null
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
    totalCometCount,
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
    requestSystemsPlanets,
    ensureSystemPlanetsLoaded,
    searchResources,
    refreshOpenDrawer,
    refreshAllSilent,
    scheduleBackgroundRefresh,
    openStarDrawer,
    openGravityLinkDrawer,
    openUntaggedDrawer,
    patchDrawerResource,
    removeDrawerResource,
    pruneCommittedResources,
    start,
    dispose
  }
}
