/**
 * Wails runtime core 的就绪判定与等待。
 *
 * 平台、flags 与 bindings 都不是页面一开始就有的：Go 侧在 `WebViewDidFinishNavigation`
 * 之后才 execJS 注入 runtime core（`window._wails` 与其中的 `environment`），而模块脚本早于
 * 那次导航完成执行。所以「进程事实什么时候可信」只有这一个判据：启动序据此挡住首次渲染，
 * 运行时选择据此决定走桌面服务还是浏览器预览。
 */

interface WailsWindow {
  _wails?: {
    environment?: {
      OS?: string
      Arch?: string
    }
  }
}

/** runtime core 注入完成后派发的事件名，由 Wails 注入的 runtime 脚本发出。 */
const RUNTIME_CONFIG_EVENT = 'wails:runtime-config-ready'

/**
 * 等待上限。注入发生在页面 load 之后，正常在毫秒级就绪；纯浏览器预览永远等不到这个事件，
 * 超时后由调用方按「没有桥接」的语义继续。
 */
export const RUNTIME_CONFIG_TIMEOUT_MS = 1500

/** runtime core 是否已注入。判据取 environment：它与事件在同一次注入里出现。 */
export function hasWailsRuntime(): boolean {
  if (typeof window === 'undefined') return false
  const environment = (window as Window & WailsWindow)._wails?.environment
  return typeof environment?.OS === 'string' && typeof environment.Arch === 'string'
}

/** 返回 Wails 注入的宿主操作系统标识（如 'windows' / 'darwin' / 'linux'）；未就绪时返回 null。 */
export function wailsPlatformOS(): string | null {
  if (typeof window === 'undefined') return null
  const os = (window as Window & WailsWindow)._wails?.environment?.OS
  return typeof os === 'string' ? os : null
}

/**
 * 等 runtime core 注入完成。
 *
 * 已注入时立即返回 `true`；超时返回 `false`，调用方据此走没有桥接的路径。超时路径会再查一次
 * 就绪状态，覆盖「事件在首次判空与挂上监听之间到达」的竞态。监听与定时器在同一次 settle 里
 * 清理，重复调用互不影响。
 */
export function waitForRuntimeConfig(timeoutMs = RUNTIME_CONFIG_TIMEOUT_MS): Promise<boolean> {
  if (hasWailsRuntime()) return Promise.resolve(true)

  return new Promise(resolve => {
    let timer = 0
    const settle = (ready: boolean) => {
      window.clearTimeout(timer)
      window.removeEventListener(RUNTIME_CONFIG_EVENT, onReady)
      resolve(ready)
    }
    const onReady = () => settle(true)
    timer = window.setTimeout(() => settle(hasWailsRuntime()), timeoutMs)
    window.addEventListener(RUNTIME_CONFIG_EVENT, onReady)
  })
}

/** 统一判断当前运行平台是否为 macOS（优先读取 Wails 注入标识，纯浏览器预览兜底 navigator.userAgent）。 */
export function isMacPlatform(): boolean {
  const os = wailsPlatformOS()
  if (os) return os === 'darwin'
  if (typeof navigator === 'undefined') return false
  return /Macintosh|Mac OS X/i.test(navigator.userAgent)
}

/** 统一判断当前运行平台是否为 Windows。 */
export function isWindowsPlatform(): boolean {
  return wailsPlatformOS() === 'windows'
}

/** 统一判断当前运行平台是否为 Linux。 */
export function isLinuxPlatform(): boolean {
  return wailsPlatformOS() === 'linux'
}

/**
 * 当前平台原生文件对话框是否支持在单个面板内同时混选文件与文件夹。
 * 仅 macOS（NSOpenPanel）支持混选；Windows（IFileOpenDialog）与 Linux（GTK4 FileChooser）
 * 同时开启两项时会退化为仅选文件夹，因此需要分离入口。
 */
export function supportsMixedFileDirectoryPicker(): boolean {
  const os = wailsPlatformOS()
  return os !== 'windows' && os !== 'linux'
}

/**
 * 判断事件是否按下平台主修饰键（macOS 为 Command，Windows/Linux 为 Ctrl）。
 * 默认要求不同时按住另一个主修饰键，避免多修饰键误判。
 */
export function isPrimaryModifier(event: MouseEvent | KeyboardEvent, options: { allowAlt?: boolean } = {}): boolean {
  const altOk = options.allowAlt ? true : !event.altKey
  return isMacPlatform() ? event.metaKey && !event.ctrlKey && altOk : event.ctrlKey && !event.metaKey && altOk
}

// cspell:ignore cmdorctrl optionoralt

const MAC_KEY_SYMBOLS: Record<string, string> = {
  backspace: '⌫',
  delete: '⌦',
  del: '⌦',
  enter: '↩',
  return: '↩',
  escape: '⎋',
  esc: '⎋',
  plus: '+',
  space: 'Space'
}

const STANDARD_KEY_LABELS: Record<string, string> = {
  backspace: 'Backspace',
  delete: 'Del',
  del: 'Del',
  enter: 'Enter',
  return: 'Enter',
  escape: 'Esc',
  esc: 'Esc',
  plus: '+',
  space: 'Space'
}

/**
 * 将 Wails / 通用快捷键表达式（如 `CmdOrCtrl+Shift+V`、`CmdOrCtrl+C`）
 * 转为指定平台的展示文案：macOS 用 `⌃⌥⇧⌘` 符号序列，Windows/Linux 用 `Ctrl+Alt+Shift+...`。
 */
export function formatPlatformAccelerator(accelerator?: string, mac = isMacPlatform()): string {
  if (!accelerator) return ''
  const rawParts = accelerator
    .split('+')
    .map(part => part.trim())
    .filter(Boolean)
  if (rawParts.length === 0) return ''

  let hasCtrl = false
  let hasAlt = false
  let hasShift = false
  let hasMeta = false
  let keyPart = ''

  for (const part of rawParts) {
    const normalized = part.toLowerCase()
    if (normalized === 'cmdorctrl') {
      if (mac) hasMeta = true
      else hasCtrl = true
    } else if (normalized === 'cmd' || normalized === 'command' || normalized === 'meta' || normalized === 'super') {
      hasMeta = true
    } else if (normalized === 'ctrl' || normalized === 'control') {
      hasCtrl = true
    } else if (normalized === 'optionoralt' || normalized === 'alt' || normalized === 'option') {
      hasAlt = true
    } else if (normalized === 'shift') {
      hasShift = true
    } else {
      keyPart = part
    }
  }

  const normalizedKey = keyPart.toLowerCase()
  if (mac) {
    const formattedKey = MAC_KEY_SYMBOLS[normalizedKey] ?? (keyPart.length === 1 ? keyPart.toUpperCase() : keyPart)
    return `${hasCtrl ? '⌃' : ''}${hasAlt ? '⌥' : ''}${hasShift ? '⇧' : ''}${hasMeta ? '⌘' : ''}${formattedKey}`
  }

  const tokens: string[] = []
  if (hasCtrl) tokens.push('Ctrl')
  if (hasAlt) tokens.push('Alt')
  if (hasShift) tokens.push('Shift')
  if (hasMeta) tokens.push('Win')
  if (keyPart) {
    tokens.push(STANDARD_KEY_LABELS[normalizedKey] ?? (keyPart.length === 1 ? keyPart.toUpperCase() : keyPart))
  }
  return tokens.join('+')
}

/** 返回当前平台对应的复制快捷键提示文案。 */
export function copyShortcutHint(): string {
  return formatPlatformAccelerator('CmdOrCtrl+C')
}
