import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiEditableText, WebUiMiddleEllipsis } from '@greypan/web-ui'
import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import type { GlobalMapDTO, LibraryChangedEventDTO, LibraryRuntime, LocalMapDTO } from '@/services/library'

import MapPage from '../map/index.vue'

type TagColor = GlobalMapDTO['tag_nodes'][number]['color']
type MapResourceDTO = LocalMapDTO['resources'][number]
type SourceType = MapResourceDTO['sources'][number]['type']
type ResourceKind = MapResourceDTO['kind']

function makeGlobalMap(): GlobalMapDTO {
  return fromPartial<GlobalMapDTO>({
    tag_nodes: [
      {
        tag_id: 'tag-go',
        name: 'Golang',
        color: 'blue' as TagColor,
        resource_count: 3,
        x: 0,
        y: 0,
        degree: 1,
        component_id: 0,
        component_hash: 'comp-a',
        isolated: false
      },
      {
        tag_id: 'tag-design',
        name: 'Design',
        color: 'pink' as TagColor,
        resource_count: 2,
        x: 180,
        y: 0,
        degree: 1,
        component_id: 0,
        component_hash: 'comp-a',
        isolated: false
      },
      {
        tag_id: 'tag-solo',
        name: 'SoloNote',
        color: 'emerald' as TagColor,
        resource_count: 1,
        x: 0,
        y: 220,
        degree: 0,
        component_id: 1,
        component_hash: 'comp-b',
        isolated: true
      }
    ],
    tag_edges: [
      {
        source_tag_id: 'tag-go',
        target_tag_id: 'tag-design',
        weight: 2
      }
    ],
    unconnected_resource_count: 2,
    total_resource_count: 6,
    bounds: { min_x: -40, max_x: 220, min_y: -40, max_y: 260 },
    topology_hash: 'topology-1'
  })
}

function makeLocalMap(tagId: string): LocalMapDTO {
  return fromPartial<LocalMapDTO>({
    focused_tag: { id: tagId, name: 'Golang', color: 'blue' as TagColor },
    resources: [
      {
        id: 'res-1',
        title: 'Go 并发编程实战',
        note: 'goroutine 笔记',
        created_at: 1700000000,
        updated_at: 1700000000,
        sources: [
          {
            id: 'src-1',
            type: 'url' as SourceType,
            location: 'https://go.dev/doc/effective_go',
            available: true,
            is_preferred: true,
            order_index: 0
          }
        ],
        tags: [
          { id: 'tag-go', name: 'Golang', color: 'blue' as TagColor },
          { id: 'tag-design', name: 'Design', color: 'pink' as TagColor }
        ],
        kind: 'web' as ResourceKind,
        manual: true
      }
    ],
    total: 1,
    has_more: false,
    cooccurring_tags: [
      {
        tag_id: 'tag-design',
        name: 'Design',
        color: 'pink' as TagColor,
        resource_count: 2,
        x: 180,
        y: 0,
        degree: 1,
        component_id: 0,
        component_hash: 'comp-a',
        isolated: false
      }
    ]
  })
}

function createMockRuntime() {
  type MapCaps = NonNullable<LibraryRuntime['map']>
  let libraryChangedListener: ((event: LibraryChangedEventDTO) => void) | null = null
  const runtime: LibraryRuntime = {
    isAvailable: true,
    map: {
      getGlobalMap: vi.fn<MapCaps['getGlobalMap']>(async () => makeGlobalMap()),
      getLocalMapPage: vi.fn<MapCaps['getLocalMapPage']>(async tagId => makeLocalMap(tagId)),
      getBridgeResources: vi.fn<MapCaps['getBridgeResources']>(async () =>
        fromPartial<Awaited<ReturnType<MapCaps['getBridgeResources']>>>({
          tag_a: { id: 'tag-go', name: 'Golang', color: 'blue' as TagColor },
          tag_b: { id: 'tag-design', name: 'Design', color: 'pink' as TagColor },
          resources: makeLocalMap('tag-go').resources,
          total: 1,
          has_more: false
        })
      ),
      listUnconnectedResources: vi.fn<MapCaps['listUnconnectedResources']>(async () => ({
        resources: makeLocalMap('tag-go').resources,
        total: 2,
        has_more: false
      }))
    },
    resources: {
      list: vi.fn<LibraryRuntime['resources']['list']>(async () => []),
      get: vi.fn<LibraryRuntime['resources']['get']>(),
      getByIds: vi.fn<LibraryRuntime['resources']['getByIds']>(async () => []),
      create: vi.fn<LibraryRuntime['resources']['create']>(),
      createMany: vi.fn<LibraryRuntime['resources']['createMany']>(async () => []),
      cancelBatch: vi.fn<LibraryRuntime['resources']['cancelBatch']>(async () => {}),
      updateTitle: vi.fn<LibraryRuntime['resources']['updateTitle']>(),
      updateNote: vi.fn<LibraryRuntime['resources']['updateNote']>(),
      remove: vi.fn<LibraryRuntime['resources']['remove']>(async () => {}),
      setTags: vi.fn<LibraryRuntime['resources']['setTags']>(),
      findLocationMatches: vi.fn<LibraryRuntime['resources']['findLocationMatches']>(async () => []),
      expandImportEntries: vi.fn<LibraryRuntime['resources']['expandImportEntries']>(async () => ({
        files: [],
        folders: 0
      })),
      prepareFilePreview: vi.fn<LibraryRuntime['resources']['prepareFilePreview']>(),
      releaseFilePreview: vi.fn<LibraryRuntime['resources']['releaseFilePreview']>(async () => {})
    },
    sources: fromPartial<LibraryRuntime['sources']>({
      probeOnOpen: vi.fn<LibraryRuntime['sources']['probeOnOpen']>(async () =>
        fromAny<Awaited<ReturnType<LibraryRuntime['sources']['probeOnOpen']>>, unknown>({
          outcome: 0,
          message: ''
        })
      )
    }),
    sync: fromPartial<LibraryRuntime['sync']>({}),
    media: {
      saveThumbnail: vi.fn<LibraryRuntime['media']['saveThumbnail']>(async () => {})
    },
    events: {
      onFilesDropped: () => () => {},
      onURLsDropped: () => () => {},
      onSourceAvailability: () => () => {},
      onPreviewRevoked: () => () => {},
      onResourceBatchProgress: () => () => {},
      onSyncBatchApplied: () => () => {},
      onLibraryChanged: listener => {
        libraryChangedListener = listener
        return () => {
          if (libraryChangedListener === listener) libraryChangedListener = null
        }
      },
      onSyncFolderChanged: () => () => {}
    },
    system: fromPartial<LibraryRuntime['system']>({
      openExternal: vi.fn<LibraryRuntime['system']['openExternal']>(async () => {}),
      showInFileManager: vi.fn<LibraryRuntime['system']['showInFileManager']>(async () => {}),
      writeClipboardFilePath: vi.fn<LibraryRuntime['system']['writeClipboardFilePath']>(async () => {}),
      writeClipboardText: vi.fn<LibraryRuntime['system']['writeClipboardText']>(async () => {}),
      defaultOpenWith: vi.fn<LibraryRuntime['system']['defaultOpenWith']>(async () => 'Browser'),
      defaultOpenWithIcon: vi.fn<LibraryRuntime['system']['defaultOpenWithIcon']>(async () => null),
      fileManagerIcon: vi.fn<LibraryRuntime['system']['fileManagerIcon']>(async () => null)
    })
  }
  return {
    runtime,
    emitLibraryChanged: (event: LibraryChangedEventDTO) => libraryChangedListener?.(event)
  }
}

const DummyLibrary = defineComponent({
  render: () => h('div', { 'data-testid': 'dummy-library' }, '资源库')
})

async function waitFrames(count = 3) {
  for (let i = 0; i < count; i++) {
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
  }
}

async function mountMapPage() {
  await page.viewport(1280, 800)
  const host = document.createElement('div')
  host.style.cssText = 'width: 1280px; height: 800px;'
  document.body.append(host)

  const { runtime, emitLibraryChanged } = createMockRuntime()
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/library', component: DummyLibrary },
      {
        path: '/map',
        component: defineComponent({
          render: () => h(MapPage, { runtime })
        })
      }
    ]
  })
  await router.push('/map')
  await router.isReady()

  const app = createApp({
    render: () =>
      h('web-ui-theme', { appearance: 'light' }, [
        h('div', { style: 'height: 800px; display: flex; flex-direction: column;' }, [h(RouterView)])
      ])
  })
  app.use(createPinia())
  app.use(router)
  app.mount(host)
  await nextTick()
  await waitFrames(4)

  return {
    host,
    router,
    runtime,
    emitLibraryChanged,
    unmount: () => {
      app.unmount()
      host.remove()
    }
  }
}

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn()
})

describe('MapPage 浏览器冒烟测试', () => {
  it('渲染 2D Canvas（无底部未标记胶囊）、搜索下拉与输入框等宽，并支持聚焦打开 iOS 卡片抽屉', async () => {
    const { host, runtime, unmount } = await mountMapPage()
    cleanups.push(unmount)

    const canvas = host.querySelector<HTMLCanvasElement>('[data-testid="map-canvas"]')
    expect(canvas).not.toBeNull()
    expect(canvas!.width).toBeGreaterThan(0)
    expect(canvas!.height).toBeGreaterThan(0)

    // 左下角未标记资源胶囊已移除，改为画布上的灰色散点节点并自动拉取名称
    expect(host.querySelector('[data-testid="map-unconnected-pill"]')).toBeNull()
    expect(runtime.map!.listUnconnectedResources).toHaveBeenCalled()

    // 打开顶部搜索框，验证下拉宽度与搜索框完全对齐
    const searchTrigger = host.querySelector<HTMLElement>('[data-testid="map-search-trigger"]')!
    searchTrigger.click()
    await nextTick()
    await waitFrames(3)

    const searchInput = host.querySelector<HTMLElement>('[data-testid="map-search-input"]')!
    const searchDropdown = host.querySelector<HTMLElement>('[data-testid="map-search-dropdown"]')!
    expect(searchInput).not.toBeNull()
    expect(searchDropdown).not.toBeNull()
    expect(
      Math.abs(searchDropdown.getBoundingClientRect().width - searchInput.getBoundingClientRect().width)
    ).toBeLessThanOrEqual(2)

    // 选择 Golang 节点 -> 聚焦并弹出「查看 3 项资源」胶囊
    const optionGo = host.querySelector<HTMLButtonElement>('[data-testid="map-search-option-tag-go"]')
    expect(optionGo).not.toBeNull()
    optionGo!.click()
    await nextTick()
    await waitFrames(3)

    const focusPill = host.querySelector<HTMLButtonElement>('[data-testid="map-focus-pill"]')
    expect(focusPill).not.toBeNull()
    expect(getComputedStyle(focusPill!).display).not.toBe('none')
    expect(focusPill!.textContent).toContain('查看 3 项资源')

    // 点击聚焦胶囊打开资源抽屉并加载单标签资源
    focusPill!.click()
    await nextTick()
    await waitFrames(3)

    expect(runtime.map!.getLocalMapPage).toHaveBeenCalledWith('tag-go', 50, 0)
    const drawer = host.querySelector('[data-testid="map-resource-drawer"]')
    expect(drawer?.hasAttribute('open')).toBe(true)

    // 抽屉按钮保持 web-ui-button 默认 size，不额外设置 size 属性
    const openLibraryBtn = drawer?.querySelector<HTMLElement>('[data-testid="map-drawer-open-library"]')
    expect(openLibraryBtn).not.toBeNull()
    expect(openLibraryBtn!.getAttribute('size')).not.toBe('sm')
    expect(openLibraryBtn!.getBoundingClientRect().height).toBeGreaterThanOrEqual(34)

    // 缩放、定位按钮组位于顶部 header 右侧
    const headerEl = host.querySelector('header[slot="header"]')
    const viewControls = headerEl?.querySelector('[data-testid="map-view-controls"]')
    expect(viewControls).not.toBeNull()
    expect(headerEl?.querySelector('[data-testid="map-zoom-in-btn"]')).not.toBeNull()
    expect(headerEl?.querySelector('[data-testid="map-fit-view-btn"]')).not.toBeNull()

    // 抽屉资源列表采用动态网格布局（每项最小宽度 320px）
    const resourceGrid = drawer?.querySelector<HTMLElement>('[data-testid="map-drawer-resource-grid"]')
    expect(resourceGrid).not.toBeNull()
    expect(getComputedStyle(resourceGrid!).display).toBe('grid')

    const rowEl = drawer?.querySelector<HTMLElement>('[data-resource-row]')
    expect(rowEl).not.toBeNull()
    const editable = rowEl?.querySelector<WebUiEditableText>('web-ui-editable-text')
    const ellipsis = rowEl?.querySelector<WebUiMiddleEllipsis>('web-ui-middle-ellipsis')
    expect(editable?.value ?? ellipsis?.text ?? rowEl?.getAttribute('aria-label')).toContain('Go 并发编程实战')

    // 右键资源项弹出菜单，点击「标签」打开编辑标签弹窗（复用 EditTagsDialog）
    const rowRect = rowEl!.getBoundingClientRect()
    rowEl!.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: rowRect.left + 20,
        clientY: rowRect.top + 20
      })
    )
    await nextTick()
    await waitFrames(3)

    const themeEl = host.querySelector('web-ui-theme')
    const tagsMenuItem =
      document.querySelector<HTMLElement>('[data-testid="map-context-tags"]') ??
      themeEl?.shadowRoot?.querySelector<HTMLElement>('[data-testid="map-context-tags"]') ??
      null
    expect(tagsMenuItem).not.toBeNull()
    expect(tagsMenuItem!.textContent?.trim()).toBe('标签')
    tagsMenuItem!.click()
    await nextTick()
    await waitFrames(3)

    const editTagsDialog = Array.from(document.querySelectorAll('web-ui-dialog')).find(
      el => el.hasAttribute('open') && el.querySelector('[slot="header"]')?.textContent?.trim() === '标签'
    )
    expect(editTagsDialog).toBeDefined()
  })

  it('拖拽节点产生布局改动后离开先触发 web-ui shake()，震完再弹出确认弹窗', async () => {
    const { host, router, unmount } = await mountMapPage()
    cleanups.push(unmount)

    // 先通过点击撤销/重做验证初始态为禁用
    const undoBtn = host.querySelector<HTMLElement>('[data-testid="map-undo-btn"]')!
    expect(undoBtn.hasAttribute('disabled')).toBe(true)

    // 先通过搜索聚焦到 tag-go 使它位于画布正中央，然后从画布中心拖拽它
    host.querySelector<HTMLElement>('[data-testid="map-search-trigger"]')!.click()
    await nextTick()
    host.querySelector<HTMLButtonElement>('[data-testid="map-search-option-tag-go"]')!.click()
    await nextTick()
    // 等待相机弹簧飞抵中心
    await new Promise(resolve => setTimeout(resolve, 450))
    await waitFrames(4)

    const canvas = host.querySelector<HTMLCanvasElement>('[data-testid="map-canvas"]')!
    const rect = canvas.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2

    canvas.dispatchEvent(
      new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: cx, clientY: cy, bubbles: true })
    )
    canvas.dispatchEvent(
      new PointerEvent('pointermove', { button: 0, pointerId: 1, clientX: cx + 90, clientY: cy + 40, bubbles: true })
    )
    canvas.dispatchEvent(
      new PointerEvent('pointerup', { button: 0, pointerId: 1, clientX: cx + 90, clientY: cy + 40, bubbles: true })
    )
    await nextTick()
    await waitFrames(2)

    expect(undoBtn.hasAttribute('disabled')).toBe(false)

    // 尝试路由离开 -> 先触发 web-ui shake()，震动期间弹窗尚未打开
    const navPromise = router.push('/library')
    await nextTick()
    const shakeAnim = document.documentElement.getAnimations().find(a => a.id === 'wui-shake')
    expect(shakeAnim).toBeDefined()
    const leaveDialog = host.querySelector('[data-testid="map-leave-confirm-dialog"]')
    expect(leaveDialog?.hasAttribute('open')).toBe(false)

    // 等待 shake() 完成后再弹出确认弹窗
    await shakeAnim!.finished
    await nextTick()
    await waitFrames(2)
    expect(leaveDialog?.hasAttribute('open')).toBe(true)

    // 点击「留在此页」取消离开
    host.querySelector<HTMLElement>('[data-testid="map-leave-cancel-btn"]')!.click()
    await navPromise
    await nextTick()
    expect(router.currentRoute.value.path).toBe('/map')

    // 再次尝试离开并等待 shake 完成后点击「离开」确认放行
    const navPromise2 = router.push('/library')
    await nextTick()
    const shakeAnim2 = document.documentElement.getAnimations().find(a => a.id === 'wui-shake')
    if (shakeAnim2) await shakeAnim2.finished
    await nextTick()
    await waitFrames(2)
    host.querySelector<HTMLElement>('[data-testid="map-leave-confirm-btn"]')!.click()
    await navPromise2
    await nextTick()
    expect(router.currentRoute.value.path).toBe('/library')
  })

  it('监听非 gui 的 library:changed 事件，刷新打开抽屉保持已加载窗口且标签消失时不触发报错', async () => {
    const { host, runtime, emitLibraryChanged, unmount } = await mountMapPage()
    cleanups.push(unmount)

    const getGlobalMapMock = vi.mocked(runtime.map!.getGlobalMap)
    const getLocalMapPageMock = vi.mocked(runtime.map!.getLocalMapPage)
    const initialGlobalCalls = getGlobalMapMock.mock.calls.length

    // 1) gui 来源的 library:changed 应被忽略，不触发图谱刷新
    emitLibraryChanged({ origin: 'gui', scope: 'resources', resource_ids: ['res-1'] })
    await new Promise(resolve => setTimeout(resolve, 260))
    expect(getGlobalMapMock.mock.calls.length).toBe(initialGlobalCalls)

    // 2) 打开 tag-go 抽屉，模拟已加载 60 条资源后收到非 gui 变更 -> 应按 limit=60 重拉（ADR-0010 §4）
    const baseLocal = makeLocalMap('tag-go')
    const baseRes = baseLocal.resources[0]!
    const sixtyResources = Array.from({ length: 60 }, (_, idx) => ({
      id: `res-${idx + 1}`,
      title: `Resource ${idx + 1}`,
      note: baseRes.note,
      created_at: baseRes.created_at,
      updated_at: baseRes.updated_at,
      sources: baseRes.sources,
      tags: baseRes.tags,
      kind: baseRes.kind,
      manual: baseRes.manual
    }))
    getLocalMapPageMock.mockResolvedValueOnce(
      fromPartial<LocalMapDTO>({
        focused_tag: baseLocal.focused_tag,
        resources: sixtyResources,
        total: 60,
        has_more: false,
        cooccurring_tags: baseLocal.cooccurring_tags
      })
    )

    host.querySelector<HTMLElement>('[data-testid="map-search-trigger"]')!.click()
    await nextTick()
    host.querySelector<HTMLButtonElement>('[data-testid="map-search-option-tag-go"]')!.click()
    await nextTick()
    await waitFrames(3)
    host.querySelector<HTMLButtonElement>('[data-testid="map-focus-pill"]')!.click()
    await nextTick()
    await waitFrames(3)

    expect(getLocalMapPageMock).toHaveBeenLastCalledWith('tag-go', 50, 0)
    getLocalMapPageMock.mockClear()

    emitLibraryChanged({ origin: 'mcp', scope: 'resources', resource_ids: ['res-1'] })
    await vi.waitFor(() => expect(getGlobalMapMock.mock.calls.length).toBe(initialGlobalCalls + 1))
    await nextTick()
    await waitFrames(2)

    expect(getGlobalMapMock.mock.calls.length).toBe(initialGlobalCalls + 1)
    expect(getLocalMapPageMock).toHaveBeenCalledWith('tag-go', 60, 0)

    // 3) 刷新后 tag-go 节点消失且抽屉仍打开 -> 跳过 getLocalMapPage，抽屉切为空态，不销毁抽屉壳体（ADR-0010 §1）
    getLocalMapPageMock.mockClear()
    const baseGlobal = makeGlobalMap()
    const withoutGo = fromPartial<GlobalMapDTO>({
      tag_nodes: baseGlobal.tag_nodes.filter(n => n.tag_id !== 'tag-go'),
      tag_edges: [],
      unconnected_resource_count: baseGlobal.unconnected_resource_count,
      total_resource_count: baseGlobal.total_resource_count,
      bounds: baseGlobal.bounds,
      topology_hash: 'topology-2'
    })
    getGlobalMapMock.mockResolvedValueOnce(withoutGo)

    emitLibraryChanged({ origin: 'mcp', scope: 'resources', resource_ids: ['res-1'] })
    await vi.waitFor(() => expect(getGlobalMapMock.mock.calls.length).toBe(initialGlobalCalls + 2))
    await nextTick()
    await waitFrames(2)

    expect(getLocalMapPageMock).not.toHaveBeenCalled()
    const drawer = host.querySelector('[data-testid="map-resource-drawer"]')
    expect(drawer?.hasAttribute('open')).toBe(true)
    expect(drawer?.querySelectorAll('[data-resource-row]').length).toBe(0)
  })
})
