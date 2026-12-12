import {
  defineCatch,
  defineRunner,
  execAsync,
  failureEvidence,
  getWorkspaceRoot,
  pnpm,
  runConcurrent
} from '@greypan/monorepo-kit'

import { isMainModule } from '../../.agents/hooks/env-probe.mjs'
import { fullCheckout } from '../policies/full-checkout.mjs'

const DEFAULT_TASK_TIMEOUT_MS = 300_000

/**
 * 默认的四项只读静态检查：彼此独立，并行执行并按固定顺序汇总全部失败证据。
 *
 * @returns {readonly { name: string, command: string, args: readonly string[] }[]}
 */
export function createDefaultCheckCodeTasks() {
  return [
    { name: 'check-cspell', command: pnpm, args: ['run', 'check-cspell'] },
    { name: 'vp check', command: pnpm, args: ['exec', 'vp', 'check'] },
    { name: 'check-go', command: pnpm, args: ['run', 'check-go'] },
    { name: 'check-stylelint', command: pnpm, args: ['run', 'check-stylelint'] }
  ]
}

/**
 * 并行运行所有只读静态检查，等待全部子进程退出后按确定性顺序返回汇总结果。
 * 省略 `concurrency` 时沿用 `defaultConcurrency()`（CPU 可用并行度与 4 的较小值）。
 *
 * @param {{
 *   root: string,
 *   env?: Record<string, string | undefined>,
 *   tasks?: readonly { name: string, command: string, args: readonly string[] }[],
 *   concurrency?: number,
 *   timeout?: number
 * }} options
 */
export async function runCheckCode({
  root,
  env = process.env,
  tasks = createDefaultCheckCodeTasks(),
  concurrency,
  timeout = DEFAULT_TASK_TIMEOUT_MS
}) {
  const outcomes = await runConcurrent(
    tasks,
    async task => {
      const start = performance.now()
      const result = await execAsync(task.command, task.args, { cwd: root, env: { ...env }, timeout })
      const durationMs = Math.round(performance.now() - start)
      return { task, result, durationMs }
    },
    { concurrency }
  )

  const failures = outcomes
    .filter(({ result }) => !result.ok)
    .map(({ task, result }) => `[${task.name}] failed:\n${failureEvidence(result)}`)

  return {
    ok: failures.length === 0,
    outcomes,
    error: failures.length > 0 ? failures.join('\n\n') : undefined
  }
}

if (isMainModule(import.meta.url)) {
  const root = getWorkspaceRoot(import.meta.dirname)
  // fullCheckout 在前：稀疏检出下全仓静态检查只会覆盖 cone 内文件，必须拒绝静默变窄。
  const checkoutVerdict = await defineRunner()
    .use(fullCheckout)
    .use(defineCatch())
    .make({ root, env: process.env })
    .run()
  if (!checkoutVerdict.ok) {
    process.stderr.write(`${checkoutVerdict.error}\n`)
    process.exitCode = 1
  } else {
    const verdict = await runCheckCode({ root, env: process.env })
    for (const { task, result, durationMs } of verdict.outcomes) {
      const icon = result.ok ? '✓' : '✗'
      process.stdout.write(`${icon} ${task.name} (${(durationMs / 1000).toFixed(2)}s)\n`)
    }
    if (!verdict.ok) {
      process.stderr.write(`\n${verdict.error}\n`)
      process.exitCode = 1
    }
  }
}
