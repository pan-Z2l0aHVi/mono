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
    const editable = rowEl?.querySelector('web-ui-editable-text') as { value?: string } | null
    const ellipsis = rowEl?.querySelector('web-ui-middle-ellipsis') as { text?: string } | null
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
})
