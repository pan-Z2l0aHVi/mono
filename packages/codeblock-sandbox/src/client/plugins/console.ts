import { definePlugin } from '@greypan/js-kit'

import { CONSOLE_LEVELS, type ConsoleLevel, serializeConsoleArgs, type SerializeConsoleLimits } from '../../core'
import type { ClientPluginContext, SandboxClientPlugin } from '../base'

export interface ClientConsoleBridgeOptions {
  /** 指定拦截的 console 级别，默认全部 `['log', 'info', 'warn', 'error', 'debug']`。 */
  readonly levels?: readonly ConsoleLevel[]
  /** 序列化上限覆盖。 */
  readonly limits?: SerializeConsoleLimits
  /** 是否按 URL 参数 `console=1` 自动协商，默认 `false`（由 `mountSandboxClient` 控制）。 */
  readonly onlyIfRequested?: boolean
}

/**
 * Client 端 console 日志桥接插件：
 * - 同步重入保护 `inBridge`（重入时直接透传原始 `console` 并跳过序列化）；
 * - 序列化与 `postToHost` 全程 `try/catch` 隔离，绝不向业务代码抛错；
 * - `onDispose` 仅当 `console[level] === wrapped` 时恢复原始引用。
 */
export function withClientConsoleBridge(options: ClientConsoleBridgeOptions = {}): SandboxClientPlugin {
  return definePlugin<Record<never, never>, ClientPluginContext>(ctx => {
    if (options.onlyIfRequested && !ctx.isConsoleRequested()) {
      return {}
    }

    const levels = options.levels ?? CONSOLE_LEVELS
    const consoleObj = globalThis.console
    if (!consoleObj) return {}

    let inBridge = false
    const restorers: Array<() => void> = []

    for (const level of levels) {
      const original = consoleObj[level]
      if (typeof original !== 'function') continue

      const wrapped = (...args: unknown[]): void => {
        if (inBridge) {
          original.apply(consoleObj, args)
          return
        }

        inBridge = true
        try {
          const serialized = serializeConsoleArgs(args, options.limits)
          ctx.postToHost({
            type: 'codeblock-sandbox:console',
            instance: ctx.getInstance(),
            entry: {
              level,
              args: serialized,
              timestamp: Date.now()
            }
          })
        } catch {
          // 桥接异常静默降级，绝不中断业务代码
        } finally {
          inBridge = false
        }

        original.apply(consoleObj, args)
      }

      consoleObj[level] = wrapped
      restorers.push(() => {
        if (consoleObj[level] === wrapped) {
          consoleObj[level] = original
        }
      })
    }

    ctx.onDispose(() => {
      for (let i = restorers.length - 1; i >= 0; i -= 1) {
        restorers[i]!()
      }
    })

    return {}
  })
}
