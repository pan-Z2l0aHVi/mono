import '@greypan/web-ui/components/theme'

import type { Plugin } from '@greypan/js-kit'

import {
  isHostMessage,
  parseSandboxParams,
  SANDBOX_ROOT_ELEMENT_ID,
  SANDBOX_THEME_ELEMENT_ID,
  type SandboxGuestMessage,
  type SandboxHostMessage,
  type SandboxTheme
} from '../core'
import { composeSandboxPlugins, runCleanupsLifo, type SandboxPluginLike } from '../core/plugin-utils'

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
  readonly wrapBodyContent?: boolean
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
const THEME_ELEMENT_ID = SANDBOX_THEME_ELEMENT_ID
const ROOT_ELEMENT_ID = SANDBOX_ROOT_ELEMENT_ID
const ROOT_MARKER_ATTR = 'data-codeblock-sandbox-root'

const BASE_STYLE = `
:root {
  color-scheme: light;
  --sb-bg: var(--wui-color-page, #ffffff);
  --sb-fg: var(--wui-color-text, #18181b);
  --sb-error-bg: #fef2f2;
  --sb-error-fg: #b91c1c;
  --sb-error-border: #fecaca;
}
:root[data-theme='dark'] {
  color-scheme: dark;
  --sb-bg: var(--wui-color-page, #141416);
  --sb-fg: var(--wui-color-text, #f4f4f5);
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
  background: var(--sb-bg);
  color: var(--sb-fg);
  font: 14px/1.5 ui-sans-serif, system-ui, -apple-system, sans-serif;
}
#${THEME_ELEMENT_ID} {
  display: block;
}
#${ROOT_ELEMENT_ID},
[${ROOT_MARKER_ATTR}] {
  display: flow-root;
  padding: 12px;
  background: var(--wui-color-page, var(--sb-bg));
  color: var(--wui-color-text, var(--sb-fg));
}
#${ROOT_ELEMENT_ID}:empty {
  display: none;
}
:where(input, textarea, select) {
  box-sizing: border-box;
  border: 1px solid var(--wui-color-border, #d4d4d8);
  border-radius: 8px;
  padding: 4px 10px;
  background: var(--wui-color-surface, transparent);
  color: var(--wui-color-text, inherit);
  font-family: inherit;
  font-size: 12px;
  line-height: 1.5;
  outline: none;
}
:where(input, textarea, select):focus-visible {
  border-color: var(--wui-color-accent, #06c);
  box-shadow: 0 0 0 2px var(--wui-color-focus-ring, rgb(0 102 204 / 0.25));
}
:where(button) {
  box-sizing: border-box;
  border: 1px solid var(--wui-color-border, #d4d4d8);
  border-radius: 8px;
  padding: 4px 10px;
  background: var(--wui-color-surface-control, #f4f4f5);
  color: var(--wui-color-text, inherit);
  font-family: inherit;
  font-size: 12px;
  line-height: 1.5;
  cursor: pointer;
}
:where(button):hover {
  background: var(--wui-color-surface-secondary, #e4e4ec);
}
:where(button):focus-visible {
  outline: 2px solid var(--wui-color-focus-ring, rgb(0 102 204 / 0.35));
  outline-offset: 1px;
}
:where(pre, code) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}
:where(pre) {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--wui-color-surface, rgb(127 127 127 / 0.08));
}
:where(label) {
  color: var(--wui-color-text-secondary, inherit);
  font-size: 12px;
}
:where(hr) {
  border: none;
  border-top: 1px solid var(--wui-color-border, #e4e4e7);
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

export function defineSandboxClient(
  manifest: SandboxManifest,
  options: SandboxClientBaseOptions = {}
): SandboxClientBuilder {
  const createRuntime = () => {
    // 一次性快照启动查询参数：防止 history.pushState 改写 URL 后通信断联或参数丢失。
    const { id, instance, theme: initialTheme, consoleEnabled, params } = parseSandboxParams(window.location.search)
    const injectBaseStyle = options.injectBaseStyle ?? true
    const renderDefaultError = options.renderDefaultError ?? true

    let currentTheme: SandboxTheme = initialTheme
    let loadState: 'loading' | 'ready' | 'error' = 'loading'
    let lastErrorMessage = ''
    let disposed = false

    const hostMessageHandlers = new Set<(message: SandboxHostMessage) => void>()
    const disposeCleanups: Array<() => void> = []

    let themeEl: HTMLElement | null = null
    let container: HTMLElement = options.mountElement ?? document.body

    const useDefaultBodyMount = !options.mountElement || options.mountElement === document.body
    const prebuiltTheme = useDefaultBodyMount ? (document.getElementById(THEME_ELEMENT_ID) as HTMLElement | null) : null
    const prebuiltRoot = useDefaultBodyMount ? (document.getElementById(ROOT_ELEMENT_ID) as HTMLElement | null) : null
    const hasPrebuiltShell = Boolean(prebuiltTheme && prebuiltRoot && prebuiltTheme.contains(prebuiltRoot))
    const shouldWrapBody = options.wrapBodyContent ?? (injectBaseStyle || hasPrebuiltShell)

    if (useDefaultBodyMount && shouldWrapBody) {
      const existingTheme = prebuiltTheme
      const resolvedTheme = existingTheme ?? document.createElement('web-ui-theme')
      if (!existingTheme) {
        resolvedTheme.id = THEME_ELEMENT_ID
        document.body.append(resolvedTheme)
        disposeCleanups.push(() => {
          resolvedTheme.remove()
        })
      } else {
        const hadNoReveal = existingTheme.hasAttribute('no-reveal')
        const prevAppearance = existingTheme.getAttribute('appearance')
        disposeCleanups.push(() => {
          if (!hadNoReveal) existingTheme.removeAttribute('no-reveal')
          if (prevAppearance === null) {
            existingTheme.removeAttribute('appearance')
          } else {
            existingTheme.setAttribute('appearance', prevAppearance)
          }
        })
      }
      if (!resolvedTheme.hasAttribute('no-reveal')) {
        resolvedTheme.setAttribute('no-reveal', '')
      }
      resolvedTheme.setAttribute('appearance', initialTheme)
      themeEl = resolvedTheme

      const existingRoot = prebuiltRoot
      if (existingRoot && resolvedTheme.contains(existingRoot)) {
        container = existingRoot
      } else {
        const rootEl = document.createElement('div')
        rootEl.id = ROOT_ELEMENT_ID
        resolvedTheme.append(rootEl)
        container = rootEl
        disposeCleanups.push(() => {
          rootEl.remove()
        })
      }
    } else if (!useDefaultBodyMount && injectBaseStyle && options.mountElement) {
      const mountEl = options.mountElement
      const hadRootMarker = mountEl.hasAttribute(ROOT_MARKER_ATTR)
      if (!hadRootMarker) {
        mountEl.setAttribute(ROOT_MARKER_ATTR, '')
        disposeCleanups.push(() => {
          mountEl.removeAttribute(ROOT_MARKER_ATTR)
        })
      }

      const existingTheme = mountEl.closest('web-ui-theme') as HTMLElement | null
      if (existingTheme) {
        const prevAppearance = existingTheme.getAttribute('appearance')
        disposeCleanups.push(() => {
          if (prevAppearance === null) {
            existingTheme.removeAttribute('appearance')
          } else {
            existingTheme.setAttribute('appearance', prevAppearance)
          }
        })
        themeEl = existingTheme
      } else {
        const parentNode = mountEl.parentNode
        if (parentNode) {
          const createdTheme = document.createElement('web-ui-theme')
          createdTheme.id = THEME_ELEMENT_ID
          createdTheme.setAttribute('no-reveal', '')
          createdTheme.setAttribute('appearance', initialTheme)

          parentNode.insertBefore(createdTheme, mountEl)
          createdTheme.append(mountEl)

          themeEl = createdTheme
          disposeCleanups.push(() => {
            if (createdTheme.parentNode && mountEl.parentNode === createdTheme) {
              createdTheme.parentNode.insertBefore(mountEl, createdTheme)
            }
            createdTheme.remove()
          })
        }
      }
    }

    const applyTheme = (nextTheme: SandboxTheme): void => {
      currentTheme = nextTheme
      document.documentElement.dataset.theme = nextTheme
      themeEl?.setAttribute('appearance', nextTheme)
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

    const measureCurrentHeight = (): number => {
      const containerHeight = measureElementHeight(container)
      if (!useDefaultBodyMount || container === document.body) return containerHeight
      return Math.max(containerHeight, measureElementHeight(document.body))
    }

    let lastHeight = measureCurrentHeight()

    const notifyResize = (): void => {
      if (disposed) return
      const next = measureCurrentHeight()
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
        alert.style.border = '1px solid var(--sb-error-border, #fecaca)'
        alert.style.background = 'var(--sb-error-bg, #fef2f2)'
        alert.style.color = 'var(--sb-error-fg, #b91c1c)'
        alert.style.whiteSpace = 'pre-wrap'
        alert.style.fontFamily = 'ui-monospace, monospace'
        alert.style.fontSize = '12px'
        alert.textContent = message
        container.append(alert)
      }
      const nextHeight = measureCurrentHeight()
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
          const nextHeight = measureCurrentHeight()
          lastHeight = nextHeight
          postToHost({ type: 'codeblock-sandbox:ready', instance, height: nextHeight })
        } else if (loadState === 'error') {
          const nextHeight = measureCurrentHeight()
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
      if (useDefaultBodyMount && container !== document.body) {
        observer.observe(document.body)
      }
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
      measureHeight: () => measureCurrentHeight(),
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
        const adoptBodyNodes = (): void => {
          if (disposed || !useDefaultBodyMount || !themeEl || container === document.body) return
          for (const node of Array.from(document.body.childNodes)) {
            if (node === themeEl) continue
            if (
              node.nodeType === Node.ELEMENT_NODE &&
              ['SCRIPT', 'STYLE', 'LINK'].includes((node as HTMLElement).tagName)
            ) {
              continue
            }
            if (node.nodeType === Node.TEXT_NODE && !(node.textContent ?? '').trim()) continue
            container.append(node)
          }
        }
        adoptBodyNodes()
        if (
          !disposed &&
          useDefaultBodyMount &&
          themeEl &&
          container !== document.body &&
          typeof MutationObserver !== 'undefined'
        ) {
          const bodyObserver = new MutationObserver(() => adoptBodyNodes())
          bodyObserver.observe(document.body, { childList: true })
          disposeCleanups.push(() => bodyObserver.disconnect())
        }
        if (!disposed && loadState === 'loading') {
          loadState = 'ready'
          const nextHeight = measureCurrentHeight()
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
    plugins: readonly SandboxPluginLike<ClientPluginContext>[]
  ): SandboxClientBuilder<Ext> => ({
    use: <Next extends object>(plugin: SandboxClientPlugin<Next>): SandboxClientBuilder<Ext & Next> =>
      buildWithPlugins<Ext & Next>([...plugins, plugin]),
    start: async (): Promise<SandboxClientHandle & Ext> => {
      const { publicCore, pluginContext, loadModule } = createRuntime()
      let extensions: Record<string, unknown>
      try {
        extensions = composeSandboxPlugins({
          label: 'client',
          pluginContext,
          coreKeys: CORE_CLIENT_KEYS,
          plugins
        })
      } catch (error) {
        publicCore.dispose()
        throw error
      }
      await loadModule()
      return { ...publicCore, ...extensions } as SandboxClientHandle & Ext
    }
  })

  return buildWithPlugins([])
}
