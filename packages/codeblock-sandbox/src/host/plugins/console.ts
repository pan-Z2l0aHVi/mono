import { definePlugin } from '@greypan/js-kit'

import type { SandboxConsoleEntry } from '../../core'
import type { HostPluginContext, SandboxHostPlugin } from '../base'

export interface HostConsoleBridgeOptions {
  /** 实时日志回调。 */
  readonly onConsole?: (entry: SandboxConsoleEntry) => void
  /** 独立缓冲区保留上限，默认 `100`；传 `0` 仅走 `onConsole` 回调不缓存。 */
  readonly maxEntries?: number
}

export interface SandboxConsoleApi {
  readonly getLogs: () => readonly SandboxConsoleEntry[]
  readonly clearLogs: () => void
  readonly subscribeLogs: (listener: () => void) => () => void
}

const DEFAULT_MAX_ENTRIES = 100

/**
 * Host 端 console 日志桥接插件：
 * - `setup` 阶段写入 `console=1` 保留参数，通知 Guest 按需激活拦截；
 * - 维护独立日志缓冲区，不污染 `SandboxSnapshot`。
 */
export function withHostConsoleBridge(options: HostConsoleBridgeOptions = {}): SandboxHostPlugin<SandboxConsoleApi> {
  const maxEntries =
    typeof options.maxEntries === 'number' && Number.isFinite(options.maxEntries) && options.maxEntries >= 0
      ? Math.floor(options.maxEntries)
      : DEFAULT_MAX_ENTRIES

  return definePlugin<SandboxConsoleApi, HostPluginContext>(ctx => {
    ctx.addReservedParam('console', '1')

    let logs: SandboxConsoleEntry[] = []
    const logListeners = new Set<() => void>()

    const notifyLogs = (): void => {
      for (const listener of logListeners) listener()
    }

    const unsubscribeGuest = ctx.onGuestMessage(msg => {
      if (msg.type !== 'codeblock-sandbox:console') return
      options.onConsole?.(msg.entry)
      if (maxEntries > 0) {
        const next = logs.length >= maxEntries ? logs.slice(logs.length - maxEntries + 1) : [...logs]
        next.push(msg.entry)
        logs = next
        notifyLogs()
      }
    })

    const unsubscribeReload = ctx.onReload(() => {
      if (logs.length === 0) return
      logs = []
      notifyLogs()
    })

    ctx.onDispose(() => {
      unsubscribeGuest()
      unsubscribeReload()
      logListeners.clear()
      logs = []
    })

    return {
      getLogs: () => logs,
      clearLogs() {
        if (logs.length === 0) return
        logs = []
        notifyLogs()
      },
      subscribeLogs(listener) {
        logListeners.add(listener)
        return () => logListeners.delete(listener)
      }
    }
  })
}
