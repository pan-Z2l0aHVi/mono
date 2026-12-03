import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { nextTick, ref } from 'vue'

import type { GlobalMapDTO, LibraryChangedEventDTO, LibraryRuntime, LocalMapDTO } from '@/services/library'

import { MAP_DRAWER_PAGE_SIZE, useMapSession } from '../mapSession'

type MapResourceDTO = LocalMapDTO['resources'][number]
type TagColor = GlobalMapDTO['tag_nodes'][number]['color']
type SourceType = MapResourceDTO['sources'][number]['type']
type ResourceKind = MapResourceDTO['kind']

function makeResource(id: string, title = `资源 ${id}`): MapResourceDTO {
  return fromPartial<MapResourceDTO>({
    id,
    title,
    note: '',
    created_at: 1700000000,
    updated_at: 1700000000,
    sources: [
      {
        id: `src-${id}`,
        type: 'url' as SourceType,
        location: `https://example.com/${id}`,
        available: true,
        is_preferred: true,
        order_index: 0
      }
    ],
    tags: [{ id: 'tag-a', name: 'Alpha', color: 'blue' as TagColor }],
    kind: 'web' as ResourceKind,
    manual: true
  })
}

function makeGlobalMap(overrides?: Partial<GlobalMapDTO>): GlobalMapDTO {
  return fromPartial<GlobalMapDTO>({
    tag_nodes: [
      {
        tag_id: 'tag-a',
        name: 'Alpha',
        color: 'blue' as TagColor,
        resource_count: 2,
        x: 0,
        y: 0,
        degree: 1,
        component_id: 0,
        component_hash: 'comp-1',
        isolated: false
      },
      {
        tag_id: 'tag-b',
        name: 'Beta',
        color: 'pink' as TagColor,
        resource_count: 1,
        x: 120,
        y: 0,
        degree: 1,
        component_id: 0,
        component_hash: 'comp-1',
        isolated: false
      }
    ],
    tag_edges: [{ source_tag_id: 'tag-a', target_tag_id: 'tag-b', weight: 1 }],
    unconnected_resource_count: 1,
    total_resource_count: 3,
    bounds: { min_x: 0, max_x: 120, min_y: 0, max_y: 120 },
    topology_hash: 'topology-1',
    ...overrides
  })
}

function createFakeRuntime(overrides?: { isAvailable?: boolean; map?: Partial<NonNullable<LibraryRuntime['map']>> }) {
  type MapCaps = NonNullable<LibraryRuntime['map']>
  let syncListener: (() => void) | null = null
  let availabilityListener: (() => void) | null = null
  let libraryChangedListener: ((event: LibraryChangedEventDTO) => void) | null = null

  const getGlobalMap = vi.fn<MapCaps['getGlobalMap']>(async () => makeGlobalMap())
  const getLocalMapPage = vi.fn<MapCaps['getLocalMapPage']>(async tagId =>
    fromPartial<LocalMapDTO>({
      focused_tag: { id: tagId, name: 'Alpha', color: 'blue' as TagColor },
      resources: [makeResource('r1')],
      total: 1,
      has_more: false,
      cooccurring_tags: []
    })
  )
  const getBridgeResources = vi.fn<MapCaps['getBridgeResources']>(async () =>
    fromPartial<Awaited<ReturnType<MapCaps['getBridgeResources']>>>({
      tag_a: { id: 'tag-a', name: 'Alpha', color: 'blue' as TagColor },
      tag_b: { id: 'tag-b', name: 'Beta', color: 'pink' as TagColor },
      resources: [makeResource('r1')],
      total: 1,
      has_more: false
    })
  )
  const listUnconnectedResources = vi.fn<MapCaps['listUnconnectedResources']>(async () => ({
    resources: [makeResource('u1', '未标记笔记')],
    total: 1,
    has_more: false
  }))

  const runtime = fromPartial<LibraryRuntime>({
    isAvailable: overrides?.isAvailable ?? true,
    map: {
      getGlobalMap,
      getLocalMapPage,
      getBridgeResources,
      listUnconnectedResources,
      ...overrides?.map
    },
    events: {
      onSyncBatchApplied: (listener: () => void) => {
        syncListener = listener
        return () => {
          if (syncListener === listener) syncListener = null
        }
      },
      onSourceAvailability: (listener: () => void) => {
        availabilityListener = listener
        return () => {
          if (availabilityListener === listener) availabilityListener = null
        }
      },
      onLibraryChanged: (listener: (event: LibraryChangedEventDTO) => void) => {
        libraryChangedListener = listener
        return () => {
          if (libraryChangedListener === listener) libraryChangedListener = null
        }
      }
    }
  })

  return {
    runtime,
    getGlobalMap,
    getLocalMapPage,
    getBridgeResources,
    listUnconnectedResources,
    emitSyncBatch: () => syncListener?.(),
    emitAvailability: () => availabilityListener?.(),
    emitLibraryChanged: (event: LibraryChangedEventDTO) => libraryChangedListener?.(event),
    hasListeners: () => Boolean(syncListener || availabilityListener || libraryChangedListener)
  }
}

describe('useMapSession', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('runtime 不可用时回退为空图谱壳且不报错', async () => {
    const ctx = createFakeRuntime({ isAvailable: false })
    const reportError = vi.fn<(cause: unknown, fallback: string) => void>()
    const session = useMapSession(ctx.runtime, {
      hasOpenOverlays: () => false,
      reportError
    })

    try {
      const ok = await session.loadGlobalMap()
      expect(ok).toBe(true)
      expect(session.hasLoadedOnce.value).toBe(true)
      expect(session.renderNodes.value).toEqual([])
      expect(session.renderEdges.value).toEqual([])
      expect(reportError).not.toHaveBeenCalled()
    } finally {
      session.dispose()
    }
  })

  it('并发 loadGlobalMap 乱序返回时丢弃旧响应，且未标记描述拉取失败回退为占位节点', async () => {
    let resolveFirst!: (dto: GlobalMapDTO) => void
    let resolveSecond!: (dto: GlobalMapDTO) => void
    const ctx = createFakeRuntime()
    const reportError = vi.fn<(cause: unknown, fallback: string) => void>()
    const session = useMapSession(ctx.runtime, {
      hasOpenOverlays: () => false,
      reportError
    })

    try {
      // 首轮成功加载，验证未标记节点采用资源标题
      expect(await session.loadGlobalMap()).toBe(true)
      await Promise.resolve()
      await nextTick()
      const initialUntagged = session.renderNodes.value.filter(n => n.kind === 'untagged')
      expect(initialUntagged).toHaveLength(1)
      expect(initialUntagged[0]?.name).toBe('未标记笔记')

      ctx.getGlobalMap
        .mockImplementationOnce(
          () =>
            new Promise<GlobalMapDTO>(resolve => {
              resolveFirst = resolve
            })
        )
        .mockImplementationOnce(
          () =>
            new Promise<GlobalMapDTO>(resolve => {
              resolveSecond = resolve
            })
        )
      ctx.listUnconnectedResources.mockRejectedValueOnce(new Error('network'))

      const first = session.loadGlobalMap()
      const second = session.loadGlobalMap({ silent: true })

      resolveSecond(makeGlobalMap({ topology_hash: 'topology-2', unconnected_resource_count: 1 }))
      expect(await second).toBe(true)

      resolveFirst(makeGlobalMap({ topology_hash: 'topology-1', tag_nodes: [] }))
      expect(await first).toBe(false)

      expect(session.globalMap.value?.topology_hash).toBe('topology-2')
      expect(session.rawNodes.value).toHaveLength(2)
      // 未标记描述拉取失败后应清空旧标题并退回到占位节点，且不报错
      await Promise.resolve()
      await nextTick()
      const fallbackUntagged = session.renderNodes.value.filter(n => n.kind === 'untagged')
      expect(fallbackUntagged).toHaveLength(1)
      expect(fallbackUntagged[0]?.name).toBe('未标记资源 #1')
      expect(reportError).not.toHaveBeenCalled()
    } finally {
      session.dispose()
    }
  })

  it('叠层打开期间推迟 reconcileAfterRefresh，叠层关闭后补跑', async () => {
    const ctx = createFakeRuntime()
    const overlayOpen = ref(false)
    const session = useMapSession(ctx.runtime, {
      hasOpenOverlays: () => overlayOpen.value,
      reportError: vi.fn<(cause: unknown, fallback: string) => void>()
    })

    try {
      await session.loadGlobalMap()
      session.actionStack.focusNode('tag-a')
      expect(session.actionStack.focusedNodeId.value).toBe('tag-a')

      // 打开叠层后刷新，tag-a 已消失；此时不应立刻清空聚焦
      overlayOpen.value = true
      ctx.getGlobalMap.mockResolvedValueOnce(
        makeGlobalMap({
          tag_nodes: makeGlobalMap().tag_nodes.filter(n => n.tag_id !== 'tag-a'),
          tag_edges: []
        })
      )
      await session.loadGlobalMap({ silent: true })
      expect(session.actionStack.focusedNodeId.value).toBe('tag-a')

      // 叠层关闭后自动触发补跑 reconcile，聚焦节点被清理
      overlayOpen.value = false
      await nextTick()
      expect(session.actionStack.focusedNodeId.value).toBeNull()
    } finally {
      session.dispose()
    }
  })

  it('抽屉刷新保留已加载分页窗口，且标签消失时静默退回空态不报错', async () => {
    const ctx = createFakeRuntime()
    const page1 = Array.from({ length: MAP_DRAWER_PAGE_SIZE }, (_, i) => makeResource(`p1-${i}`))
    const page2 = Array.from({ length: 12 }, (_, i) => makeResource(`p2-${i}`))
    ctx.getLocalMapPage
      .mockResolvedValueOnce(
        fromPartial<LocalMapDTO>({
          focused_tag: { id: 'tag-a', name: 'Alpha', color: 'blue' as TagColor },
          resources: page1,
          total: 62,
          has_more: true,
          cooccurring_tags: []
        })
      )
      .mockResolvedValueOnce(
        fromPartial<LocalMapDTO>({
          focused_tag: { id: 'tag-a', name: 'Alpha', color: 'blue' as TagColor },
          resources: page2,
          total: 62,
          has_more: false,
          cooccurring_tags: []
        })
      )
      .mockResolvedValueOnce(
        fromPartial<LocalMapDTO>({
          focused_tag: { id: 'tag-a', name: 'Alpha', color: 'blue' as TagColor },
          resources: [...page1, ...page2],
          total: 62,
          has_more: false,
          cooccurring_tags: []
        })
      )

    const reportError = vi.fn<(cause: unknown, fallback: string) => void>()
    const session = useMapSession(ctx.runtime, {
      hasOpenOverlays: () => false,
      reportError
    })

    try {
      await session.loadGlobalMap()
      session.openNodeDrawer('tag-a')
      await vi.waitFor(() => expect(session.drawerResources.value).toHaveLength(MAP_DRAWER_PAGE_SIZE))

      session.loadMoreDrawer()
      await vi.waitFor(() => expect(session.drawerResources.value).toHaveLength(62))

      // 刷新抽屉应按已加载窗口 62 条拉取
      await session.refreshOpenDrawer()
      expect(ctx.getLocalMapPage).toHaveBeenLastCalledWith('tag-a', 62, 0)

      // 标签从图谱中消失后再刷新，直接回空态且不调用 getLocalMapPage 也不报错
      ctx.getGlobalMap.mockResolvedValueOnce(
        makeGlobalMap({
          tag_nodes: makeGlobalMap().tag_nodes.filter(n => n.tag_id !== 'tag-a'),
          tag_edges: []
        })
      )
      const callsBefore = ctx.getLocalMapPage.mock.calls.length
      await session.refreshAllSilent()
      expect(ctx.getLocalMapPage).toHaveBeenCalledTimes(callsBefore)
      expect(session.drawerResources.value).toEqual([])
      expect(session.drawerTotal.value).toBe(0)
      expect(reportError).not.toHaveBeenCalled()
    } finally {
      session.dispose()
    }
  })

  it('事件订阅忽略 gui 来源的 library:changed，合并高频事件防抖刷新，dispose 彻底解绑', async () => {
    vi.useFakeTimers()
    const ctx = createFakeRuntime()
    const session = useMapSession(ctx.runtime, {
      hasOpenOverlays: () => false,
      reportError: vi.fn<(cause: unknown, fallback: string) => void>(),
      debounceMs: 50
    })

    session.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(ctx.getGlobalMap).toHaveBeenCalledTimes(1)

    // gui 来源的 library:changed 不触发刷新
    ctx.emitLibraryChanged(fromPartial<LibraryChangedEventDTO>({ origin: 'gui' }))
    await vi.advanceTimersByTimeAsync(100)
    expect(ctx.getGlobalMap).toHaveBeenCalledTimes(1)

    // 多次外部事件合并为一次防抖刷新
    ctx.emitSyncBatch()
    ctx.emitAvailability()
    ctx.emitLibraryChanged(fromPartial<LibraryChangedEventDTO>({ origin: 'mcp' }))
    await vi.advanceTimersByTimeAsync(49)
    expect(ctx.getGlobalMap).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(ctx.getGlobalMap).toHaveBeenCalledTimes(2)

    // dispose 后解绑监听并取消未触发的定时器
    ctx.emitSyncBatch()
    session.dispose()
    expect(ctx.hasListeners()).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(ctx.getGlobalMap).toHaveBeenCalledTimes(2)
  })

  it('patchDrawerResource 与 removeDrawerResource 就地更新抽屉条目且 drawerTotal 下限为 0', async () => {
    const ctx = createFakeRuntime()
    const session = useMapSession(ctx.runtime, {
      hasOpenOverlays: () => false,
      reportError: vi.fn<(cause: unknown, fallback: string) => void>()
    })

    try {
      await session.loadGlobalMap()
      session.openNodeDrawer('tag-a')
      await vi.waitFor(() => expect(session.drawerResources.value).toHaveLength(1))
      expect(session.drawerTotal.value).toBe(1)

      const existing = session.drawerResources.value[0]!
      session.patchDrawerResource({ ...existing, title: '已更新标题' })
      expect(session.drawerResources.value[0]?.title).toBe('已更新标题')

      session.removeDrawerResource('r1')
      expect(session.drawerResources.value).toEqual([])
      expect(session.drawerTotal.value).toBe(0)

      // 再次移除不应使总数跌破 0
      session.removeDrawerResource('r1')
      expect(session.drawerTotal.value).toBe(0)
    } finally {
      session.dispose()
    }
  })
})
