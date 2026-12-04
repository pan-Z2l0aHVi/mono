#!/usr/bin/env node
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

function main() {
  const isGitHook = process.argv.includes('--git-hook')
  const warnings = buildReadinessWarnings(process.cwd())
  if (warnings.length === 0) return

  const output = `[mono-ready-check]\n${warnings.map(line => `- ${line}`).join('\n')}\n`
  if (isGitHook) {
    process.stderr.write(output)
  } else {
    process.stdout.write(output)
  }
}

if (isMainModule(import.meta.url)) {
  try {
    main()
  } catch (error) {
    process.stderr.write(
      `[mono-ready-check] non-blocking error: ${error instanceof Error ? error.message : String(error)}\n`
    )
  }
  process.exit(0)
}
