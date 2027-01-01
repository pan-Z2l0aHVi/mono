import { toast } from '@greypan/web-ui/components/toast'
import {
  computed,
  getCurrentInstance,
  nextTick,
  onDeactivated,
  onScopeDispose,
  reactive,
  readonly,
  ref,
  shallowReactive,
  toValue,
  watch,
  type ComputedRef,
  type MaybeRefOrGetter,
  type WatchSource,
  type WritableComputedRef
} from 'vue'
import { onBeforeRouteLeave, type Router } from 'vue-router'

import { createLibraryRuntime, type LibraryRuntime } from '@/services/library'
import { userMessage } from '@/services/library/user-message'
import type { ResourceView } from '@/stores/library'
import { resolveWebPreviewTarget } from '@/utils/library/preview'

export type ResourceDrawerKind = 'none' | 'preview' | 'detail' | 'web_preview'
export type ResourceDrawerOpenKind = Exclude<ResourceDrawerKind, 'none'>
export type ResourceDrawerRoute = 'library' | 'gallery' | 'map'

export interface ResourceDrawerSnapshot {
  readonly kind: ResourceDrawerKind
  readonly resourceId: string
}

export type ResourceDrawerCloseTarget = 'preview' | 'detail' | 'all'

export interface ResourceDrawerHooks {
  beforeOpen?: (kind: ResourceDrawerOpenKind, resource: ResourceView) => void
  afterOpen?: (kind: ResourceDrawerOpenKind, resource: ResourceView) => void
  beforeClose?: (target: ResourceDrawerCloseTarget) => void
  afterClose?: (closedKind: ResourceDrawerOpenKind) => void
}

export interface UseResourceDrawerHostOptions {
  route: ResourceDrawerRoute
  resolveResource: (resourceId: string) => Promise<ResourceView | null> | ResourceView | null
  canHandleResource?: (resourceId: string) => boolean
  liveResources?: MaybeRefOrGetter<readonly ResourceView[]>
  webPreviewCloseTriggers?: ReadonlyArray<WatchSource<boolean>>
  hooks?: ResourceDrawerHooks
  runtime?: LibraryRuntime
}

export interface ResourceDrawerHostHandle {
  readonly kind: ComputedRef<ResourceDrawerKind>
  readonly resource: ComputedRef<ResourceView | null>
  readonly resourceId: ComputedRef<string | null>
  readonly previewOpen: WritableComputedRef<boolean>
  readonly detailOpen: WritableComputedRef<boolean>
  openPreview: (resourceOrId: ResourceView | string) => Promise<void>
  openDetail: (resourceOrId: ResourceView | string) => Promise<void>
  closePreview: () => void
  closeDetail: () => void
  closeAll: () => void
  syncResource: (updated: ResourceView) => void
}

export type ResourceDrawerCommand =
  | {
      action: 'open'
      kind: 'preview' | 'detail'
      resourceId: string
    }
  | {
      action: 'close'
      kind: 'preview' | 'detail' | 'all'
    }

export interface DispatchResourceDrawerCommandContext {
  router: Router
  runtime: LibraryRuntime
  isDisposed?: () => boolean
  waitTimeoutMs?: number
}

interface InternalDrawerController {
  canHandleResource?: (resourceId: string) => boolean
  openPreview: (resourceId: string) => Promise<void>
  openDetail: (resourceId: string) => Promise<void>
  closePreview: (options?: { forceCloseWebPreview?: boolean }) => Promise<void> | void
  closeDetail: () => void
  closeAll: () => Promise<void> | void
}

const CONTROLLER_WAIT_TIMEOUT_MS = 3000

const internalDrawerState = reactive<{
  kind: ResourceDrawerKind
  resourceId: string
}>({
  kind: 'none',
  resourceId: ''
})

/**
 * 仅供 MCP 同步层（如 useMcpUiFilterSync）只读观测当前抽屉状态；
 * 状态写入全部封装在 useResourceDrawerHost 与 dispatchResourceDrawerCommand 内部。
 */
export const resourceDrawerState: ResourceDrawerSnapshot = readonly(internalDrawerState)

const controllers = shallowReactive<Partial<Record<ResourceDrawerRoute, InternalDrawerController>>>({})
let activeHostRoute: ResourceDrawerRoute | null = null

function setGlobalDrawerState(route: ResourceDrawerRoute | null, kind: ResourceDrawerKind, resourceId = '') {
  if (kind === 'none') {
    if (route === null || activeHostRoute === null || activeHostRoute === route) {
      internalDrawerState.kind = 'none'
      internalDrawerState.resourceId = ''
      activeHostRoute = null
    }
    return
  }
  activeHostRoute = route
  internalDrawerState.kind = kind
  internalDrawerState.resourceId = resourceId
}

function routePathToDrawerRoute(path: string): ResourceDrawerRoute | null {
  if (path === '/library') return 'library'
  if (path === '/gallery') return 'gallery'
  if (path === '/map') return 'map'
  return null
}

function waitForController(
  route: ResourceDrawerRoute,
  timeoutMs: number,
  isDisposed?: () => boolean
): Promise<InternalDrawerController | null> {
  if (isDisposed?.()) return Promise.resolve(null)
  const existing = controllers[route]
  if (existing) return Promise.resolve(existing)

  return new Promise(resolve => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const finish = (ctrl: InternalDrawerController | null) => {
      if (settled) return
      settled = true
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      stop()
      resolve(ctrl)
    }
    const stop = watch(
      () => controllers[route],
      ctrl => {
        if (isDisposed?.()) {
          finish(null)
          return
        }
        if (ctrl) finish(ctrl)
      }
    )
    timer = setTimeout(() => {
      finish(isDisposed?.() ? null : (controllers[route] ?? null))
    }, timeoutMs)
  })
}

export function resetResourceDrawerHostForTests() {
  internalDrawerState.kind = 'none'
  internalDrawerState.resourceId = ''
  activeHostRoute = null
  delete controllers.library
  delete controllers.gallery
  delete controllers.map
}

export async function dispatchResourceDrawerCommand(
  command: ResourceDrawerCommand,
  context: DispatchResourceDrawerCommandContext
): Promise<void> {
  const { router, runtime, isDisposed, waitTimeoutMs = CONTROLLER_WAIT_TIMEOUT_MS } = context

  if (command.action === 'open') {
    const resourceId = command.resourceId.trim()
    if (!resourceId) return

    let drawerRoute = routePathToDrawerRoute(router.currentRoute.value.path)
    let controller = drawerRoute ? (controllers[drawerRoute] ?? null) : null
    if (!controller || (controller.canHandleResource && !controller.canHandleResource(resourceId))) {
      drawerRoute = 'library'
      if (router.currentRoute.value.path !== '/library') {
        await router.push('/library')
      }
      await nextTick()
      controller = await waitForController('library', waitTimeoutMs, isDisposed)
    }
    if (!controller || isDisposed?.()) return

    if (command.kind === 'detail') {
      await controller.openDetail(resourceId)
    } else {
      await controller.openPreview(resourceId)
    }
    await nextTick()
    return
  }

  const drawerRoute = routePathToDrawerRoute(router.currentRoute.value.path)
  const currentController: InternalDrawerController | null = drawerRoute ? (controllers[drawerRoute] ?? null) : null
  const activeController: InternalDrawerController | null = activeHostRoute
    ? (controllers[activeHostRoute] ?? null)
    : null
  const controller = currentController ?? activeController

  if (command.kind === 'all') {
    if (controller) {
      await controller.closeAll()
    } else {
      await runtime.system.closeWebPreview?.().catch(() => {})
    }
    setGlobalDrawerState(null, 'none')
    await nextTick()
    return
  }

  if (command.kind === 'preview') {
    if (controller) {
      await controller.closePreview({ forceCloseWebPreview: true })
    } else {
      await runtime.system.closeWebPreview?.().catch(() => {})
    }
    if (internalDrawerState.kind === 'preview' || internalDrawerState.kind === 'web_preview') {
      setGlobalDrawerState(null, 'none')
    }
    await nextTick()
    return
  }

  if (controller) {
    controller.closeDetail()
  }
  if (internalDrawerState.kind === 'detail') {
    setGlobalDrawerState(null, 'none')
  }
  await nextTick()
}

export function useResourceDrawerHost(options: UseResourceDrawerHostOptions): ResourceDrawerHostHandle {
  const runtime = options.runtime ?? createLibraryRuntime()
  const kind = ref<ResourceDrawerKind>('none')
  const resource = ref<ResourceView | null>(null)
  let disposed = false
  let committing = false
  let openSeq = 0

  const resourceId = computed<string | null>(() => resource.value?.id ?? null)

  function closeNativeWebPreview(): Promise<void> {
    return runtime.system.closeWebPreview?.().catch(() => {}) ?? Promise.resolve()
  }

  function launchWebPreview(url: string, title: string | undefined, seq: number): void {
    const task = runtime.system.openWebPreview
      ? runtime.system.openWebPreview(url, title)
      : runtime.system.openExternal?.(url)
    void Promise.resolve(task).catch(cause => {
      toast.error(userMessage(cause, '操作失败，请稍后重试'))
      if (!disposed && openSeq === seq && kind.value === 'web_preview') {
        kind.value = 'none'
        resource.value = null
        setGlobalDrawerState(options.route, 'none')
        options.hooks?.afterClose?.('web_preview')
      }
    })
  }

  function commitOpen(nextKind: ResourceDrawerOpenKind, target: ResourceView, seq: number): void {
    const prevKind = kind.value
    options.hooks?.beforeOpen?.(nextKind, target)

    if (nextKind !== 'web_preview') {
      void closeNativeWebPreview()
    }

    committing = true
    try {
      kind.value = nextKind
      resource.value = target
      setGlobalDrawerState(options.route, nextKind, target.id)
    } finally {
      committing = false
    }

    if (prevKind !== 'none' && prevKind !== nextKind) {
      options.hooks?.afterClose?.(prevKind)
    }
    options.hooks?.afterOpen?.(nextKind, target)

    if (nextKind === 'web_preview') {
      const webTarget = resolveWebPreviewTarget(target)
      if (webTarget) {
        launchWebPreview(webTarget.url, webTarget.title, seq)
      }
    }
  }

  async function resolveTarget(resourceOrId: ResourceView | string): Promise<ResourceView | null> {
    if (typeof resourceOrId !== 'string') return resourceOrId
    const trimmed = resourceOrId.trim()
    if (!trimmed) return null
    return await options.resolveResource(trimmed)
  }

  async function openPreview(resourceOrId: ResourceView | string): Promise<void> {
    const seq = ++openSeq
    const resolved = typeof resourceOrId === 'string' ? await resolveTarget(resourceOrId) : resourceOrId
    if (!resolved || disposed || seq !== openSeq) return

    const webTarget = resolveWebPreviewTarget(resolved)
    commitOpen(webTarget ? 'web_preview' : 'preview', resolved, seq)
  }

  async function openDetail(resourceOrId: ResourceView | string): Promise<void> {
    const seq = ++openSeq
    const resolved = typeof resourceOrId === 'string' ? await resolveTarget(resourceOrId) : resourceOrId
    if (!resolved || disposed || seq !== openSeq) return

    commitOpen('detail', resolved, seq)
  }

  function closePreviewInternal(forceCloseWebPreview = false): Promise<void> {
    options.hooks?.beforeClose?.('preview')
    const prevKind = kind.value
    if (prevKind === 'preview' || prevKind === 'web_preview') {
      openSeq++
      kind.value = 'none'
      resource.value = null
      setGlobalDrawerState(options.route, 'none')
      const closePromise =
        prevKind === 'web_preview' || forceCloseWebPreview ? closeNativeWebPreview() : Promise.resolve()
      options.hooks?.afterClose?.(prevKind)
      return closePromise
    }
    if (forceCloseWebPreview) {
      return closeNativeWebPreview()
    }
    return Promise.resolve()
  }

  function closePreview(): void {
    void closePreviewInternal(false)
  }

  function closeDetail(): void {
    options.hooks?.beforeClose?.('detail')
    if (kind.value !== 'detail') return
    openSeq++
    kind.value = 'none'
    resource.value = null
    setGlobalDrawerState(options.route, 'none')
    options.hooks?.afterClose?.('detail')
  }

  function closeAllInternal(): Promise<void> {
    options.hooks?.beforeClose?.('all')
    openSeq++
    const prevKind = kind.value
    kind.value = 'none'
    resource.value = null
    setGlobalDrawerState(options.route, 'none')
    const closePromise = closeNativeWebPreview()
    if (prevKind !== 'none') {
      options.hooks?.afterClose?.(prevKind)
    }
    return closePromise
  }

  function closeAll(): void {
    void closeAllInternal()
  }

  function syncResource(updated: ResourceView): void {
    if (resource.value?.id === updated.id && resource.value !== updated) {
      resource.value = updated
    }
  }

  const previewOpen = computed<boolean>({
    get: () => kind.value === 'preview',
    set: open => {
      if (!open) closePreview()
    }
  })

  const detailOpen = computed<boolean>({
    get: () => kind.value === 'detail',
    set: open => {
      if (!open) closeDetail()
    }
  })

  if (options.liveResources) {
    watch(
      () => {
        if (kind.value === 'none' || !resource.value) return undefined
        const currentId = resource.value.id
        return toValue(options.liveResources!).find(item => item.id === currentId) ?? null
      },
      live => {
        if (committing || live === undefined || kind.value === 'none' || !resource.value) return
        if (live) {
          if (live !== resource.value) {
            resource.value = live
          }
          return
        }
        const prevKind = kind.value
        openSeq++
        kind.value = 'none'
        resource.value = null
        setGlobalDrawerState(options.route, 'none')
        if (prevKind === 'web_preview') {
          void closeNativeWebPreview()
        }
        options.hooks?.afterClose?.(prevKind)
      },
      { flush: 'sync' }
    )
  }

  for (const trigger of options.webPreviewCloseTriggers ?? []) {
    watch(trigger, triggered => {
      if (!triggered) return
      if (kind.value === 'web_preview') {
        void closePreviewInternal(true)
      } else {
        void closeNativeWebPreview()
      }
    })
  }

  if (getCurrentInstance()) {
    onBeforeRouteLeave(() => {
      closeAll()
    })

    onDeactivated(() => {
      closeAll()
    })
  }

  const controller: InternalDrawerController = {
    canHandleResource: options.canHandleResource,
    openPreview,
    openDetail,
    closePreview: opts => closePreviewInternal(Boolean(opts?.forceCloseWebPreview)),
    closeDetail,
    closeAll: closeAllInternal
  }

  controllers[options.route] = controller

  onScopeDispose(() => {
    disposed = true
    openSeq++
    if (controllers[options.route] === controller) {
      delete controllers[options.route]
    }
    if (kind.value === 'web_preview') {
      void closeNativeWebPreview()
    }
    kind.value = 'none'
    resource.value = null
    setGlobalDrawerState(options.route, 'none')
  })

  return {
    kind: computed(() => kind.value),
    resource: computed(() => resource.value),
    resourceId,
    previewOpen,
    detailOpen,
    openPreview,
    openDetail,
    closePreview,
    closeDetail,
    closeAll,
    syncResource
  }
}
