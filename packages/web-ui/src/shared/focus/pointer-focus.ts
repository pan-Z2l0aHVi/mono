/**
 * 指针输入期间的 focus ring 抑制。
 *
 * Safari、Chromium（`dialog.showModal()` 自动聚焦）等浏览器在 pointer 点击后仍可能让
 * `:focus-visible` 命中新聚焦元素，导致点击打开 drawer/dialog 时内部 button 自动出现
 * focus ring。这里记录最近一次指针输入，并在 focusin 时沿 `composedPath()` 穿透 Shadow
 * DOM 为实际聚焦元素及其所有宿主打上 `data-wui-pointer-focus` 标记；组件样式用该标记将
 * focus ring 透明化，键盘导航（Tab/方向键等）会清除标记并恢复可见。
 */

const POINTER_FOCUS_WINDOW_MS = 1000

let installed = false
let lastPointerAt = 0
let pointerActive = false
const markedElements = new Set<HTMLElement>()

function markPointer() {
  pointerActive = true
  lastPointerAt = Date.now()
}

function markKeyboard() {
  pointerActive = false
  lastPointerAt = 0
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

  if (pointerActive && Date.now() - lastPointerAt <= POINTER_FOCUS_WINDOW_MS) {
    for (const element of collectFocusMarkTargets(focused)) {
      element.dataset.wuiPointerFocus = 'true'
      markedElements.add(element)
    }
  }
}

function onKeyDown(event: KeyboardEvent) {
  if (
    event.key === 'Tab' ||
    event.key.startsWith('Arrow') ||
    event.key === 'Enter' ||
    event.key === ' ' ||
    event.key === 'Home' ||
    event.key === 'End' ||
    event.key === 'PageUp' ||
    event.key === 'PageDown'
  ) {
    markKeyboard()
    clearAllPointerFocusMarks()
  }
}

function onFocusIn(event: FocusEvent) {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : []
  syncPointerFocusForTarget(path[0] ?? event.target)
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
  if (typeof document === 'undefined') return
  syncPointerFocusForTarget(getDeepActiveElement(document))
}

/**
 * 安装一次全局 pointer/keyboard/focus 监听。重复调用幂等。
 */
export function installPointerFocusSuppression(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {}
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
  markKeyboard()
  clearAllPointerFocusMarks()
}
