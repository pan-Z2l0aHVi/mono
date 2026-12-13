/**
 * @description
 * 亡语插件：页面退出前尝试清空所有待发送数据
 * 内部自动监听 beforeunload/pagehide/visibilitychange，无需外部调用
 * 与 batch-track 任意顺序组合时都会自动冲刷批量缓冲与 core 队列
 */

import { definePlugin, safeCall } from '@greypan/js-kit'

import type { FlushCapability } from '../capabilities'
import { registerStop } from '../internal'

export function defineLastWords() {
  // flush 是可选能力：通过 core 内部钩子自动覆盖批量冲刷，任意 .use() 顺序均生效。
  return definePlugin((ctx: Partial<FlushCapability & { stop(): void }>) => {
    // SSR / 非浏览器环境无 window 与 document，插件空转，避免 ReferenceError
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return registerStop(ctx, () => {})
    }

    const controller = new AbortController()
    const { signal } = controller
    let hasSent = false

    const handleFlush = () => {
      if (hasSent) return
      hasSent = true
      // 退出路径是 best-effort；持久化提交失败不能变成 unhandled rejection。
      safeCall(() => ctx.flush?.())
    }

    window.addEventListener('beforeunload', handleFlush, { signal })
    window.addEventListener('pagehide', handleFlush, { signal })
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'hidden') {
          handleFlush()
        } else {
          hasSent = false
        }
      },
      { signal }
    )

    return registerStop(ctx, () => controller.abort())
  })
}
