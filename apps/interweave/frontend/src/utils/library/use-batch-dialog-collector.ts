import { computed, ref, type ComputedRef, type Ref } from 'vue'

export interface BatchDialogCollectorOptions<T> {
  /** 合并延迟窗口（毫秒）；短时间内到达的同类弹窗事件合并进同一批次。 */
  delayMs?: number
  /** 可选去重键；同一待展示缓冲内出现相同 key 时保留最新条目，避免重复展示。 */
  getKey?: (item: T) => string
}

export interface BatchDialogCollector<T> {
  /** 当前正在弹窗中展示的批次；为空数组时表示弹窗关闭。 */
  activeBatch: Ref<T[]>
  /** 当前弹窗是否打开。 */
  open: ComputedRef<boolean>
  /** 推入单条待确认事件：弹窗关闭时进入延迟合并窗口；弹窗已打开时合入下一批（防误触）。 */
  push(item: T): void
  /** 推入多条待确认事件。 */
  pushMany(items: T[]): void
  /** 立即把缓冲中的待确认事件刷入 activeBatch（仅在弹窗当前未打开时生效）。 */
  flushNow(): void
  /** 当前批次裁决完成后调用：清空 activeBatch，若已有排队中的下一批则按延迟或立即衔接。 */
  complete(): void
  /** 清空全部状态与待触发定时器。 */
  clear(): void
}

const DEFAULT_BATCH_DELAY_MS = 400

/**
 * 通用批量延迟合并弹窗收集器：
 * - 弹窗关闭时：将 `delayMs` 窗口内到达的同类事件合并为单个批次再打开，避免连弹多个弹窗；
 * - 弹窗已打开时：新到达的事件绝不直接插入用户正在操作的 `activeBatch`（防止点击瞬间列表跳动误触），
 *   而是暂存到下一批，在 `complete()` 关闭当前批次后自动衔接。
 */
export function createBatchDialogCollector<T>(options: BatchDialogCollectorOptions<T> = {}): BatchDialogCollector<T> {
  const delayMs = options.delayMs ?? DEFAULT_BATCH_DELAY_MS
  const getKey = options.getKey

  const activeBatch = ref<T[]>([]) as Ref<T[]>
  const open = computed(() => activeBatch.value.length > 0)

  let pending: T[] = []
  let timer: ReturnType<typeof setTimeout> | null = null

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  function upsertPending(item: T) {
    if (!getKey) {
      pending.push(item)
      return
    }
    const key = getKey(item)
    const idx = pending.findIndex(existing => getKey(existing) === key)
    if (idx >= 0) {
      pending[idx] = item
    } else {
      pending.push(item)
    }
  }

  function promotePending() {
    clearTimer()
    if (activeBatch.value.length > 0 || pending.length === 0) return
    const next = pending
    pending = []
    activeBatch.value = next
  }

  function schedulePromote() {
    if (activeBatch.value.length > 0 || pending.length === 0) return
    clearTimer()
    if (delayMs <= 0) {
      promotePending()
      return
    }
    timer = setTimeout(() => {
      timer = null
      promotePending()
    }, delayMs)
  }

  function push(item: T) {
    upsertPending(item)
    if (activeBatch.value.length === 0) {
      schedulePromote()
    }
  }

  function pushMany(items: T[]) {
    if (items.length === 0) return
    for (const item of items) {
      upsertPending(item)
    }
    if (activeBatch.value.length === 0) {
      schedulePromote()
    }
  }

  function flushNow() {
    promotePending()
  }

  function complete() {
    activeBatch.value = []
    if (pending.length > 0) {
      schedulePromote()
    }
  }

  function clear() {
    clearTimer()
    pending = []
    activeBatch.value = []
  }

  return {
    activeBatch,
    open,
    push,
    pushMany,
    flushNow,
    complete,
    clear
  }
}
