// cspell:ignore gomaxprocs
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const MAX_TURBO_GO_PARALLEL = 2

const POSITIVE_INT_RE = /^[1-9]\d*$/

function hasExplicitParallelFlag(args) {
  for (const arg of args) {
    if (arg === '--') break
    if (arg === '-p' || arg === '--p' || arg.startsWith('-p=') || arg.startsWith('--p=')) {
      return true
    }
  }
  return false
}

/**
 * 构造 `go test` 的参数与环境变量：
 * - 独立运行（无 `TURBO_HASH`）：原样透传参数与环境，不限制本机并发。
 * - Turbo 并行运行（存在非空 `TURBO_HASH`）：在未显式传 `-p` 时注入 `-p 2`，并将 `GOMAXPROCS` 钳位到 `<= 2`，
 *   防止多任务并行时 Go 编译/竞态检测进程群把所有核心打满并挤爆并行 Vitest 测试的默认 5s 超时。
 *
 * @param {readonly string[]} args
 * @param {NodeJS.ProcessEnv} [env]
 */
export function buildGoTestInvocation(args, env = process.env) {
  const isTurbo = Boolean(env.TURBO_HASH?.trim())
  if (!isTurbo) {
    return { args: [...args], env: { ...env } }
  }

  const finalArgs = hasExplicitParallelFlag(args) ? [...args] : ['-p', String(MAX_TURBO_GO_PARALLEL), ...args]

  const rawGomaxprocs = env.GOMAXPROCS?.trim()
  const keepGomaxprocs =
    rawGomaxprocs !== undefined && POSITIVE_INT_RE.test(rawGomaxprocs) && Number(rawGomaxprocs) <= MAX_TURBO_GO_PARALLEL

  const finalEnv = {
    ...env,
    GOMAXPROCS: keepGomaxprocs ? rawGomaxprocs : String(MAX_TURBO_GO_PARALLEL)
  }

  return { args: finalArgs, env: finalEnv }
}

function resolveCanonicalPath(filePath) {
  try {
    return fs.realpathSync(filePath)
  } catch {
    return path.resolve(filePath)
  }
}

export function isMainModule(metaUrl, argv1) {
  if (!argv1) return false
  const selfPath = resolveCanonicalPath(fileURLToPath(metaUrl))
  const entryPath = resolveCanonicalPath(argv1)
  return process.platform === 'win32' ? selfPath.toLowerCase() === entryPath.toLowerCase() : selfPath === entryPath
}

if (isMainModule(import.meta.url, process.argv[1])) {
  const { args, env } = buildGoTestInvocation(process.argv.slice(2), process.env)
  const result = spawnSync('go', ['test', ...args], { stdio: 'inherit', env })
  if (result.error) {
    process.stderr.write(`run-go-test: failed to spawn go: ${result.error.message}\n`)
    process.exit(1)
  }
  if (result.signal) {
    const sigNum = os.constants.signals[result.signal] ?? 0
    process.exit(sigNum > 0 ? 128 + sigNum : 1)
  }
  process.exit(result.status ?? 1)
}
