import { type ChildProcess, spawn } from 'node:child_process'
import os from 'node:os'

import type { ExecResult } from './exec'

export interface ExecAsyncOptions {
  cwd?: string
  env?: Record<string, string | undefined>
  /** 单个子进程超时上限（毫秒）；超时后终止子进程并在 stderr 附上明确归因。 */
  timeout?: number
}

export interface RunConcurrentOptions {
  /** 有界并发上限；省略时默认取 `defaultConcurrency()`。 */
  concurrency?: number
}

const activeChildren = new Set<ChildProcess>()
let signalHandlersAttached = false

function terminateActiveChildren(signal: NodeJS.Signals): void {
  for (const child of activeChildren) {
    try {
      child.kill(signal)
    } catch {
      // 子进程可能已退出，忽略竞态错误。
    }
  }
}

const onSigInt = (): void => {
  terminateActiveChildren('SIGTERM')
  process.exit(130)
}

const onSigTerm = (): void => {
  terminateActiveChildren('SIGTERM')
  process.exit(143)
}

function attachSignalHandlers(): void {
  if (signalHandlersAttached) return
  signalHandlersAttached = true
  process.once('SIGINT', onSigInt)
  process.once('SIGTERM', onSigTerm)
}

function detachSignalHandlersIfIdle(): void {
  if (!signalHandlersAttached || activeChildren.size > 0) return
  signalHandlersAttached = false
  process.off('SIGINT', onSigInt)
  process.off('SIGTERM', onSigTerm)
}

/** 默认并发度：取可用并行度与 4 的较小值，避免低核 CI runner 争抢 CPU/内存。 */
export function defaultConcurrency(): number {
  const parallelism = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length
  return Math.max(1, Math.min(parallelism, 4))
}

/**
 * 异步运行子进程（不经过 shell），流式收集全部 stdout/stderr（无固定 maxBuffer 截断），
 * 并在 SIGINT/SIGTERM 或单子进程超时时可靠回收子进程。
 */
export function execAsync(
  command: string,
  args: readonly string[],
  options: ExecAsyncOptions = {}
): Promise<ExecResult> {
  return new Promise(resolve => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe']
    })

    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []
    let timedOut = false
    let settled = false
    let killTimer: ReturnType<typeof setTimeout> | undefined
    let forceKillTimer: ReturnType<typeof setTimeout> | undefined

    activeChildren.add(child)
    attachSignalHandlers()

    const cleanup = (): void => {
      if (killTimer) clearTimeout(killTimer)
      if (forceKillTimer) clearTimeout(forceKillTimer)
      activeChildren.delete(child)
      detachSignalHandlersIfIdle()
    }

    const finish = (result: ExecResult): void => {
      if (settled) return
      settled = true
      cleanup()
      resolve(result)
    }

    child.stdout?.on('data', (chunk: Buffer) => stdoutChunks.push(chunk))
    child.stderr?.on('data', (chunk: Buffer) => stderrChunks.push(chunk))

    if (options.timeout && options.timeout > 0) {
      killTimer = setTimeout(() => {
        timedOut = true
        try {
          child.kill('SIGTERM')
        } catch {
          // 忽略已退出竞态。
        }
        forceKillTimer = setTimeout(() => {
          try {
            child.kill('SIGKILL')
          } catch {
            // 忽略已退出竞态。
          }
        }, 5_000)
        forceKillTimer.unref()
      }, options.timeout)
      killTimer.unref()
    }

    child.on('error', error => {
      const stdout = Buffer.concat(stdoutChunks).toString('utf8')
      const stderrBody = Buffer.concat(stderrChunks).toString('utf8')
      const stderr = [stderrBody, error.message].filter(Boolean).join('\n')
      finish({ ok: false, status: undefined, stdout, stderr })
    })

    child.on('close', (code, signal) => {
      const stdout = Buffer.concat(stdoutChunks).toString('utf8')
      let stderr = Buffer.concat(stderrChunks).toString('utf8')
      if (timedOut) {
        const note = `[timeout after ${options.timeout}ms${signal ? `, killed by ${signal}` : ''}]`
        stderr = stderr ? `${stderr}\n${note}` : note
        finish({ ok: false, status: undefined, stdout, stderr })
        return
      }
      const status = code ?? undefined
      finish({ ok: status === 0, status, stdout, stderr })
    })
  })
}

/**
 * 有界并发执行器：使用 Promise.allSettled 确保所有已启动任务全部退出后才返回，
 * 返回数组严格保持与输入 `items` 相同的确定性顺序。
 */
export async function runConcurrent<T, R>(
  items: readonly T[],
  worker: (item: T, index: number) => Promise<R>,
  options: RunConcurrentOptions = {}
): Promise<R[]> {
  if (items.length === 0) return []
  const concurrency = Math.max(1, Math.min(options.concurrency ?? defaultConcurrency(), items.length))
  const results = Array.from<R>({ length: items.length })
  let nextIndex = 0

  const fibers = Array.from({ length: concurrency }, async () => {
    while (true) {
      const current = nextIndex
      nextIndex += 1
      if (current >= items.length) return
      results[current] = await worker(items[current], current)
    }
  })

  const settled = await Promise.allSettled(fibers)
  const rejected = settled.find((entry): entry is PromiseRejectedResult => entry.status === 'rejected')
  if (rejected) throw rejected.reason
  return results
}
