/**
 * 玻璃容器交互状态 → 宿主属性的共享同步控制器。
 *
 * WebKit 实时合成不会把 `backdrop-filter` 的 brightness(1.06) 输出剪裁回 1.0：浅色纯白页面
 * 上，玻璃轨道底下透出的提亮会把 Light DOM 子项的半透明 hover/active 状态层洗白。轨道本身在
 * 组件 Shadow DOM 内，而 hover/active 发生在 Light DOM slot 子项上，Shadow 样式无法通过
 * `:host(:has(...))` 跨边界选择这些子项，因此需要由组件把“哪个子项当前处于有效状态”同步成
 * 宿主属性；视觉结果仍完全由组件 CSS 消费 `data-wui-glass-hover` / `data-wui-glass-active` 决定。
 *
 * 本模块只负责指针状态机、资格重算、DOM 写入去重与生命周期清理，不感知按钮/trigger 的业务语义：
 * 目标解析、可用/选中判定与可选坐标校准都由组件通过 options 注入，故可复用于任意
 * “玻璃容器 + Light DOM 子项”的组合控件。
 *
 * 关键不变量：
 * - 每个 pointerId 独立记录 hover 与 pressed，多指互不干扰；
 * - hover 保留原始目标，暂时不合格（如 disabled）不丢弃，恢复可用且指针仍停留时能恢复；
 * - pressed 一旦在 sync 中不再满足 active 资格（禁用/loading/fieldset 禁用）即删除，恢复可用
 *   必须来自新的 pointerdown，不在未抬指时凭空复活 active；
 * - 只在布尔状态变化时写/删宿主属性，避免冗余 DOM 变更与样式失效；
 * - 同任务内移除后重插的节点由 `invalidateRemoved(removedNodes)` 主动失效，不能只依赖异步
 *   sync 时的最终 `isConnected`；
 * - 失焦只清 pressed 不清 hover，聚焦时按真实 `:hover` 校准陈旧 hover，避免窗口切回后状态失配。
 */
import { definePlugin } from '@greypan/js-kit'
import type { ReactiveControllerHost } from 'lit'

export type GlassStateKind = 'hover' | 'active'

export type GlassStateHost = ReactiveControllerHost & HTMLElement

export interface GlassStateSyncOptions<Target extends Element> {
  /** 把一次指针事件映射到当前组件管理的子项；返回 null 表示空白/轨道。 */
  readonly findTarget: (event: PointerEvent) => Target | null
  /** 可选：pointerup 按实际释放坐标重新解析目标（修复指针捕获期间边界事件被抑制造成的陈旧目标）。 */
  readonly resolveTargetAtPoint?: (clientX: number, clientY: number) => Target | null
  /** 子项目前是否允许把指定状态作用到容器玻璃底（可用、未选中、非禁用等业务判定由组件注入）。 */
  readonly isEligible: (target: Target, state: GlassStateKind) => boolean
  /** 是否输出 data-wui-glass-active；默认 true，仅使用 hover 收敛的组件可关闭。 */
  readonly emitActive?: boolean
  /**
   * 提供时（含空数组：仅观察 childList + subtree）模块自建 MutationObserver 并在回调里先消费
   * removedNodes 再 sync；不提供时模块不建 observer，由组件通过自身 GroupController/observer
   * 调用 sync() 与 invalidateRemoved()（避免重复观察同一子树）。
   */
  readonly observeAttributes?: readonly string[]
}

export interface GlassStateSyncApi {
  /** 重新评估当前 hover/pressed 资格并同步宿主属性。 */
  sync(): void
  /** 把同任务内被移除的子树从状态表中失效（异步 MutationObserver 回调前先调用）。 */
  invalidateRemoved(removed: readonly Node[]): void
}

const GLASS_HOVER_ATTRIBUTE = 'data-wui-glass-hover'
const GLASS_ACTIVE_ATTRIBUTE = 'data-wui-glass-active'

export function defineGlassStateSync<Target extends Element>(options: GlassStateSyncOptions<Target>) {
  return definePlugin<GlassStateSyncApi, { host: GlassStateHost }>(({ host }) => {
    const emitActive = options.emitActive ?? true
    const hoverTargets = new Map<number, Target>()
    const pressedTargets = new Map<number, Target>()
    let observer: MutationObserver | null = null
    let cleanupListeners: Array<() => void> = []

    const isOwned = (target: Target): boolean => target.isConnected && host.contains(target)

    const setBooleanAttribute = (name: string, active: boolean) => {
      if (active === host.hasAttribute(name)) return
      if (active) host.setAttribute(name, '')
      else host.removeAttribute(name)
    }

    const sync = () => {
      for (const [pointerId, target] of hoverTargets) {
        if (!isOwned(target)) hoverTargets.delete(pointerId)
      }
      for (const [pointerId, target] of pressedTargets) {
        if (!isOwned(target) || !options.isEligible(target, 'active')) pressedTargets.delete(pointerId)
      }

      let hover = false
      for (const target of hoverTargets.values()) {
        if (options.isEligible(target, 'hover')) {
          hover = true
          break
        }
      }

      const active = emitActive && pressedTargets.size > 0

      setBooleanAttribute(GLASS_HOVER_ATTRIBUTE, hover)
      if (emitActive) setBooleanAttribute(GLASS_ACTIVE_ATTRIBUTE, active)
      else if (host.hasAttribute(GLASS_ACTIVE_ATTRIBUTE)) host.removeAttribute(GLASS_ACTIVE_ATTRIBUTE)
    }

    const removeRemovedTargets = (removed: readonly Node[]) => {
      if (removed.length === 0 || (hoverTargets.size === 0 && pressedTargets.size === 0)) return
      for (const [pointerId, target] of hoverTargets) {
        if (removed.some(node => node === target || node.contains(target))) hoverTargets.delete(pointerId)
      }
      for (const [pointerId, target] of pressedTargets) {
        if (removed.some(node => node === target || node.contains(target))) pressedTargets.delete(pointerId)
      }
    }

    const invalidateRemoved = (removed: readonly Node[]) => {
      removeRemovedTargets(removed)
      sync()
    }

    const handlePointerOver = (event: PointerEvent) => {
      const target = options.findTarget(event)
      if (target) hoverTargets.set(event.pointerId, target)
      else hoverTargets.delete(event.pointerId)
      const pressed = pressedTargets.get(event.pointerId)
      if (pressed && pressed !== target) pressedTargets.delete(event.pointerId)
      sync()
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      const target = options.findTarget(event)
      if (target) hoverTargets.set(event.pointerId, target)
      else hoverTargets.delete(event.pointerId)
      if (target && options.isEligible(target, 'active')) pressedTargets.set(event.pointerId, target)
      else pressedTargets.delete(event.pointerId)
      sync()
    }

    const handlePointerUp = (event: PointerEvent) => {
      if (event.button !== 0) return
      pressedTargets.delete(event.pointerId)
      if (event.pointerType === 'touch') {
        hoverTargets.delete(event.pointerId)
      } else if (options.resolveTargetAtPoint) {
        const target = options.resolveTargetAtPoint(event.clientX, event.clientY)
        if (target) hoverTargets.set(event.pointerId, target)
        else hoverTargets.delete(event.pointerId)
      }
      sync()
    }

    const handlePointerCancel = (event: PointerEvent) => {
      pressedTargets.delete(event.pointerId)
      hoverTargets.delete(event.pointerId)
      sync()
    }

    const handlePointerLeave = (event: PointerEvent) => {
      pressedTargets.delete(event.pointerId)
      hoverTargets.delete(event.pointerId)
      sync()
    }

    const handlePointerOut = (event: PointerEvent) => {
      if (event.relatedTarget !== null) return
      pressedTargets.delete(event.pointerId)
      hoverTargets.delete(event.pointerId)
      sync()
    }

    const handleWindowBlur = () => {
      if (pressedTargets.size === 0) return
      pressedTargets.clear()
      sync()
    }

    const handleWindowFocus = () => {
      for (const [pointerId, target] of hoverTargets) {
        try {
          if (!target.matches(':hover')) hoverTargets.delete(pointerId)
        } catch {
          // 非浏览器 DOM 环境不支持 :hover 选择器时保守保留，等待后续 pointerleave/out。
        }
      }
      sync()
    }

    const handleObserverMutations = (records: MutationRecord[]) => {
      const removed: Node[] = []
      for (const record of records) {
        for (const node of record.removedNodes) removed.push(node)
      }
      if (removed.length > 0) invalidateRemoved(removed)
      else sync()
    }

    const listenPointer = (type: string, handler: (event: PointerEvent) => void) => {
      const listener: EventListener = event => handler(event as PointerEvent)
      host.addEventListener(type, listener)
      cleanupListeners.push(() => host.removeEventListener(type, listener))
    }

    host.addController({
      hostConnected() {
        cleanupListeners = []
        listenPointer('pointerover', handlePointerOver)
        listenPointer('pointerdown', handlePointerDown)
        listenPointer('pointerup', handlePointerUp)
        listenPointer('pointercancel', handlePointerCancel)
        listenPointer('pointerleave', handlePointerLeave)
        listenPointer('pointerout', handlePointerOut)
        if (typeof window !== 'undefined') {
          window.addEventListener('blur', handleWindowBlur)
          window.addEventListener('focus', handleWindowFocus)
          cleanupListeners.push(() => window.removeEventListener('blur', handleWindowBlur))
          cleanupListeners.push(() => window.removeEventListener('focus', handleWindowFocus))
        }
        if (options.observeAttributes !== undefined && typeof MutationObserver !== 'undefined') {
          observer = new MutationObserver(handleObserverMutations)
          const observerOptions: MutationObserverInit = { childList: true, subtree: true }
          if (options.observeAttributes.length > 0) {
            observerOptions.attributes = true
            observerOptions.attributeFilter = [...options.observeAttributes]
          }
          observer.observe(host, observerOptions)
          cleanupListeners.push(() => {
            observer?.disconnect()
            observer = null
          })
        }
        sync()
      },
      hostUpdated() {
        sync()
      },
      hostDisconnected() {
        for (const cleanup of cleanupListeners.splice(0)) cleanup()
        hoverTargets.clear()
        pressedTargets.clear()
        host.removeAttribute(GLASS_HOVER_ATTRIBUTE)
        host.removeAttribute(GLASS_ACTIVE_ATTRIBUTE)
      }
    })

    return { sync, invalidateRemoved }
  })
}
