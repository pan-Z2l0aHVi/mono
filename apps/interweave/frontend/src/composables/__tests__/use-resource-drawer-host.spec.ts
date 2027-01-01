// @vitest-environment jsdom
import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, defineComponent, effectScope, h, KeepAlive, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import type { LibraryRuntime } from '@/services/library'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

const toastError = vi.fn<(...args: unknown[]) => void>()
vi.mock('@greypan/web-ui/components/toast', () => ({
  toast: {
    error: (...args: unknown[]) => toastError(...args)
  }
}))

import {
  dispatchResourceDrawerCommand,
  resetResourceDrawerHostForTests,
  resourceDrawerState,
  useResourceDrawerHost,
  type ResourceDrawerHostHandle
} from '../use-resource-drawer-host'

function makeResource(overrides: {
  id: string
  title?: string
  kind?: ResourceView['kind']
  sourceType?: ResourceSourceView['type']
  location?: string
}): ResourceView {
  const sourceType = overrides.sourceType ?? 'file'
  const location = overrides.location ?? `/tmp/${overrides.id}.png`
  const preferred = fromPartial<ResourceSourceView>({
    id: `src-${overrides.id}`,
    type: sourceType,
    location,
    available: true,
    mediaUrl: sourceType === 'file' ? `file://${location}` : location
  })
  return fromPartial<ResourceView>({
    id: overrides.id,
    title: overrides.title ?? `Title ${overrides.id}`,
    kind: overrides.kind ?? (sourceType === 'url' ? ResourceKind.ResourceKindWeb : ResourceKind.ResourceKindImage),
    available: true,
    preferred,
    sources: [preferred],
    tagNames: [],
    note: ''
  })
}

function createRuntimeStub(overrides?: {
  openWebPreview?: () => Promise<void>
  closeWebPreview?: () => Promise<void>
}) {
  const openWebPreview = vi.fn<(url: string, title?: string) => Promise<void>>(
    overrides?.openWebPreview ?? (async () => {})
  )
  const closeWebPreview = vi.fn<() => Promise<void>>(overrides?.closeWebPreview ?? (async () => {}))
  const runtime = fromPartial<LibraryRuntime>({
    isAvailable: true,
    system: {
      openWebPreview,
      closeWebPreview
    }
  })
  return { runtime, openWebPreview, closeWebPreview }
}

describe('useResourceDrawerHost', () => {
  beforeEach(() => {
    resetResourceDrawerHostForTests()
    toastError.mockReset()
  })

  afterEach(() => {
    resetResourceDrawerHostForTests()
    vi.restoreAllMocks()
  })

  it('enforces strict mutual exclusion between preview, detail, and web_preview without redundant closeWebPreview on in-page close', async () => {
    const { runtime, openWebPreview, closeWebPreview } = createRuntimeStub()
    const img1 = makeResource({ id: 'img-1', kind: ResourceKind.ResourceKindImage })
    const img2 = makeResource({ id: 'img-2', kind: ResourceKind.ResourceKindImage })
    const web1 = makeResource({
      id: 'web-1',
      title: 'Example Docs',
      kind: ResourceKind.ResourceKindWeb,
      sourceType: 'url',
      location: 'https://example.com/docs'
    })
    const events: string[] = []

    const scope = effectScope()
    let host!: ResourceDrawerHostHandle
    scope.run(() => {
      host = useResourceDrawerHost({
        route: 'library',
        runtime,
        resolveResource: id => [img1, img2, web1].find(r => r.id === id) ?? null,
        hooks: {
          beforeOpen: (kind, res) => events.push(`beforeOpen:${kind}:${res.id}`),
          afterOpen: (kind, res) => events.push(`afterOpen:${kind}:${res.id}`),
          afterClose: closedKind => events.push(`afterClose:${closedKind}:${host.kind.value}`)
        }
      })
    })

    try {
      await host.openPreview(img1)
      expect(host.kind.value).toBe('preview')
      expect(host.previewOpen.value).toBe(true)
      expect(host.detailOpen.value).toBe(false)
      expect(host.resourceId.value).toBe('img-1')
      expect(resourceDrawerState).toEqual({ kind: 'preview', resourceId: 'img-1' })
      expect(closeWebPreview).toHaveBeenCalledTimes(1)

      // Strict mutual exclusion: opening detail automatically closes preview
      await host.openDetail(img1)
      expect(host.kind.value).toBe('detail')
      expect(host.previewOpen.value).toBe(false)
      expect(host.detailOpen.value).toBe(true)
      expect(resourceDrawerState).toEqual({ kind: 'detail', resourceId: 'img-1' })
      expect(closeWebPreview).toHaveBeenCalledTimes(2)
      expect(events).toContain('afterClose:preview:detail')

      // Opening web_preview closes detail and launches native web preview window
      await host.openPreview(web1)
      expect(host.kind.value).toBe('web_preview')
      expect(host.previewOpen.value).toBe(false)
      expect(host.detailOpen.value).toBe(false)
      expect(host.resourceId.value).toBe('web-1')
      expect(resourceDrawerState).toEqual({ kind: 'web_preview', resourceId: 'web-1' })
      expect(openWebPreview).toHaveBeenCalledWith('https://example.com/docs', 'Example Docs')
      expect(events).toContain('afterClose:detail:web_preview')

      // Switching back to in-page preview closes native web preview
      await host.openPreview(img2)
      expect(host.kind.value).toBe('preview')
      expect(host.resourceId.value).toBe('img-2')
      expect(closeWebPreview).toHaveBeenCalledTimes(3)

      // Closing in-page preview via writable computed does not redundantly invoke closeWebPreview
      host.previewOpen.value = false
      expect(host.kind.value).toBe('none')
      expect(host.resource.value).toBeNull()
      expect(resourceDrawerState).toEqual({ kind: 'none', resourceId: '' })
      expect(closeWebPreview).toHaveBeenCalledTimes(3)
      expect(events.at(-1)).toBe('afterClose:preview:none')
    } finally {
      scope.stop()
    }
  })

  it('closes web_preview when webPreviewCloseTriggers turns true and resets on openWebPreview failure', async () => {
    let shouldFail = false
    const { runtime, openWebPreview, closeWebPreview } = createRuntimeStub({
      openWebPreview: async () => {
        if (shouldFail) throw new Error('window creation failed')
      }
    })
    const web1 = makeResource({
      id: 'web-1',
      title: 'Docs',
      sourceType: 'url',
      location: 'https://example.com/docs'
    })
    const selectionMode = ref(false)
    const closedKinds: string[] = []

    const scope = effectScope()
    let host!: ResourceDrawerHostHandle
    scope.run(() => {
      host = useResourceDrawerHost({
        route: 'library',
        runtime,
        resolveResource: () => web1,
        webPreviewCloseTriggers: [selectionMode],
        hooks: {
          afterClose: closedKind => closedKinds.push(closedKind)
        }
      })
    })

    try {
      await host.openPreview(web1)
      expect(host.kind.value).toBe('web_preview')
      expect(openWebPreview).toHaveBeenCalledTimes(1)

      selectionMode.value = true
      await nextTick()
      expect(host.kind.value).toBe('none')
      expect(resourceDrawerState).toEqual({ kind: 'none', resourceId: '' })
      expect(closeWebPreview).toHaveBeenCalledTimes(1)
      expect(closedKinds).toEqual(['web_preview'])

      // Turning selectionMode off must not re-trigger closeWebPreview
      selectionMode.value = false
      await nextTick()
      expect(closeWebPreview).toHaveBeenCalledTimes(1)

      // Failed openWebPreview reports toast and rolls back state to none
      shouldFail = true
      await host.openPreview(web1)
      await vi.waitFor(() => {
        expect(toastError).toHaveBeenCalledTimes(1)
        expect(host.kind.value).toBe('none')
      })
      expect(resourceDrawerState).toEqual({ kind: 'none', resourceId: '' })
    } finally {
      scope.stop()
    }
  })

  it('closes all drawers and native web_preview on route leave and KeepAlive deactivation', async () => {
    const { runtime, closeWebPreview } = createRuntimeStub()
    const img1 = makeResource({ id: 'img-1', kind: ResourceKind.ResourceKindImage })
    const web1 = makeResource({
      id: 'web-1',
      sourceType: 'url',
      location: 'https://example.com/page'
    })
    let host!: ResourceDrawerHostHandle

    const LibraryPage = defineComponent({
      name: 'LibraryPage',
      setup() {
        host = useResourceDrawerHost({
          route: 'library',
          runtime,
          resolveResource: id => (id === 'web-1' ? web1 : img1)
        })
        return () => h('div', 'library')
      }
    })
    const SettingsPage = defineComponent({
      name: 'SettingsPage',
      render: () => h('div', 'settings')
    })

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/library', component: LibraryPage },
        { path: '/settings', component: SettingsPage }
      ]
    })
    await router.push('/library')
    await router.isReady()

    const container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp(
      defineComponent({
        render: () =>
          h(RouterView, null, {
            default: ({ Component }: { Component: ReturnType<typeof defineComponent> }) =>
              h(KeepAlive, null, { default: () => (Component ? h(Component) : null) })
          })
      })
    )
    app.use(router)
    app.mount(container)

    try {
      await host.openDetail(img1)
      expect(host.detailOpen.value).toBe(true)
      expect(resourceDrawerState).toEqual({ kind: 'detail', resourceId: 'img-1' })

      const closeCountBeforeLeave = closeWebPreview.mock.calls.length
      await router.push('/settings')
      await nextTick()

      expect(host.kind.value).toBe('none')
      expect(host.detailOpen.value).toBe(false)
      expect(host.resource.value).toBeNull()
      expect(resourceDrawerState).toEqual({ kind: 'none', resourceId: '' })
      expect(closeWebPreview.mock.calls.length).toBeGreaterThan(closeCountBeforeLeave)

      // Returning to KeepAlive-cached /library and opening web_preview then leaving again also cleans up
      await router.push('/library')
      await nextTick()
      await host.openPreview(web1)
      expect(host.kind.value).toBe('web_preview')

      const closeCountBeforeSecondLeave = closeWebPreview.mock.calls.length
      await router.push('/settings')
      await nextTick()

      expect(host.kind.value).toBe('none')
      expect(resourceDrawerState).toEqual({ kind: 'none', resourceId: '' })
      expect(closeWebPreview.mock.calls.length).toBeGreaterThan(closeCountBeforeSecondLeave)
    } finally {
      app.unmount()
      container.remove()
    }
  })

  it('syncs updated resources from liveResources / syncResource and auto-closes when deleted', async () => {
    const { runtime, closeWebPreview } = createRuntimeStub()
    const initial = makeResource({ id: 'res-1', title: 'Old Title', kind: ResourceKind.ResourceKindImage })
    const liveResources = ref<ResourceView[]>([initial])
    const closedKinds: string[] = []

    const scope = effectScope()
    let host!: ResourceDrawerHostHandle
    scope.run(() => {
      host = useResourceDrawerHost({
        route: 'library',
        runtime,
        liveResources,
        resolveResource: id => liveResources.value.find(item => item.id === id) ?? null,
        hooks: {
          afterClose: closedKind => closedKinds.push(closedKind)
        }
      })
    })

    try {
      await host.openDetail(initial)
      expect(host.resource.value?.title).toBe('Old Title')

      // Updating liveResources refreshes host.resource
      const updated = makeResource({ id: 'res-1', title: 'Live Updated Title', kind: ResourceKind.ResourceKindImage })
      liveResources.value = [updated]
      await nextTick()
      expect(host.resource.value?.title).toBe('Live Updated Title')

      // syncResource updates matching id and ignores non-matching id
      const locallyPatched = makeResource({
        id: 'res-1',
        title: 'Local Patched Title',
        kind: ResourceKind.ResourceKindImage
      })
      const unrelated = makeResource({ id: 'res-other', title: 'Other', kind: ResourceKind.ResourceKindImage })
      host.syncResource(unrelated)
      expect(host.resource.value?.title).toBe('Live Updated Title')
      host.syncResource(locallyPatched)
      expect(host.resource.value?.title).toBe('Local Patched Title')

      // Deleting the open resource from liveResources closes the drawer automatically
      liveResources.value = []
      await nextTick()
      expect(host.kind.value).toBe('none')
      expect(host.resource.value).toBeNull()
      expect(resourceDrawerState).toEqual({ kind: 'none', resourceId: '' })
      expect(closedKinds).toEqual(['detail'])

      // Deleting an open web_preview resource also closes the native web preview
      const web1 = makeResource({
        id: 'web-del',
        sourceType: 'url',
        location: 'https://example.com/del'
      })
      liveResources.value = [web1]
      await nextTick()
      await host.openPreview(web1)
      const callsBeforeDelete = closeWebPreview.mock.calls.length
      liveResources.value = []
      await nextTick()
      expect(host.kind.value).toBe('none')
      expect(closeWebPreview.mock.calls.length).toBe(callsBeforeDelete + 1)
    } finally {
      scope.stop()
    }
  })

  it('keeps drawer consistent when switching from a tracked liveResource to an untracked resource, and skips afterClose when already closed', async () => {
    const { runtime } = createRuntimeStub()
    const tracked = makeResource({ id: 'tracked-1', title: 'Tracked' })
    const untracked = makeResource({ id: 'untracked-2', title: 'Untracked' })
    const liveResources = ref<ResourceView[]>([tracked])
    const closedKinds: string[] = []
    const openedLog: Array<[string, string]> = []

    const scope = effectScope()
    try {
      const host = scope.run(() =>
        useResourceDrawerHost({
          route: 'library',
          runtime,
          liveResources,
          resolveResource: async id => (id === tracked.id ? tracked : id === untracked.id ? untracked : null),
          hooks: {
            afterOpen(kind, target) {
              openedLog.push([kind, target.id])
            },
            afterClose(kind) {
              closedKinds.push(kind)
            }
          }
        })
      )!

      // Closing while already closed must not emit afterClose
      host.closePreview()
      host.closeDetail()
      host.closeAll()
      expect(closedKinds).toEqual([])

      // Open tracked resource, then switch directly to an untracked resource (not present in liveResources)
      await host.openDetail(tracked)
      expect(host.kind.value).toBe('detail')
      expect(host.resource.value?.id).toBe('tracked-1')

      await host.openDetail(untracked)
      expect(host.kind.value).toBe('detail')
      expect(host.resource.value?.id).toBe('untracked-2')
      expect(resourceDrawerState).toEqual({ kind: 'detail', resourceId: 'untracked-2' })
      expect(closedKinds).toEqual([])
      expect(openedLog).toEqual([
        ['detail', 'tracked-1'],
        ['detail', 'untracked-2']
      ])
    } finally {
      scope.stop()
    }
  })

  it('dispatches MCP commands with /library fallback and no-controller closeWebPreview fallback', async () => {
    const { runtime } = createRuntimeStub()
    const doc = makeResource({ id: 'doc-42', kind: ResourceKind.ResourceKindDocument })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/library', component: { template: '<div />' } },
        { path: '/gallery', component: { template: '<div />' } },
        { path: '/extensions', component: { template: '<div />' } }
      ]
    })
    await router.push('/gallery')
    await router.isReady()

    const scope = effectScope()
    const galleryResolve = vi.fn<(id: string) => ResourceView | null>(() => null)
    const libraryResolve = vi.fn<(id: string) => Promise<ResourceView | null>>(async id =>
      id === 'doc-42' ? doc : null
    )
    let libraryHost!: ResourceDrawerHostHandle

    scope.run(() => {
      useResourceDrawerHost({
        route: 'gallery',
        runtime,
        canHandleResource: () => false,
        resolveResource: galleryResolve
      })
    })

    try {
      const openPromise = dispatchResourceDrawerCommand(
        { action: 'open', kind: 'detail', resourceId: 'doc-42' },
        { router, runtime }
      )

      await vi.waitFor(() => {
        expect(router.currentRoute.value.path).toBe('/library')
      })

      scope.run(() => {
        libraryHost = useResourceDrawerHost({
          route: 'library',
          runtime,
          resolveResource: libraryResolve
        })
      })

      await openPromise
      expect(galleryResolve).not.toHaveBeenCalled()
      expect(libraryResolve).toHaveBeenCalledWith('doc-42')
      expect(libraryHost.detailOpen.value).toBe(true)
      expect(resourceDrawerState).toEqual({ kind: 'detail', resourceId: 'doc-42' })

      // Dispose mounted hosts so neither current route nor activeHostRoute has a controller;
      // use an isolated fallback runtime spy to guarantee the no-controller else branch executes.
      scope.stop()
      expect(resourceDrawerState).toEqual({ kind: 'none', resourceId: '' })

      const { runtime: fallbackRuntime, closeWebPreview: fallbackCloseWebPreview } = createRuntimeStub()
      await router.push('/extensions')
      await dispatchResourceDrawerCommand({ action: 'close', kind: 'all' }, { router, runtime: fallbackRuntime })
      expect(fallbackCloseWebPreview).toHaveBeenCalledTimes(1)
      expect(resourceDrawerState).toEqual({ kind: 'none', resourceId: '' })
    } finally {
      scope.stop()
    }
  })

  it('removes disposed controller on scope stop so MCP dispatch falls back to /library, and triggers beforeClose even when kind is none', async () => {
    const { runtime } = createRuntimeStub()
    const img = makeResource({ id: 'img-99', kind: ResourceKind.ResourceKindImage })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/library', component: { template: '<div />' } },
        { path: '/gallery', component: { template: '<div />' } }
      ]
    })
    await router.push('/gallery')
    await router.isReady()

    const beforeCloseTargets: string[] = []
    const galleryScope = effectScope()
    const libraryScope = effectScope()
    let libraryHost!: ResourceDrawerHostHandle

    try {
      galleryScope.run(() => {
        useResourceDrawerHost({
          route: 'gallery',
          runtime,
          resolveResource: () => img
        })
      })
      // Dispose gallery host; shallowReactive ensures identity match deletes controllers.gallery
      galleryScope.stop()

      const openPromise = dispatchResourceDrawerCommand(
        { action: 'open', kind: 'preview', resourceId: 'img-99' },
        { router, runtime }
      )

      await vi.waitFor(() => {
        expect(router.currentRoute.value.path).toBe('/library')
      })

      libraryScope.run(() => {
        libraryHost = useResourceDrawerHost({
          route: 'library',
          runtime,
          resolveResource: id => (id === 'img-99' ? img : null),
          hooks: {
            beforeClose(target) {
              beforeCloseTargets.push(target)
            }
          }
        })
      })

      await openPromise
      expect(libraryHost.previewOpen.value).toBe(true)
      expect(resourceDrawerState).toEqual({ kind: 'preview', resourceId: 'img-99' })

      // Close preview, then dispatch close preview again while kind is already 'none' -> beforeClose still fires
      await dispatchResourceDrawerCommand({ action: 'close', kind: 'preview' }, { router, runtime })
      expect(libraryHost.kind.value).toBe('none')
      await dispatchResourceDrawerCommand({ action: 'close', kind: 'preview' }, { router, runtime })
      await dispatchResourceDrawerCommand({ action: 'close', kind: 'all' }, { router, runtime })
      expect(beforeCloseTargets).toEqual(['preview', 'preview', 'all'])
    } finally {
      galleryScope.stop()
      libraryScope.stop()
    }
  })

  it('discards stale async resolveResource results when a newer open or close overtakes it', async () => {
    const { runtime } = createRuntimeStub()
    const slowRes = makeResource({ id: 'slow-1', kind: ResourceKind.ResourceKindImage })
    const fastRes = makeResource({ id: 'fast-2', kind: ResourceKind.ResourceKindImage })
    let resolveSlow!: (value: ResourceView | null) => void

    const scope = effectScope()
    let host!: ResourceDrawerHostHandle
    scope.run(() => {
      host = useResourceDrawerHost({
        route: 'library',
        runtime,
        resolveResource: id => {
          if (id === 'slow-1') {
            return new Promise<ResourceView | null>(resolve => {
              resolveSlow = resolve
            })
          }
          return fastRes
        }
      })
    })

    try {
      const slowOpen = host.openPreview('slow-1')
      await host.openDetail(fastRes)
      expect(host.kind.value).toBe('detail')
      expect(host.resourceId.value).toBe('fast-2')

      resolveSlow(slowRes)
      await slowOpen

      expect(host.kind.value).toBe('detail')
      expect(host.resourceId.value).toBe('fast-2')
      expect(resourceDrawerState).toEqual({ kind: 'detail', resourceId: 'fast-2' })
    } finally {
      scope.stop()
    }
  })
})
