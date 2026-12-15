#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  findNearestExistingDir,
  inspectGitHookDispatchers,
  inspectGitWorktree,
  isMainModule,
  resolveRealPath
} from './env-probe.mjs'
import {
  extractShellInlineScript,
  extractShellWriteTargets,
  parseGitInvocation,
  tokenizeShellCommands,
  unwrapCommandTokens
} from './shell-parser.mjs'

const HOOKS_DIR = import.meta.dirname ?? path.dirname(fileURLToPath(import.meta.url))
const POLICY_PATH = path.join(HOOKS_DIR, 'policy.json')
const CASE_INSENSITIVE_FS = process.platform === 'win32' || process.platform === 'darwin'

const FAST_PATH_REGEX =
  /\b(?:git|vp|npm|pnpm|gh|tee|export|HUSKY|VP_GIT_HOOKS|VITE_GIT_HOOKS|PRE_PUSH_ALLOW_STALE_BASE|hooksPath)\b|commit\.sh|--no-verify|>/
const MAX_SHELL_RECURSION_DEPTH = 2
const WRITE_TOOL_NAMES = new Set(['Edit', 'Write', 'MultiEdit', 'apply_patch', 'write_file', 'edit_file'])
const SHELL_TOOL_NAMES = new Set(['Bash', 'exec_command', 'run_command'])

const compiledPolicyCache = new WeakMap()

export function loadPolicy(policyPath = POLICY_PATH) {
  return JSON.parse(fs.readFileSync(policyPath, 'utf8'))
}

function globToRegex(pattern) {
  let normalized = pattern.replace(/\\/g, '/')
  if (CASE_INSENSITIVE_FS) normalized = normalized.toLowerCase()
  let out = '^'
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]
    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') {
          out += '(?:.*/)?'
          i += 2
        } else {
          out += '.*'
          i += 1
        }
      } else {
        out += '[^/]*'
      }
    } else if ('.+?^${}()|[]\\'.includes(ch)) {
      out += `\\${ch}`
    } else {
      out += ch
    }
  }
  out += '$'
  return new RegExp(out)
}

function getCompiledPolicy(policy) {
  let compiled = compiledPolicyCache.get(policy)
  if (!compiled) {
    const compile = list => (list ?? []).map(pattern => ({ pattern, regex: globToRegex(pattern) }))
    compiled = {
      generated: compile(policy.generatedArtifacts),
      sensitive: compile(policy.sensitiveAndToolchain),
      exceptions: compile(policy.sensitiveExceptions),
      guardSelf: compile(policy.guardSelf)
    }
    compiledPolicyCache.set(policy, compiled)
  }
  return compiled
}

function toRepoRelativePosix(filePath, cwd, worktree) {
  const absolute = resolveRealPath(path.isAbsolute(filePath) ? filePath : path.resolve(cwd, filePath))
  const targetRoot = worktree ? worktree.toplevel : resolveRealPath(cwd)

  const checkRel = root => {
    const rel = path.relative(root, absolute)
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      return rel.split(path.sep).join('/')
    }
    return null
  }

  const direct = checkRel(targetRoot)
  if (direct) return direct

  const targetWorktree = inspectGitWorktree(findNearestExistingDir(path.dirname(absolute)))
  if (targetWorktree && worktree && targetWorktree.gitCommonDir === worktree.gitCommonDir) {
    const otherRel = checkRel(targetWorktree.toplevel)
    if (otherRel) return otherRel
  }

  return absolute.split(path.sep).join('/')
}

function matchFirst(matchers, value) {
  for (const entry of matchers) {
    if (entry.regex.test(value)) return entry.pattern
  }
  return null
}

export function classifyProtectedPath(filePath, cwd, worktree, policy, env = process.env) {
  const relPosix = toRepoRelativePosix(filePath, cwd, worktree)
  const comparable = CASE_INSENSITIVE_FS ? relPosix.toLowerCase() : relPosix
  const compiled = getCompiledPolicy(policy)

  const genHit = matchFirst(compiled.generated, comparable)
  if (genHit) {
    return {
      blocked: true,
      category: 'generated',
      reason: `禁止直接修改入库生成物 "${relPosix}"（命中规则 ${genHit}），请运行对应的 generator 脚本生成。`
    }
  }

  if (!matchFirst(compiled.exceptions, comparable)) {
    const sensitiveHit = matchFirst(compiled.sensitive, comparable)
    if (sensitiveHit) {
      return {
        blocked: true,
        category: 'sensitive',
        reason: `禁止直接修改敏感或工具链配置 "${relPosix}"（命中规则 ${sensitiveHit}）。`
      }
    }
  }

  if (env.MONO_ALLOW_GUARD_EDIT !== '1') {
    const guardHit = matchFirst(compiled.guardSelf, comparable)
    if (guardHit) {
      return {
        blocked: true,
        category: 'guardSelf',
        reason: `禁止未经授权修改护栏自身文件 "${relPosix}"（命中规则 ${guardHit}）；若已获用户授权维护，请显式设置 MONO_ALLOW_GUARD_EDIT=1。`
      }
    }
  }

  return { blocked: false }
}

export function extractApplyPatchPaths(patchText) {
  if (typeof patchText !== 'string' || !patchText.trim()) return []
  const paths = []
  const headerRegex = /^\*\*\*\s+(?:Add File|Update File|Delete File|Move to):\s+(.+?)\s*$/
  for (const line of patchText.split(/\r?\n/)) {
    const match = line.match(headerRegex)
    if (match?.[1]) paths.push(match[1].trim())
  }
  return paths
}

export function extractWriteToolPaths(toolName, toolInput) {
  if (toolName === 'apply_patch') {
    if (typeof toolInput === 'string') return extractApplyPatchPaths(toolInput)
    if (toolInput && typeof toolInput === 'object') {
      const candidate = toolInput.input ?? toolInput.patch ?? toolInput.command ?? ''
      if (typeof candidate === 'string') return extractApplyPatchPaths(candidate)
    }
    return []
  }

  if (!toolInput || typeof toolInput !== 'object') return []
  const paths = []
  if (typeof toolInput.file_path === 'string' && toolInput.file_path.trim()) {
    paths.push(toolInput.file_path.trim())
  }
  if (typeof toolInput.path === 'string' && toolInput.path.trim()) {
    paths.push(toolInput.path.trim())
  }
  if (typeof toolInput.Path === 'string' && toolInput.Path.trim()) {
    paths.push(toolInput.Path.trim())
  }
  if (Array.isArray(toolInput.edits)) {
    for (const edit of toolInput.edits) {
      if (edit && typeof edit.file_path === 'string' && edit.file_path.trim()) {
        paths.push(edit.file_path.trim())
      }
    }
  }
  return [...new Set(paths)]
}

function isAtWorktreeRoot(dir, worktree) {
  if (!worktree?.toplevel) return false
  const resolvedDir = resolveRealPath(path.resolve(dir))
  const resolvedRoot = resolveRealPath(path.resolve(worktree.toplevel))
  if (CASE_INSENSITIVE_FS) {
    return resolvedDir.toLowerCase() === resolvedRoot.toLowerCase()
  }
  return resolvedDir === resolvedRoot
}

const PNPM_LEADING_VALUE_FLAGS = new Set([
  '--loglevel',
  '--reporter',
  '--workspace-concurrency',
  '--config',
  '--store-dir',
  '--cache-dir',
  '--virtual-store-dir'
])

function isUnscopedPnpmTestPassthrough(args) {
  const beforeDash = []
  for (const arg of args) {
    if (arg === '--') break
    beforeDash.push(arg)
  }
  const hasScopeFlag = beforeDash.some(
    a =>
      a === '--filter' ||
      a === '-F' ||
      a === '-C' ||
      a === '--dir' ||
      a.startsWith('--filter=') ||
      a.startsWith('--dir=')
  )
  if (hasScopeFlag) return false

  const idx = skipLeadingFlags(args, PNPM_LEADING_VALUE_FLAGS)
  if (idx < 0) return false

  let rest = null
  if (args[idx] === 'run' && args[idx + 1] === 'test') {
    rest = args.slice(idx + 2)
  } else if (args[idx] === 'test') {
    rest = args.slice(idx + 1)
  }
  if (!rest || rest.length === 0) return false

  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i]
    if (token === '--') return i + 1 < rest.length
    if (!token.startsWith('-')) return true
  }
  return false
}

const PNPM_PUBLISH_LEADING_VALUE_FLAGS = new Set(['-F', '--filter', '-C', '--dir', ...PNPM_LEADING_VALUE_FLAGS])
const NPM_PUBLISH_LEADING_VALUE_FLAGS = new Set([
  '--prefix',
  '-C',
  '--workspace',
  '-w',
  '--userconfig',
  '--cache',
  '--registry',
  '--loglevel'
])

function skipLeadingFlags(args, valueFlags) {
  let idx = 0
  while (idx < args.length && args[idx].startsWith('-')) {
    const flag = args[idx]
    if (flag === '--') return -1
    idx += valueFlags.has(flag) ? 2 : 1
  }
  return idx
}

function isBlockedPublish(args, valueFlags) {
  const idx = skipLeadingFlags(args, valueFlags)
  if (idx < 0 || args[idx] !== 'publish') return false
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]
    if (token === '--') break
    if (token === '--dry-run' || token === '--dry-run=true') return false
  }
  return true
}

function checkBlockedEnvAssignment(assign) {
  if (/^(?:HUSKY|VP_GIT_HOOKS|VITE_GIT_HOOKS)=0$/.test(assign)) {
    return {
      blocked: true,
      reason: `禁止通过环境变量 "${assign}" 绕过 Git hooks 检查。`
    }
  }
  if (/^PRE_PUSH_ALLOW_STALE_BASE=1$/.test(assign)) {
    return {
      blocked: true,
      reason:
        '禁止 Agent 启用 PRE_PUSH_ALLOW_STALE_BASE=1 绕过推送前基线新鲜度守卫；若为已授权的 stacked PR / hotfix / backport，请由用户在终端手动执行 git push。'
    }
  }
  return null
}

function hasShortNoVerifyFlag(arg) {
  return /^-[A-Za-z]*n[A-Za-z]*$/.test(arg)
}

export function evaluateShellCommand(commandText, cwd, deps = {}) {
  const inspectWorktree = deps.inspectGitWorktree ?? inspectGitWorktree
  const inspectDispatchers = deps.inspectGitHookDispatchers ?? inspectGitHookDispatchers
  const env = deps.env ?? process.env
  let cachedPolicy = deps.policy ?? null
  const worktreeCache = new Map()

  const getPolicy = () => {
    if (!cachedPolicy) cachedPolicy = loadPolicy()
    return cachedPolicy
  }

  const getWorktree = dir => {
    if (!worktreeCache.has(dir)) {
      worktreeCache.set(dir, inspectWorktree(dir))
    }
    return worktreeCache.get(dir)
  }

  const evaluate = (text, initialDir, initialDirUnknown, depth) => {
    if (typeof text !== 'string' || !text.trim()) return { blocked: false }
    if (!FAST_PATH_REGEX.test(text)) return { blocked: false }

    const commands = tokenizeShellCommands(text)
    let currentDir = initialDir
    let dirUnknown = initialDirUnknown

    for (const rawTokens of commands) {
      const { envAssignments, cmdTokens } = unwrapCommandTokens(rawTokens)

      for (const assign of envAssignments) {
        const verdict = checkBlockedEnvAssignment(assign)
        if (verdict) return verdict
      }

      const writeTargets = extractShellWriteTargets(rawTokens, cmdTokens)
      if (writeTargets.length > 0) {
        const policy = getPolicy()
        const wt = getWorktree(currentDir)
        for (const target of writeTargets) {
          const verdict = classifyProtectedPath(target, currentDir, wt, policy, env)
          if (verdict.blocked) return verdict
          if (dirUnknown && !path.isAbsolute(target)) {
            const fallbackRoot = wt ? wt.toplevel : '/__repo__'
            const fallbackVerdict = classifyProtectedPath(target, fallbackRoot, wt, policy, env)
            if (fallbackVerdict.blocked) return fallbackVerdict
          }
        }
      }

      if (cmdTokens.length === 0) continue

      const rawCmd = cmdTokens[0].value
      const cmdName = path.basename(rawCmd)
      const args = cmdTokens.slice(1).map(t => t.value)

      if (depth < MAX_SHELL_RECURSION_DEPTH) {
        const inlineScript = extractShellInlineScript(cmdTokens)
        if (inlineScript) {
          const nested = evaluate(inlineScript, currentDir, dirUnknown, depth + 1)
          if (nested.blocked) return nested
        }
      }

      if (cmdName === 'cd') {
        const dest = args[0]
        if (!dest || dest === '-' || dest.includes('$') || dest.startsWith('~')) {
          dirUnknown = true
        } else {
          currentDir = path.resolve(currentDir, dest)
          dirUnknown = false
        }
        continue
      }

      if (cmdName === 'export') {
        let stopFlags = false
        for (const arg of args) {
          if (!stopFlags && arg === '--') {
            stopFlags = true
            continue
          }
          if (!stopFlags && arg.startsWith('-')) continue
          const verdict = checkBlockedEnvAssignment(arg)
          if (verdict) return verdict
        }
        continue
      }

      const isCommitScript =
        rawCmd.endsWith('scripts/workflow/commit.sh') ||
        ((cmdName === 'bash' || cmdName === 'sh') && args.some(a => a.endsWith('scripts/workflow/commit.sh')))

      if (isCommitScript) {
        if (args.includes('--no-verify')) {
          return {
            blocked: true,
            reason: '禁止向 scripts/workflow/commit.sh 传递 --no-verify。'
          }
        }
        continue
      }

      if (cmdName === 'vp' && args[0] === 'hooks' && args[1] === 'disable') {
        return {
          blocked: true,
          reason: '禁止执行 "vp hooks disable" 关闭仓库 Git hooks。'
        }
      }

      if (cmdName === 'npm' && isBlockedPublish(args, NPM_PUBLISH_LEADING_VALUE_FLAGS)) {
        return {
          blocked: true,
          reason: '禁止直接执行 npm publish；发布请走仓库受控发布流程并取得用户明确授权（演练可使用 --dry-run）。'
        }
      }

      if (cmdName === 'pnpm' && isBlockedPublish(args, PNPM_PUBLISH_LEADING_VALUE_FLAGS)) {
        return {
          blocked: true,
          reason: '禁止直接执行 pnpm publish；发布请走仓库受控发布流程并取得用户明确授权（演练可使用 --dry-run）。'
        }
      }

      if (cmdName === 'pnpm' && !dirUnknown && isUnscopedPnpmTestPassthrough(args)) {
        const wt = getWorktree(currentDir)
        if (isAtWorktreeRoot(currentDir, wt)) {
          return {
            blocked: true,
            reason:
              '禁止执行 "pnpm run test -- <路径>"（参数会透传给所有 workspace 导致无关包报错返工）；单文件测试请运行 "pnpm exec vp test run <路径>"，单包测试请运行 "pnpm exec turbo test --filter=@greypan/<name>"。'
          }
        }
      }

      if (cmdName === 'gh' && args[0] === 'pr' && args[1] === 'merge' && args.includes('--admin')) {
        return {
          blocked: true,
          reason: '禁止使用 "gh pr merge --admin" 绕过仓库保护规则。'
        }
      }

      if (cmdName === 'git') {
        const { targetDir, configPairs, subcommand, subArgs } = parseGitInvocation(cmdTokens)

        for (const pair of configPairs) {
          if (/^core\.hooksPath=/i.test(pair) || /^vp\.hooks\.disabled=/i.test(pair)) {
            return {
              blocked: true,
              reason: `禁止通过 "git -c ${pair}" 绕过或禁用 Git hooks。`
            }
          }
        }

        if (subArgs.includes('--no-verify')) {
          return {
            blocked: true,
            reason: `禁止在 "git ${subcommand ?? ''}" 中使用 --no-verify。`
          }
        }

        if (subcommand === 'config') {
          const isReadFlag = subArgs.some(a => ['--get', '--get-all', '--get-regexp', '--list', '-l'].includes(a))
          const touchesHookConfig = subArgs.some(a => /^(?:core\.hooksPath|vp\.hooks\.disabled)$/i.test(a))
          if (!isReadFlag && touchesHookConfig) {
            return {
              blocked: true,
              reason: '禁止修改 Git core.hooksPath 或 vp.hooks.disabled 配置。'
            }
          }
        }

        if (subcommand === 'commit') {
          if (subArgs.some(hasShortNoVerifyFlag)) {
            return {
              blocked: true,
              reason: '禁止在 git commit 中使用 -n（--no-verify）绕过检查。'
            }
          }
          return {
            blocked: true,
            reason:
              '禁止直接运行裸 git commit；请统一使用 `mise exec -- bash scripts/workflow/commit.sh <type> <scope> "<subject>"` 提交。'
          }
        }

        let resolvedTargetDir = currentDir
        let targetDirUnknown = dirUnknown
        if (targetDir) {
          if (targetDir.includes('$') || targetDir.startsWith('~')) {
            targetDirUnknown = true
          } else {
            resolvedTargetDir = path.resolve(currentDir, targetDir)
            targetDirUnknown = false
          }
        }

        if (subcommand === 'push') {
          const hasForce = subArgs.some(
            a => a === '--force' || a === '--mirror' || /^-[A-Za-z]*f[A-Za-z]*$/.test(a) || a.startsWith('+')
          )
          if (hasForce) {
            return {
              blocked: true,
              reason:
                '禁止使用无保护的 git push --force / -f / +refspec / --mirror（即使同时传 --force-with-lease 也会被覆盖）；如需推送变基分支请在取得用户授权后仅使用 --force-with-lease。'
            }
          }

          if (targetDirUnknown) {
            return {
              blocked: true,
              reason:
                '无法静态解析 git push 目标目录，无法核验 Git hook dispatcher 就绪态，按 fail-closed 策略阻断；请显式切到目标 worktree 后执行。'
            }
          }
          const wt = getWorktree(resolvedTargetDir)
          if (wt) {
            const hookStatus = inspectDispatchers(wt.toplevel)
            if (!hookStatus.ok) {
              return {
                blocked: true,
                reason: `目标 worktree 缺少可执行 Git hook dispatcher（${hookStatus.missing.join(', ')}），已阻断 git push 防止门禁裸奔；请先运行 node scripts/maintenance/install-git-hooks.mjs。`
              }
            }
          }
        }

        const destructiveMainGit = ['checkout', 'switch', 'reset', 'clean', 'stash']
        if (subcommand && destructiveMainGit.includes(subcommand)) {
          if (subcommand === 'stash' && ['list', 'show'].includes(subArgs[0])) {
            continue
          }
          if (targetDirUnknown) {
            return {
              blocked: true,
              reason: `无法静态解析目标目录，出于主工作区隔离安全已阻断 "git ${subcommand}"；请显式在独立 worktree 目录执行。`
            }
          }
          const wt = getWorktree(resolvedTargetDir)
          if (wt?.isMainWorktree) {
            return {
              blocked: true,
              reason: `禁止在共享主工作区（${wt.toplevel}）执行 "git ${subcommand}"；请新建独立 git worktree 开发。`
            }
          }
        }
      }
    }

    return { blocked: false }
  }

  return evaluate(commandText, cwd, false, 0)
}

export function isAntigravityPayload(payload, argv = process.argv) {
  return (
    argv.includes('--antigravity') ||
    (payload != null &&
      typeof payload === 'object' &&
      ('toolCall' in payload || 'hookEventName' in payload || 'workspacePaths' in payload))
  )
}

export function formatAntigravityPreToolOutput(verdict) {
  if (verdict.blocked) {
    return {
      decision: 'deny',
      reason: `[pre-tool-guard] ${verdict.reason}`
    }
  }
  return { decision: 'allow' }
}

export function evaluateHookPayload(payload, cwd = process.cwd(), deps = {}) {
  const toolName = payload?.tool_name ?? payload?.toolCall?.name ?? ''
  const toolInput = payload?.tool_input ?? payload?.toolCall?.args ?? {}
  const policy = deps.policy ?? loadPolicy()
  const inspectWorktree = deps.inspectGitWorktree ?? inspectGitWorktree

  if (WRITE_TOOL_NAMES.has(toolName)) {
    const paths = extractWriteToolPaths(toolName, toolInput)
    if (paths.length === 0) {
      return {
        blocked: true,
        reason: `无法从写工具 "${toolName}" 的输入中解析目标文件路径，按 fail-closed 策略阻断。`
      }
    }
    const worktree = inspectWorktree(cwd)
    for (const filePath of paths) {
      const verdict = classifyProtectedPath(filePath, cwd, worktree, policy, deps.env ?? process.env)
      if (verdict.blocked) return verdict
    }
    return { blocked: false }
  }

  if (SHELL_TOOL_NAMES.has(toolName)) {
    const command = typeof toolInput === 'string' ? toolInput : (toolInput?.command ?? toolInput?.CommandLine ?? '')
    return evaluateShellCommand(command, cwd, deps)
  }

  return { blocked: false }
}

function resolvePayloadCwd(payload) {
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
  const raw = fs.readFileSync(0, 'utf8').trim()
  const antigravityMode = process.argv.includes('--antigravity')
  if (!raw) {
    if (antigravityMode) {
      process.stdout.write(`${JSON.stringify({ decision: 'allow' })}\n`)
    }
    return
  }
  const payload = JSON.parse(raw)
  const useAntigravity = isAntigravityPayload(payload, process.argv)
  const cwd = resolvePayloadCwd(payload)
  const verdict = evaluateHookPayload(payload, cwd)
  if (useAntigravity) {
    process.stdout.write(`${JSON.stringify(formatAntigravityPreToolOutput(verdict))}\n`)
    return
  }
  if (verdict.blocked) {
    process.stderr.write(`[pre-tool-guard] ${verdict.reason}\n`)
    process.exit(2)
  }
}

if (isMainModule(import.meta.url)) {
  const antigravityMode = process.argv.includes('--antigravity')
  try {
    main()
  } catch (error) {
    const message = `[pre-tool-guard] fail-closed error: ${error instanceof Error ? error.message : String(error)}`
    if (antigravityMode) {
      process.stdout.write(`${JSON.stringify({ decision: 'deny', reason: message })}\n`)
      process.exit(0)
    }
    process.stderr.write(`${message}\n`)
    process.exit(2)
  }
}
