#!/usr/bin/env node
// 环境医生（参照 flutter doctor 的形态）：对本地开发环境做体检，
// 各检查项返回 ok/warn/fail 与可观察 detail。默认只读；--fix 与 --kill-watchers
// 是显式 opt-in 的写操作。覆盖本会话实测踩过的环境坑：
// dist 截断（vp build --watch 清空 d.ts）、watch 进程污染、turbo 缓存未生效、
// mise env 未激活（TURBO_CACHE_DIR 未注入、node 版本不符）、
// node_modules 链接失效、git worktree 残留、git hook 未安装（pre-commit 静默空转）、
// 跨客户端适配与 skill 软链失效。
//
// 用法：pnpm run agent:env-doctor [--json] [--fix] [--kill-watchers]
//   --json           机器可读输出（人类可读走 stdout 文本）
//   --fix            可修项自动修复：git worktree prune；dist 审计失败时 turbo --force 重建
//   --kill-watchers  终止检测到的 watch 进程（默认只 warn，不自动杀）
//
// 退出码：存在 fail 项 → 1；仅 warn 或全部 ok → 0。

import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { readPnpmWorkspaceDirectories } from '@greypan/monorepo-kit'

import { contextSymlinks } from '../policies/context-corpus.mjs'
import { gitHooksStatus } from '../policies/git-hooks-status.mjs'

const scriptRoot = path.resolve(import.meta.dirname, '../..')
// env-doctor 体检的是「当前环境」：优先以调用方 cwd（worktree）为根，
// 仅当 cwd 不是本仓库 workspace 时才退回脚本所在仓库。
const root = fs.existsSync(path.join(process.cwd(), 'pnpm-workspace.yaml')) ? process.cwd() : scriptRoot
const args = process.argv.slice(2)
const asJson = args.includes('--json')
const fix = args.includes('--fix')
const killWatchers = args.includes('--kill-watchers')

function sh(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { cwd: root, encoding: 'utf8', ...options })
  return { status: result.status, stdout: result.stdout?.trim() ?? '', stderr: result.stderr?.trim() ?? '' }
}

function shQuiet(command, commandArgs) {
  try {
    return execFileSync(command, commandArgs, { cwd: root, encoding: 'utf8', stdio: 'ignore' })
  } catch {
    return null
  }
}

const results = []
function record(id, level, detail) {
  results.push({ id, level, detail })
}

// ===== dist 声明审计 =====
// package.json exports 指向的 dist 产物缺失或为零字节即 fail——零字节是
// vp build --watch 中断留下截断产物的特征（曾导致 apps 构建 TS7016）。
function collectTargets(value, out) {
  if (typeof value === 'string') {
    out.add(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectTargets(item, out)
    return
  }
  if (value && typeof value === 'object') {
    for (const nested of Object.values(value)) collectTargets(nested, out)
  }
}

function collectPackageDirs() {
  const workspaceGlobs = readPnpmWorkspaceDirectories(root)
  // 容器目录与字面量目录可能重叠（`packages/**` 加字面量 `packages/tools/cli`）：按 Set 去重，
  // 否则同一个包会被审计两次、诊断重复输出。
  const dirs = new Set()
  const visit = directory => {
    if (path.basename(directory) === 'node_modules') return
    if (fs.existsSync(path.join(directory, 'package.json'))) dirs.add(directory)
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }))
      if (entry.isDirectory()) visit(path.join(directory, entry.name))
  }
  for (const glob of workspaceGlobs) {
    const base = path.join(root, glob)
    if (fs.existsSync(base)) visit(base)
  }
  return [...dirs]
}

function distAudit() {
  const broken = []
  for (const packageDir of collectPackageDirs()) {
    const relPkg = path.relative(root, packageDir)
    const manifest = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'))
    const targets = new Set()
    collectTargets(manifest.exports, targets)
    collectTargets(manifest.bin, targets)
    if (typeof manifest.types === 'string') targets.add(manifest.types)
    if (typeof manifest.main === 'string') targets.add(manifest.main)
    if (typeof manifest.module === 'string') targets.add(manifest.module)
    for (const target of targets) {
      // 通配符 subpath（如 "./*"）无法按字面 stat；只审计字面入口产物。
      if (!target.includes('dist/') || target.includes('*')) continue
      const absolute = path.join(packageDir, target)
      let stat
      try {
        stat = fs.statSync(absolute)
      } catch {
        broken.push(`${relPkg}: missing ${target}`)
        continue
      }
      if (!stat.isFile()) {
        broken.push(`${relPkg}: non-file ${target}`)
        continue
      }
      if (stat.size === 0) broken.push(`${relPkg}: zero-byte ${target} (truncation signature)`)
    }
    if (fs.existsSync(path.join(packageDir, 'dist', 'node_modules'))) {
      broken.push(`${relPkg}: dist/node_modules exists (bundled dependency leaked into dist)`)
    }
  }
  if (broken.length === 0) {
    record('dist-audit', 'ok', 'all declared dist artifacts exist and are non-empty')
    return true
  }
  record('dist-audit', 'fail', `broken/empty artifacts:\n  ${broken.join('\n  ')}`)
  return false
}

// ===== watch 进程检测 =====
// 持久 watch 进程会在 agent 工作时重建 dist，制造「检查时是新产物、构建时被清空」
// 的时序污染；检测到只 warn，终止需显式 --kill-watchers。
const WATCH_PATTERN = /(vp|tsdown|vite)[^ ]* .*(--watch| watch)/

function watcherDetection() {
  const ps = sh('ps', ['-axo', 'pid=,command='])
  if (ps.status !== 0) {
    record('watchers', 'warn', `cannot list processes: ${ps.stderr}`)
    return
  }
  const watchers = ps.stdout
    .split('\n')
    .map(line => line.trim())
    .filter(line => WATCH_PATTERN.test(line) && !line.includes('env-doctor'))
  if (watchers.length === 0) {
    record('watchers', 'ok', 'no watch processes detected')
    return
  }
  if (killWatchers) {
    for (const line of watchers) {
      const pid = Number.parseInt(line, 10)
      if (Number.isInteger(pid)) process.kill(pid, 'SIGTERM')
    }
    record('watchers', 'ok', `terminated ${watchers.length} watch process(es) via --kill-watchers`)
    return
  }
  record(
    'watchers',
    'warn',
    `watch processes may pollute dist while you work (use --kill-watchers to terminate):\n  ${watchers.join('\n  ')}`
  )
}

// ===== mise env：turbo 缓存位置 =====
function turboCacheDir() {
  const helper = path.join(scriptRoot, 'scripts', 'lib', 'turbo-cache-dir.sh')
  const result = sh('sh', [helper, '--root', root])
  if (result.status !== 0) throw new Error(result.stderr || `helper exited ${result.status}`)
  return result.stdout
}

// 预期值直接来自 mise 用的那个 POSIX helper，不在这里重算一遍。
// 不会读取 TURBO_CACHE_DIR，避免 CI 覆盖值自我满足。缓存目录可以尚未创建，
// 首次 Turbo 构建会创建它。
function turboCacheCheck() {
  const miseConfig = fs.readFileSync(path.join(root, '.mise.toml'), 'utf8')
  if (!/^\s*TURBO_CACHE_DIR\s*=/m.test(miseConfig)) {
    record('turbo-cache', 'warn', '.mise.toml does not declare TURBO_CACHE_DIR; each worktree keeps a cold cache')
    return
  }
  let expected
  try {
    expected = turboCacheDir()
  } catch (error) {
    record('turbo-cache', 'fail', `cannot resolve the canonical Turbo cache path: ${error.message}`)
    return
  }
  if (!path.isAbsolute(expected)) {
    record('turbo-cache', 'fail', `cache path helper returned a non-absolute path: ${expected || '(empty)'}`)
    return
  }
  const injected = process.env.TURBO_CACHE_DIR
  if (!injected) {
    record(
      'turbo-cache',
      'fail',
      `TURBO_CACHE_DIR is not injected (expected ${expected}): this shell did not activate mise, so turbo cannot reach the shared cache; prefix turbo-bound commands with \`mise exec --\``
    )
    return
  }
  if (path.resolve(injected) !== path.resolve(expected)) {
    record(
      'turbo-cache',
      'fail',
      `TURBO_CACHE_DIR=${injected} is not the canonical cache path (${expected}): turbo would miss it and write a divergent entry`
    )
    return
  }
  if (!fs.existsSync(injected)) {
    record('turbo-cache', 'ok', `TURBO_CACHE_DIR=${injected} (will be created on first turbo run)`)
    return
  }
  const entries = fs.readdirSync(injected).length
  record('turbo-cache', 'ok', `TURBO_CACHE_DIR=${injected} (${entries} cache entries)`)
}

// ===== mise env：node 版本 =====
// .mise.toml [tools] 把 node 钉在精确版本。turbo 的 hash 只记录 package.json 里 engines 的版本范围、
// 不记录真实工具链，所以宿主 PATH 上另一版 node 跑出的构建与钉住版本落进同一个 hash——这正是必须用
// `mise exec --` 硬约束的理由，这里把「当前 node 就是被钉住的那一版」变成可检测断言。
function nodeVersionCheck() {
  const miseConfig = fs.readFileSync(path.join(root, '.mise.toml'), 'utf8')
  const pinned = /^\s*node\s*=\s*"([^"]+)"\s*$/m.exec(miseConfig)?.[1]
  if (!pinned) {
    record('node-version', 'warn', '.mise.toml does not pin a node version under [tools]')
    return
  }
  const running = process.version.replace(/^v/, '')
  if (running === pinned) record('node-version', 'ok', `node ${process.version} matches .mise.toml (${pinned})`)
  else
    record(
      'node-version',
      'fail',
      `running node ${process.version} but .mise.toml pins ${pinned}: turbo hashes do not encode the toolchain, so the build would poison the shared cache under the same key; prefix toolchain-bound commands with \`mise exec --\``
    )
}

// ===== node_modules 链接有效性 =====
// pnpm 的 workspace 链接是符号链接；指向目标缺失即安装态损坏，提示重装。
function nodeModulesCheck() {
  const broken = []
  for (const packageDir of collectPackageDirs()) {
    const linksDir = path.join(packageDir, 'node_modules')
    if (!fs.existsSync(linksDir)) continue
    for (const scope of fs.readdirSync(linksDir, { withFileTypes: true })) {
      const scopePath = path.join(linksDir, scope.name)
      if (!scope.isSymbolicLink() && !scope.isDirectory()) continue
      if (scope.isDirectory() && !scope.name.startsWith('@')) continue
      if (scope.isSymbolicLink()) {
        if (!fs.existsSync(scopePath)) broken.push(`${path.relative(root, scopePath)} -> ${fs.readlinkSync(scopePath)}`)
        continue
      }
      for (const entry of fs.readdirSync(scopePath, { withFileTypes: true })) {
        const link = path.join(scopePath, entry.name)
        if (entry.isSymbolicLink() && !fs.existsSync(link))
          broken.push(`${path.relative(root, link)} -> ${fs.readlinkSync(link)}`)
      }
    }
  }
  if (broken.length === 0) {
    record('node-modules', 'ok', 'workspace links resolve')
    return
  }
  record('node-modules', 'fail', `broken workspace links (run pnpm install):\n  ${broken.join('\n  ')}`)
}

// ===== git worktree 残留 =====
function worktreeResidueCheck() {
  const prune = sh('git', ['worktree', 'prune', '--dry-run', '--verbose'])
  if (prune.status !== 0) {
    record('worktree-residue', 'warn', `git worktree prune --dry-run failed: ${prune.stderr}`)
    return
  }
  if (prune.stdout === '') {
    record('worktree-residue', 'ok', 'no stale worktree admin entries')
    return
  }
  if (fix) {
    shQuiet('git', ['worktree', 'prune', '--verbose'])
    record('worktree-residue', 'ok', 'pruned stale worktree admin entries via --fix')
    return
  }
  record('worktree-residue', 'warn', `stale worktree admin entries (use --fix to prune):\n${prune.stdout}`)
}

// ===== git hook 安装状态 =====
// 事故复盘：core.hooksPath 被设成 .vite-hooks 之外的外部路径后，vite-plus 只打一行日志就放弃
// 接管，而兜底安装脚本当时也只处理 commit-msg，于是五项 pre-commit 检查静默空转。
// 判定逻辑放在 packages/monorepo-kit/src/git/git-hooks-status.ts，便于用临时 Git 仓库覆盖 fail 分支；
// hook 名单与安装指引的实例在 scripts/policies/git-hooks-status.mjs。修复命令只打印，不自动改写 Git 配置。
function gitHooksCheck() {
  const { level, detail } = gitHooksStatus.make({ root, env: process.env }).inspectGitHooks()
  record('git-hooks', level, detail)
}

// ===== agent symlinks 状态 =====
// 校验跨客户端适配软链（contextSymlinks）与 .agents/skills/*：
// 严格基于当前工作树 root，不读取脚本所在主仓。
function agentSymlinksCheck() {
  const broken = []
  for (const { path: linkRelPath, target } of contextSymlinks) {
    const absolute = path.join(root, linkRelPath)
    let stat
    try {
      stat = fs.lstatSync(absolute)
    } catch {
      broken.push(`missing symlink ${linkRelPath} (expected -> ${target})`)
      continue
    }
    if (!stat.isSymbolicLink()) {
      broken.push(`${linkRelPath} must be a symlink to ${target}`)
      continue
    }
    const actualTarget = fs.readlinkSync(absolute)
    if (actualTarget !== target) {
      broken.push(`${linkRelPath} targets ${actualTarget}, expected ${target}`)
      continue
    }
    if (!fs.existsSync(absolute)) {
      broken.push(`${linkRelPath} -> ${target} points to missing target`)
    }
  }

  const skillsDir = path.join(root, '.agents', 'skills')
  let skillEntries = []
  try {
    if (!fs.statSync(skillsDir).isDirectory()) {
      broken.push('.agents/skills must be a directory')
    } else {
      skillEntries = fs.readdirSync(skillsDir).filter(name => !name.startsWith('.'))
    }
  } catch {
    broken.push('missing directory .agents/skills')
  }

  let skillCount = 0
  for (const name of skillEntries) {
    const linkRelPath = `.agents/skills/${name}`
    const entryPath = path.join(skillsDir, name)
    let stat
    try {
      stat = fs.lstatSync(entryPath)
    } catch {
      broken.push(`cannot inspect ${linkRelPath}`)
      continue
    }
    if (!stat.isSymbolicLink()) {
      broken.push(`${linkRelPath} must be a symlink`)
      continue
    }
    let targetStat
    try {
      targetStat = fs.statSync(entryPath)
    } catch {
      broken.push(`${linkRelPath} -> ${fs.readlinkSync(entryPath)} points to missing target`)
      continue
    }
    if (!targetStat.isDirectory()) {
      broken.push(`${linkRelPath} target is not a directory`)
      continue
    }
    try {
      if (!fs.statSync(path.join(entryPath, 'SKILL.md')).isFile()) {
        broken.push(`${linkRelPath}/SKILL.md is not a file`)
        continue
      }
    } catch {
      broken.push(`${linkRelPath} is missing reachable SKILL.md`)
      continue
    }
    skillCount += 1
  }

  if (broken.length === 0) {
    record(
      'agent-symlinks',
      'ok',
      `${contextSymlinks.length} context symlink(s) and ${skillCount} skill symlink(s) resolve`
    )
    return
  }
  record('agent-symlinks', 'fail', `broken agent symlinks:\n  ${broken.join('\n  ')}`)
}

distAudit()
watcherDetection()
turboCacheCheck()
nodeVersionCheck()
nodeModulesCheck()
worktreeResidueCheck()
gitHooksCheck()
agentSymlinksCheck()

if (fix && results.some(result => result.id === 'dist-audit' && result.level === 'fail')) {
  const build = sh('pnpm', ['exec', 'turbo', 'run', 'build', '--force'])
  record(
    'fix-dist',
    build.status === 0 ? 'ok' : 'fail',
    build.status === 0 ? 'rebuilt dist via turbo --force' : `turbo --force failed: ${build.stderr}`
  )
}

const hasFail = results.some(result => result.level === 'fail')
if (asJson) console.log(JSON.stringify(results, null, 2))
else {
  for (const result of results) {
    const marker = result.level === 'ok' ? '✓' : result.level === 'warn' ? '!' : '✗'
    console.log(`${marker} [${result.level}] ${result.id}: ${result.detail}`)
  }
  console.log(
    `\nenv-doctor: ${hasFail ? 'FAIL' : 'PASS'} (${results.filter(r => r.level === 'fail').length} fail / ${results.filter(r => r.level === 'warn').length} warn / ${results.filter(r => r.level === 'ok').length} ok)`
  )
}
process.exitCode = hasFail ? 1 : 0
