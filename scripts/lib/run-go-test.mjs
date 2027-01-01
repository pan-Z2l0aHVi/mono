// cspell:ignore gomaxprocs mmacosx mmacos
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const MAX_TURBO_GO_PARALLEL = 2

// 与 apps/interweave/build/darwin/Taskfile.yml 的 macOS 部署目标保持一致，
// 消除 go test 编译 cgo 对象文件时与 Wails v3 链接目标不匹配产生的大量 ld: warning。
export const DEFAULT_MACOS_DEPLOYMENT_TARGET = '12.0'

const POSITIVE_INT_RE = /^[1-9]\d*$/
const MACOS_VERSION_MIN_RE = /(?:^|\s)-(?:mmacosx-version-min|mmacos-version-min)(?:=|\s|$)/

function appendMacosVersionMin(rawFlags, target) {
  const trimmed = rawFlags?.trim() ?? ''
  if (MACOS_VERSION_MIN_RE.test(trimmed)) return rawFlags
  const flag = `-mmacosx-version-min=${target}`
  return trimmed ? `${trimmed} ${flag}` : flag
}

function applyDarwinDeploymentEnv(env, platform) {
  if (platform !== 'darwin') return env
  const goos = env.GOOS?.trim()
  if (goos && goos !== 'darwin') return env

  const target = env.MACOSX_DEPLOYMENT_TARGET?.trim() || DEFAULT_MACOS_DEPLOYMENT_TARGET
  return {
    ...env,
    MACOSX_DEPLOYMENT_TARGET: target,
    CGO_CFLAGS: appendMacosVersionMin(env.CGO_CFLAGS, target),
    CGO_LDFLAGS: appendMacosVersionMin(env.CGO_LDFLAGS, target)
  }
}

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
 * - 独立运行（无 `TURBO_HASH`）：原样透传参数，不限制本机并发。
 * - Turbo 并行运行（存在非空 `TURBO_HASH`）：在未显式传 `-p` 时注入 `-p 2`，并将 `GOMAXPROCS` 钳位到 `<= 2`，
 *   防止多任务并行时 Go 编译/竞态检测进程群把所有核心打满并挤爆并行 Vitest 测试的默认 5s 超时。
 * - macOS 本机（`platform === 'darwin'` 且未显式交叉编译非 darwin `GOOS`）：对齐 `MACOSX_DEPLOYMENT_TARGET` 与
 *   `CGO_CFLAGS`/`CGO_LDFLAGS` 的 `-mmacosx-version-min`，避免与 Wails v3 链接器目标版本不一致引发 `ld: warning`。
 *
 * @param {readonly string[]} args
 * @param {NodeJS.ProcessEnv} [env]
 * @param {NodeJS.Platform} [platform]
 */
export function buildGoTestInvocation(args, env = process.env, platform = process.platform) {
  const baseEnv = applyDarwinDeploymentEnv({ ...env }, platform)
  const isTurbo = Boolean(baseEnv.TURBO_HASH?.trim())
  if (!isTurbo) {
    return { args: [...args], env: baseEnv }
  }

  const finalArgs = hasExplicitParallelFlag(args) ? [...args] : ['-p', String(MAX_TURBO_GO_PARALLEL), ...args]

  const rawGomaxprocs = baseEnv.GOMAXPROCS?.trim()
  const keepGomaxprocs =
    rawGomaxprocs !== undefined && POSITIVE_INT_RE.test(rawGomaxprocs) && Number(rawGomaxprocs) <= MAX_TURBO_GO_PARALLEL

  const finalEnv = {
    ...baseEnv,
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
