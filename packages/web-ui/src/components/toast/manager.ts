import { canUseDOM } from '@greypan/browser-kit/env'

import { getTopModalLayer, subscribeModalLayer } from '@/shared/overlay/modal-layer-stack'
import {
  applyOverlayRootStyles,
  getFallbackOverlayRoot,
  getOverlayContainer,
  resolveOverlayRoot
} from '@/shared/overlay/overlay-root'
import { syncRootScrollbarWidth } from '@/shared/scrollbar'

import { disconnectHooks, relocatingToasts, type WebUiToast } from './toast'
import type { ToastCloseReason, ToastInstanceOptions, ToastOptions, ToastPosition } from './types'

let toastIdCounter = 0

const toastContainers = new Set<HTMLElement>()
const visibleToasts = new Map<string, WebUiToast>()
const automaticRoots = new Map<WebUiToast, HTMLElement>()
const closeCallbacks = new WeakMap<WebUiToast, (reason: ToastCloseReason) => void>()
const settledToasts = new WeakSet<WebUiToast>()

interface ModalRoot {
  root: HTMLElement
  dispose(): void
}
const modalRoots = new WeakMap<HTMLDialogElement, Map<HTMLElement, ModalRoot>>()
const modalRootsByContainer = new WeakMap<HTMLElement, ModalRoot>()
const activeModalDialogs = new Set<HTMLDialogElement>()

let pendingBatch: Array<{ id: string; options: ToastInstanceOptions; root: HTMLElement }> | undefined
let isBatchScheduled = false

type ToastShortcutOptions = Omit<ToastOptions, 'heading' | 'type'> & Pick<ToastInstanceOptions, 'position'>

// moveBefore 尚未进入 Baseline，DOM lib 未必声明；按能力探测调用，缺失时走降级分支。
type MaybeMoveBefore = HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void }

function invokeCloseCallback(callback: ((reason: ToastCloseReason) => void) | undefined, reason: ToastCloseReason) {
  if (!callback) return
  try {
    callback(reason)
  } catch (err) {
    console.error('[web-ui-toast] onClose callback threw:', err)
  }
}

function settleCloseCallback(el: WebUiToast, reason: ToastCloseReason) {
  if (settledToasts.has(el)) return
  settledToasts.add(el)
  const callback = closeCallbacks.get(el)
  closeCallbacks.delete(el)
  invokeCloseCallback(callback, reason)
}

function generateId(): string {
  return `toast-${++toastIdCounter}`
}

function resolveRoot(options: ToastInstanceOptions): HTMLElement {
  return resolveOverlayRoot({ container: options.container, target: options.target })
}

function modalRoot(dialog: HTMLDialogElement, fallback: HTMLElement): HTMLElement {
  let roots = modalRoots.get(dialog)
  if (!roots) {
    roots = new Map()
    modalRoots.set(dialog, roots)
  }
  const rootMap = roots
  const existing = rootMap.get(fallback)
  if (existing) return existing.root
  const host = document.createElement('div')
  host.setAttribute('data-wui-toast-overlay', '')
  host.style.display = 'contents'
  host.style.pointerEvents = 'none'
  const copied = new Set<string>()
  const syncTheme = () => {
    const style = getComputedStyle(fallback)
    const next = new Set<string>()
    for (const name of Array.from(style)) {
      if (!name.startsWith('--wui-')) continue
      next.add(name)
      const value = style.getPropertyValue(name)
      if (host.style.getPropertyValue(name) !== value) host.style.setProperty(name, value)
    }
    for (const name of copied) if (!next.has(name)) host.style.removeProperty(name)
    copied.clear()
    for (const name of next) copied.add(name)
  }
  syncTheme()
  const observer = new MutationObserver(syncTheme)
  let ancestor: Element | null = fallback
  while (ancestor) {
    observer.observe(ancestor, { attributes: true, attributeFilter: ['appearance', 'class', 'style'] })
    const parent: Element | null = ancestor.parentElement
    const tree = ancestor.getRootNode()
    ancestor = parent ?? (tree instanceof ShadowRoot ? tree.host : null)
  }
  const scheme = window.matchMedia?.('(prefers-color-scheme: dark)')
  scheme?.addEventListener('change', syncTheme)
  window.addEventListener('resize', syncTheme)
  const shadow = host.attachShadow({ mode: 'open' })
  applyOverlayRootStyles(shadow)
  dialog.append(host)
  const root = getOverlayContainer(shadow)
  const entry: ModalRoot = {
    root,
    dispose() {
      observer.disconnect()
      scheme?.removeEventListener('change', syncTheme)
      window.removeEventListener('resize', syncTheme)
      rootMap.delete(fallback)
      if (rootMap.size === 0) activeModalDialogs.delete(dialog)
      host.remove()
    }
  }
  activeModalDialogs.add(dialog)
  rootMap.set(fallback, entry)
  modalRootsByContainer.set(root, entry)
  return root
}

function currentRoot(fallback: HTMLElement): HTMLElement {
  const modal = getTopModalLayer()
  const source = fallback.isConnected ? fallback : getFallbackOverlayRoot()
  return modal ? modalRoot(modal, source) : source
}

function disposeStaleModalRoots(topModal: HTMLDialogElement | undefined) {
  for (const dialog of Array.from(activeModalDialogs)) {
    if (dialog === topModal && dialog.isConnected) continue
    const roots = modalRoots.get(dialog)
    if (!roots) {
      activeModalDialogs.delete(dialog)
      continue
    }
    for (const entry of Array.from(roots.values())) {
      if (entry.root.children.length === 0 || !dialog.isConnected) {
        const strays = Array.from(entry.root.querySelectorAll<WebUiToast>('web-ui-toast'))
        entry.dispose()
        for (const el of strays) {
          automaticRoots.delete(el)
          if (visibleToasts.get(el.toastId) === el) visibleToasts.delete(el.toastId)
          settleCloseCallback(el, 'programmatic')
        }
      }
    }
  }
}

subscribeModalLayer(topModal => {
  for (const [el, fallback] of automaticRoots) {
    const root = currentRoot(fallback)
    if (el.parentElement?.parentElement !== root) relocateToast(el, el.position, root)
  }
  disposeStaleModalRoots(topModal)
})

function ensureContainer(position: ToastPosition, root: HTMLElement): HTMLElement {
  const existing = Array.from(root.children).find(
    (child): child is HTMLElement => child instanceof HTMLElement && child.dataset.wuiToastPosition === position
  )
  if (existing) return existing

  const container = document.createElement('div')
  container.className = `wui-toast-container wui-toast-${position} wui-scroll`
  container.dataset.wuiToastPosition = position
  /*
   * scrollbar.css 只注入受管的 overlay root（theme root / fallback root / modal root）；
   * 消费者经 options.container 传入的挂载点在普通 DOM 里，.wui-scroll 没有样式可匹配。
   * 这里按 scrollbar.css 的同款声明内联兜底：受管 root 下两者值相同，不改变表现；
   * 只在 fine pointer 生效，与 scrollbar.css 的 coarse-pointer 原生回退语义一致。
   */
  const finePointer = window.matchMedia?.('(pointer: fine)')?.matches ?? true
  if (finePointer) {
    syncRootScrollbarWidth()
    container.style.scrollbarColor = 'var(--wui-scrollbar-handle, rgb(0 0 0 / 0.39)) transparent'
    container.style.scrollbarWidth = 'var(--wui-scrollbar-width, auto)'
  }
  container.setAttribute('role', 'log')
  container.setAttribute('aria-live', 'polite')
  container.setAttribute('aria-relevant', 'additions')
  root.appendChild(container)
  toastContainers.add(container)

  container.addEventListener('pointerenter', e => {
    if (e.pointerType === 'touch') return
    container.dataset.hovered = 'true'
  })
  container.addEventListener('pointerleave', e => {
    if (e.pointerType === 'touch') return
    delete container.dataset.hovered
    scrollToBottom(container)
  })
  return container
}

function pruneContainer(container: HTMLElement | null) {
  if (!container || container.children.length > 0) return
  const root = container.parentElement
  container.remove()
  toastContainers.delete(container)
  if (root && root.children.length === 0) modalRootsByContainer.get(root)?.dispose()
}

function scrollToBottom(container: HTMLElement) {
  if (container.dataset.hovered === 'true') return
  requestAnimationFrame(() => {
    container.scrollTop = container.scrollHeight
  })
}

function scheduleBatchFlush() {
  if (isBatchScheduled) return
  isBatchScheduled = true
  void Promise.resolve().then(flushBatch)
}

function flushBatch() {
  isBatchScheduled = false
  const batch = pendingBatch
  pendingBatch = undefined
  if (!batch) return

  const containersToScroll = new Set<HTMLElement>()
  for (const item of batch) {
    // 容器在挂载时才解析：待挂载条目被 patch 改了 position 也能落到正确容器。
    const root = item.options.container ? item.root : currentRoot(item.root)
    const container = ensureContainer(item.options.position || 'top-right', root)
    mountToast(item.id, item.options, container, item.root)
    containersToScroll.add(container)
  }
  for (const container of containersToScroll) scrollToBottom(container)
}

/**
 * 命令式 API 的 upsert 语义：指定同一个 id 的多次调用收敛到同一条 toast。
 * 给出的字段覆盖，未给出的保持原值；`container` 与 `target` 以首次为准，换 overlay root 牵连更广。
 */
function mergePatch(base: ToastInstanceOptions, patch: ToastInstanceOptions): ToastInstanceOptions {
  return {
    ...base,
    message: patch.message ?? base.message,
    heading: patch.heading ?? base.heading,
    type: patch.type ?? base.type,
    duration: patch.duration ?? base.duration,
    closable: patch.closable ?? base.closable,
    showTimestamp: patch.showTimestamp ?? base.showTimestamp,
    action: patch.action !== undefined ? patch.action : base.action,
    position: patch.position ?? base.position,
    onClose: patch.onClose !== undefined ? patch.onClose : base.onClose,
    container: base.container,
    target: base.target
  }
}

function applyPatch(el: WebUiToast, options: ToastInstanceOptions) {
  if (options.message !== undefined) el.message = options.message
  if (options.heading !== undefined) el.heading = options.heading
  if (options.type !== undefined) el.type = options.type
  if (options.closable !== undefined) el.noCloseButton = !options.closable
  if (options.showTimestamp !== undefined) el.showTimestamp = options.showTimestamp
  if (options.action !== undefined) el.action = options.action
  if (options.onClose !== undefined) closeCallbacks.set(el, options.onClose)
  // duration 只有显式传入才重启计时；message/heading/type 都是 Lit 属性，赋值不碰 _closeTimer。
  // 悬停暂停期间交给元素自己裁决：setDuration() 只记新值不点火，否则鼠标还压在 toast 上
  // 时倒计时就被重启，「悬停暂停」在这条路径上会静默失效。
  if (options.duration !== undefined) el.setDuration(options.duration)
  if (options.position !== undefined && options.position !== el.position) relocateToast(el, options.position)
}

function relocateTo(el: WebUiToast, next: HTMLElement) {
  const movable = next as MaybeMoveBefore
  if (el.isConnected && next.isConnected && typeof movable.moveBefore === 'function') {
    // 不摘出节点，disconnected/connected 都不触发：计时、焦点与动画状态原样保留。
    movable.moveBefore(el, null)
  } else {
    el.pauseAutoClose()
    relocatingToasts.add(el)
    try {
      next.appendChild(el)
    } finally {
      relocatingToasts.delete(el)
    }
    el.resumeAutoClose()
  }
}

function relocateToast(el: WebUiToast, position: ToastPosition, destination?: HTMLElement) {
  const prev = el.parentElement
  const root = destination ?? prev?.parentElement
  if (!root) return
  const next = ensureContainer(position, root)

  if (next === prev) return

  relocateTo(el, next)

  el.position = position
  pruneContainer(prev)
  scrollToBottom(next)
}

function createToast(options: ToastInstanceOptions): string {
  const id = options.id || generateId()
  if (!canUseDOM()) return id

  const mounted = visibleToasts.get(id)
  if (mounted) {
    /*
     * 「已挂载但 show() 还没跑」的窗口（mountToast 之后、rAF 里的 show() 之前）仍复用同一条元素；
     * 正在退场、或被宿主摘出 DOM 的元素则不再接受更新。后者的补丁只会落在一条即将（或已经）
     * 离开文档的元素上：调用方拿到同一个 id，却没有任何可见通知，`relocateToast` 也会因
     * 找不到 root 而静默吞掉 position。因此摘掉映射、改走新建路径。
     * 退场元素仍在 DOM 里，由它自己延迟派发的 `toast-close` 收尾（按元素身份解绑，见 removeToastElement）。
     */
    if (mounted.isConnected && !mounted.dismissing) {
      applyPatch(mounted, options)
      return id
    }
    visibleToasts.delete(id)
  }

  const pending = pendingBatch?.find(item => item.id === id)
  if (pending) {
    pending.options = mergePatch(pending.options, options)
    return id
  }

  if (!pendingBatch) pendingBatch = []
  pendingBatch.push({ id, options, root: resolveRoot(options) })
  scheduleBatchFlush()
  return id
}

function mountToast(id: string, options: ToastInstanceOptions, container: HTMLElement, fallback: HTMLElement) {
  const el = document.createElement('web-ui-toast')
  const type = options.type || 'info'
  el.toastId = id
  el.type = type
  el.position = options.position || 'top-right'
  el.heading = options.heading || ''
  el.message = options.message ?? ''
  // error 的 5000 只在挂载时兜底，不写进 options：写进去 applyPatch 就会把它当成「显式传入
  // duration」而每次 upsert 都重启倒计时，与「duration 只有显式传入才重启」的契约冲突。
  el.duration = options.duration ?? (type === 'error' ? 5000 : 3000)
  el.noCloseButton = options.closable === false
  el.showTimestamp = options.showTimestamp === true
  el.action = options.action ?? null
  if (options.onClose) closeCallbacks.set(el, options.onClose)
  disconnectHooks.set(el, () => {
    automaticRoots.delete(el)
    if (visibleToasts.get(el.toastId) === el) visibleToasts.delete(el.toastId)
    settleCloseCallback(el, 'programmatic')
  })

  el.addEventListener('toast-close', event => {
    const reason = (event as CustomEvent<{ id: string; reason: ToastCloseReason }>).detail?.reason ?? 'programmatic'
    removeToastElement(el)
    settleCloseCallback(el, reason)
  })

  container.appendChild(el)
  visibleToasts.set(id, el)
  if (!options.container) automaticRoots.set(el, fallback)
  requestAnimationFrame(() => {
    // close()/clear() 可能已经在这段窗口里收走了它（见 dismiss 的无退场动画分支）：
    // 不再入场，否则一条孤儿元素会在 duration 之后补派一次同 id 的 toast-close。
    if (el.dismissing) return
    el.show()
  })
}

/**
 * 按元素身份解绑并移除。退场中的旧元素会在稍后派发 `toast-close`，而此刻同 id 可能已经有
 * 新元素（退场窗口内的 upsert 会新建一条）；若按 `detail.id` 删映射，就会把刚建好的那条
 * 一起删掉 —— 与「孤儿元素收不走」是同一类缺陷，只是换了个入口。
 */
function removeToastElement(el: WebUiToast) {
  automaticRoots.delete(el)
  if (visibleToasts.get(el.toastId) === el) visibleToasts.delete(el.toastId)
  const container = el.parentElement
  el.remove()
  pruneContainer(container)
}

/**
 * id 不在 Map 里时仍要清掉同 id 的残留节点：按 id 删除的路径若在这里直接 return，
 * 重复挂载留下的孤儿 toast 就连自关闭、close() 和 clear() 都收不走，会永久留在
 * role="log" 容器里。
 */
function removeStray(id: string) {
  const removed: WebUiToast[] = []
  for (const container of toastContainers) {
    for (const child of Array.from(container.children)) {
      if (child.tagName !== 'WEB-UI-TOAST') continue
      if ((child as Partial<WebUiToast>).toastId === id) {
        removed.push(child as WebUiToast)
        child.remove()
      }
    }
  }
  for (const container of Array.from(toastContainers)) pruneContainer(container)
  for (const el of removed) settleCloseCallback(el, 'programmatic')
}

/**
 * 关闭一个 id 时，「还没开始显示」的两种状态都要能取消，否则 close() 会静默失效：
 *
 * - 同 tick 仍在 `pendingBatch` 里：还不是 DOM 元素，`removeStray` 扫不到 —— 出队即取消挂载。
 * - 已 `flushBatch`、rAF 里的 `show()` 未跑：元素在映射里但 `visible` 仍是 false，
 *   `dismiss()` 现在对这段窗口立即派发（无退场动画可播），由 toast-close 监听摘除。
 *
 * 已在退场的元素不必也不该再动：它自己延迟派发的 toast-close 会收尾，重复 close 不改变结果。
 */
function close(id: string) {
  const queued = pendingBatch
  if (queued) {
    const index = queued.findIndex(item => item.id === id)
    if (index >= 0) {
      const [removed] = queued.splice(index, 1)
      invokeCloseCallback(removed?.options.onClose, 'programmatic')
      return
    }
  }

  const el = visibleToasts.get(id)
  if (el) {
    el.dismiss('programmatic')
    return
  }
  removeStray(id)
}

/**
 * 队列条目与已挂载元素一起取消。二者都会在同一个微任务内落地，只遍历已挂载元素会让
 * 「clear() 之后仍冒出一条」成为唯一的例外 —— 与 close() 的可用范围对齐。
 */
function clear() {
  const queued = pendingBatch
  pendingBatch = undefined
  if (queued) {
    for (const item of queued) invokeCloseCallback(item.options.onClose, 'clear')
  }
  for (const el of Array.from(visibleToasts.values())) el.dismiss('clear')
}

/**
 * 裸字符串等价于 `{ heading: text }`：toast 的第一个参数是标题，正文只在需要补充细节时
 * 用 options.message 给出。快捷入口沿用同一条映射。
 */
function toast(options: ToastInstanceOptions | string): string {
  return createToast(typeof options === 'string' ? { heading: options } : options)
}

toast.success = (heading: string, options?: ToastShortcutOptions) =>
  createToast({ ...options, heading, type: 'success' })
toast.info = (heading: string, options?: ToastShortcutOptions) => createToast({ ...options, heading, type: 'info' })
toast.warning = (heading: string, options?: ToastShortcutOptions) =>
  createToast({ ...options, heading, type: 'warning' })
// 不注入 duration：error 的 5000 默认值在 mountToast 兜底，否则 upsert 每次都判定为
// 「显式传入 duration」而重启倒计时（success/info/warning 都没有这个不对称）。
toast.error = (heading: string, options?: ToastShortcutOptions) => createToast({ ...options, heading, type: 'error' })
toast.close = close
toast.clear = clear

// 重置全部状态（测试用）
toast._reset = () => {
  pendingBatch = undefined
  isBatchScheduled = false
  for (const el of visibleToasts.values()) {
    settledToasts.add(el)
    closeCallbacks.delete(el)
    disconnectHooks.delete(el)
    el.remove()
  }
  visibleToasts.clear()
  automaticRoots.clear()
  for (const container of Array.from(toastContainers)) {
    for (const child of Array.from(container.children)) {
      if (child.tagName === 'WEB-UI-TOAST') {
        settledToasts.add(child as WebUiToast)
        closeCallbacks.delete(child as WebUiToast)
        disconnectHooks.delete(child as WebUiToast)
      }
    }
    container.replaceChildren()
    pruneContainer(container)
  }
  toastContainers.clear()
  for (const dialog of Array.from(activeModalDialogs)) {
    const roots = modalRoots.get(dialog)
    if (roots) {
      for (const entry of Array.from(roots.values())) entry.dispose()
    }
    activeModalDialogs.delete(dialog)
  }
}

export { toast }
