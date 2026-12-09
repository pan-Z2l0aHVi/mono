import { definePlugin, type Plugin } from '@greypan/js-kit'

import {
  isHostMessage,
  parseSandboxParams,
  type SandboxGuestMessage,
  type SandboxHostMessage,
  type SandboxTheme
} from '../core'

export type SandboxManifest = Readonly<Record<string, () => Promise<unknown>>>

export interface SandboxExecuteContext {
  readonly id: string
  readonly instance: string
  readonly container: HTMLElement
  readonly params: URLSearchParams
  readonly getTheme: () => SandboxTheme
  readonly notifyResize: () => void
}

export interface SandboxClientBaseOptions {
  readonly injectBaseStyle?: boolean
  readonly extraStyle?: string
  readonly mountElement?: HTMLElement
  readonly renderDefaultError?: boolean
  readonly onThemeChange?: (theme: SandboxTheme) => void
  readonly onError?: (error: unknown, message: string) => void
  readonly execute?: (loadedModule: unknown, context: SandboxExecuteContext) => void | Promise<void>
}

export interface SandboxClientHandle {
  readonly notifyResize: () => void
  readonly getTheme: () => SandboxTheme
  readonly dispose: () => void
}

export interface ClientPluginContext {
  readonly getId: () => string
  readonly getInstance: () => string
  readonly getTheme: () => SandboxTheme
  readonly isConsoleRequested: () => boolean
  readonly isDisposed: () => boolean
  readonly getParams: () => URLSearchParams
  readonly getContainer: () => HTMLElement
  readonly measureHeight: () => number
  readonly notifyResize: () => void
  readonly postToHost: (message: SandboxGuestMessage) => void
  readonly onHostMessage: (handler: (message: SandboxHostMessage) => void) => () => void
  readonly onDispose: (cleanup: () => void) => void
}

export type SandboxClientPlugin<Ext extends object = Record<never, never>> = Plugin<Ext, ClientPluginContext>

export interface SandboxClientBuilder<Ext extends object = Record<never, never>> {
  readonly use: <Next extends object>(plugin: SandboxClientPlugin<Next>) => SandboxClientBuilder<Ext & Next>
  readonly start: () => Promise<SandboxClientHandle & Ext>
}

const CORE_CLIENT_KEYS = new Set<string>(['notifyResize', 'getTheme', 'dispose'])
const STYLE_ELEMENT_ID = 'codeblock-sandbox-base-style'
const EXTRA_STYLE_ELEMENT_ID = 'codeblock-sandbox-extra-style'

const BASE_STYLE = `
:root {
  color-scheme: light;
  --sb-bg: #ffffff;
  --sb-fg: #18181b;
  --sb-error-bg: #fef2f2;
  --sb-error-fg: #b91c1c;
  --sb-error-border: #fecaca;
}
:root[data-theme='dark'] {
  color-scheme: dark;
  --sb-bg: #141416;
  --sb-fg: #f4f4f5;
  --sb-error-bg: #2a1215;
  --sb-error-fg: #fca5a5;
  --sb-error-border: #7f1d1d;
}
html {
  height: auto;
  min-height: 0;
  overflow-y: hidden;
}
body {
  display: flow-root;
  height: auto;
  margin: 0;
  padding: 12px;
  background: var(--sb-bg);
  color: var(--sb-fg);
  font: 13px/1.5 ui-sans-serif, system-ui, -apple-system, sans-serif;
}
`

function ensureStyleElement(id: string, css: string): void {
  const existing = document.getElementById(id)
  if (existing) {
    existing.textContent = css
    return
  }
  const style = document.createElement('style')
  style.id = id
  style.textContent = css
  document.head.append(style)
}

function measureElementHeight(element: HTMLElement): number {
  return Math.ceil(element.getBoundingClientRect().height)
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

export function defineSandboxClient(
  manifest: SandboxManifest,
  options: SandboxClientBaseOptions = {}
): SandboxClientBuilder {
  const createRuntime = () => {
    // 一次性快照启动查询参数：防止 history.pushState 改写 URL 后通信断联或参数丢失。
    const { id, instance, theme: initialTheme, consoleEnabled, params } = parseSandboxParams(window.location.search)
    const container = options.mountElement ?? document.body
    const injectBaseStyle = options.injectBaseStyle ?? true
    const renderDefaultError = options.renderDefaultError ?? true

    let currentTheme: SandboxTheme = initialTheme
    let loadState: 'loading' | 'ready' | 'error' = 'loading'
    let lastErrorMessage = ''
    let disposed = false

    const hostMessageHandlers = new Set<(message: SandboxHostMessage) => void>()
    const disposeCleanups: Array<() => void> = []

    const applyTheme = (nextTheme: SandboxTheme): void => {
      currentTheme = nextTheme
      document.documentElement.dataset.theme = nextTheme
      options.onThemeChange?.(nextTheme)
    }

    applyTheme(initialTheme)
    if (injectBaseStyle) ensureStyleElement(STYLE_ELEMENT_ID, BASE_STYLE)
    if (options.extraStyle) ensureStyleElement(EXTRA_STYLE_ELEMENT_ID, options.extraStyle)

    const postToHost = (message: SandboxGuestMessage): void => {
      if (disposed || typeof window === 'undefined') return
      const origin = window.location.origin
      if (!origin || origin === 'null') return
      if (window.parent && window.parent !== window) {
        try {
          window.parent.postMessage(message, origin)
        } catch {
          // 忽略不可序列化或销毁中的 postMessage 异常
        }
      }
    }

    let lastHeight = measureElementHeight(container)

    const notifyResize = (): void => {
      if (disposed) return
      const next = measureElementHeight(container)
      if (next !== lastHeight) {
        lastHeight = next
        if (loadState === 'ready') {
          postToHost({ type: 'codeblock-sandbox:resize', instance, height: next })
        }
      }
    }

    const reportError = (error: unknown): void => {
      if (disposed) return
      const message = error instanceof Error ? error.message : String(error)
      loadState = 'error'
      lastErrorMessage = message
      options.onError?.(error, message)
      if (renderDefaultError) {
        const alert = document.createElement('pre')
        alert.setAttribute('role', 'alert')
        alert.style.margin = '8px 0 0'
        alert.style.padding = '8px 10px'
        alert.style.borderRadius = '6px'
        alert.style.border = '1px solid var(--sb-error-border)'
        alert.style.background = 'var(--sb-error-bg)'
        alert.style.color = 'var(--sb-error-fg)'
        alert.style.whiteSpace = 'pre-wrap'
        alert.style.fontFamily = 'ui-monospace, monospace'
        alert.style.fontSize = '12px'
        alert.textContent = message
        container.append(alert)
      }
      const nextHeight = measureElementHeight(container)
      lastHeight = nextHeight
      postToHost({ type: 'codeblock-sandbox:error', instance, message, height: nextHeight })
    }

    const onMessage = (event: MessageEvent<unknown>): void => {
      if (disposed) return
      const origin = window.location.origin
      if (!origin || origin === 'null' || event.origin !== origin) return
      if (event.source !== window.parent) return
      if (!isHostMessage(event.data)) return
      if (event.data.instance !== instance) return

      if (event.data.type === 'codeblock-sandbox:theme') {
        applyTheme(event.data.theme)
      } else if (event.data.type === 'codeblock-sandbox:sync') {
        if (loadState === 'ready') {
          const nextHeight = measureElementHeight(container)
          lastHeight = nextHeight
          postToHost({ type: 'codeblock-sandbox:ready', instance, height: nextHeight })
        } else if (loadState === 'error') {
          const nextHeight = measureElementHeight(container)
          lastHeight = nextHeight
          postToHost({ type: 'codeblock-sandbox:error', instance, message: lastErrorMessage, height: nextHeight })
        }
      }

      for (const handler of hostMessageHandlers) {
        handler(event.data)
      }
    }

    const onWindowError = (event: ErrorEvent): void => {
      reportError(event.error ?? event.message)
    }

    const onUnhandledRejection = (event: PromiseRejectionEvent): void => {
      reportError(event.reason)
    }

    window.addEventListener('message', onMessage)
    window.addEventListener('error', onWindowError)
    window.addEventListener('unhandledrejection', onUnhandledRejection)

    let observer: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(notifyResize)
      observer.observe(container)
    }

    const publicCore: SandboxClientHandle = {
      notifyResize,
      getTheme: () => currentTheme,
      dispose() {
        if (disposed) return
        disposed = true
        observer?.disconnect()
        window.removeEventListener('message', onMessage)
        window.removeEventListener('error', onWindowError)
        window.removeEventListener('unhandledrejection', onUnhandledRejection)
        runCleanupsLifo(disposeCleanups)
        hostMessageHandlers.clear()
      }
    }

    const pluginContext: ClientPluginContext = {
      getId: () => id,
      getInstance: () => instance,
      getTheme: () => currentTheme,
      isConsoleRequested: () => consoleEnabled,
      isDisposed: () => disposed,
      getParams: () => new URLSearchParams(params.toString()),
      getContainer: () => container,
      measureHeight: () => measureElementHeight(container),
      notifyResize,
      postToHost,
      onHostMessage(handler) {
        hostMessageHandlers.add(handler)
        return () => hostMessageHandlers.delete(handler)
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

    const loadModule = async (): Promise<void> => {
      if (disposed) return
      if (!id) {
        reportError(new Error('Sandbox error: missing "id" query parameter.'))
        return
      }
      if (!Object.hasOwn(manifest, id)) {
        reportError(new Error(`Sandbox error: unknown module "${id}".`))
        return
      }
      const loader = manifest[id]
      if (typeof loader !== 'function') {
        reportError(new Error(`Sandbox error: unknown module "${id}".`))
        return
      }

      try {
        const loadedModule = await loader()
        if (options.execute && !disposed) {
          await options.execute(loadedModule, {
            id,
            instance,
            container,
            params: new URLSearchParams(params.toString()),
            getTheme: () => currentTheme,
            notifyResize
          })
        }
        if (!disposed && loadState === 'loading') {
          loadState = 'ready'
          const nextHeight = measureElementHeight(container)
          lastHeight = nextHeight
          postToHost({ type: 'codeblock-sandbox:ready', instance, height: nextHeight })
        }
      } catch (error) {
        reportError(error)
      }
    }

    return { publicCore, pluginContext, loadModule }
  }

  const buildWithPlugins = <Ext extends object>(
    plugins: readonly SandboxClientPlugin[]
  ): SandboxClientBuilder<Ext> => ({
    use: <Next extends object>(plugin: SandboxClientPlugin<Next>): SandboxClientBuilder<Ext & Next> =>
      buildWithPlugins<Ext & Next>([...plugins, plugin]),
    start: async (): Promise<SandboxClientHandle & Ext> => {
      const { publicCore, pluginContext, loadModule } = createRuntime()
      const contextKeys = new Set(Object.keys(pluginContext))
      const extensionKeys = new Set<string>()

      let chain = definePlugin<Record<never, never>, ClientPluginContext>(() => ({}))
      for (const plugin of plugins) {
        const guarded = definePlugin<Record<string, unknown>, ClientPluginContext>(ctx => {
          const produced = plugin.make(ctx) as unknown as Record<string, unknown>
          const ext: Record<string, unknown> = {}
          for (const key of Object.keys(produced)) {
            if (contextKeys.has(key)) continue
            if (CORE_CLIENT_KEYS.has(key)) {
              throw new Error(`Sandbox client plugin cannot shadow core method "${key}".`)
            }
            if (extensionKeys.has(key)) {
              throw new Error(`Sandbox client plugin extension "${key}" conflicts with an existing plugin.`)
            }
            extensionKeys.add(key)
            ext[key] = produced[key]
          }
          return ext
        })
        chain = chain.use(guarded)
      }

      const made = chain.make(pluginContext) as unknown as Record<string, unknown>
      await loadModule()

      const handle: Record<string, unknown> = { ...publicCore }
      for (const key of extensionKeys) {
        handle[key] = made[key]
      }
      return handle as SandboxClientHandle & Ext
    }
  })

  return buildWithPlugins([])
}
