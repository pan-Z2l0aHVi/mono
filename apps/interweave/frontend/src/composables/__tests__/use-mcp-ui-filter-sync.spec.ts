import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import type { LibraryRuntime, UIFilterCommandDTO, UIViewStateDTO } from '@/services/library/types'
import { useGalleryStore } from '@/stores/gallery'
import { useLibraryStore } from '@/stores/library'

const toastInfo = vi.fn<(...args: unknown[]) => void>()
vi.mock('@greypan/web-ui/components/toast', () => ({
  toast: {
    info: (...args: unknown[]) => toastInfo(...args)
  }
}))

import { useMcpUiFilterSync } from '../use-mcp-ui-filter-sync'

function createTestRouter(initialPath = '/library') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/library', component: { template: '<div />' } },
      { path: '/gallery', component: { template: '<div />' } },
      { path: '/map', component: { template: '<div />' } }
    ]
  })
  void router.push(initialPath)
  return router
}

function createRuntimeStub() {
  let commandHandler: ((cmd: UIFilterCommandDTO) => void) | null = null
  const reportViewState = vi.fn<(state: UIViewStateDTO) => Promise<void>>().mockResolvedValue(undefined)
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
    }
  })

  return {
    runtime,
    reportViewState,
    emitCommand(cmd: UIFilterCommandDTO) {
      commandHandler?.(cmd)
    }
  }
}

describe('useMcpUiFilterSync', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    toastInfo.mockReset()
  })

  afterEach(() => {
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
      commandSeq: 0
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

    await nextTick()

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
      expect(latest.library.origin).toBe('')
      expect(latest.library.origins).toEqual(['rss', 'manual'])
    })

    scope.stop()
  })
})
