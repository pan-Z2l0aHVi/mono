#!/usr/bin/env node
import fs from 'node:fs'

import { inspectCoreArtifacts, inspectGitHookDispatchers, inspectGitWorktree, isMainModule } from './env-probe.mjs'

export function buildReadinessWarnings(cwd, deps = {}) {
  const inspectWorktree = deps.inspectGitWorktree ?? inspectGitWorktree
  const inspectDispatchers = deps.inspectGitHookDispatchers ?? inspectGitHookDispatchers
  const inspectArtifacts = deps.inspectCoreArtifacts ?? inspectCoreArtifacts

  const worktree = inspectWorktree(cwd)
  if (!worktree) return []

  const warnings = []
  if (worktree.isMainWorktree) {
    warnings.push(
      '当前位于共享主工作区：可变开发任务请新建独立 git worktree，不要在主工作区执行 git checkout/switch/reset/clean/stash。'
    )
  }

  const hooksStatus = inspectDispatchers(worktree.toplevel)
  if (!hooksStatus.ok) {
    warnings.push(
      `Git hook dispatcher 缺失或不可执行（${hooksStatus.missing.join(', ')}）：请先运行 node scripts/maintenance/install-git-hooks.mjs。`
    )
  }

  const artifacts = inspectArtifacts(worktree.toplevel)
  if (!artifacts.ok) {
    const hasNodeModules = !artifacts.missing.includes('node_modules')
    const fixCmd = hasNodeModules
      ? 'mise exec -- pnpm run build'
      : 'mise exec -- pnpm install --frozen-lockfile && mise exec -- pnpm run build'
    warnings.push(
      `当前 worktree 缺少关键依赖或上游构建产物（${artifacts.missing.join(', ')}），直接跑类型检查易触发假 TS2307；建议先运行 ${fixCmd}。`
    )
  }

  return warnings
}

export function formatAntigravitySessionStartOutput(warnings) {
  if (!warnings || warnings.length === 0) return { injectSteps: [] }
  const message = `[mono-ready-check]\n${warnings.map(line => `- ${line}`).join('\n')}`
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: message
        }
      }
    ]
  }
}

function readOptionalStdinPayload() {
  if (process.stdin.isTTY) return null
  try {
    const raw = fs.readFileSync(0, 'utf8').trim()
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function resolveSessionCwd(payload) {
  if (typeof payload?.cwd === 'string' && payload.cwd) return payload.cwd
  if (
    Array.isArray(payload?.workspacePaths) &&
    typeof payload.workspacePaths[0] === 'string' &&
    payload.workspacePaths[0]
  ) {
    return payload.workspacePaths[0]
  }
  return process.cwd()
}

function main() {
  const isGitHook = process.argv.includes('--git-hook')
  const isAntigravity = process.argv.includes('--antigravity')
  const payload = isAntigravity ? readOptionalStdinPayload() : null
  const cwd = isAntigravity ? resolveSessionCwd(payload) : process.cwd()
  const warnings = buildReadinessWarnings(cwd)

  if (isAntigravity) {
    process.stdout.write(`${JSON.stringify(formatAntigravitySessionStartOutput(warnings))}\n`)
    return
  }

  if (warnings.length === 0) return

  const output = `[mono-ready-check]\n${warnings.map(line => `- ${line}`).join('\n')}\n`
  if (isGitHook) {
    process.stderr.write(output)
  } else {
    process.stdout.write(output)
  }
}

if (isMainModule(import.meta.url)) {
  const isAntigravity = process.argv.includes('--antigravity')
  try {
    main()
  } catch (error) {
    process.stderr.write(
      `[mono-ready-check] non-blocking error: ${error instanceof Error ? error.message : String(error)}\n`
    )
    if (isAntigravity) {
      process.stdout.write(`${JSON.stringify({ injectSteps: [] })}\n`)
    }
  }
  process.exit(0)
}
