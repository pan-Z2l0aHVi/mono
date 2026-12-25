// @vitest-environment jsdom
import type { ToastCloseReason, ToastOptions, ToastPosition } from '@greypan/web-ui/components/toast'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  __resetUndoToastManagerForTest,
  commitAllPending,
  hasPendingUndo,
  registerUndoResetHook,
  scheduleUndoable,
  UNDO_TOAST_DURATION_MS,
  undoLatest
} from '../use-undo-toast'

type ToastMethodOptions = ToastOptions & { position?: ToastPosition }

interface RecordedToast {
  heading: string
  options: ToastMethodOptions
}

const toastInfo = vi.hoisted(() => vi.fn<(heading: string, options?: ToastMethodOptions) => string>())
const toastClose = vi.hoisted(() => vi.fn<(id: string) => void>())

vi.mock('@greypan/web-ui/components/toast', () => ({
  toast: {
    info: toastInfo,
    close: toastClose
  }
}))

describe('use-undo-toast', () => {
  const recorded: RecordedToast[] = []

  beforeEach(() => {
    recorded.length = 0
    toastInfo.mockReset()
    toastClose.mockReset()
    toastInfo.mockImplementation((heading, options = {}) => {
      recorded.push({ heading, options })
      return options.id ?? 'mock-id'
    })
    __resetUndoToastManagerForTest()
  })

  afterEach(() => {
    __resetUndoToastManagerForTest()
  })

  it('点击撤销按钮同步进入 undone 态，随后到达的 onClose 不再提交', () => {
    const onUndo = vi.fn<() => void>()
    const onCommit = vi.fn<() => void>()

    const id = scheduleUndoable({
      heading: '已删除「示例」',
      onUndo,
      onCommit
    })

    expect(recorded).toHaveLength(1)
    expect(recorded[0]!.options.id).toBe(id)
    expect(recorded[0]!.options.duration).toBe(UNDO_TOAST_DURATION_MS)
    expect(recorded[0]!.options.position).toBe('top-center')
    expect(recorded[0]!.options.action?.label).toBe('撤销')
    expect(hasPendingUndo()).toBe(true)

    void recorded[0]!.options.action?.onClick()
    expect(onUndo).toHaveBeenCalledTimes(1)
    expect(toastClose).toHaveBeenCalledWith(id)
    expect(hasPendingUndo()).toBe(false)

    // 模拟 toast.close 触发 onClose('manual') 或 ('programmatic')
    recorded[0]!.options.onClose?.('manual')
    recorded[0]!.options.onClose?.('programmatic')
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('onClose 到期触发 onCommit 后同步离开 pending 栈，后续 undoLatest 为 no-op', async () => {
    const onUndo = vi.fn<() => void>()
    let resolveCommit!: () => void
    const onCommit = vi.fn<() => Promise<void>>(
      () =>
        new Promise<void>(resolve => {
          resolveCommit = resolve
        })
    )

    scheduleUndoable({
      heading: '已删除「示例」',
      onUndo,
      onCommit
    })

    const reasons: ToastCloseReason[] = ['auto']
    recorded[0]!.options.onClose?.(reasons[0]!)
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(hasPendingUndo()).toBe(false)
    expect(undoLatest()).toBe(false)
    expect(onUndo).not.toHaveBeenCalled()

    // 重入 onClose 不重复提交
    recorded[0]!.options.onClose?.('programmatic')
    expect(onCommit).toHaveBeenCalledTimes(1)

    resolveCommit()
    await Promise.resolve()
  })

  it('undoLatest 与 hasPendingUndo 按 LIFO 顺序并支持 scope 过滤', () => {
    const order: string[] = []
    scheduleUndoable({
      scope: 'global',
      heading: '全局 A',
      onUndo: () => order.push('global-A'),
      onCommit: () => {}
    })
    scheduleUndoable({
      scope: 'settings-exclusions',
      heading: '排除项 B',
      onUndo: () => order.push('excl-B'),
      onCommit: () => {}
    })
    scheduleUndoable({
      scope: 'global',
      heading: '全局 C',
      onUndo: () => order.push('global-C'),
      onCommit: () => {}
    })

    // 仅允许 settings-exclusions 时，跳过顶部的 global-C，撤销 excl-B
    expect(hasPendingUndo(['settings-exclusions'])).toBe(true)
    expect(undoLatest(['settings-exclusions'])).toBe(true)
    expect(order).toEqual(['excl-B'])
    expect(hasPendingUndo(['settings-exclusions'])).toBe(false)

    // 允许全部时，按 LIFO 先撤销 global-C 再撤销 global-A
    expect(undoLatest(['global', 'settings-exclusions'])).toBe(true)
    expect(undoLatest(['global', 'settings-exclusions'])).toBe(true)
    expect(undoLatest(['global', 'settings-exclusions'])).toBe(false)
    expect(order).toEqual(['excl-B', 'global-C', 'global-A'])
  })

  it('commitAllPending 幂等提交所有待定条目，不重复执行', () => {
    const committed: string[] = []
    scheduleUndoable({
      heading: '项 1',
      onUndo: () => {},
      onCommit: () => {
        committed.push('1')
      }
    })
    scheduleUndoable({
      heading: '项 2',
      onUndo: () => {},
      onCommit: () => {
        committed.push('2')
      }
    })

    commitAllPending()
    commitAllPending()
    expect(committed).toEqual(['1', '2'])
    expect(hasPendingUndo()).toBe(false)
  })

  it('__resetUndoToastManagerForTest 会调用已注册的清理钩子', () => {
    const resetHook = vi.fn<() => void>()
    const unregister = registerUndoResetHook(resetHook)
    try {
      __resetUndoToastManagerForTest()
      expect(resetHook).toHaveBeenCalledTimes(1)
    } finally {
      unregister()
    }
  })
})
