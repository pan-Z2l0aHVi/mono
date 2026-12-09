import { definePlugin, type Plugin } from '@greypan/js-kit'

import {
  buildSandboxSrc,
  clampSandboxHeight,
  DEFAULT_SANDBOX_HTML_FILE,
  isGuestMessage,
  normalizeSandboxHtmlFile,
  resolveHeightBounds,
  type SandboxGuestMessage,
  type SandboxHostMessage,
  type SandboxStatus,
  type SandboxTheme
} from '../core'

export interface SandboxSnapshot {
  readonly reloadKey: number
  readonly src: string
  readonly height: number
  readonly status: SandboxStatus
  readonly errorMessage?: string
}

export interface SandboxHost {
  readonly getSnapshot: () => SandboxSnapshot
  readonly subscribe: (listener: () => void) => () => void
  readonly attach: (frame: HTMLIFrameElement | null) => () => void
  readonly setTheme: (theme: SandboxTheme) => void
  readonly reload: () => void
  readonly dispose: () => void
}

export interface SandboxHostBaseOptions {
  readonly sandboxId: string
  readonly baseUrl?: string
  readonly initialTheme?: SandboxTheme
  readonly sandboxHtmlFile?: string
  readonly defaultHeight?: number
  readonly minHeight?: number
  readonly maxHeight?: number
  readonly params?: Readonly<Record<string, string>>
}

export interface HostPluginContext {
  readonly getSnapshot: () => SandboxSnapshot
  readonly subscribe: (listener: () => void) => () => void
  readonly patchSnapshot: (patch: Partial<SandboxSnapshot>) => void
  readonly clampHeight: (height: number) => number
  readonly getInstance: () => string
  readonly getTheme: () => SandboxTheme
  readonly getFrame: () => HTMLIFrameElement | null
  readonly isDisposed: () => boolean
  readonly postToFrame: (message: SandboxHostMessage) => void
  readonly addReservedParam: (key: string, value: string) => void
  readonly beforeGuestMessage: (guard: (message: SandboxGuestMessage) => boolean) => () => void
  readonly onGuestMessage: (handler: (message: SandboxGuestMessage) => void) => () => void
  readonly onAttach: (handler: (frame: HTMLIFrameElement) => void | (() => void)) => () => void
  readonly onReload: (handler: () => void) => () => void
  readonly onDispose: (cleanup: () => void) => void
}

export type SandboxHostPlugin<Ext extends object = Record<never, never>> = Plugin<Ext, HostPluginContext>

export interface SandboxHostBuilder<Ext extends object = Record<never, never>> {
  readonly use: <Next extends object>(plugin: SandboxHostPlugin<Next>) => SandboxHostBuilder<Ext & Next>
  readonly make: () => SandboxHost & Ext
}

const CORE_HOST_KEYS = new Set<string>(['getSnapshot', 'subscribe', 'attach', 'setTheme', 'reload', 'dispose'])

let instanceSeq = 0

function nextInstanceId(): string {
  instanceSeq += 1
  return `sb-${instanceSeq}`
}

function runCleanupsLifo(cleanups: Array<() => void>): void {
  const snapshot = [...cleanups]
  cleanups.length = 0
  for (let i = snapshot.length - 1; i >= 0; i -= 1) {
    try {
      snapshot[i]!()
    } catch {
      // 单条清理异常绝不阻断其余资源释放
    }
  }
}

export function defineSandboxHost(options: SandboxHostBaseOptions): SandboxHostBuilder {
  const createRuntime = () => {
    const htmlFile = normalizeSandboxHtmlFile(options.sandboxHtmlFile ?? DEFAULT_SANDBOX_HTML_FILE)
    const { min: minHeight, max: maxHeight } = resolveHeightBounds(options.minHeight, options.maxHeight)
    const clampHeight = (value: number): number => clampSandboxHeight(value, minHeight, maxHeight)
    const defaultHeight = clampHeight(options.defaultHeight ?? 96)

    let theme: SandboxTheme = options.initialTheme ?? 'light'
    let instance = nextInstanceId()
    let frame: HTMLIFrameElement | null = null
    let disposed = false
    let attachToken = 0
    let currentDetach: () => void = () => {}

    const reservedParams: Record<string, string> = {}
    const listeners = new Set<() => void>()
    const guestGuards = new Set<(message: SandboxGuestMessage) => boolean>()
    const guestHandlers = new Set<(message: SandboxGuestMessage) => void>()
    const attachHandlers = new Set<(target: HTMLIFrameElement) => void | (() => void)>()
    const reloadHandlers = new Set<() => void>()
    const disposeCleanups: Array<() => void> = []

    const computeSrc = (): string =>
      buildSandboxSrc({
        baseUrl: options.baseUrl,
        sandboxHtmlFile: htmlFile,
        sandboxId: options.sandboxId,
        theme,
        instance,
        reservedParams,
        extraParams: options.params
      })

    let snapshot: SandboxSnapshot = {
      reloadKey: 0,
      src: computeSrc(),
      height: defaultHeight,
      status: 'loading'
    }

    const notify = (): void => {
      for (const listener of listeners) listener()
    }

    const patchSnapshot = (patch: Partial<SandboxSnapshot>): void => {
      if (disposed) return
      const next: SandboxSnapshot = { ...snapshot, ...patch }
      if (
        next.reloadKey === snapshot.reloadKey &&
        next.src === snapshot.src &&
        next.height === snapshot.height &&
        next.status === snapshot.status &&
        next.errorMessage === snapshot.errorMessage
      ) {
        return
      }
      snapshot = next
      notify()
    }

    const postToFrame = (message: SandboxHostMessage): void => {
      if (disposed || typeof window === 'undefined') return
      const origin = window.location.origin
      if (!origin || origin === 'null') return
      const target = frame?.contentWindow
      if (!target) return
      try {
        target.postMessage(message, origin)
      } catch {
        // 忽略非同源或已销毁 iframe 抛出的 postMessage 异常
      }
    }

    const onMessage = (event: MessageEvent<unknown>): void => {
      if (disposed || !frame || typeof window === 'undefined') return
      const origin = window.location.origin
      if (!origin || origin === 'null' || event.origin !== origin) return
      if (event.source !== frame.contentWindow) return
      if (!isGuestMessage(event.data)) return
      if (event.data.instance !== instance) return

      for (const guard of guestGuards) {
        if (!guard(event.data)) return
      }

      if (event.data.type === 'codeblock-sandbox:ready') {
        patchSnapshot({
          status: 'ready',
          height: clampHeight(event.data.height),
          errorMessage: undefined
        })
        postToFrame({ type: 'codeblock-sandbox:theme', instance, theme })
      } else if (event.data.type === 'codeblock-sandbox:resize') {
        patchSnapshot({ height: clampHeight(event.data.height) })
      } else if (event.data.type === 'codeblock-sandbox:error') {
        patchSnapshot({
          status: 'error',
          errorMessage: event.data.message,
          ...(typeof event.data.height === 'number' ? { height: clampHeight(event.data.height) } : {})
        })
      }

      for (const handler of guestHandlers) {
        handler(event.data)
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('message', onMessage)
    }

    const attach = (nextFrame: HTMLIFrameElement | null): (() => void) => {
      currentDetach()
      if (disposed || !nextFrame) {
        return () => {}
      }

      attachToken += 1
      const myToken = attachToken
      frame = nextFrame

      const onLoad = (): void => {
        if (disposed || attachToken !== myToken) return
        postToFrame({ type: 'codeblock-sandbox:sync', instance })
      }

      nextFrame.addEventListener('load', onLoad)

      const attachCleanups: Array<() => void> = []
      for (const handler of attachHandlers) {
        const cleanup = handler(nextFrame)
        if (typeof cleanup === 'function') attachCleanups.push(cleanup)
      }

      // 挂载瞬间立即主动发送 sync 握手，覆盖 post-flush 延迟与缓存命中竞态
      postToFrame({ type: 'codeblock-sandbox:sync', instance })

      const detach = (): void => {
        if (attachToken !== myToken) return
        attachToken += 1
        nextFrame.removeEventListener('load', onLoad)
        runCleanupsLifo(attachCleanups)
        if (frame === nextFrame) frame = null
        currentDetach = () => {}
      }

      currentDetach = detach
      return detach
    }

    const publicCore: SandboxHost = {
      getSnapshot: () => snapshot,
      subscribe(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      attach,
      setTheme(nextTheme) {
        if (disposed || theme === nextTheme) return
        theme = nextTheme
        if (frame) {
          postToFrame({ type: 'codeblock-sandbox:theme', instance, theme })
        }
      },
      reload() {
        if (disposed) return
        instance = nextInstanceId()
        patchSnapshot({
          reloadKey: snapshot.reloadKey + 1,
          src: computeSrc(),
          status: 'loading',
          errorMessage: undefined
        })
        for (const handler of reloadHandlers) {
          handler()
        }
      },
      dispose() {
        if (disposed) return
        disposed = true
        currentDetach()
        frame = null
        listeners.clear()
        if (typeof window !== 'undefined') {
          window.removeEventListener('message', onMessage)
        }
        runCleanupsLifo(disposeCleanups)
        guestGuards.clear()
        guestHandlers.clear()
        attachHandlers.clear()
        reloadHandlers.clear()
      }
    }

    const pluginContext: HostPluginContext = {
      getSnapshot: () => snapshot,
      subscribe: publicCore.subscribe,
      patchSnapshot,
      clampHeight,
      getInstance: () => instance,
      getTheme: () => theme,
      getFrame: () => frame,
      isDisposed: () => disposed,
      postToFrame,
      addReservedParam(key, value) {
        reservedParams[key] = value
      },
      beforeGuestMessage(guard) {
        guestGuards.add(guard)
        return () => guestGuards.delete(guard)
      },
      onGuestMessage(handler) {
        guestHandlers.add(handler)
        return () => guestHandlers.delete(handler)
      },
      onAttach(handler) {
        attachHandlers.add(handler)
        return () => attachHandlers.delete(handler)
      },
      onReload(handler) {
        reloadHandlers.add(handler)
        return () => reloadHandlers.delete(handler)
      },
      onDispose(cleanup) {
        if (disposed) {
          try {
            cleanup()
          } catch {
            // ignore
          }
          return
        }
        disposeCleanups.push(cleanup)
      }
    }

    return {
      publicCore,
      pluginContext,
      refreshInitialSrc: () => {
        snapshot = { ...snapshot, src: computeSrc() }
      }
    }
  }

  const buildWithPlugins = <Ext extends object>(plugins: readonly SandboxHostPlugin[]): SandboxHostBuilder<Ext> => ({
    use: <Next extends object>(plugin: SandboxHostPlugin<Next>): SandboxHostBuilder<Ext & Next> =>
      buildWithPlugins<Ext & Next>([...plugins, plugin]),
    make: (): SandboxHost & Ext => {
      const { publicCore, pluginContext, refreshInitialSrc } = createRuntime()
      const contextKeys = new Set(Object.keys(pluginContext))
      const extensionKeys = new Set<string>()

      let chain = definePlugin<Record<never, never>, HostPluginContext>(() => ({}))
      for (const plugin of plugins) {
        const guarded = definePlugin<Record<string, unknown>, HostPluginContext>(ctx => {
          const produced = plugin.make(ctx) as unknown as Record<string, unknown>
          const ext: Record<string, unknown> = {}
          for (const key of Object.keys(produced)) {
            if (contextKeys.has(key)) continue
            if (CORE_HOST_KEYS.has(key)) {
              throw new Error(`Sandbox host plugin cannot shadow core method "${key}".`)
            }
            if (extensionKeys.has(key)) {
              throw new Error(`Sandbox host plugin extension "${key}" conflicts with an existing plugin.`)
            }
            extensionKeys.add(key)
            ext[key] = produced[key]
          }
          return ext
        })
        chain = chain.use(guarded)
      }

      const made = chain.make(pluginContext) as unknown as Record<string, unknown>
      // 先完成插件 setup（收集 addReservedParam），再生成首帧 snapshot.src
      refreshInitialSrc()

      const handle: Record<string, unknown> = { ...publicCore }
      for (const key of extensionKeys) {
        handle[key] = made[key]
      }
      return handle as SandboxHost & Ext
    }
  })

  return buildWithPlugins([])
}
