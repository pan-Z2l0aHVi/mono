import '@/assets/global.css'
import '@greypan/web-ui'

import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import type { LibraryChangedEventDTO, LibraryRuntime, LocalMapDTO, UniverseDTO } from '@/services/library'
import { useUiStore } from '@/stores/ui'

import MapPage from '../map/index.vue'

type TagColor = UniverseDTO['stars'][number]['color']
type MapResourceDTO = LocalMapDTO['resources'][number]
type SourceType = MapResourceDTO['sources'][number]['type']
type ResourceKind = MapResourceDTO['kind']

function makeUniverse(overrides?: Partial<UniverseDTO>): UniverseDTO {
  return fromPartial<UniverseDTO>({
    systems: [
      {
        id: 1,
        multi_star: true,
        arm_index: 0,
        spiral_t: 1,
        center_x: 0,
        center_y: 0,
        orbit_radius: 0,
        initial_angle: 0,
        angular_speed: 0,
        core_angular_speed: 0,
        bounding_radius: 260,
        star_ids: ['tag-go', 'tag-design']
      }
    ],
    stars: [
      {
        tag_id: 'tag-go',
        node_id: 'star:tag-go',
        name: 'Golang',
        color: 'blue' as TagColor,
        system_id: 1,
        x: -100,
        y: 0,
        local_x: -100,
        local_y: 0,
        radius: 28,
        envelope_radius: 90,
        tilt_angle: 0,
        degree: 1,
        resource_count: 2,
        top_priority: true
      },
      {
        tag_id: 'tag-design',
        node_id: 'star:tag-design',
        name: 'Design',
        color: 'pink' as TagColor,
        system_id: 1,
        x: 100,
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
        title: 'Go 并发编程实战',
        kind: 'web' as ResourceKind,
        thumbnail_url: '',
        available: true,
        system_id: 1,
        star_ids: ['tag-go', 'tag-design'],
        shared: true,
        x: 0,
        y: 120,
        radius: 14,
        orbit: {
          kind: 'shared',
          semi_major: 150,
          semi_minor: 120,
          focus_shift: 0,
          rotation: 0,
          initial_phase: Math.PI * 0.5,
          angular_speed: 0.01
        }
      }
    ],
    comets: [
      {
        resource_id: 'res-comet',
        title: '未整理草图',
        kind: 'image' as ResourceKind,
        thumbnail_url: '',
        available: true,
        x: 420,
        y: 0,
        radius: 12,
        orbit: {
          kind: 'comet',
          semi_major: 280,
          semi_minor: 200,
          focus_shift: 140,
          rotation: 0,
          initial_phase: 0,
          angular_speed: -0.02
        },
        tail_angle: Math.PI * 0.5
      }
    ],
    gravity_links: [
      {
        source_tag_id: 'tag-go',
        target_tag_id: 'tag-design',
        system_id: 1,
        weight: 1
      }
    ],
    systems_envelope_radius: 280,
    max_spiral_t: 4.2,
    galactic_angular_speed: -0.008,
    total_resource_count: 2,
    bounds: { min_x: -500, max_x: 500, min_y: -500, max_y: 500 },
    topology_hash: 'topology-1',
    ...overrides
  })
}

function makeResourceDTO(id: string, title: string): MapResourceDTO {
  return fromPartial<MapResourceDTO>({
    id,
    title,
    note: 'note',
    created_at: 1700000000,
    updated_at: 1700000000,
    sources: [
      {
        id: `src-${id}`,
        type: 'url' as SourceType,
        location: 'https://go.dev/doc/effective_go',
        available: true,
        is_preferred: true,
        order_index: 0
      }
    ],
    tags: [{ id: 'tag-go', name: 'Golang', color: 'blue' as TagColor }],
    kind: 'web' as ResourceKind,
    manual: true
  })
}

function makeLocalMap(tagId: string): LocalMapDTO {
  return fromPartial<LocalMapDTO>({
    focused_tag: { id: tagId, name: 'Golang', color: 'blue' as TagColor },
    resources: [makeResourceDTO('res-1', 'Go 并发编程实战')],
    total: 1,
    has_more: false,
    cooccurring_tags: [
      {
        tag_id: 'tag-design',
        name: 'Design',
        color: 'pink' as TagColor,
        resource_count: 1
      }
    ]
  })
}

function createMockRuntime(initialUniverse: UniverseDTO = makeUniverse()) {
  type MapCaps = NonNullable<LibraryRuntime['map']>
  let libraryChangedListener: ((event: LibraryChangedEventDTO) => void) | null = null

  const runtime: LibraryRuntime = {
    isAvailable: true,
    map: {
      getUniverse: vi.fn<MapCaps['getUniverse']>(async () => initialUniverse),
      getLocalMapPage: vi.fn<MapCaps['getLocalMapPage']>(async tagId => makeLocalMap(tagId)),
      getBridgeResources: vi.fn<MapCaps['getBridgeResources']>(async () =>
        fromPartial<Awaited<ReturnType<MapCaps['getBridgeResources']>>>({
          tag_a: { id: 'tag-go', name: 'Golang', color: 'blue' as TagColor },
          tag_b: { id: 'tag-design', name: 'Design', color: 'pink' as TagColor },
          resources: makeLocalMap('tag-go').resources,
          total: 1,
          has_more: false
        })
      )
    },
    resources: {
      list: vi.fn<LibraryRuntime['resources']['list']>(async () => []),
      get: vi.fn<LibraryRuntime['resources']['get']>(async id => makeResourceDTO(id, 'Go 并发编程实战')),
      getByIds: vi.fn<LibraryRuntime['resources']['getByIds']>(async () => []),
      create: vi.fn<LibraryRuntime['resources']['create']>(),
      createMany: vi.fn<LibraryRuntime['resources']['createMany']>(async () => []),
      cancelBatch: vi.fn<LibraryRuntime['resources']['cancelBatch']>(async () => {}),
      updateTitle: vi.fn<LibraryRuntime['resources']['updateTitle']>(),
      updateNote: vi.fn<LibraryRuntime['resources']['updateNote']>(),
      remove: vi.fn<LibraryRuntime['resources']['remove']>(async () => {}),
      removeMany: vi.fn<LibraryRuntime['resources']['removeMany']>(async () => ({
        deleted_ids: [],
        failed_ids: [],
        failed_items: []
      })),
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

async function mountMapPage(initialUniverse?: UniverseDTO) {
  await page.viewport(1280, 800)
  const host = document.createElement('div')
  host.style.cssText = 'width: 1280px; height: 800px;'
  document.body.append(host)

  const { runtime, emitLibraryChanged } = createMockRuntime(initialUniverse)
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
  const pinia = createPinia()
  app.use(pinia)
  app.use(router)
  app.mount(host)
  await nextTick()
  await waitFrames(4)

  return {
    host,
    app,
    pinia,
    router,
    runtime,
    emitLibraryChanged,
    cleanup() {
      app.unmount()
      host.remove()
    }
  }
}

const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.()
  }
})

describe('map page (universe view)', () => {
  it('渲染星系画布、全局前进/后退导航与动静切换按钮，并支持统一搜索恒星与行星', async () => {
    const ctx = await mountMapPage()
    cleanups.push(ctx.cleanup)

    expect(ctx.runtime.map!.getUniverse).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[data-testid="map-canvas"]')).toBeTruthy()
    expect(document.querySelector('.map-dof-inner')).toBeTruthy()
    expect(document.querySelector('.map-dof-outer')).toBeTruthy()
    expect(document.querySelector('.map-dof-top-scrim')).toBeNull()
    expect(document.querySelector('[data-testid="map-nav-back-btn"]')).toBeTruthy()
    expect(document.querySelector('[data-testid="map-nav-forward-btn"]')).toBeTruthy()

    const motionBtn = document.querySelector<HTMLElement>('[data-testid="map-motion-toggle-btn"]')
    expect(motionBtn).toBeTruthy()
    const initialPressed = motionBtn!.getAttribute('aria-pressed')
    motionBtn!.click()
    await nextTick()
    expect(motionBtn!.getAttribute('aria-pressed')).not.toBe(initialPressed)

    // 打开统一搜索，选择恒星弹出「查看 N 项资源」胶囊并打开抽屉
    document.querySelector<HTMLElement>('[data-testid="map-search-trigger"]')?.click()
    await nextTick()
    await waitFrames(2)

    const starOpt = document.querySelector<HTMLButtonElement>('[data-testid="map-search-option-tag-go"]')
    expect(starOpt).toBeTruthy()
    starOpt!.click()
    await nextTick()
    await waitFrames(2)

    const pill = document.querySelector<HTMLButtonElement>('[data-testid="map-focus-pill"]')
    expect(pill).toBeTruthy()
    expect(pill!.textContent).toContain('查看 2 项资源')
    expect(pill!.childElementCount).toBe(0)

    pill!.click()
    await nextTick()
    await vi.waitFor(() => expect(ctx.runtime.map!.getLocalMapPage).toHaveBeenCalledWith('tag-go', 0, 0))
  })

  it('搜索选中行星/彗星后浮出「预览」胶囊并按 GetResource 懒加载打开预览抽屉', async () => {
    const ctx = await mountMapPage()
    cleanups.push(ctx.cleanup)

    document.querySelector<HTMLElement>('[data-testid="map-search-trigger"]')?.click()
    await nextTick()
    const input = document.querySelector<HTMLInputElement & { value: string }>('[data-testid="map-search-input"]')
    expect(input).toBeTruthy()
    input!.value = '并发'
    input!.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    await waitFrames(2)

    const planetOpt = document.querySelector<HTMLButtonElement>('[data-testid="map-search-option-res-1"]')
    expect(planetOpt).toBeTruthy()
    planetOpt!.click()
    await nextTick()
    await waitFrames(2)

    const pill = document.querySelector<HTMLButtonElement>('[data-testid="map-focus-pill"]')
    expect(pill!.textContent).toContain('预览')
    pill!.click()

    await vi.waitFor(() => expect(ctx.runtime.resources.get).toHaveBeenCalledWith('res-1'))
  })

  it('空库（total_resource_count === 0）展示空态提示', async () => {
    const ctx = await mountMapPage(
      makeUniverse({
        systems: [],
        stars: [],
        planets: [],
        comets: [],
        gravity_links: [],
        total_resource_count: 0
      })
    )
    cleanups.push(ctx.cleanup)

    expect(document.querySelector('[data-testid="map-canvas"]')).toBeNull()
    const emptyEl = document.querySelector('web-ui-empty')
    expect(emptyEl?.getAttribute('title')).toBe('星图还是空的')
  })

  it('悬停彗星后若数据刷新移除该彗星，自动清理失效 hoveredTarget 与悬浮提示', async () => {
    const initial = makeUniverse({
      comets: [
        {
          resource_id: 'res-comet',
          title: '未整理草图',
          kind: 'image' as NonNullable<ResourceKind>,
          thumbnail_url: '',
          available: true,
          x: 0,
          y: 0,
          radius: 18,
          orbit: {
            kind: 'comet',
            semi_major: 0,
            semi_minor: 0,
            focus_shift: 0,
            rotation: 0,
            initial_phase: 0,
            angular_speed: 0
          },
          tail_angle: 0
        }
      ],
      systems: [],
      stars: [],
      planets: [],
      gravity_links: [],
      total_resource_count: 1,
      bounds: { min_x: -1000, max_x: 1000, min_y: -1000, max_y: 1000 }
    })
    const ctx = await mountMapPage(initial)
    cleanups.push(ctx.cleanup)

    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="map-canvas"]')
    expect(canvas).toBeTruthy()
    const rect = canvas!.getBoundingClientRect()
    // 彗星位于世界坐标 (0, 0)，fitView 会按左侧边栏 inset 偏移画布视觉中心
    const ui = useUiStore(ctx.pinia)
    const leftInset = ui.mobile ? 0 : ui.desktopSidebarWidthPx
    const cometClientX = rect.left + leftInset + (rect.width - leftInset) * 0.5
    const cometClientY = rect.top + rect.height * 0.5
    canvas!.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        clientX: cometClientX,
        clientY: cometClientY,
        pointerId: 1
      })
    )
    await nextTick()
    await waitFrames(2)
    const tooltip = document.querySelector<HTMLElement>('[data-testid="map-hover-tooltip"]')
    expect(tooltip).toBeTruthy()
    expect(tooltip!.textContent?.trim()).toBe('未整理草图')
    expect(canvas!.style.cursor).toBe('default')

    // 刷新数据移除该彗星（保留另一颗行星使画布维持非空）
    const nextUni = makeUniverse({ comets: [], total_resource_count: 1, topology_hash: 'topology-2' })
    vi.mocked(ctx.runtime.map!.getUniverse).mockResolvedValueOnce(nextUni)
    ctx.emitLibraryChanged({ scope: 'resource', resource_ids: ['res-comet'], origin: 'mcp' })

    await vi.waitFor(() => {
      expect(tooltip!.textContent?.trim()).toBe('')
      expect(canvas!.style.cursor).toBe('default')
    })
  })

  it('星图近景悬停行星轨道线可点亮轨道，缩至最小 LOD 后不再触发轨道 hover（恒星本身仍可 hover）', async () => {
    const staticUni = makeUniverse({
      systems: [
        {
          id: 1,
          multi_star: false,
          arm_index: 0,
          spiral_t: 1,
          center_x: 0,
          center_y: 0,
          orbit_radius: 0,
          initial_angle: 0,
          angular_speed: 0,
          core_angular_speed: 0,
          bounding_radius: 280,
          star_ids: ['tag-go']
        }
      ],
      stars: [
        {
          tag_id: 'tag-go',
          node_id: 'star:tag-go',
          name: 'Golang',
          color: 'blue' as TagColor,
          system_id: 1,
          x: 0,
          y: 0,
          local_x: 0,
          local_y: 0,
          radius: 24,
          envelope_radius: 100,
          tilt_angle: 0,
          degree: 0,
          resource_count: 1,
          top_priority: true
        }
      ],
      planets: [
        {
          resource_id: 'res-1',
          anchor_node_id: '',
          title: 'Go 并发编程实战',
          kind: 'web' as NonNullable<ResourceKind>,
          thumbnail_url: '',
          available: true,
          system_id: 1,
          star_ids: ['tag-go'],
          shared: false,
          x: 0,
          y: 240,
          radius: 14,
          orbit: {
            kind: 'exclusive',
            semi_major: 260,
            semi_minor: 240,
            focus_shift: 0,
            rotation: 0,
            initial_phase: Math.PI * 0.5,
            angular_speed: 0
          }
        }
      ],
      comets: [],
      gravity_links: [],
      galactic_angular_speed: 0,
      total_resource_count: 1,
      bounds: { min_x: -500, max_x: 500, min_y: -500, max_y: 500 }
    })

    const ctx = await mountMapPage(staticUni)
    cleanups.push(ctx.cleanup)

    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="map-canvas"]')!
    const canvas2d = canvas.getContext('2d')!
    const rect = canvas.getBoundingClientRect()
    const dpr = canvas.width / rect.width
    const ui = useUiStore(ctx.pinia)
    const leftInset = ui.mobile ? 0 : ui.desktopSidebarWidthPx
    const centerX = rect.width > 0 ? leftInset + (rect.width - leftInset) * 0.5 : 640
    const centerY = rect.height * 0.5

    const samplePatch = (cssX: number, cssY: number) => {
      const px = Math.max(5, Math.round(cssX * dpr))
      const py = Math.max(5, Math.round(cssY * dpr))
      return Array.from(canvas2d.getImageData(px - 5, py - 5, 11, 11).data)
    }

    // 1. 首屏 fitView（systems 包围盒 640×640，zoom = (800 - 144) / 640 = 1.025）：悬停恒星区域外的轨道上缘 (0, -240) 点亮轨道
    const fitZoom = Math.min(1.1, (rect.height - 144) / 640)
    const nearOrbitY = centerY - 240 * fitZoom
    const nearIdle = samplePatch(centerX, nearOrbitY)

    canvas.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        clientX: rect.left + centerX,
        clientY: rect.top + nearOrbitY,
        pointerId: 1
      })
    )
    await nextTick()
    await waitFrames(2)
    expect(canvas.style.cursor).toBe('default')
    const nearHovered = samplePatch(centerX, nearOrbitY)
    expect(nearHovered).not.toEqual(nearIdle)

    // 2. 通过滚轮持续缩小直至「缩小」按钮禁用（到达 BASE_MIN_ZOOM = 0.18，进入 macro 最小 LOD）
    const zoomOutBtn = document.querySelector<HTMLElement>('[data-testid="map-zoom-out-btn"]')!
    for (let i = 0; i < 12 && !zoomOutBtn.hasAttribute('disabled'); i++) {
      canvas.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaY: 1600,
          clientX: rect.left + centerX,
          clientY: rect.top + centerY
        })
      )
      await nextTick()
      await waitFrames(1)
    }
    expect(zoomOutBtn.hasAttribute('disabled')).toBe(true)

    canvas.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true, pointerId: 1 }))
    await nextTick()
    await waitFrames(2)

    // 最小 LOD（zoom = 0.18）下移至同一轨道世界坐标 (0, -240)（超出恒星兜底热区）不再点亮任何轨道像素
    const macroOrbitY = centerY - 240 * 0.18
    const macroIdle = samplePatch(centerX, macroOrbitY)
    canvas.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        clientX: rect.left + centerX,
        clientY: rect.top + macroOrbitY,
        pointerId: 1
      })
    )
    await nextTick()
    await waitFrames(2)
    const macroHovered = samplePatch(centerX, macroOrbitY)
    expect(macroHovered).toEqual(macroIdle)

    // 恒星本体在最小 LOD 下仍可正常命中 hover
    canvas.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        clientX: rect.left + centerX,
        clientY: rect.top + centerY,
        pointerId: 1
      })
    )
    await nextTick()
    await waitFrames(2)
    expect(canvas.style.cursor).toBe('default')
  })
})
