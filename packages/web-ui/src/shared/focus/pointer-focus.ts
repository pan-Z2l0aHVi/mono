/**
 * 指针输入期间的 focus ring 抑制。
 *
 * Safari、Chromium（`dialog.showModal()` 自动聚焦或关闭归还焦点）等浏览器在 pointer 点击后
 * 仍可能让 `:focus-visible` 命中新聚焦元素，导致点击打开/关闭 drawer、dialog、context-menu、
 * dropdown、popover 时自动出现 focus ring。这里记录最近一次指针输入，并在 focusin 时沿
 * `composedPath()` 穿透 Shadow DOM 为实际聚焦元素及其所有宿主打上 `data-wui-pointer-focus`
 * 标记；组件样式与 Light DOM 规则用该标记抑制 focus ring，排除纯修饰键/锁键、Escape、
 * Ctrl/Meta/Alt 组合键及媒体键后的有效键盘输入（含 Shift+F10、普通字符/编辑/功能键及
 * Unidentified）会清除标记并恢复可见。
 */

import { canUseDOM } from '@greypan/browser-kit/env'

const POINTER_FOCUS_WINDOW_MS = 1000

const IGNORED_KEYBOARD_MODALITY_KEYS = new Set([
  // 纯修饰键
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'AltGraph',
  'OS',
  'Super',
  'Hyper',
  'Fn',
  'Symbol',
  // 锁键
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'FnLock',
  'SymbolLock',
  // Escape：指针打开浮层后按 Escape 关闭不应切回键盘态，避免归还焦点时闪现焦点环
  'Escape',
  // 媒体音量兼容键名
  'VolumeUp',
  'VolumeDown',
  'VolumeMute'
])

export type FocusModality = 'pointer' | 'keyboard'

let installed = false
let lastPointerAt = 0
let pointerActive = false
let forcedPointerFocusDepth = 0
const markedElements = new Set<HTMLElement>()

function markPointer() {
  pointerActive = true
  lastPointerAt = Date.now()
}

function markKeyboard() {
  pointerActive = false
  lastPointerAt = 0
}

function isRecentPointerActive(): boolean {
  return pointerActive && Date.now() - lastPointerAt <= POINTER_FOCUS_WINDOW_MS
}

function collectFocusMarkTargets(target: EventTarget | null): HTMLElement[] {
  if (!(target instanceof HTMLElement)) return []

  const targets: HTMLElement[] = [target]
  let root = target.getRootNode()
  while (root instanceof ShadowRoot && root.host instanceof HTMLElement) {
    targets.push(root.host)
    root = root.host.getRootNode()
  }
  return targets
}

function clearAllPointerFocusMarks() {
  for (const element of markedElements) {
    element.removeAttribute('data-wui-pointer-focus')
  }
  markedElements.clear()
}

function getDeepActiveElement(root: Document | ShadowRoot): Element | null {
  let active: Element | null = root.activeElement
  while (active instanceof HTMLElement && active.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement
  }
  return active
}

function syncPointerFocusForTarget(focused: EventTarget | null) {
  clearAllPointerFocusMarks()
  if (!(focused instanceof HTMLElement)) return

  if (forcedPointerFocusDepth > 0 || isRecentPointerActive()) {
    for (const element of collectFocusMarkTargets(focused)) {
      element.dataset.wuiPointerFocus = 'true'
      markedElements.add(element)
    }
  }
}

function isMediaKey(key: string): boolean {
  return key.startsWith('Media') || key.startsWith('Audio')
}

function shouldSwitchToKeyboardModality(event: KeyboardEvent): boolean {
  const { key } = event
  if (!key) return false
  if (event.ctrlKey || event.metaKey || event.altKey) return false
  if (IGNORED_KEYBOARD_MODALITY_KEYS.has(key)) return false
  if (isMediaKey(key)) return false
  return true
}

function onKeyDown(event: KeyboardEvent) {
  if (shouldSwitchToKeyboardModality(event)) {
    markKeyboard()
    clearAllPointerFocusMarks()
  }
}

function onFocusIn(event: FocusEvent) {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : []
  syncPointerFocusForTarget(path[0] ?? event.target)
}

/**
 * 读取当前输入模态：近期（1000ms 内）发生过指针交互且未被有效键盘输入清除时返回 `'pointer'`，
 * 否则返回 `'keyboard'`。用于弹出层打开瞬间快照会话模态。
 */
export function getCurrentFocusModality(): FocusModality {
  return isRecentPointerActive() ? 'pointer' : 'keyboard'
}

/**
 * 主动按当前深层 `activeElement` 同步一次指针聚焦标记。
 *
 * 当触发器与模态框位于同一个 ShadowRoot 内时，`dialog.showModal()` 把焦点从触发器移到
 * 模态框内元素，跨出该 ShadowRoot 后 `event.target` 与 `event.relatedTarget` 重定向为
 * 同一宿主，规范会阻止 `focusin` 冒泡到 `document`。在 `showModal()` 后显式调用本函数，
 * 可穿透所有开放 ShadowRoot 为实际获焦元素同步标记。
 */
export function syncPointerFocusForActiveElement(): void {
  if (!canUseDOM()) return
  syncPointerFocusForTarget(getDeepActiveElement(document))
}

/**
 * 在同步关闭/归还焦点回调期间临时绕过 1000ms 时间窗，强制将本次归还的焦点元素及其宿主链
 * 标记为 `data-wui-pointer-focus="true"`。
 *
 * 支持嵌套重入与异常安全释放；不修改全局 `pointerActive`，下一次有效键盘输入或非指针
 * `focusin` 会立即清除标记。
 */
export function runWithPointerFocusSuppressed<T>(fn: () => T): T {
  forcedPointerFocusDepth += 1
  try {
    return fn()
  } finally {
    try {
      syncPointerFocusForActiveElement()
    } finally {
      forcedPointerFocusDepth = Math.max(0, forcedPointerFocusDepth - 1)
    }
  }
}

/**
 * 按打开会话模态与当前指针态决定是否抑制焦点环，并执行归还焦点/关闭回调。
 *
 * 仅当打开模态为 `'pointer'` 且未被后续有效键盘输入切回键盘态（`pointerActive` 仍为 true，
 * 不受 1000ms 时间窗限制，确保指针打开超过 1000ms 后按 Escape 或非导航系统键关闭仍不显示
 * 焦点环）时施加抑制；若用户在指针打开浮层后改用普通字符、编辑、功能或导航键切换为键盘交互
 * 再关闭，则保留正常的 `:focus-visible` 焦点环。
 */
export function runWithRestoredFocusModality<T>(modality: FocusModality | undefined, fn: () => T): T {
  if (modality === 'pointer' && pointerActive) {
    return runWithPointerFocusSuppressed(fn)
  }
  return fn()
}

/**
 * 安装一次全局 pointer/keyboard/focus 监听。重复调用幂等。
 */
export function installPointerFocusSuppression(): () => void {
  if (!canUseDOM()) return () => {}
  if (installed) return () => {}
  installed = true

  // 只用 document 一份 capture 监听：shadow DOM 内的 pointerdown/pointerup/keydown/focusin
  // 都会 composed 冒泡到 document，避免 window/document 双份导致同一事件处理两次。
  document.addEventListener('pointerdown', markPointer, true)
  document.addEventListener('pointerup', markPointer, true)
  document.addEventListener('keydown', onKeyDown, true)
  document.addEventListener('focusin', onFocusIn, true)

  return () => {
    installed = false
    forcedPointerFocusDepth = 0
    clearAllPointerFocusMarks()
    document.removeEventListener('pointerdown', markPointer, true)
    document.removeEventListener('pointerup', markPointer, true)
    document.removeEventListener('keydown', onKeyDown, true)
    document.removeEventListener('focusin', onFocusIn, true)
  }
}

/**
 * 测试辅助：清除指针输入状态，避免用例间泄漏。
 */
export function resetPointerFocusState(): void {
  forcedPointerFocusDepth = 0
  markKeyboard()
  clearAllPointerFocusMarks()
}
