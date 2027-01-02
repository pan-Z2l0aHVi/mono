import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope, nextTick, ref } from 'vue'

import type {
  LibraryChangedEventDTO,
  LibraryRuntime,
  LocalMapDTO,
  MapSearchResourceDTO,
  UniverseDTO,
  UniverseSkeletonDTO,
  UniverseSystemPlanetsDTO,
  UntaggedResourcesDTO
} from '@/services/library'

import { useMapSession } from '../map-session'

type MapCaps = NonNullable<LibraryRuntime['map']>
type TagColor = UniverseDTO['stars'][number]['color']
type ResourceKind = UniverseDTO['planets'][number]['kind']

function makeUniverse(overrides?: Partial<UniverseDTO>): UniverseDTO {
  return fromPartial<UniverseDTO>({
    systems: [
      {
        id: 1,
        multi_star: true,
        arm_index: 0,
        spiral_t: 1,
        center_x: 100,
        center_y: 0,
        orbit_radius: 100,
        initial_angle: 0,
        angular_speed: -0.008,
        core_angular_speed: 0.02,
        bounding_radius: 260,
        star_ids: ['tag-a', 'tag-b']
      }
    ],
    stars: [
      {
        tag_id: 'tag-a',
        node_id: 'star:tag-a',
        name: 'Alpha',
        color: 'blue' as TagColor,
        system_id: 1,
        x: 0,
        y: 0,
        local_x: -100,
        local_y: 0,
        radius: 26,
        envelope_radius: 90,
        tilt_angle: 0,
        degree: 1,
        resource_count: 2,
        top_priority: true
      },
      {
        tag_id: 'tag-b',
        node_id: 'star:tag-b',
        name: 'Beta',
        color: 'pink' as TagColor,
        system_id: 1,
        x: 200,
        y: 0,
        local_x: 100,
        local_y: 0,
        radius: 24,
        envelope_radius: 80,
        tilt_angle: 0,
        degree: 1,
        resource_count: 1,
        top_priority: false
      }
    ],
    planets: [
      {
        resource_id: 'res-1',
        anchor_node_id: '',
        title: 'Shared Spec',
        kind: 'document' as ResourceKind,
        thumbnail_url: '',
        available: true,
        system_id: 1,
        star_ids: ['tag-a', 'tag-b'],
        shared: true,
        x: 100,
        y: 120,
        radius: 14,
        orbit: {
          kind: 'shared',
          semi_major: 150,
          semi_minor: 120,
          focus_shift: 0,
          rotation: 0,
          initial_phase: 1.5,
          angular_speed: 0.02
        }
      }
    ],
    comets: [
      {
        resource_id: 'res-comet',
        title: 'Loose Note',
        kind: 'file' as ResourceKind,
        thumbnail_url: '',
        available: true,
        x: 600,
        y: 0,
        radius: 12,
        orbit: {
          kind: 'comet',
          semi_major: 400,
          semi_minor: 280,
          focus_shift: 200,
          rotation: 0,
          initial_phase: 0,
          angular_speed: -0.02
        },
        tail_angle: Math.PI * 0.5
      }
    ],
    gravity_links: [
      {
        source_tag_id: 'tag-a',
        target_tag_id: 'tag-b',
        system_id: 1,
        weight: 1
      }
    ],
    systems_envelope_radius: 360,
    max_spiral_t: 4.2,
    galactic_angular_speed: -0.008,
    total_resource_count: 2,
    bounds: { min_x: -700, max_x: 700, min_y: -700, max_y: 700 },
    topology_hash: 'topology-1',
    ...overrides
  })
}

function createHarness() {
  let libraryChangedListener: ((event: LibraryChangedEventDTO) => void) | null = null
  let syncBatchListener: (() => void) | null = null

  const getUniverse = vi.fn<MapCaps['getUniverse']>(async () => makeUniverse())
  const getLocalMapPage = vi.fn<MapCaps['getLocalMapPage']>(async tagId =>
    fromPartial<LocalMapDTO>({
      focused_tag: { id: tagId, name: 'Alpha', color: 'blue' as TagColor },
      resources: [],
      total: 0,
      has_more: false,
      cooccurring_tags: []
    })
  )
  const getBridgeResources = vi.fn<MapCaps['getBridgeResources']>(async () =>
    fromPartial<Awaited<ReturnType<MapCaps['getBridgeResources']>>>({
      tag_a: { id: 'tag-a', name: 'Alpha', color: 'blue' as TagColor },
      tag_b: { id: 'tag-b', name: 'Beta', color: 'pink' as TagColor },
      resources: [],
      total: 0,
      has_more: false
    })
  )

  const runtime = fromPartial<LibraryRuntime>({
    isAvailable: true,
    map: {
      getUniverse,
      getLocalMapPage,
      getBridgeResources
    },
    events: {
      onSyncBatchApplied: (listener: () => void) => {
        syncBatchListener = () => listener()
        return () => {
          syncBatchListener = null
        }
      },
      onSourceAvailability: () => () => {},
      onLibraryChanged: (listener: (event: LibraryChangedEventDTO) => void) => {
        libraryChangedListener = listener
        return () => {
          libraryChangedListener = null
        }
      }
    }
  })

  return {
    runtime,
    getUniverse,
    getLocalMapPage,
    getBridgeResources,
    emitLibraryChanged: (ev: LibraryChangedEventDTO) => libraryChangedListener?.(ev),
    emitSyncBatch: () => syncBatchListener?.()
  }
}

describe('map/mapSession', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('加载星系快照并构建覆盖恒星、行星与彗星的统一搜索候选', async () => {
    const h = createHarness()
    const scope = effectScope()
    const session = scope.run(() =>
      useMapSession(h.runtime, {
        hasOpenOverlays: () => false,
        reportError: vi.fn<(cause: unknown, fallback: string) => void>()
      })
    )!

    const ok = await session.loadUniverse()
    expect(ok).toBe(true)
    expect(session.hasLoadedOnce.value).toBe(true)
    expect(session.totalResourceCount.value).toBe(2)
    expect(session.renderUniverse.value.stars).toHaveLength(2)
    expect(session.renderUniverse.value.planets).toHaveLength(1)
    expect(session.renderUniverse.value.comets).toHaveLength(1)
    expect(session.searchCandidates.value.map(c => `${c.kind}:${c.id}`)).toEqual([
      'star:tag-a',
      'star:tag-b',
      'planet:res-1',
      'comet:res-comet'
    ])

    session.dispose()
    scope.stop()
  })

  it('并发 loadUniverse 乱序返回时丢弃过期旧响应', async () => {
    const h = createHarness()
    let resolveFirst!: (dto: UniverseDTO) => void
    let resolveSecond!: (dto: UniverseDTO) => void

    h.getUniverse
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveFirst = resolve
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveSecond = resolve
          })
      )

    const scope = effectScope()
    const session = scope.run(() =>
      useMapSession(h.runtime, {
        hasOpenOverlays: () => false,
        reportError: vi.fn<(cause: unknown, fallback: string) => void>()
      })
    )!

    const first = session.loadUniverse()
    const second = session.loadUniverse({ silent: true })

    resolveSecond(makeUniverse({ topology_hash: 'topology-2', total_resource_count: 9 }))
    expect(await second).toBe(true)

    resolveFirst(makeUniverse({ topology_hash: 'topology-1', total_resource_count: 1 }))
    expect(await first).toBe(false)

    expect(session.universe.value?.topology_hash).toBe('topology-2')
    expect(session.totalResourceCount.value).toBe(9)

    session.dispose()
    scope.stop()
  })

  it('叠层打开期间将新快照暂存至 pendingUniverse，全部关闭后才切动画布并延续焦点', async () => {
    const h = createHarness()
    const overlayOpen = ref(false)
    const onSnapshotFetched = vi.fn<(snapshot: UniverseDTO) => void>()

    const scope = effectScope()
    const session = scope.run(() =>
      useMapSession(h.runtime, {
        hasOpenOverlays: () => overlayOpen.value,
        reportError: vi.fn<(cause: unknown, fallback: string) => void>(),
        onSnapshotFetched
      })
    )!

    await session.loadUniverse()
    session.focusTarget({ kind: 'comet', id: 'res-comet' })

    // 打开外部叠层后后台拉取新快照：res-comet 被打标变成了 planet
    overlayOpen.value = true
    const updatedSnapshot = makeUniverse({
      topology_hash: 'topology-2',
      planets: [
        ...makeUniverse().planets,
        {
          resource_id: 'res-comet',
          anchor_node_id: '',
          title: 'Loose Note',
          kind: 'file' as ResourceKind,
          thumbnail_url: '',
          available: true,
          system_id: 1,
          star_ids: ['tag-a'],
          shared: false,
          x: 40,
          y: 0,
          radius: 13,
          orbit: {
            kind: 'exclusive',
            semi_major: 40,
            semi_minor: 30,
            focus_shift: 0,
            rotation: 0,
            initial_phase: 0,
            angular_speed: 0.05
          }
        }
      ],
      comets: []
    })
    h.getUniverse.mockResolvedValueOnce(updatedSnapshot)

    await session.loadUniverse({ silent: true })
    expect(onSnapshotFetched).toHaveBeenCalledWith(updatedSnapshot)
    // 画布仍保持旧快照，新快照暂存
    expect(session.universe.value?.topology_hash).toBe('topology-1')
    expect(session.pendingUniverse.value?.topology_hash).toBe('topology-2')

    // 关闭叠层后自动应用，且焦点无缝从 comet 转为 planet
    overlayOpen.value = false
    await nextTick()
    expect(session.universe.value?.topology_hash).toBe('topology-2')
    expect(session.pendingUniverse.value).toBeNull()
    expect(session.focusedTarget.value).toEqual({ kind: 'planet', id: 'res-comet' })

    session.dispose()
    scope.stop()
  })

  it('后台事件 200ms 防抖且忽略 origin=gui 的 library:changed 事件', async () => {
    vi.useFakeTimers()
    const h = createHarness()
    const scope = effectScope()
    const session = scope.run(() =>
      useMapSession(h.runtime, {
        hasOpenOverlays: () => false,
        reportError: vi.fn<(cause: unknown, fallback: string) => void>(),
        debounceMs: 200
      })
    )!

    session.start()
    await Promise.resolve()
    expect(h.getUniverse).toHaveBeenCalledTimes(1)

    h.emitLibraryChanged({ scope: 'resource', resource_ids: ['res-1'], origin: 'gui' })
    await vi.advanceTimersByTimeAsync(250)
    expect(h.getUniverse).toHaveBeenCalledTimes(1)

    h.emitLibraryChanged({ scope: 'resource', resource_ids: ['res-1'], origin: 'mcp' })
    h.emitSyncBatch()
    await vi.advanceTimersByTimeAsync(199)
    expect(h.getUniverse).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.getUniverse).toHaveBeenCalledTimes(2)

    session.dispose()
    scope.stop()
  })

  it('抽屉所属标签在最新快照中消失时静默切为空态', async () => {
    const h = createHarness()
    const scope = effectScope()
    const session = scope.run(() =>
      useMapSession(h.runtime, {
        hasOpenOverlays: () => false,
        reportError: vi.fn<(cause: unknown, fallback: string) => void>()
      })
    )!

    await session.loadUniverse()
    session.openStarDrawer('tag-a')
    await Promise.resolve()

    h.getUniverse.mockResolvedValueOnce(
      makeUniverse({
        topology_hash: 'topology-without-a',
        stars: makeUniverse().stars.filter(s => s.tag_id !== 'tag-a')
      })
    )
    await session.refreshAllSilent()

    expect(session.drawerResources.value).toEqual([])
    expect(session.drawerTotal.value).toBe(0)

    session.dispose()
    scope.stop()
  })

  it('hiddenResourceIds 乐观过滤画布、恒星计数、搜索候选与抽屉，并自动清空命中的 focusedTarget', async () => {
    const h = createHarness()
    h.getLocalMapPage.mockResolvedValueOnce(
      fromPartial<LocalMapDTO>({
        focused_tag: { id: 'tag-a', name: 'Alpha', color: 'blue' as TagColor },
        resources: [
          {
            id: 'res-1',
            title: 'Shared Spec',
            note: '',
            kind: 'document' as ResourceKind,
            created_at: 1,
            updated_at: 1,
            sources: [],
            tags: []
          },
          {
            id: 'res-2',
            title: 'Other Spec',
            note: '',
            kind: 'document' as ResourceKind,
            created_at: 2,
            updated_at: 2,
            sources: [],
            tags: []
          }
        ],
        total: 2,
        has_more: false,
        cooccurring_tags: []
      })
    )
    const hidden = ref<ReadonlySet<string>>(new Set())
    const scope = effectScope()
    const session = scope.run(() =>
      useMapSession(h.runtime, {
        hasOpenOverlays: () => false,
        hiddenResourceIds: () => hidden.value,
        reportError: vi.fn<(cause: unknown, fallback: string) => void>()
      })
    )!

    await session.loadUniverse()
    session.focusTarget({ kind: 'planet', id: 'res-1' })
    session.openStarDrawer('tag-a')
    await Promise.resolve()

    expect(session.drawerResources.value.map(r => r.id)).toEqual(['res-1', 'res-2'])
    expect(session.drawerTotal.value).toBe(2)

    // 标记 res-1 乐观隐藏
    hidden.value = new Set(['res-1'])
    await nextTick()

    expect(session.renderUniverse.value.planets).toHaveLength(0)
    expect(session.renderUniverse.value.stars.find(s => s.id === 'tag-a')?.resourceCount).toBe(1)
    expect(session.renderUniverse.value.stars.find(s => s.id === 'tag-b')?.resourceCount).toBe(0)
    expect(session.totalResourceCount.value).toBe(1)
    expect(session.searchCandidates.value.some(c => c.id === 'res-1')).toBe(false)
    expect(session.drawerResources.value.map(r => r.id)).toEqual(['res-2'])
    expect(session.drawerTotal.value).toBe(1)
    expect(session.focusedTarget.value).toBeNull()

    // 撤销恢复：重新可见
    hidden.value = new Set()
    await nextTick()
    expect(session.renderUniverse.value.planets).toHaveLength(1)
    expect(session.totalResourceCount.value).toBe(2)
    expect(session.drawerResources.value.map(r => r.id)).toEqual(['res-1', 'res-2'])
    expect(session.drawerTotal.value).toBe(2)

    session.dispose()
    scope.stop()
  })

  it('pruneCommittedResources 扣减抽屉总数并作废在途抽屉请求，避免旧响应复活已删资源', async () => {
    const h = createHarness()
    let resolveInFlight!: (dto: LocalMapDTO) => void
    const res1Dto = {
      id: 'res-1',
      title: 'Shared Spec',
      note: '',
      kind: 'document' as ResourceKind,
      created_at: 1,
      updated_at: 1,
      sources: [],
      tags: []
    }
    const res2Dto = {
      id: 'res-2',
      title: 'Other Spec',
      note: '',
      kind: 'document' as ResourceKind,
      created_at: 2,
      updated_at: 2,
      sources: [],
      tags: []
    }
    h.getLocalMapPage
      .mockResolvedValueOnce(
        fromPartial<LocalMapDTO>({
          focused_tag: { id: 'tag-a', name: 'Alpha', color: 'blue' as TagColor },
          resources: [res1Dto, res2Dto],
          total: 2,
          has_more: false,
          cooccurring_tags: []
        })
      )
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveInFlight = resolve
          })
      )
      .mockResolvedValueOnce(
        fromPartial<LocalMapDTO>({
          focused_tag: { id: 'tag-a', name: 'Alpha', color: 'blue' as TagColor },
          resources: [res2Dto],
          total: 1,
          has_more: false,
          cooccurring_tags: []
        })
      )

    const scope = effectScope()
    const session = scope.run(() =>
      useMapSession(h.runtime, {
        hasOpenOverlays: () => false,
        reportError: vi.fn<(cause: unknown, fallback: string) => void>()
      })
    )!

    await session.loadUniverse()
    session.openStarDrawer('tag-a')
    await Promise.resolve()

    // 发起抽屉刷新，在途期间 res-1 提交删除
    const inFlightRefresh = session.refreshOpenDrawer()
    session.pruneCommittedResources(['res-1'])

    // 旧在途响应返回含 res-1 的列表，应被 seq 校验丢弃
    resolveInFlight(
      fromPartial<LocalMapDTO>({
        focused_tag: { id: 'tag-a', name: 'Alpha', color: 'blue' as TagColor },
        resources: [res1Dto, res2Dto],
        total: 2,
        has_more: false,
        cooccurring_tags: []
      })
    )
    await inFlightRefresh
    await Promise.resolve()

    expect(session.drawerResources.value.map(r => r.id)).toEqual(['res-2'])
    expect(session.drawerTotal.value).toBe(1)

    session.dispose()
    scope.stop()
  })

  it('抽屉已打开时切换标签保留旧列表直到新数据返回，避免先清空再填充造成闪烁跳变', async () => {
    const h = createHarness()
    let resolveTagB!: (dto: LocalMapDTO) => void
    const resA = {
      id: 'res-1',
      title: 'Alpha Resource',
      note: '',
      kind: 'document' as ResourceKind,
      created_at: 1,
      updated_at: 1,
      sources: [],
      tags: []
    }
    const resB = {
      id: 'res-2',
      title: 'Beta Resource',
      note: '',
      kind: 'document' as ResourceKind,
      created_at: 2,
      updated_at: 2,
      sources: [],
      tags: []
    }
    h.getLocalMapPage.mockReset()
    h.getLocalMapPage
      .mockResolvedValueOnce(
        fromPartial<LocalMapDTO>({
          focused_tag: { id: 'tag-a', name: 'Alpha', color: 'blue' as TagColor },
          resources: [resA],
          total: 1,
          has_more: false,
          cooccurring_tags: [{ tag_id: 'tag-b', name: 'Beta', color: 'pink' as TagColor, resource_count: 1 }]
        })
      )
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveTagB = resolve
          })
      )

    const scope = effectScope()
    const session = scope.run(() =>
      useMapSession(h.runtime, {
        hasOpenOverlays: () => false,
        reportError: vi.fn<(cause: unknown, fallback: string) => void>()
      })
    )!

    await session.loadUniverse()
    session.openStarDrawer('tag-a')
    await Promise.resolve()
    await Promise.resolve()
    expect(session.drawerResources.value.map(resource => resource.id)).toEqual(['res-1'])
    expect(session.drawerCooccurring.value).toHaveLength(1)

    session.openStarDrawer('tag-b')
    await nextTick()
    // 新请求尚未返回：标题已经切到目标标签，但资源列表与关联标签仍保持旧内容，不闪空态。
    expect(session.drawerMode.value).toMatchObject({ kind: 'tag', tagId: 'tag-b' })
    expect(session.drawerResources.value.map(resource => resource.id)).toEqual(['res-1'])
    expect(session.drawerTotal.value).toBe(1)
    expect(session.drawerCooccurring.value).toHaveLength(1)

    resolveTagB(
      fromPartial<LocalMapDTO>({
        focused_tag: { id: 'tag-b', name: 'Beta', color: 'pink' as TagColor },
        resources: [resB],
        total: 1,
        has_more: false,
        cooccurring_tags: []
      })
    )
    await Promise.resolve()
    await Promise.resolve()
    expect(session.drawerResources.value.map(resource => resource.id)).toEqual(['res-2'])
    expect(session.drawerCooccurring.value).toHaveLength(0)

    session.dispose()
    scope.stop()
  })

  it('抽屉切换标签请求失败时清空旧标签内容，不把错配列表留在新标题下', async () => {
    const h = createHarness()
    const reportError = vi.fn<(cause: unknown, fallback: string) => void>()
    const resA = {
      id: 'res-1',
      title: 'Alpha Resource',
      note: '',
      kind: 'document' as ResourceKind,
      created_at: 1,
      updated_at: 1,
      sources: [],
      tags: []
    }
    h.getLocalMapPage.mockReset()
    h.getLocalMapPage
      .mockResolvedValueOnce(
        fromPartial<LocalMapDTO>({
          focused_tag: { id: 'tag-a', name: 'Alpha', color: 'blue' as TagColor },
          resources: [resA],
          total: 1,
          has_more: false,
          cooccurring_tags: [{ tag_id: 'tag-b', name: 'Beta', color: 'pink' as TagColor, resource_count: 1 }]
        })
      )
      .mockRejectedValueOnce(new Error('network down'))

    const scope = effectScope()
    const session = scope.run(() =>
      useMapSession(h.runtime, {
        hasOpenOverlays: () => false,
        reportError
      })
    )!

    await session.loadUniverse()
    session.openStarDrawer('tag-a')
    await Promise.resolve()
    await Promise.resolve()
    expect(session.drawerResources.value.map(resource => resource.id)).toEqual(['res-1'])

    session.openStarDrawer('tag-b')
    await Promise.resolve()
    await Promise.resolve()
    expect(session.drawerMode.value).toMatchObject({ kind: 'tag', tagId: 'tag-b' })
    expect(session.drawerResources.value).toEqual([])
    expect(session.drawerTotal.value).toBe(0)
    expect(session.drawerCooccurring.value).toEqual([])
    expect(reportError).toHaveBeenCalled()

    session.dispose()
    scope.stop()
  })
})

describe('map/useMapSession 骨架与按需行星二层架构', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('优先调用 getUniverseSkeleton 首屏加载，并按需拉取星系行星、处理 stale 哈希与后端搜索/未分类抽屉', async () => {
    vi.useFakeTimers()
    const base = makeUniverse()
    const skeletonV1: UniverseSkeletonDTO = {
      systems: base.systems,
      stars: base.stars,
      nodes: base.nodes,
      gravity_links: base.gravity_links,
      systems_envelope_radius: base.systems_envelope_radius,
      max_spiral_t: base.max_spiral_t,
      galactic_angular_speed: base.galactic_angular_speed,
      total_resource_count: 100,
      total_comet_count: 12,
      bounds: base.bounds,
      topology_hash: 'hash-v1'
    }
    const skeletonV2: UniverseSkeletonDTO = {
      systems: base.systems,
      stars: base.stars,
      nodes: base.nodes,
      gravity_links: base.gravity_links,
      systems_envelope_radius: base.systems_envelope_radius,
      max_spiral_t: base.max_spiral_t,
      galactic_angular_speed: base.galactic_angular_speed,
      total_resource_count: 101,
      total_comet_count: 12,
      bounds: base.bounds,
      topology_hash: 'hash-v2'
    }

    const getUniverse = vi.fn<MapCaps['getUniverse']>()
    const getUniverseSkeleton = vi
      .fn<NonNullable<MapCaps['getUniverseSkeleton']>>()
      .mockResolvedValueOnce(skeletonV1)
      .mockResolvedValueOnce(skeletonV2)
    const getUniverseSystemPlanets = vi
      .fn<NonNullable<MapCaps['getUniverseSystemPlanets']>>()
      .mockResolvedValueOnce({
        topology_hash: 'hash-v1',
        stale: false,
        system_ids: [1],
        planets: base.planets,
        total: base.planets.length,
        has_more: false
      } satisfies UniverseSystemPlanetsDTO)
      .mockResolvedValueOnce({
        topology_hash: 'hash-v2',
        stale: true,
        system_ids: [2],
        planets: [],
        total: 0,
        has_more: false
      } satisfies UniverseSystemPlanetsDTO)
    const getUntaggedResources = vi.fn<NonNullable<MapCaps['getUntaggedResources']>>().mockResolvedValue({
      resources: [],
      total: 12,
      has_more: false
    } satisfies UntaggedResourcesDTO)
    const searchMapResources = vi.fn<NonNullable<MapCaps['searchMapResources']>>().mockResolvedValue([
      fromPartial<MapSearchResourceDTO>({
        resource_id: 'res-1',
        title: 'Shared Spec',
        kind: 'document' as ResourceKind,
        available: true,
        system_id: 1,
        star_ids: ['tag-a', 'tag-b'],
        untagged: false
      }),
      fromPartial<MapSearchResourceDTO>({
        resource_id: 'res-untagged',
        title: 'Loose Spec',
        kind: 'file' as ResourceKind,
        available: true,
        system_id: -1,
        star_ids: [],
        untagged: true
      })
    ])

    const runtime = fromPartial<LibraryRuntime>({
      isAvailable: true,
      map: {
        getUniverse,
        getUniverseSkeleton,
        getUniverseSystemPlanets,
        getUntaggedResources,
        searchMapResources,
        getLocalMapPage: vi.fn<MapCaps['getLocalMapPage']>(),
        getBridgeResources: vi.fn<MapCaps['getBridgeResources']>()
      },
      events: {
        onSyncBatchApplied: () => () => {},
        onSourceAvailability: () => () => {},
        onLibraryChanged: () => () => {}
      }
    })

    const scope = effectScope()
    const reportError = vi.fn<(cause: unknown, fallback: string) => void>()
    const session = scope.run(() =>
      useMapSession(runtime, {
        hasOpenOverlays: () => false,
        reportError
      })
    )!

    try {
      await session.loadUniverse()
      expect(getUniverseSkeleton).toHaveBeenCalledTimes(1)
      expect(getUniverse).not.toHaveBeenCalled()
      expect(session.totalCometCount.value).toBe(12)
      expect(session.renderUniverse.value.planets).toHaveLength(0)
      expect(session.renderUniverse.value.totalCometCount).toBe(12)
      // 骨架模式下同步搜索候选仅含恒星，不塞入行星/彗星
      expect(session.searchCandidates.value.every(c => c.kind === 'star')).toBe(true)

      // 1. 按需拉取星系 1 的行星
      session.requestSystemsPlanets([1])
      await vi.advanceTimersByTimeAsync(80)
      expect(getUniverseSystemPlanets).toHaveBeenCalledWith('hash-v1', [1], expect.any(Number), 0)
      expect(session.renderUniverse.value.planets.map(p => p.id)).toEqual(['res-1'])

      // 2. 命中缓存后重复请求星系 1 不再发 IPC
      session.requestSystemsPlanets([1])
      await vi.advanceTimersByTimeAsync(80)
      expect(getUniverseSystemPlanets).toHaveBeenCalledTimes(1)

      // 3. 服务端返回 stale=true 时静默重拉骨架并清空旧行星缓存
      await session.ensureSystemPlanetsLoaded(2)
      await Promise.resolve()
      await nextTick()
      expect(getUniverseSkeleton).toHaveBeenCalledTimes(2)
      expect(session.universe.value?.topology_hash).toBe('hash-v2')
      expect(session.renderUniverse.value.planets).toHaveLength(0)

      // 4. 后端搜索映射 tagged/untagged 候选
      const hits = await session.searchResources('Spec')
      expect(searchMapResources).toHaveBeenCalledWith('Spec', 10)
      expect(hits).toEqual([
        {
          kind: 'planet',
          id: 'res-1',
          title: 'Shared Spec',
          resourceKind: 'document',
          shared: true,
          systemId: 1
        },
        {
          kind: 'comet',
          id: 'res-untagged',
          title: 'Loose Spec',
          resourceKind: 'file',
          untagged: true
        }
      ])

      // 5. 未分类抽屉通过 getUntaggedResources 拉取
      session.openUntaggedDrawer()
      await Promise.resolve()
      expect(session.drawerOpen.value).toBe(true)
      expect(session.drawerMode.value).toEqual({ kind: 'untagged', totalCount: 12 })
      expect(getUntaggedResources).toHaveBeenCalledWith(100, 0)
      expect(reportError).not.toHaveBeenCalled()
    } finally {
      session.dispose()
      scope.stop()
    }
  })
})
