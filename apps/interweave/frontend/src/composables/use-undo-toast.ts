import { toast } from '@greypan/web-ui/components/toast'

export type UndoToastScope = 'global' | 'settings-exclusions'

export const UNDO_TOAST_DURATION_MS = 5000

export interface ScheduleUndoableOptions {
  heading: string
  message?: string
  durationMs?: number
  scope?: UndoToastScope
  onUndo: () => void
  onCommit: () => void | Promise<void>
}

type UndoEntryStatus = 'pending' | 'undone' | 'committing' | 'committed'

interface UndoEntry {
  id: string
  scope: UndoToastScope
  status: UndoEntryStatus
  onUndo: () => void
  onCommit: () => void | Promise<void>
}

let undoSeq = 0
const undoStack: UndoEntry[] = []
const resetHooks = new Set<() => void>()

function removeFromStack(entry: UndoEntry) {
  const index = undoStack.indexOf(entry)
  if (index !== -1) undoStack.splice(index, 1)
}

function undoEntry(entry: UndoEntry): boolean {
  if (entry.status !== 'pending') return false
  entry.status = 'undone'
  removeFromStack(entry)
  try {
    entry.onUndo()
  } catch (err) {
    console.error('[use-undo-toast] onUndo threw:', err)
  } finally {
    toast.close(entry.id)
  }
  return true
}

function commitEntry(entry: UndoEntry): void {
  if (entry.status !== 'pending') return
  entry.status = 'committing'
  removeFromStack(entry)
  try {
    const result = entry.onCommit()
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      void Promise.resolve(result)
        .catch(err => {
          console.error('[use-undo-toast] onCommit rejected:', err)
        })
        .finally(() => {
          entry.status = 'committed'
        })
      return
    }
  } catch (err) {
    console.error('[use-undo-toast] onCommit threw:', err)
  }
  entry.status = 'committed'
}

function matchesScope(entry: UndoEntry, allowedScopes?: readonly UndoToastScope[]): boolean {
  if (!allowedScopes || allowedScopes.length === 0) return true
  return allowedScopes.includes(entry.scope)
}

/**
 * 调度一条带「撤销」按钮的延迟提交 toast：
 * - 每条操作分配唯一 id，杜绝同 id upsert 串扰回调；
 * - 单向四态机（pending → undone | committing → committed）保证 undo 与 commit 严格互斥；
 * - 5s 自动消失（悬停/聚焦由 web-ui-toast 自动暂停），到期或点关闭按钮均提交。
 */
export function scheduleUndoable(options: ScheduleUndoableOptions): string {
  const id = `undo-toast-${++undoSeq}`
  const entry: UndoEntry = {
    id,
    scope: options.scope ?? 'global',
    status: 'pending',
    onUndo: options.onUndo,
    onCommit: options.onCommit
  }
  undoStack.push(entry)
  toast.info(options.heading, {
    id,
    position: 'top-center',
    duration: options.durationMs ?? UNDO_TOAST_DURATION_MS,
    ...(options.message ? { message: options.message } : {}),
    action: {
      label: '撤销',
      onClick: () => {
        undoEntry(entry)
      }
    },
    onClose: () => {
      commitEntry(entry)
    }
  })
  return id
}

/** 按 LIFO 撤销栈顶首个匹配 scope 且仍在 pending 态的操作。 */
export function undoLatest(allowedScopes?: readonly UndoToastScope[]): boolean {
  for (let i = undoStack.length - 1; i >= 0; i -= 1) {
    const entry = undoStack[i]!
    if (entry.status !== 'pending') continue
    if (!matchesScope(entry, allowedScopes)) continue
    return undoEntry(entry)
  }
  return false
}

/** 检查是否存在可被指定 scope 撤销的 pending 操作。 */
export function hasPendingUndo(allowedScopes?: readonly UndoToastScope[]): boolean {
  for (let i = undoStack.length - 1; i >= 0; i -= 1) {
    const entry = undoStack[i]!
    if (entry.status === 'pending' && matchesScope(entry, allowedScopes)) return true
  }
  return false
}

/** 立即冲刷所有仍在等待窗口的 pending 操作（幂等，用于 beforeunload/pagehide）。 */
export function commitAllPending(): void {
  const snapshot = [...undoStack]
  for (const entry of snapshot) {
    commitEntry(entry)
  }
}

/** 注册模块级辅助状态清理钩子，供测试隔离重置时统一调用。 */
export function registerUndoResetHook(hook: () => void): () => void {
  resetHooks.add(hook)
  return () => {
    resetHooks.delete(hook)
  }
}

/** 仅供测试清理全局撤销栈与关联模块状态。 */
export function __resetUndoToastManagerForTest(): void {
  for (const entry of undoStack) {
    entry.status = 'undone'
  }
  undoStack.length = 0
  undoSeq = 0
  for (const hook of Array.from(resetHooks)) {
    try {
      hook()
    } catch (err) {
      console.error('[use-undo-toast] reset hook threw:', err)
    }
  }
}
