import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { execAsync, failureEvidence, getWorkspaceRoot, pnpm, runConcurrent } from '@greypan/monorepo-kit'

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
 *
 * @param {{
 *   root: string,
 *   env?: Record<string, string | undefined>,
 *   tasks?: readonly { name: string, command: string, args: readonly string[] }[],
 *   concurrency?: number,
 *   timeout?: number,
 *   runner?: typeof execAsync
 * }} options
 */
export async function runCheckCode({
  root,
  env = process.env,
  tasks = createDefaultCheckCodeTasks(),
  concurrency = tasks.length,
  timeout = DEFAULT_TASK_TIMEOUT_MS,
  runner = execAsync
}) {
  const outcomes = await runConcurrent(
    tasks,
    async task => {
      const start = performance.now()
      const result = await runner(task.command, task.args, { cwd: root, env: { ...env }, timeout })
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

function isMain() {
  if (!process.argv[1]) return false
  try {
    return (
      pathToFileURL(fs.realpathSync(path.resolve(process.argv[1]))).href ===
      pathToFileURL(fs.realpathSync(fileURLToPath(import.meta.url))).href
    )
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  }
}

if (isMain()) {
  const root = getWorkspaceRoot(import.meta.dirname)
  const verdict = await runCheckCode({ root, env: process.env })
  for (const { task, result, durationMs } of verdict.outcomes) {
    const icon = result.ok ? '✓' : '✗'
    process.stdout.write(`${icon} ${task.name} (${(durationMs / 1000).toFixed(2)}s)\n`)
  }
  if (!verdict.ok) {
    process.stderr.write(`\n${verdict.error}\n`)
    process.exit(1)
  }
}
