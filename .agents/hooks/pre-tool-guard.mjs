#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { inspectGitHookDispatchers, inspectGitWorktree, resolveRealPath } from './lib/env-probe.mjs'

const POLICY_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'policy.json')
const CASE_INSENSITIVE_FS = process.platform === 'win32' || process.platform === 'darwin'

const FAST_PATH_REGEX =
  /\b(?:git|vp|npm|gh|HUSKY|VP_GIT_HOOKS|VITE_GIT_HOOKS|hooksPath)\b|commit\.sh|--no-verify|--no-gpg-sign/
const WRITE_TOOL_NAMES = new Set(['Edit', 'Write', 'MultiEdit', 'apply_patch'])
const SHELL_TOOL_NAMES = new Set(['Bash', 'exec_command'])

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
    } else if ('+?^${}()|[]\\'.includes(ch)) {
      out += `\\${ch}`
    } else {
      out += ch
    }
  }
  out += '$'
  return new RegExp(out)
}

function compilePatterns(patterns) {
  return patterns.map(pattern => ({ pattern, regex: globToRegex(pattern) }))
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

  // Handle cross-worktree absolute paths targeting another worktree of the same repository
  const targetWorktree = inspectGitWorktree(path.dirname(absolute))
  if (targetWorktree && worktree && targetWorktree.gitCommonDir === worktree.gitCommonDir) {
    const otherRel = checkRel(targetWorktree.toplevel)
    if (otherRel) return otherRel
  }

  return absolute.split(path.sep).join('/')
}

export function classifyProtectedPath(filePath, cwd, worktree, policy, env = process.env) {
  const relPosix = toRepoRelativePosix(filePath, cwd, worktree)
  const comparable = CASE_INSENSITIVE_FS ? relPosix.toLowerCase() : relPosix

  const generatedMatchers = compilePatterns(policy.generatedArtifacts)
  for (const { pattern, regex } of generatedMatchers) {
    if (regex.test(comparable)) {
      return {
        blocked: true,
        category: 'generated',
        reason: `禁止直接修改入库生成物 "${relPosix}"（命中规则 ${pattern}），请运行对应的 generator 脚本生成。`
      }
    }
  }

  const exceptionMatchers = compilePatterns(policy.sensitiveExceptions ?? [])
  const isException = exceptionMatchers.some(({ regex }) => regex.test(comparable))
  if (!isException) {
    const sensitiveMatchers = compilePatterns(policy.sensitiveAndToolchain)
    for (const { pattern, regex } of sensitiveMatchers) {
      if (regex.test(comparable)) {
        return {
          blocked: true,
          category: 'sensitive',
          reason: `禁止直接修改敏感或工具链配置 "${relPosix}"（命中规则 ${pattern}）。`
        }
      }
    }
  }

  if (env.MONO_ALLOW_GUARD_EDIT !== '1') {
    const guardMatchers = compilePatterns(policy.guardSelf ?? [])
    for (const { pattern, regex } of guardMatchers) {
      if (regex.test(comparable)) {
        return {
          blocked: true,
          category: 'guardSelf',
          reason: `禁止未经授权修改护栏自身文件 "${relPosix}"（命中规则 ${pattern}）；若已获用户授权维护，请显式设置 MONO_ALLOW_GUARD_EDIT=1。`
        }
      }
    }
  }

  return { blocked: false }
}

/**
 * Extract file paths strictly from fixed patch headers for Codex apply_patch.
 */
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
      const candidate = toolInput.input ?? toolInput.patch ?? toolInput.patch_text ?? toolInput.content ?? ''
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
  if (Array.isArray(toolInput.edits)) {
    for (const edit of toolInput.edits) {
      if (edit && typeof edit.file_path === 'string' && edit.file_path.trim()) {
        paths.push(edit.file_path.trim())
      }
      if (edit && typeof edit.path === 'string' && edit.path.trim()) {
        paths.push(edit.path.trim())
      }
    }
  }
  return [...new Set(paths)]
}

/**
 * Lightweight shell tokenizer that splits commands on \n, ;, &&, ||, |, (, )
 * while preserving quoted token text and skipping heredoc bodies.
 */
export function tokenizeShellCommands(commandText) {
  const commands = []
  let current = []
  let token = ''
  let tokenQuoted = false
  let inSingle = false
  let inDouble = false
  let escaping = false
  let pendingHeredocs = []
  let inHeredocBody = false
  let activeHeredoc = null

  const pushToken = () => {
    if (token.length > 0 || tokenQuoted) {
      current.push({ value: token, quoted: tokenQuoted })
      token = ''
      tokenQuoted = false
    }
  }

  const pushCommand = () => {
    pushToken()
    if (current.length > 0) {
      commands.push(current)
      current = []
    }
  }

  const lines = commandText.split(/\r?\n/)
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const line = lines[lineIdx]

    if (inHeredocBody && activeHeredoc) {
      const candidate = activeHeredoc.stripTabs ? line.replace(/^\t+/, '') : line
      if (candidate === activeHeredoc.delimiter) {
        activeHeredoc = pendingHeredocs.shift() ?? null
        inHeredocBody = activeHeredoc !== null
      }
      continue
    }

    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]
      const next = line[i + 1]

      if (escaping) {
        token += ch
        escaping = false
        continue
      }

      if (inSingle) {
        if (ch === "'") {
          inSingle = false
        } else {
          token += ch
        }
        continue
      }

      if (inDouble) {
        if (ch === '\\' && (next === '"' || next === '\\' || next === '$' || next === '`')) {
          escaping = true
        } else if (ch === '"') {
          inDouble = false
        } else {
          token += ch
        }
        continue
      }

      if (ch === '\\') {
        escaping = true
        continue
      }
      if (ch === "'") {
        inSingle = true
        tokenQuoted = true
        continue
      }
      if (ch === '"') {
        inDouble = true
        tokenQuoted = true
        continue
      }
      if (ch === '#' && token.length === 0 && !tokenQuoted) {
        break
      }

      // Detect heredoc operator <<[-]?['"]?DELIM['"]?
      if (ch === '<' && next === '<' && line[i + 2] !== '<') {
        pushToken()
        let j = i + 2
        let stripTabs = false
        if (line[j] === '-') {
          stripTabs = true
          j += 1
        }
        while (j < line.length && /\s/.test(line[j])) j += 1
        let delim = ''
        let quoteChar = null
        if (line[j] === "'" || line[j] === '"') {
          quoteChar = line[j]
          j += 1
        }
        while (j < line.length) {
          if (quoteChar) {
            if (line[j] === quoteChar) {
              j += 1
              break
            }
          } else if (/[\s;&|()]/.test(line[j])) {
            break
          }
          delim += line[j]
          j += 1
        }
        if (delim) {
          pendingHeredocs.push({ delimiter: delim, stripTabs })
        }
        i = j - 1
        continue
      }

      if ((ch === '&' && next === '&') || (ch === '|' && next === '|')) {
        pushCommand()
        i += 1
        continue
      }
      if (ch === ';' || ch === '|' || ch === '(' || ch === ')') {
        pushCommand()
        continue
      }
      if (/\s/.test(ch)) {
        pushToken()
        continue
      }
      token += ch
    }

    if (!inSingle && !inDouble) {
      pushCommand()
      if (pendingHeredocs.length > 0) {
        activeHeredoc = pendingHeredocs.shift()
        inHeredocBody = true
      }
    } else {
      token += '\n'
    }
  }

  pushCommand()
  return commands
}

function unwrapCommandTokens(tokens) {
  const envAssignments = []
  let idx = 0

  while (idx < tokens.length) {
    const t = tokens[idx]
    if (!t.quoted && /^[A-Za-z_][A-Za-z0-9_]*=/.test(t.value)) {
      envAssignments.push(t.value)
      idx += 1
      continue
    }
    const base = path.basename(t.value)
    if (base === 'env') {
      idx += 1
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) idx += 1
      continue
    }
    if (base === 'command' || base === 'exec') {
      idx += 1
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) idx += 1
      continue
    }
    if (base === 'mise' && tokens[idx + 1]?.value === 'exec') {
      const sep = tokens.findIndex((tok, pos) => pos > idx + 1 && tok.value === '--')
      if (sep !== -1) {
        idx = sep + 1
        continue
      }
    }
    break
  }

  return {
    envAssignments,
    cmdTokens: tokens.slice(idx)
  }
}

function hasShortNoVerifyFlag(arg) {
  // Match -n or combined short flags like -an, -mn, -nm (but not --no-...)
  return /^-[A-Za-z]*n[A-Za-z]*$/.test(arg)
}

function parseGitInvocation(cmdTokens) {
  let idx = 1
  let targetDir = null
  const configPairs = []

  while (idx < cmdTokens.length) {
    const val = cmdTokens[idx].value
    if (val === '-C' && idx + 1 < cmdTokens.length) {
      targetDir = cmdTokens[idx + 1].value
      idx += 2
      continue
    }
    if (val.startsWith('-C') && val.length > 2) {
      targetDir = val.slice(2)
      idx += 1
      continue
    }
    if (val === '-c' && idx + 1 < cmdTokens.length) {
      configPairs.push(cmdTokens[idx + 1].value)
      idx += 2
      continue
    }
    if (val.startsWith('-c') && val.length > 2) {
      configPairs.push(val.slice(2))
      idx += 1
      continue
    }
    if (val.startsWith('-')) {
      idx += 1
      continue
    }
    break
  }

  return {
    targetDir,
    configPairs,
    subcommand: cmdTokens[idx]?.value ?? null,
    subArgs: cmdTokens.slice(idx + 1).map(t => t.value)
  }
}

export function evaluateShellCommand(commandText, cwd, deps = {}) {
  if (typeof commandText !== 'string' || !commandText.trim()) return { blocked: false }
  if (!FAST_PATH_REGEX.test(commandText)) return { blocked: false }

  const inspectWorktree = deps.inspectGitWorktree ?? inspectGitWorktree
  const inspectDispatchers = deps.inspectGitHookDispatchers ?? inspectGitHookDispatchers

  const commands = tokenizeShellCommands(commandText)
  let currentDir = cwd
  let dirUnknown = false

  for (const rawTokens of commands) {
    const { envAssignments, cmdTokens } = unwrapCommandTokens(rawTokens)

    // 1. Hook bypass via env assignment (highest priority)
    for (const assign of envAssignments) {
      if (/^(?:HUSKY|VP_GIT_HOOKS|VITE_GIT_HOOKS)=0$/.test(assign)) {
        return {
          blocked: true,
          reason: `禁止通过环境变量 "${assign}" 绕过 Git hooks 检查。`
        }
      }
    }

    if (cmdTokens.length === 0) continue

    const rawCmd = cmdTokens[0].value
    const cmdName = path.basename(rawCmd)
    const args = cmdTokens.slice(1).map(t => t.value)

    // Track `cd` sequentially within the same shell invocation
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

    // 2. Priority check: commit.sh with forbidden bypass flags
    const isCommitScript =
      rawCmd.endsWith('scripts/workflow/commit.sh') ||
      ((cmdName === 'bash' || cmdName === 'sh') && args.some(a => a.endsWith('scripts/workflow/commit.sh')))

    if (isCommitScript) {
      if (args.includes('--no-verify') || args.includes('--no-gpg-sign')) {
        return {
          blocked: true,
          reason: '禁止向 scripts/workflow/commit.sh 传递 --no-verify 或 --no-gpg-sign。'
        }
      }
      continue
    }

    // 3. vp hooks disable
    if (cmdName === 'vp' && args[0] === 'hooks' && args[1] === 'disable') {
      return {
        blocked: true,
        reason: '禁止执行 "vp hooks disable" 关闭仓库 Git hooks。'
      }
    }

    // 4. npm publish
    if ((cmdName === 'npm' || cmdName === 'pnpm') && args[0] === 'publish') {
      return {
        blocked: true,
        reason: '禁止直接执行 npm/pnpm publish；发布请走仓库受控发布流程并取得用户明确授权。'
      }
    }

    // 5. gh pr merge --admin
    if (cmdName === 'gh' && args[0] === 'pr' && args[1] === 'merge' && args.includes('--admin')) {
      return {
        blocked: true,
        reason: '禁止使用 "gh pr merge --admin" 绕过仓库保护规则。'
      }
    }

    // 6. git subcommands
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

      if (subArgs.includes('--no-verify') || subArgs.includes('--no-gpg-sign')) {
        return {
          blocked: true,
          reason: `禁止在 "git ${subcommand ?? ''}" 中使用 --no-verify 或 --no-gpg-sign。`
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

      // Resolve target directory for git commands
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
        if (subArgs.some(hasShortNoVerifyFlag)) {
          return {
            blocked: true,
            reason: '禁止在 git push 中使用 -n（--no-verify）绕过检查。'
          }
        }
        const hasForce = subArgs.some(a => a === '--force' || a === '-f')
        const hasForceWithLease = subArgs.some(a => a === '--force-with-lease' || a.startsWith('--force-with-lease='))
        if (hasForce && !hasForceWithLease) {
          return {
            blocked: true,
            reason:
              '禁止使用无保护的 git push --force / -f；如需推送变基分支请在取得用户授权后使用 --force-with-lease。'
          }
        }

        // Enforce git hook dispatchers exist in target worktree before allowing git push
        if (!targetDirUnknown) {
          const wt = inspectWorktree(resolvedTargetDir)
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
      }

      // Main worktree isolation guard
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
        const wt = inspectWorktree(resolvedTargetDir)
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

export function evaluateHookPayload(payload, cwd = process.cwd(), deps = {}) {
  const toolName = payload?.tool_name ?? payload?.toolName ?? ''
  const toolInput = payload?.tool_input ?? payload?.toolInput ?? {}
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
    const command = typeof toolInput === 'string' ? toolInput : (toolInput?.command ?? toolInput?.cmd ?? '')
    return evaluateShellCommand(command, cwd, deps)
  }

  return { blocked: false }
}

function readStdin() {
  return fs.readFileSync(0, 'utf8')
}

function main() {
  const raw = readStdin().trim()
  if (!raw) return
  const payload = JSON.parse(raw)
  const cwd = typeof payload?.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd()
  const verdict = evaluateHookPayload(payload, cwd)
  if (verdict.blocked) {
    process.stderr.write(`[pre-tool-guard] ${verdict.reason}\n`)
    process.exit(2)
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    main()
  } catch (error) {
    process.stderr.write(
      `[pre-tool-guard] fail-closed error: ${error instanceof Error ? error.message : String(error)}\n`
    )
    process.exit(2)
  }
}
