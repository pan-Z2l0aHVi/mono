export type SandboxTheme = 'light' | 'dark'
export type SandboxStatus = 'loading' | 'ready' | 'error'

export const DEFAULT_SANDBOX_HTML_FILE = '__codeblock-sandbox.html'
export const SANDBOX_MIN_HEIGHT = 48
export const SANDBOX_MAX_HEIGHT = 2400

const SANDBOX_FLAG_RE = /(?:^|\s)sandbox(?:\s|$)/

/** 判断围栏 `meta` 字符串中是否包含独立 `sandbox` 标记。 */
export function hasSandboxFlag(meta: string | undefined): boolean {
  if (!meta) return false
  return SANDBOX_FLAG_RE.test(meta)
}

/**
 * 由命名空间（相对 `generatedDir` 的目录名，如 `js-kit`）与 `MetaNode.path`（如 `./codeblock/abc.ts`）
 * 派生唯一沙箱模块 ID（如 `js-kit/abc`）。
 */
export function resolveSandboxId(namespace: string, nodePath: string | undefined): string | undefined {
  if (!nodePath) return undefined
  const normalized = nodePath.replace(/^\.\//, '')
  const file = normalized.split('/').at(-1)
  if (!file) return undefined
  const dot = file.lastIndexOf('.')
  const stem = dot > 0 ? file.slice(0, dot) : file
  if (!stem) return undefined
  const ns = namespace.replace(/^\/+|\/+$/g, '')
  return ns ? `${ns}/${stem}` : stem
}

export type SandboxGuestMessage =
  | { type: 'mdm-sandbox:ready'; instance: string; height: number }
  | { type: 'mdm-sandbox:resize'; instance: string; height: number }
  | { type: 'mdm-sandbox:error'; instance: string; message: string; height?: number }

export type SandboxHostMessage =
  | { type: 'mdm-sandbox:theme'; instance: string; theme: SandboxTheme }
  | { type: 'mdm-sandbox:sync'; instance: string }

export interface SandboxSnapshot {
  readonly reloadKey: number
  readonly src: string
  readonly height: number
  readonly status: SandboxStatus
  readonly errorMessage?: string
}

export interface SandboxControllerOptions {
  /** 应用基础路径，如 `import.meta.env.BASE_URL`。 */
  readonly baseUrl: string
  /** `<namespace>/<hash>`（或无命名空间时的 `<hash>`）。 */
  readonly sandboxId: string
  /** 初始明暗主题。 */
  readonly initialTheme: SandboxTheme
  /** 沙箱 HTML 文件名，默认 `__codeblock-sandbox.html`。 */
  readonly sandboxHtmlFile?: string
  /** 初始占位高度，默认 96。 */
  readonly defaultHeight?: number
}

export interface SandboxController {
  getSnapshot: () => SandboxSnapshot
  subscribe: (listener: () => void) => () => void
  /** 绑定当前挂载的 iframe 元素，用于定向 postMessage 与消息源校验。 */
  bindFrame: (frame: HTMLIFrameElement | null) => void
  /** 在 iframe load 事件触发时兜底发起 sync 握手（处理缓存命中竞态）。 */
  notifyFrameLoaded: () => void
  /** 无刷新切换沙箱明暗模式。 */
  setTheme: (theme: SandboxTheme) => void
  /** 递增 reloadKey 并生成新 instance 与含当前最新 theme 的初始 src，由宿主销毁重建 iframe。 */
  reload: () => void
  dispose: () => void
}

let instanceSeq = 0

function nextInstanceId(): string {
  instanceSeq += 1
  return `sb-${instanceSeq}`
}

export function clampSandboxHeight(height: number): number {
  if (!Number.isFinite(height)) return SANDBOX_MIN_HEIGHT
  return Math.max(SANDBOX_MIN_HEIGHT, Math.min(SANDBOX_MAX_HEIGHT, Math.ceil(height)))
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
}

function buildSandboxSrc(
  baseUrl: string,
  sandboxHtmlFile: string,
  sandboxId: string,
  theme: SandboxTheme,
  instance: string
): string {
  const params = new URLSearchParams({ id: sandboxId, theme, instance })
  return `${normalizeBaseUrl(baseUrl)}${sandboxHtmlFile}?${params.toString()}`
}

function isGuestMessage(data: unknown): data is SandboxGuestMessage {
  if (!data || typeof data !== 'object') return false
  const candidate = data as { type?: unknown; instance?: unknown }
  return (
    typeof candidate.instance === 'string' &&
    (candidate.type === 'mdm-sandbox:ready' ||
      candidate.type === 'mdm-sandbox:resize' ||
      candidate.type === 'mdm-sandbox:error')
  )
}

/** 创建框架无关的同源 iframe 沙箱 Host 控制器。 */
export function createSandboxController(options: SandboxControllerOptions): SandboxController {
  const htmlFile = options.sandboxHtmlFile ?? DEFAULT_SANDBOX_HTML_FILE
  const defaultHeight = clampSandboxHeight(options.defaultHeight ?? 96)

  let theme: SandboxTheme = options.initialTheme
  let instance = nextInstanceId()
  let frame: HTMLIFrameElement | null = null
  let disposed = false
  let readyReceived = false

  let snapshot: SandboxSnapshot = {
    reloadKey: 0,
    src: buildSandboxSrc(options.baseUrl, htmlFile, options.sandboxId, theme, instance),
    height: defaultHeight,
    status: 'loading'
  }

  const listeners = new Set<() => void>()

  const notify = (): void => {
    for (const listener of listeners) listener()
  }

  const updateSnapshot = (patch: Partial<SandboxSnapshot>): void => {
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
    const target = frame?.contentWindow
    if (!target || typeof window === 'undefined') return
    target.postMessage(message, window.location.origin)
  }

  const onMessage = (event: MessageEvent<unknown>): void => {
    if (disposed || !frame || typeof window === 'undefined') return
    if (event.origin !== window.location.origin) return
    if (event.source !== frame.contentWindow) return
    if (!isGuestMessage(event.data)) return
    if (event.data.instance !== instance) return

    if (event.data.type === 'mdm-sandbox:ready') {
      readyReceived = true
      updateSnapshot({
        status: 'ready',
        height: clampSandboxHeight(event.data.height),
        errorMessage: undefined
      })
      postToFrame({ type: 'mdm-sandbox:theme', instance, theme })
      return
    }

    if (event.data.type === 'mdm-sandbox:resize') {
      updateSnapshot({ height: clampSandboxHeight(event.data.height) })
      return
    }

    if (event.data.type === 'mdm-sandbox:error') {
      updateSnapshot({
        status: 'error',
        errorMessage: event.data.message,
        ...(typeof event.data.height === 'number' ? { height: clampSandboxHeight(event.data.height) } : {})
      })
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('message', onMessage)
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    bindFrame(nextFrame) {
      frame = nextFrame
      if (frame && !readyReceived) {
        postToFrame({ type: 'mdm-sandbox:sync', instance })
      }
    },
    notifyFrameLoaded() {
      if (frame && !readyReceived) {
        postToFrame({ type: 'mdm-sandbox:sync', instance })
      }
    },
    setTheme(nextTheme) {
      if (theme === nextTheme) return
      theme = nextTheme
      if (readyReceived) {
        postToFrame({ type: 'mdm-sandbox:theme', instance, theme })
      }
    },
    reload() {
      if (disposed) return
      instance = nextInstanceId()
      readyReceived = false
      updateSnapshot({
        reloadKey: snapshot.reloadKey + 1,
        src: buildSandboxSrc(options.baseUrl, htmlFile, options.sandboxId, theme, instance),
        status: 'loading',
        errorMessage: undefined
      })
    },
    dispose() {
      if (disposed) return
      disposed = true
      frame = null
      listeners.clear()
      if (typeof window !== 'undefined') {
        window.removeEventListener('message', onMessage)
      }
    }
  }
}
