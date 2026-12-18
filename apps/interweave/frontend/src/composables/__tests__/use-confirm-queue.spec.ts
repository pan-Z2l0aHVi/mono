import { describe, expect, it, vi } from 'vite-plus/test'
import { ref } from 'vue'

import { useConfirmQueue } from '../use-confirm-queue'

describe('useConfirmQueue', () => {
  it('确认队列严格串行排队，重复关闭幂等，失败时上报错误并保持打开', async () => {
    const reportError = vi.fn<(cause: unknown, fallback: string) => void>()
    const queue = useConfirmQueue({ reportError })
    const order: string[] = []

    queue.openDialog({
      title: '第一项',
      message: 'msg-1',
      confirmLabel: '确认1',
      danger: false,
      action: async () => {
        order.push('first-fail')
        throw new Error('boom-1')
      }
    })
    queue.openDialog({
      title: '第二项',
      message: 'msg-2',
      confirmLabel: '确认2',
      danger: true,
      action: () => {
        order.push('second-ok')
      }
    })

    expect(queue.open.value).toBe(true)
    expect(queue.request.value?.title).toBe('第一项')
    expect(queue.buttonLabel.value).toBe('确认1')

    // 失败后保持打开并上报错误，不消费队列中的第二项
    await queue.confirm()
    expect(queue.open.value).toBe(true)
    expect(reportError).toHaveBeenCalledWith(expect.any(Error), '操作失败，请稍后重试')
    expect(queue.request.value?.title).toBe('第一项')

    // 取消第一项后自动串接第二项
    queue.cancel()
    expect(queue.open.value).toBe(true)
    expect(queue.request.value?.title).toBe('第二项')

    await queue.confirm()
    expect(queue.open.value).toBe(false)
    expect(order).toEqual(['first-fail', 'second-ok'])

    // 已关闭时重复 close 为 no-op
    queue.close()
    expect(queue.open.value).toBe(false)
  })

  it('busy 期间支持动态确认按钮文案与可中止取消回调，不提前关闭弹窗也不丢失排队项', async () => {
    const reportError = vi.fn<(cause: unknown, fallback: string) => void>()
    const queue = useConfirmQueue({ reportError })
    const done = ref(0)
    const onBusyCancel = vi.fn<() => void>()
    let releaseFirst!: () => void

    queue.openDialog({
      title: '批量导入',
      busyTitle: '正在扫描',
      message: '批 1',
      confirmLabel: '导入 25 个文件',
      danger: false,
      busyCancelLabel: '终止扫描',
      busyConfirmLabel: () => `${done.value} / 25`,
      onBusyCancel,
      action: () =>
        new Promise<void>(resolve => {
          releaseFirst = resolve
        })
    })
    queue.openDialog({
      title: '批量导入',
      message: '批 2',
      confirmLabel: '导入 30 个文件',
      danger: false,
      action: () => {}
    })

    const running = queue.confirm()
    expect(queue.busy.value).toBe(true)
    expect(queue.buttonLabel.value).toBe('0 / 25')

    done.value = 12
    expect(queue.buttonLabel.value).toBe('12 / 25')

    queue.cancel()
    expect(onBusyCancel).toHaveBeenCalledOnce()
    expect(queue.open.value).toBe(true)

    releaseFirst()
    await running

    expect(queue.open.value).toBe(true)
    expect(queue.request.value?.message).toBe('批 2')
    expect(queue.buttonLabel.value).toBe('导入 30 个文件')
  })
})
