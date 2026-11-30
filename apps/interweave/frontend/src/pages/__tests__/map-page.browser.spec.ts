import '@/assets/global.css'
import '@greypan/web-ui'

import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import type { GlobalMapDTO, LibraryRuntime, LocalMapDTO } from '@/services/library'

import MapPage from '../map/index.vue'

function makeGlobalMap(): GlobalMapDTO {
  return {
    tag_nodes: [
      {
        tag_id: 'tag-go',
        name: 'Golang',
        color: 'blue',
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
        color: 'pink',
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
        color: 'emerald',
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
  } as GlobalMapDTO
}

function makeLocalMap(tagId: string): LocalMapDTO {
  return {
    focused_tag: { id: tagId, name: 'Golang', color: 'blue' },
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
            type: 'url',
            location: 'https://go.dev/doc/effective_go',
            available: true,
            is_preferred: true,
            order_index: 0
          }
        ],
        tags: [
          { id: 'tag-go', name: 'Golang', color: 'blue' },
          { id: 'tag-design', name: 'Design', color: 'pink' }
        ],
        kind: 'web',
        manual: true
      }
    ],
    total: 1,
    has_more: false,
    cooccurring_tags: [
      {
        tag_id: 'tag-design',
        name: 'Design',
        color: 'pink',
        resource_count: 2,
        x: 180,
        y: 0,
        degree: 1,
        component_id: 0,
        component_hash: 'comp-a',
        isolated: false
      }
    ]
  } as unknown as LocalMapDTO
}

function createMockRuntime(): LibraryRuntime {
  type MapCaps = NonNullable<LibraryRuntime['map']>
  return {
    isAvailable: true,
    map: {
      getGlobalMap: vi.fn<MapCaps['getGlobalMap']>(async () => makeGlobalMap()),
      getLocalMapPage: vi.fn<MapCaps['getLocalMapPage']>(async tagId => makeLocalMap(tagId)),
      getBridgeResources: vi.fn<MapCaps['getBridgeResources']>(
        async () =>
          ({
            tag_a: { id: 'tag-go', name: 'Golang', color: 'blue' },
            tag_b: { id: 'tag-design', name: 'Design', color: 'pink' },
            resources: makeLocalMap('tag-go').resources,
            total: 1,
            has_more: false
          }) as unknown as Awaited<ReturnType<MapCaps['getBridgeResources']>>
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
    sources: {} as LibraryRuntime['sources'],
    sync: {} as LibraryRuntime['sync'],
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
      onSyncFolderChanged: () => () => {}
    },
    system: {
      openExternal: vi.fn<LibraryRuntime['system']['openExternal']>(async () => {}),
      showInFileManager: vi.fn<LibraryRuntime['system']['showInFileManager']>(async () => {}),
      writeClipboardText: vi.fn<LibraryRuntime['system']['writeClipboardText']>(async () => {}),
      defaultOpenWith: vi.fn<LibraryRuntime['system']['defaultOpenWith']>(async () => 'Browser'),
      defaultOpenWithIcon: vi.fn<LibraryRuntime['system']['defaultOpenWithIcon']>(async () => null),
      fileManagerIcon: vi.fn<LibraryRuntime['system']['fileManagerIcon']>(async () => null)
    } as unknown as LibraryRuntime['system']
  }
}

const DummyLibrary = defineComponent({
  render: () => h('div', { 'data-testid': 'dummy-library' }, '资料库')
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

  const runtime = createMockRuntime()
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
  it('渲染 2D Canvas、未标记胶囊，并支持搜索跳转、聚焦胶囊打开资源抽屉', async () => {
    const { host, runtime, unmount } = await mountMapPage()
    cleanups.push(unmount)

    const canvas = host.querySelector<HTMLCanvasElement>('[data-testid="map-canvas"]')
    expect(canvas).not.toBeNull()
    expect(canvas!.width).toBeGreaterThan(0)
    expect(canvas!.height).toBeGreaterThan(0)

    // 左下角未标记资源胶囊可见
    const unconnectedPill = host.querySelector<HTMLButtonElement>('[data-testid="map-unconnected-pill"]')
    expect(unconnectedPill).not.toBeNull()
    expect(unconnectedPill!.textContent).toContain('未标记资源 2')

    // 打开顶部搜索框并选择 Golang 节点 -> 聚焦并弹出「查看 3 项资源」胶囊
    const searchTrigger = host.querySelector<HTMLElement>('[data-testid="map-search-trigger"]')!
    searchTrigger.click()
    await nextTick()
    await waitFrames(2)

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
    const rowEl = drawer?.querySelector('[data-resource-row]')
    expect(rowEl).not.toBeNull()
    const editable = rowEl?.querySelector('web-ui-editable-text') as { value?: string } | null
    const ellipsis = rowEl?.querySelector('web-ui-middle-ellipsis') as { text?: string } | null
    expect(editable?.value ?? ellipsis?.text ?? rowEl?.getAttribute('aria-label')).toContain('Go 并发编程实战')
  })

  it('拖拽节点产生布局改动后拦截路由离开，支持取消留页与确认离开', async () => {
    const { host, router, unmount } = await mountMapPage()
    cleanups.push(unmount)

    // 先通过点击撤销/重做验证初始态为禁用
    const undoBtn = host.querySelector<HTMLElement>('[data-testid="map-undo-btn"]')!
    expect(undoBtn.hasAttribute('disabled')).toBe(true)

    // 计算节点在 Canvas 上的屏幕中心附近并拖拽（初始 fitView 后节点分布在画布中央区域）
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

    // 尝试路由离开 -> 应弹出顶层确认弹窗
    const navPromise = router.push('/library')
    await nextTick()
    await waitFrames(2)

    const leaveDialog = host.querySelector('[data-testid="map-leave-confirm-dialog"]')
    expect(leaveDialog?.hasAttribute('open')).toBe(true)

    // 点击「留在此页」取消离开
    host.querySelector<HTMLElement>('[data-testid="map-leave-cancel-btn"]')!.click()
    await navPromise
    await nextTick()
    expect(router.currentRoute.value.path).toBe('/map')

    // 再次尝试离开并点击「离开」确认放行
    const navPromise2 = router.push('/library')
    await nextTick()
    await waitFrames(2)
    host.querySelector<HTMLElement>('[data-testid="map-leave-confirm-btn"]')!.click()
    await navPromise2
    await nextTick()
    expect(router.currentRoute.value.path).toBe('/library')
  })
})
