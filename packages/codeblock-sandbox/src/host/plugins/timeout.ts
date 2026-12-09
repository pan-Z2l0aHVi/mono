import { definePlugin } from '@greypan/js-kit'

import type { HostPluginContext, SandboxHostPlugin } from '../base'

export interface LoadTimeoutOptions {
  /** 超时时间（ms）；仅当为有限正数时生效。 */
  readonly ms: number
  /** 超时错误文案，默认 `Sandbox load timed out after <ms>ms.`。 */
  readonly message?: string
}

/**
 * 加载超时看门狗：
 * - 仅在 `attach(nonNullFrame)` 且 `status === 'loading'` 时启动计时；
 * - 超时后将状态置为 `'error'` 并通过 `beforeGuestMessage` 锁定当前 `instance`，忽略后续晚到消息直至 `reload()`。
 */
export function withLoadTimeout(option: number | LoadTimeoutOptions): SandboxHostPlugin {
  const ms = typeof option === 'number' ? option : option.ms
  const customMessage = typeof option === 'number' ? undefined : option.message

  return definePlugin<Record<never, never>, HostPluginContext>(ctx => {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) {
      return {}
    }

    const message = customMessage ?? `Sandbox load timed out after ${ms}ms.`
    let timer: ReturnType<typeof setTimeout> | undefined
    let timedOutInstance: string | undefined

    const clearTimer = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
    }

    const startTimerFor = (targetInstance: string): void => {
      clearTimer()
      if (ctx.isDisposed() || ctx.getSnapshot().status !== 'loading') return
      timer = setTimeout(() => {
        timer = undefined
        if (ctx.isDisposed() || ctx.getInstance() !== targetInstance) return
        if (ctx.getSnapshot().status !== 'loading') return
        timedOutInstance = targetInstance
        ctx.patchSnapshot({
          status: 'error',
          errorMessage: message
        })
      }, ms)
    }

    const unsubscribeGuard = ctx.beforeGuestMessage(msg => {
      return msg.instance !== timedOutInstance
    })

    const unsubscribeGuest = ctx.onGuestMessage(msg => {
      if (msg.type === 'codeblock-sandbox:ready' || msg.type === 'codeblock-sandbox:error') {
        clearTimer()
      }
    })

    const unsubscribeAttach = ctx.onAttach(() => {
      if (ctx.getSnapshot().status === 'loading') {
        startTimerFor(ctx.getInstance())
      }
      return clearTimer
    })

    const unsubscribeReload = ctx.onReload(() => {
      timedOutInstance = undefined
      clearTimer()
      if (ctx.getFrame()) {
        startTimerFor(ctx.getInstance())
      }
    })

    ctx.onDispose(() => {
      clearTimer()
      unsubscribeGuard()
      unsubscribeGuest()
      unsubscribeAttach()
      unsubscribeReload()
    })

    return {}
  })
}
