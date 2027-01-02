import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, defineComponent, effectScope, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import {
  resetResourceDrawerHostForTests,
  resourceDrawerState,
  useResourceDrawerHost,
  type ResourceDrawerHostHandle
} from '@/composables/use-resource-drawer-host'
import type { LibraryRuntime, UIFilterCommandDTO, UIViewStateDTO } from '@/services/library/types'
import { useGalleryStore } from '@/stores/gallery'
import { useLibraryStore, type ResourceSourceView, type ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

const toastInfo = vi.fn<(...args: unknown[]) => void>()
vi.mock('@greypan/web-ui/components/toast', () => ({
  toast: {
    info: (...args: unknown[]) => toastInfo(...args)
  }
}))

import { useMcpUiFilterSync, type McpSettingsLibrarySubPage, type McpSettingsTab } from '../use-mcp-ui-filter-sync'

function makeResource(id: string, sourceType: ResourceSourceView['type'] = 'file'): ResourceView {
  const preferred = fromPartial<ResourceSourceView>({
    id: `src-${id}`,
    type: sourceType,
    location: sourceType === 'url' ? `https://example.com/${id}` : `/tmp/${id}.png`,
    available: true
  })
  return fromPartial<ResourceView>({
    id,
    title: `Resource ${id}`,
    kind: sourceType === 'url' ? ResourceKind.ResourceKindWeb : ResourceKind.ResourceKindImage,
    available: true,
    preferred,
    sources: [preferred],
    tagNames: [],
    note: ''
  })
}

function createTestRouter(initialPath = '/library') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/library', component: { template: '<div />' } },
      { path: '/gallery', component: { template: '<div />' } },
      { path: '/map', component: { template: '<div />' } },
      { path: '/extensions', component: { template: '<div />' } }
    ]
  })
  void router.push(initialPath)
  return router
}

function createRuntimeStub() {
  let commandHandler: ((cmd: UIFilterCommandDTO) => void) | null = null
  const reportViewState = vi.fn<(state: UIViewStateDTO) => Promise<void>>().mockResolvedValue(undefined)
  const closeWebPreview = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const runtime = fromPartial<LibraryRuntime>({
    isAvailable: true,
    events: {
      onUIFilterCommand: vi.fn<(cb: (cmd: UIFilterCommandDTO) => void) => () => void>(cb => {
        commandHandler = cb
        return () => {
          commandHandler = null
        }
      })
    },
    ui: {
      reportViewState
    },
    system: {
      closeWebPreview
    }
  })

  return {
    runtime,
    reportViewState,
    closeWebPreview,
    emitCommand(cmd: UIFilterCommandDTO) {
      commandHandler?.(cmd)
    }
  }
}

describe('useMcpUiFilterSync', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    resetResourceDrawerHostForTests()
    toastInfo.mockReset()
  })

  afterEach(() => {
    resetResourceDrawerHostForTests()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('reports initial view state on mount and debounces filter changes', async () => {
    const router = createTestRouter('/library')
    await router.isReady()
    const { runtime, reportViewState } = createRuntimeStub()
    const settingsOpen = ref(false)
    const library = useLibraryStore()

    const scope = effectScope()
    scope.run(() => {
      useMcpUiFilterSync({ router, runtime, settingsOpen, debounceMs: 120 })
    })

    expect(reportViewState).toHaveBeenCalledTimes(1)
    expect(reportViewState.mock.calls[0]![0]).toMatchObject({
      activeView: 'library',
      windowGeneration: 0,
      commandSeq: 0,
      settings: { open: false, tab: 'general', librarySubPage: 'root' },
      drawer: { kind: 'none' }
    })

    library.searchQuery = 'design'
    await nextTick()
    expect(reportViewState).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(120)
    expect(reportViewState).toHaveBeenCalledTimes(2)
    expect(reportViewState.mock.calls[1]![0].library.query).toBe('design')

    scope.stop()
  })

  it('handles apply command for gallery: closes settings, applies criteria, navigates, resets scroll, acks seq, toasts', async () => {
    const router = createTestRouter('/library')
    await router.isReady()
    const { runtime, reportViewState, emitCommand } = createRuntimeStub()
    const settingsOpen = ref(true)
    const gallery = useGalleryStore()
    gallery.scrollY = 480

    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      cb(0)
      return 1
    })

    const scope = effectScope()
    scope.run(() => {
      useMcpUiFilterSync({ router, runtime, settingsOpen })
    })

    emitCommand({
      windowGeneration: 2,
      commandSeq: 7,
      source: 'mcp',
      action: 'apply',
      targetView: 'gallery',
      criteria: {
        query: 'kyoto',
        tags: ['travel'],
        tagMatchMode: 'or',
        excludeTags: ['blur'],
        untaggedOnly: false,
        kind: 'image',
        formats: ['png'],
        sourceType: 'file',
        available: true,
        sortBy: 'size_bytes',
        sortOrder: 'desc'
      },
      resetKind: false
    })

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe('/gallery')
      expect(toastInfo).toHaveBeenCalledTimes(1)
    })

    expect(settingsOpen.value).toBe(false)
    expect(gallery.filterOrigin).toBe('mcp')
    expect(gallery.searchQuery).toBe('kyoto')
    expect(gallery.selectedKind).toBe('image')
    expect(gallery.includeTags).toEqual(['travel'])
    expect(gallery.excludeTags).toEqual(['blur'])
    expect(gallery.selectedFormats).toEqual(['png'])
    expect(gallery.scrollY).toBe(0)
    expect(rafSpy).toHaveBeenCalled()
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'instant' })

    const lastReported = reportViewState.mock.calls.at(-1)![0]
    expect(lastReported.windowGeneration).toBe(2)
    expect(lastReported.commandSeq).toBe(7)
    expect(lastReported.activeView).toBe('gallery')

    scope.stop()
  })

  it('handles clear command for all views and honors resetKind', async () => {
    const router = createTestRouter('/gallery')
    await router.isReady()
    const { runtime, reportViewState, emitCommand } = createRuntimeStub()
    const settingsOpen = ref(false)
    const library = useLibraryStore()
    const gallery = useGalleryStore()

    library.searchQuery = 'foo'
    library.filterOrigin = 'mcp'
    gallery.selectedKind = 'video'
    gallery.searchQuery = 'bar'
    gallery.filterOrigin = 'mcp'

    const scope = effectScope()
    scope.run(() => {
      useMcpUiFilterSync({ router, runtime, settingsOpen })
    })

    emitCommand({
      windowGeneration: 3,
      commandSeq: 12,
      source: 'mcp',
      action: 'clear',
      targetView: 'all',
      criteria: null,
      resetKind: true
    })

    await vi.waitFor(() => {
      expect(reportViewState.mock.calls.at(-1)![0].commandSeq).toBe(12)
    })

    expect(library.searchQuery).toBe('')
    expect(library.filterOrigin).toBe('user')
    expect(gallery.searchQuery).toBe('')
    expect(gallery.selectedKind).toBe('all')
    expect(gallery.filterOrigin).toBe('user')
    expect(toastInfo).toHaveBeenCalledTimes(1)

    const lastReported = reportViewState.mock.calls.at(-1)![0]
    expect(lastReported.windowGeneration).toBe(3)
    expect(lastReported.commandSeq).toBe(12)

    scope.stop()
  })

  it('syncs aiFilter and useAIOrder on apply, reports changes on clearAiFilter, and uses AI toast copy', async () => {
    const router = createTestRouter('/library')
    await router.isReady()
    const { runtime, reportViewState, emitCommand } = createRuntimeStub()
    const settingsOpen = ref(false)
    const gallery = useGalleryStore()

    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      cb(0)
      return 1
    })

    const scope = effectScope()
    scope.run(() => {
      useMcpUiFilterSync({ router, runtime, settingsOpen, debounceMs: 120 })
    })

    emitCommand({
      windowGeneration: 4,
      commandSeq: 20,
      source: 'mcp',
      action: 'apply',
      targetView: 'gallery',
      criteria: {
        aiFilter: {
          resourceIds: ['img-2', 'img-1'],
          label: '这个人的所有图片',
          description: '按相关度排序'
        },
        useAIOrder: true
      },
      resetKind: false
    })

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe('/gallery')
      expect(toastInfo).toHaveBeenCalledWith('已按 AI 筛选条件更新画廊视图', { position: 'top-center' })
      expect(reportViewState.mock.calls.at(-1)![0].commandSeq).toBe(20)
    })

    expect(gallery.aiFilter).toEqual({
      resourceIds: ['img-2', 'img-1'],
      label: '这个人的所有图片',
      description: '按相关度排序'
    })
    expect(gallery.useAiOrder).toBe(true)

    const afterApply = reportViewState.mock.calls.at(-1)![0]
    expect(afterApply.gallery.aiFilter).toEqual({
      resourceIds: ['img-2', 'img-1'],
      label: '这个人的所有图片',
      description: '按相关度排序'
    })
    expect(afterApply.gallery.useAIOrder).toBe(true)

    const countBeforeClear = reportViewState.mock.calls.length
    gallery.clearAiFilter()
    await nextTick()
    vi.advanceTimersByTime(120)

    expect(reportViewState.mock.calls.length).toBe(countBeforeClear + 1)
    const afterClear = reportViewState.mock.calls.at(-1)![0]
    expect(afterClear.gallery.aiFilter).toBeNull()
    expect(afterClear.gallery.useAIOrder).toBe(false)

    scope.stop()
  })

  it('reports multi-select origins changes and applies origins from apply commands', async () => {
    const router = createTestRouter('/library')
    await router.isReady()
    const { runtime, reportViewState, emitCommand } = createRuntimeStub()
    const settingsOpen = ref(false)
    const library = useLibraryStore()
    const gallery = useGalleryStore()

    const scope = effectScope()
    scope.run(() => {
      useMcpUiFilterSync({ router, runtime, settingsOpen, debounceMs: 120 })
    })

    library.filterIngestionOrigins = ['manual', 'rss']
    gallery.filterIngestionOrigins = ['sync_folder']
    await nextTick()
    vi.advanceTimersByTime(120)

    const reported = reportViewState.mock.calls.at(-1)![0]
    expect(reported.library.origin).toBe('')
    expect(reported.library.origins).toEqual(['manual', 'rss'])
    expect(reported.gallery.origin).toBe('sync_folder')
    expect(reported.gallery.origins).toEqual(['sync_folder'])

    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      cb(0)
      return 1
    })

    emitCommand({
      windowGeneration: 5,
      commandSeq: 31,
      source: 'mcp',
      action: 'apply',
      targetView: 'library',
      criteria: { origins: ['rss', 'manual'] },
      resetKind: false
    })

    await vi.waitFor(() => {
      expect(library.filterIngestionOrigins).toEqual(['rss', 'manual'])
      const latest = reportViewState.mock.calls.at(-1)![0]
      expect(latest.commandSeq).toBe(31)
      expect(latest.library.origin).toBe('')
      expect(latest.library.origins).toEqual(['rss', 'manual'])
    })

    scope.stop()
  })

  it('handles navigate command for pages and settings tabs/subpages', async () => {
    const router = createTestRouter('/library')
    await router.isReady()
    const { runtime, reportViewState, emitCommand } = createRuntimeStub()
    const settingsOpen = ref(false)
    const settingsTab = ref<McpSettingsTab>('general')
    const settingsLibrarySubPage = ref<McpSettingsLibrarySubPage>('root')
    const settingsLibraryExtensionId = ref('')

    const scope = effectScope()
    scope.run(() => {
      useMcpUiFilterSync({
        router,
        runtime,
        settingsOpen,
        settingsTab,
        settingsLibrarySubPage,
        settingsLibraryExtensionId
      })
    })

    emitCommand({
      windowGeneration: 6,
      commandSeq: 41,
      source: 'mcp',
      action: 'navigate',
      targetView: 'settings',
      settingsTab: 'library',
      settingsSubPage: 'extension',
      extensionId: 'builtin.rss-ext',
      criteria: null,
      resetKind: false
    })

    await vi.waitFor(() => {
      expect(reportViewState.mock.calls.at(-1)![0].commandSeq).toBe(41)
    })

    expect(settingsOpen.value).toBe(true)
    expect(settingsTab.value).toBe('library')
    expect(settingsLibrarySubPage.value).toBe('extension')
    expect(settingsLibraryExtensionId.value).toBe('builtin.rss-ext')

    emitCommand({
      windowGeneration: 6,
      commandSeq: 42,
      source: 'mcp',
      action: 'navigate',
      targetView: 'settings',
      settingsTab: 'library',
      settingsSubPage: 'rss',
      criteria: null,
      resetKind: false
    })

    await vi.waitFor(() => {
      expect(reportViewState.mock.calls.at(-1)![0].commandSeq).toBe(42)
    })

    expect(settingsOpen.value).toBe(true)
    expect(settingsTab.value).toBe('library')
    expect(settingsLibrarySubPage.value).toBe('rss')
    expect(settingsLibraryExtensionId.value).toBe('')
    expect(reportViewState.mock.calls.at(-1)![0].settings).toEqual({
      open: true,
      tab: 'library',
      librarySubPage: 'rss'
    })

    // Navigating to extensions closes settings and updates activeView
    emitCommand({
      windowGeneration: 6,
      commandSeq: 43,
      source: 'mcp',
      action: 'navigate',
      targetView: 'extensions',
      criteria: null,
      resetKind: false
    })

    await vi.waitFor(() => {
      expect(reportViewState.mock.calls.at(-1)![0].commandSeq).toBe(43)
    })

    expect(router.currentRoute.value.path).toBe('/extensions')
    expect(settingsOpen.value).toBe(false)
    expect(reportViewState.mock.calls.at(-1)![0]).toMatchObject({
      activeView: 'extensions',
      settings: { open: false, tab: 'library', librarySubPage: 'rss' }
    })

    scope.stop()
  })

  it('handles open_drawer with cross-route fallback to /library and defers ACK until drawer opens', async () => {
    const router = createTestRouter('/gallery')
    await router.isReady()
    const { runtime, reportViewState, emitCommand } = createRuntimeStub()
    const settingsOpen = ref(true)

    const galleryResolve = vi.fn<(id: string) => ResourceView | null>(() => null)
    const libraryResolve = vi.fn<(id: string) => Promise<ResourceView | null>>(async id => makeResource(id))

    const scope = effectScope()
    scope.run(() => {
      useResourceDrawerHost({
        route: 'gallery',
        runtime,
        canHandleResource: () => false,
        resolveResource: galleryResolve
      })
      useMcpUiFilterSync({ router, runtime, settingsOpen })
    })

    const callsBeforeCommand = reportViewState.mock.calls.length

    emitCommand({
      windowGeneration: 7,
      commandSeq: 51,
      source: 'mcp',
      action: 'open_drawer',
      targetView: '',
      drawerKind: 'detail',
      resourceId: 'doc-42',
      criteria: null,
      resetKind: false
    })

    // Wait until router navigates to /library while waiting for library host registration
    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe('/library')
    })
    // Must not have prematurely ACKed commandSeq 51 before library host opened the drawer
    expect(reportViewState.mock.calls.length).toBe(callsBeforeCommand)

    // Register library host after route mount
    scope.run(() => {
      useResourceDrawerHost({
        route: 'library',
        runtime,
        resolveResource: libraryResolve
      })
    })

    await vi.waitFor(() => {
      expect(reportViewState.mock.calls.at(-1)![0].commandSeq).toBe(51)
    })

    expect(settingsOpen.value).toBe(false)
    expect(galleryResolve).not.toHaveBeenCalled()
    expect(libraryResolve).toHaveBeenCalledWith('doc-42')
    expect(reportViewState.mock.calls.at(-1)![0]).toMatchObject({
      activeView: 'library',
      commandSeq: 51,
      drawer: { kind: 'detail', resourceId: 'doc-42' }
    })

    scope.stop()
  })

  it('handles close_drawer for preview, detail, settings, all and falls back to closeWebPreview without controller', async () => {
    const router = createTestRouter('/extensions')
    await router.isReady()
    const { runtime, reportViewState, closeWebPreview, emitCommand } = createRuntimeStub()
    const settingsOpen = ref(true)

    const scope = effectScope()
    let libHost!: ResourceDrawerHostHandle
    scope.run(() => {
      libHost = useResourceDrawerHost({
        route: 'library',
        runtime,
        resolveResource: id => makeResource(id, 'url')
      })
      useMcpUiFilterSync({ router, runtime, settingsOpen })
    })
    await libHost.openPreview('url-9')

    emitCommand({
      windowGeneration: 8,
      commandSeq: 61,
      source: 'mcp',
      action: 'close_drawer',
      targetView: '',
      drawerKind: 'all',
      criteria: null,
      resetKind: false
    })

    await vi.waitFor(() => {
      expect(reportViewState.mock.calls.at(-1)![0].commandSeq).toBe(61)
    })

    expect(settingsOpen.value).toBe(false)
    expect(closeWebPreview).toHaveBeenCalledTimes(1)
    expect(reportViewState.mock.calls.at(-1)![0].drawer).toEqual({ kind: 'none' })

    scope.stop()
  })

  it('serializes back-to-back commands and recovers cleanly when a command throws', async () => {
    const router = createTestRouter('/library')
    await router.isReady()
    const { runtime, reportViewState, emitCommand } = createRuntimeStub()
    const settingsOpen = ref(false)
    const callOrder: string[] = []

    const scope = effectScope()
    scope.run(() => {
      useResourceDrawerHost({
        route: 'library',
        runtime,
        resolveResource: async id => {
          if (id === 'bad-id') {
            callOrder.push('openPreview-start')
            throw new Error('simulated drawer failure')
          }
          callOrder.push(`openDetail:${id}`)
          return makeResource(id)
        }
      })
      useMcpUiFilterSync({ router, runtime, settingsOpen })
    })

    emitCommand({
      windowGeneration: 9,
      commandSeq: 71,
      source: 'mcp',
      action: 'open_drawer',
      targetView: '',
      drawerKind: 'preview',
      resourceId: 'bad-id',
      criteria: null,
      resetKind: false
    })
    emitCommand({
      windowGeneration: 9,
      commandSeq: 72,
      source: 'mcp',
      action: 'open_drawer',
      targetView: '',
      drawerKind: 'detail',
      resourceId: 'good-id',
      criteria: null,
      resetKind: false
    })

    await vi.waitFor(() => {
      expect(reportViewState.mock.calls.at(-1)![0].commandSeq).toBe(72)
    })

    expect(callOrder).toEqual(['openPreview-start', 'openDetail:good-id'])
    expect(reportViewState.mock.calls.at(-1)![0].drawer).toEqual({
      kind: 'detail',
      resourceId: 'good-id'
    })

    scope.stop()
  })

  it('resets drawer state to none via host onBeforeRouteLeave when leaving a route manually or via navigate command', async () => {
    const { runtime, reportViewState, emitCommand } = createRuntimeStub()
    const settingsOpen = ref(false)
    let mapHost!: ResourceDrawerHostHandle
    let libraryHost!: ResourceDrawerHostHandle

    const MapPage = defineComponent({
      setup() {
        mapHost = useResourceDrawerHost({
          route: 'map',
          runtime,
          resolveResource: id => makeResource(id)
        })
        return () => h('div', 'map')
      }
    })
    const LibraryPage = defineComponent({
      setup() {
        libraryHost = useResourceDrawerHost({
          route: 'library',
          runtime,
          resolveResource: id => makeResource(id)
        })
        return () => h('div', 'library')
      }
    })
    const ExtensionsPage = defineComponent({ render: () => h('div', 'extensions') })

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/map', component: MapPage },
        { path: '/library', component: LibraryPage },
        { path: '/extensions', component: ExtensionsPage }
      ]
    })
    await router.push('/map')
    await router.isReady()

    const container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp(defineComponent({ render: () => h(RouterView) }))
    app.use(router)
    app.mount(container)

    const scope = effectScope()
    scope.run(() => {
      useMcpUiFilterSync({ router, runtime, settingsOpen })
    })

    try {
      await mapHost.openDetail('map-res-1')
      await nextTick()
      expect(reportViewState.mock.calls.at(-1)![0].drawer).toEqual({
        kind: 'detail',
        resourceId: 'map-res-1'
      })

      // Manual route transition from /map -> /library closes host drawer and clears resourceDrawerState
      await router.push('/library')
      await nextTick()
      expect(resourceDrawerState).toEqual({ kind: 'none', resourceId: '' })
      expect(reportViewState.mock.calls.at(-1)![0]).toMatchObject({
        activeView: 'library',
        drawer: { kind: 'none' }
      })

      // Programmatic navigate command from /library -> /extensions also closes host drawer
      await libraryHost.openPreview('lib-res-2')
      await nextTick()
      emitCommand({
        windowGeneration: 10,
        commandSeq: 81,
        source: 'mcp',
        action: 'navigate',
        targetView: 'extensions',
        criteria: null,
        resetKind: false
      })

      await vi.waitFor(() => {
        expect(reportViewState.mock.calls.at(-1)![0].commandSeq).toBe(81)
      })

      expect(resourceDrawerState).toEqual({ kind: 'none', resourceId: '' })
      expect(reportViewState.mock.calls.at(-1)![0]).toMatchObject({
        activeView: 'extensions',
        drawer: { kind: 'none' }
      })
    } finally {
      scope.stop()
      app.unmount()
      container.remove()
    }
  })
})
