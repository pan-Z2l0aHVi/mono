import { computed, ref, type ComputedRef, type Ref } from 'vue'

export interface ConfirmRequest {
  title: string
  /** busy 期间替换弹窗标题（如批量导入扫描中显示「正在扫描」）。 */
  busyTitle?: string
  message: string
  confirmLabel: string
  danger: boolean
  /** 紧凑变体走窄一档的弹窗宽度（320px）。由调用点声明，不从标题文案反推。 */
  compact?: boolean
  /**
   * busy 期间动态覆盖确认按钮文案（例如批量导入实时进度 `done / total`）。
   * 未声明时保留 `confirmLabel`。
   */
  busyConfirmLabel?: () => string
  /**
   * busy 期间取消按钮的文案；声明即表示该流程可中途停止（例如批量导入）。
   * 未声明时取消按钮照旧禁用，删除等一次性操作不被半途取消。
   */
  busyCancelLabel?: string
  /** busy 期间点击取消时的中止回调；声明 `busyCancelLabel` 时由调用点提供。 */
  onBusyCancel?: () => void
  action: () => Promise<void> | void
}

export interface ConfirmQueue {
  open: Ref<boolean>
  busy: Ref<boolean>
  request: Ref<ConfirmRequest | null>
  buttonLabel: ComputedRef<string>
  openDialog(request: ConfirmRequest): void
  confirm(): Promise<void>
  close(): void
  cancel(): void
}

export interface ConfirmQueueOptions {
  reportError: (cause: unknown, fallback: string) => void
}

/**
 * 通用串行确认弹窗队列：并发触发的多个确认请求依次展示、不互相覆盖；
 * 与具体业务解耦，支持 busy 期间的动态进度按钮文案与可中止取消回调。
 */
export function useConfirmQueue(options: ConfirmQueueOptions): ConfirmQueue {
  const open = ref(false)
  const busy = ref(false)
  const request = ref<ConfirmRequest | null>(null)
  const pending: ConfirmRequest[] = []

  function openDialog(nextRequest: ConfirmRequest) {
    if (open.value) {
      pending.push(nextRequest)
      return
    }
    request.value = nextRequest
    open.value = true
  }

  function close() {
    // 只翻 open、不清内容：退场期间保留上次内容的合同见 useLingering。
    // 关闭即原子串接排队的下一批：open 已为 false 的重复调用直接返回，不重复消费队列。
    if (!open.value) return
    open.value = false
    const next = pending.shift()
    if (!next) return
    request.value = next
    open.value = true
  }

  async function confirm() {
    const current = request.value
    if (!current || busy.value) return
    busy.value = true
    try {
      await current.action()
      close()
    } catch (cause) {
      options.reportError(cause, '操作失败，请稍后重试')
    } finally {
      busy.value = false
    }
  }

  function cancel() {
    if (busy.value && request.value?.busyCancelLabel) {
      request.value.onBusyCancel?.()
      return
    }
    close()
  }

  const buttonLabel = computed(() => {
    const current = request.value
    if (busy.value && current?.busyConfirmLabel) return current.busyConfirmLabel()
    return current?.confirmLabel ?? '确认'
  })

  return {
    open,
    busy,
    request,
    buttonLabel,
    openDialog,
    confirm,
    close,
    cancel
  }
}
