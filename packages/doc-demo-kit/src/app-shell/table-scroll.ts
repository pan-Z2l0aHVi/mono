import { syncScrollableTabIndex } from '@greypan/md-to-meta/scrollable-table'
import { OverlayScrollbars, type PartialOptions } from 'overlayscrollbars'

export const MDM_TABLE_SHELL_CLASS = 'mdm-table-shell'
export const MDM_TABLE_GLOW_CLASS = 'mdm-table-glow'
export const MDM_TABLE_GLOW_LEFT_CLASS = 'mdm-table-glow-left'
export const MDM_TABLE_GLOW_RIGHT_CLASS = 'mdm-table-glow-right'
/**
 * 预组合左右边缘晕染层类名：
 * 左边缘 `.mdm-table-glow-left` 向右淡出（`wui-glow-right`），
 * 右边缘 `.mdm-table-glow-right` 向左淡出（`wui-glow-left`）。
 */
export const MDM_TABLE_GLOW_LEFT_CLASSES = `${MDM_TABLE_GLOW_CLASS} ${MDM_TABLE_GLOW_LEFT_CLASS} wui-glow wui-glow-right`
export const MDM_TABLE_GLOW_RIGHT_CLASSES = `${MDM_TABLE_GLOW_CLASS} ${MDM_TABLE_GLOW_RIGHT_CLASS} wui-glow wui-glow-left`

const OVERFLOW_EPSILON = 1

const tableScrollInstances = new WeakMap<HTMLElement, OverlayScrollbars>()

/**
 * 同步横向滚动表格容器的左右溢出标记与键盘无障碍属性：
 * - `data-overflow-left`：左侧已卷出（可向左回滚）时挂载，驱动左边缘 `.wui-glow` 显影；
 * - `data-overflow-right`：右侧仍有溢出内容（可向右滚动）时挂载，驱动右边缘 `.wui-glow` 显影；
 * - 同时委托 `syncScrollableTabIndex` 在存在横向溢出时为视口挂上 `tabindex="0"` 与 `role="region"`。
 */
export function syncTableOverflowAttrs(shellEl: HTMLElement | null, viewportEl: HTMLElement): void {
  syncScrollableTabIndex(viewportEl)
  if (!shellEl) return

  const maxScrollLeft = Math.max(0, viewportEl.scrollWidth - viewportEl.clientWidth)
  const hasOverflowLeft = maxScrollLeft > OVERFLOW_EPSILON && viewportEl.scrollLeft > OVERFLOW_EPSILON
  const hasOverflowRight = maxScrollLeft > OVERFLOW_EPSILON && viewportEl.scrollLeft < maxScrollLeft - OVERFLOW_EPSILON

  if (hasOverflowLeft) {
    shellEl.setAttribute('data-overflow-left', '')
  } else {
    shellEl.removeAttribute('data-overflow-left')
  }

  if (hasOverflowRight) {
    shellEl.setAttribute('data-overflow-right', '')
  } else {
    shellEl.removeAttribute('data-overflow-right')
  }
}

/**
 * 为文档表格 `.mdm-table-wrap` 创建兼容 React 19 / Vue 3 的 ref 绑定器：
 * - 接入 `@greypan/app-scrollbars` 的 OverlayScrollbars 选项（仅启用横向滚动），并在初始化、尺寸变化与滚动时同步左右晕染；
 * - 挂载时返回 React 19 ref 清理函数，卸载时主动调用 `instance.destroy()` 并移出缓存；
 * - 收到 `null`（Vue 3 卸载回调）时同步及微任务清理已脱离文档的实例，避免观察者与监听残留。
 */
export function createTableScrollBinder(baseOptions: PartialOptions): (target: unknown) => (() => void) | void {
  const options: PartialOptions = {
    ...baseOptions,
    overflow: {
      x: 'scroll',
      y: 'hidden'
    }
  }
  const activeTargets = new Set<HTMLElement>()
  let sweepScheduled = false

  const destroyTarget = (target: HTMLElement) => {
    activeTargets.delete(target)
    const instance = tableScrollInstances.get(target)
    if (!instance) return
    tableScrollInstances.delete(target)
    if (!instance.state().destroyed) {
      instance.destroy()
    }
  }

  const sweepDisconnected = () => {
    for (const el of activeTargets) {
      if (!el.isConnected) {
        destroyTarget(el)
      }
    }
  }

  return (target: unknown) => {
    if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
      sweepDisconnected()
      if (!sweepScheduled && activeTargets.size > 0) {
        sweepScheduled = true
        queueMicrotask(() => {
          sweepScheduled = false
          sweepDisconnected()
        })
      }
      return
    }

    const sync = (instance: OverlayScrollbars) => {
      const shellEl = target.closest<HTMLElement>(`.${MDM_TABLE_SHELL_CLASS}`)
      syncTableOverflowAttrs(shellEl, instance.elements().viewport)
    }

    const existing = tableScrollInstances.get(target)
    if (existing) {
      if (existing.state().destroyed) {
        tableScrollInstances.delete(target)
      } else {
        activeTargets.add(target)
        sync(existing)
        return () => destroyTarget(target)
      }
    }

    const instance = OverlayScrollbars(target, options, {
      initialized: sync,
      updated: sync,
      scroll: sync
    })
    tableScrollInstances.set(target, instance)
    activeTargets.add(target)
    sync(instance)

    return () => destroyTarget(target)
  }
}
