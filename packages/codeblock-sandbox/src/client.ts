import type { SandboxGuestMessage, SandboxHostMessage, SandboxTheme } from './index'

export type SandboxManifest = Readonly<Record<string, () => Promise<unknown>>>

const STYLE_ELEMENT_ID = 'mdm-sandbox-base-style'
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

function ensureBaseStyle(): void {
  if (document.getElementById(STYLE_ELEMENT_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ELEMENT_ID
  style.textContent = BASE_STYLE
  document.head.append(style)
}

function measureBodyHeight(): number {
  return Math.ceil(document.body.getBoundingClientRect().height)
}

function parseInitialParams(search: string): {
  id: string
  instance: string
  theme: SandboxTheme
} {
  const params = new URLSearchParams(search)
  return {
    id: params.get('id') ?? '',
    instance: params.get('instance') ?? '',
    theme: params.get('theme') === 'dark' ? 'dark' : 'light'
  }
}

function isHostMessage(data: unknown): data is SandboxHostMessage {
  if (!data || typeof data !== 'object') return false
  const candidate = data as { type?: unknown; instance?: unknown }
  return (
    typeof candidate.instance === 'string' &&
    (candidate.type === 'mdm-sandbox:theme' || candidate.type === 'mdm-sandbox:sync')
  )
}

/**
 * 沙箱 Guest 引导入口：
 * - 入口处一次性将 `id`、`instance`、`theme` 快照到闭包，严禁后续回调重读 `location.search`；
 * - 注入极简明暗原生样式与 `ResizeObserver`（观测 `document.body`）；
 * - 双向握手与全局错误捕获后按 `id` 动态加载代码块模块。
 */
export async function mountSandboxClient(manifest: SandboxManifest): Promise<void> {
  // 一次性闭包快照：防止 history-nav 等沙箱调用 pushState 改写 URL 后通信断联。
  const { id, instance, theme: initialTheme } = parseInitialParams(window.location.search)

  document.documentElement.dataset.theme = initialTheme
  ensureBaseStyle()

  const postToHost = (message: SandboxGuestMessage): void => {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(message, window.location.origin)
    }
  }

  const reportError = (error: unknown): void => {
    const message = error instanceof Error ? error.message : String(error)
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
    document.body.append(alert)
    postToHost({ type: 'mdm-sandbox:error', instance, message, height: measureBodyHeight() })
  }

  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.origin !== window.location.origin) return
    if (event.source !== window.parent) return
    if (!isHostMessage(event.data)) return
    if (event.data.instance !== instance) return

    if (event.data.type === 'mdm-sandbox:theme') {
      document.documentElement.dataset.theme = event.data.theme
      return
    }

    if (event.data.type === 'mdm-sandbox:sync') {
      postToHost({ type: 'mdm-sandbox:ready', instance, height: measureBodyHeight() })
    }
  })

  window.addEventListener('error', event => {
    reportError(event.error ?? event.message)
  })
  window.addEventListener('unhandledrejection', event => {
    reportError(event.reason)
  })

  let lastHeight = measureBodyHeight()
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => {
      const next = measureBodyHeight()
      if (next !== lastHeight) {
        lastHeight = next
        postToHost({ type: 'mdm-sandbox:resize', instance, height: next })
      }
    })
    observer.observe(document.body)
  }

  postToHost({ type: 'mdm-sandbox:ready', instance, height: lastHeight })

  if (!id) {
    reportError(new Error('Sandbox error: missing "id" query parameter.'))
    return
  }

  const loader = manifest[id]
  if (!loader) {
    reportError(new Error(`Sandbox error: unknown module "${id}".`))
    return
  }

  try {
    await loader()
    const afterLoad = measureBodyHeight()
    if (afterLoad !== lastHeight) {
      lastHeight = afterLoad
      postToHost({ type: 'mdm-sandbox:resize', instance, height: afterLoad })
    }
  } catch (error) {
    reportError(error)
  }
}
