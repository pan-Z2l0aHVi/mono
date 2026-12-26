import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  buildCone,
  compareCone,
  computeAppsCone,
  dependencySyncPlan,
  filterKeptRootDirs,
  isDirInCone,
  isMainWorktreeDirs,
  isPathInCone,
  listDirtyOutsideCone,
  listHiddenApps,
  normalizeAppName,
  normalizeConePath,
  parseArgs,
  parsePorcelainZ,
  resolveAppTargets
} from './sparse-checkout.mjs'

// 被测脚本是 apps-sparse-checkout 的自包含内置脚本（只依赖 Node 内置模块），测试与它同住 skill 目录。
// 执行端是根 `test-scripts` 的全仓 glob（`*.test.mjs`，tracked-only）。前半段测纯函数，
// 后半段在真实主仓 + linked worktree 临时仓里（无 turbo，带假 pnpm）跑完整动作、护栏拦截与失败回滚。

// --- parseArgs ---

assert.deepEqual(parseArgs(['--app', 'react-web-ui-demo']), {
  action: 'app',
  json: false,
  dryRun: false,
  allowDirty: false,
  apps: ['react-web-ui-demo']
})
assert.deepEqual(parseArgs(['--app', 'interweave', 'react-web-ui-demo', '--allow-dirty', '--dry-run', '--json']), {
  action: 'app',
  json: true,
  dryRun: true,
  allowDirty: true,
  apps: ['interweave', 'react-web-ui-demo']
})
assert.deepEqual(parseArgs(['--app', 'a', '--app=b']), {
  action: 'app',
  json: false,
  dryRun: false,
  allowDirty: false,
  apps: ['a', 'b']
})
assert.deepEqual(parseArgs(['--app', 'a', '--check', '--json']), {
  action: 'check',
  json: true,
  dryRun: false,
  allowDirty: false,
  apps: ['a']
})
assert.deepEqual(parseArgs(['--status']), { action: 'status', json: false })
assert.deepEqual(parseArgs(['--restore', '--json']), { action: 'restore', json: true })
assert.equal(parseArgs(['--help']).action, 'help')
assert.equal(parseArgs(['-h']).action, 'help')

assert.throws(() => parseArgs([]), /missing action/)
assert.throws(() => parseArgs(['--allow-dirty']), /missing action/)
assert.throws(() => parseArgs(['--app']), /--app requires at least one app directory name/)
assert.throws(() => parseArgs(['--app', '--json']), /--app requires at least one app directory name/)
assert.throws(() => parseArgs(['--app=']), /--app requires at least one app directory name/)
assert.throws(() => parseArgs(['react-web-ui-demo']), /unexpected positional argument/)
assert.throws(() => parseArgs(['--check']), /--check requires --app/)
assert.throws(() => parseArgs(['--status', '--restore']), /conflicting actions/)
assert.throws(() => parseArgs(['--status', '--app', 'a']), /--app cannot be combined with --status/)
assert.throws(() => parseArgs(['--restore', '--check']), /--check cannot be combined with --restore/)
assert.throws(() => parseArgs(['--restore', '--dry-run']), /--dry-run cannot be combined with --restore/)
assert.throws(() => parseArgs(['--status', '--dry-run']), /--dry-run cannot be combined with --status/)
assert.throws(() => parseArgs(['--status', '--allow-dirty']), /--allow-dirty cannot be combined with --status/)
assert.throws(() => parseArgs(['--restore', '--allow-dirty']), /--allow-dirty cannot be combined with --restore/)
assert.throws(() => parseArgs(['--app', 'a', '--check', '--dry-run']), /--dry-run cannot be combined with --check/)
assert.throws(() => parseArgs(['--app', 'a', '--check', '--allow-dirty']), /--allow-dirty cannot be combined with --check/)
assert.throws(() => parseArgs(['--nope']), /unknown argument/)

// --- isMainWorktreeDirs ---

assert.equal(isMainWorktreeDirs('/repo/.git', '/repo/.git'), true)
assert.equal(isMainWorktreeDirs('/repo/.git/', '/repo/.git'), true)
assert.equal(isMainWorktreeDirs('/repo/.git/worktrees/wt-1', '/repo/.git'), false)

// --- normalizeAppName & resolveAppTargets ---

assert.equal(normalizeAppName('interweave'), 'interweave')
assert.equal(normalizeAppName('  react-web-ui-demo  '), 'react-web-ui-demo')
assert.throws(() => normalizeAppName(''), /must not be empty/)
assert.throws(() => normalizeAppName('.'), /invalid app directory name/)
assert.throws(() => normalizeAppName('..'), /invalid app directory name/)
assert.throws(() => normalizeAppName('apps/interweave'), /invalid app directory name/)
assert.throws(() => normalizeAppName('./interweave'), /invalid app directory name/)
assert.throws(() => normalizeAppName('interweave/'), /invalid app directory name/)
assert.throws(() => normalizeAppName('interweave/frontend'), /invalid app directory name/)
assert.throws(() => normalizeAppName('../packages'), /invalid app directory name/)
assert.throws(() => normalizeAppName('a\\b'), /invalid app directory name/)

assert.deepEqual(
  resolveAppTargets(['interweave', 'react-web-ui-demo', 'interweave'], ['interweave', 'react-web-ui-demo', 'vue-web-ui-demo']),
  ['interweave', 'react-web-ui-demo']
)
assert.throws(() => resolveAppTargets(['missing-app'], ['interweave']), /unknown app directory under apps\/: missing-app/)
assert.throws(
  () => resolveAppTargets(['anything'], []),
  error => /unknown app directory under apps\/: anything/.test(error.message) && /known apps:\n  \(none\)/.test(error.detail)
)

// glob: `*` / `?` 按 apps/ 直接子目录名匹配，结果去重并与显式名合并，零匹配报错。
const globApps = ['interweave', 'interweave-demo', 'official-website', 'vue-web-ui-demo', 'react-web-ui-demo']
assert.deepEqual(resolveAppTargets(['interweave*'], globApps), ['interweave', 'interweave-demo'])
assert.deepEqual(resolveAppTargets(['*-web-ui-demo'], globApps), ['vue-web-ui-demo', 'react-web-ui-demo'])
assert.deepEqual(resolveAppTargets(['interweave?demo'], globApps), ['interweave-demo'])
assert.deepEqual(resolveAppTargets(['interweave*', 'interweave-demo', 'official-website'], globApps), [
  'interweave',
  'interweave-demo',
  'official-website'
])
// `.` 不是通配符，按精确名分支处理。
assert.throws(() => resolveAppTargets(['interweave.demo'], globApps), /unknown app directory under apps\/: interweave\.demo/)
// 通配模式中的正则元字符按字面匹配：不转义 `.` 时 `interweave.demo*` 会误匹配 interweave-demo。
assert.throws(() => resolveAppTargets(['interweave.demo*'], globApps), /app pattern matches no directory under apps\//)
assert.throws(() => resolveAppTargets(['zzz*'], globApps), /app pattern matches no directory under apps\/: zzz\*/)
assert.throws(() => resolveAppTargets(['*/x'], globApps), /invalid app directory name/)

// --- normalizeConePath, filterKeptRootDirs & computeAppsCone ---

assert.equal(normalizeConePath('packages/web-ui'), 'packages/web-ui')
assert.equal(normalizeConePath('./packages/web-ui/'), 'packages/web-ui')
assert.equal(normalizeConePath('  docs  '), 'docs')
assert.throws(() => normalizeConePath('./'), /repo-relative/)
assert.throws(() => normalizeConePath('.'), /repo-relative/)
assert.throws(() => normalizeConePath(''), /empty path/)
assert.throws(() => normalizeConePath('/abs'), /repo-relative/)
assert.throws(() => normalizeConePath('a/../b'), /stay inside/)
assert.throws(() => normalizeConePath('a/./b'), /stay inside/)

assert.deepEqual(
  filterKeptRootDirs(['.agents', '.github', 'apps', 'docs', 'packages', 'scripts', 'skills']),
  ['.agents', '.github', 'docs', 'packages', 'scripts', 'skills']
)
assert.deepEqual(
  computeAppsCone(['apps', 'docs', 'packages', 'scripts', 'skills'], ['react-web-ui-demo']),
  ['apps/react-web-ui-demo', 'docs', 'packages', 'scripts', 'skills']
)
assert.deepEqual(buildCone(['b', 'a', 'b', './a/']), ['a', 'b'])

const cone = ['apps/react-demo', 'packages']
assert.equal(isPathInCone('turbo.json', cone), true)
assert.equal(isPathInCone('packages/web-ui/src/index.ts', cone), true)
assert.equal(isPathInCone('apps/react-demo/src/main.ts', cone), true)
assert.equal(isPathInCone('apps/vue-demo/src/main.ts', cone), false)
assert.equal(isPathInCone('apps/react-demo-extra/x.ts', cone), false)
assert.equal(isDirInCone('packages', ['apps/react-demo', 'skills']), false)
assert.equal(isDirInCone('packages', cone), true)
assert.equal(isDirInCone('skills/apps-sparse-checkout', ['apps/react-demo', 'packages']), false)

// --- compareCone ---

assert.deepEqual(compareCone(['apps/a', 'packages'], ['packages', 'apps/a', 'apps/a']), {
  matches: true,
  current: ['apps/a', 'packages'],
  expected: ['apps/a', 'packages'],
  missing: [],
  extra: []
})
assert.equal(compareCone(['./apps/a/'], ['apps/a']).matches, true)
assert.deepEqual(compareCone(['apps/a'], ['apps/a', 'packages']).missing, ['packages'])
assert.deepEqual(compareCone(['apps/a', 'apps/b'], ['apps/a']).extra, ['apps/b'])

// --- git status --porcelain -z & helpers ---

assert.deepEqual(parsePorcelainZ(' M apps/a/file.ts\0?? docs/new.md\0R  apps/b/renamed.ts\0apps/b/old.ts\0'), [
  'apps/a/file.ts',
  'docs/new.md',
  'apps/b/renamed.ts',
  'apps/b/old.ts'
])
assert.deepEqual(
  parsePorcelainZ('R  apps/a/new.md\0README.md\0M  apps/other/a.ts\0C  apps/a/copy.md\0CHANGELOG.md\0??  leading.txt \0'),
  ['apps/a/new.md', 'README.md', 'apps/other/a.ts', 'apps/a/copy.md', 'CHANGELOG.md', ' leading.txt ']
)
assert.deepEqual(parsePorcelainZ('R  apps/a/new.md\0\0bad\0'), ['apps/a/new.md'])
assert.deepEqual(parsePorcelainZ(''), [])
assert.deepEqual(
  listDirtyOutsideCone(
    parsePorcelainZ('R  apps/react-demo/moved.ts\0apps/vue-demo/orig.ts\0'),
    ['apps/react-demo', 'docs', 'packages']
  ),
  ['apps/vue-demo/orig.ts']
)
assert.deepEqual(listHiddenApps(['interweave', 'react-demo', 'vue-demo'], ['react-demo']), ['interweave', 'vue-demo'])

// --- 依赖同步计划 ---

assert.deepEqual(dependencySyncPlan({ hasWorkspaceFile: true, pnpmAvailable: true }), { mode: 'sync' })
assert.deepEqual(dependencySyncPlan({ hasWorkspaceFile: false, pnpmAvailable: true }), {
  mode: 'skip',
  reason: 'no pnpm-workspace.yaml at the repository root'
})
assert.deepEqual(dependencySyncPlan({ hasWorkspaceFile: true, pnpmAvailable: false }), {
  mode: 'skip',
  reason: 'pnpm is not available on PATH'
})

// --- 集成：真实主仓 + linked worktree（无 turbo，仅假 pnpm） ---

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apps-sparse-checkout-'))
const mainRepo = path.join(tmpRoot, 'main-repo')
const linkedRepo = path.join(tmpRoot, 'linked-wt')
const binDir = path.join(tmpRoot, 'bin')
const pnpmMarker = path.join(tmpRoot, 'pnpm-install.log')
const gitConfigFile = path.join(tmpRoot, 'gitconfig')
const mainScriptPath = path.join(mainRepo, 'skills/apps-sparse-checkout/sparse-checkout.mjs')
const linkedScriptPath = path.join(linkedRepo, 'skills/apps-sparse-checkout/sparse-checkout.mjs')
const linkedSymlinkPath = path.join(linkedRepo, '.agents/skills/apps-sparse-checkout/sparse-checkout.mjs')

const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: gitConfigFile,
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  FAKE_PNPM_MARKER: pnpmMarker,
  PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ''}`
}
for (const key of [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_COMMON_DIR',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_CEILING_DIRECTORIES',
  'GIT_PREFIX'
]) {
  delete env[key]
}

function writeRepoFile(root, relativePath, content) {
  const file = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

function gitIn(cwd, args) {
  return spawnSync('git', args, { cwd, encoding: 'utf8', env })
}

function gitCheckedIn(cwd, args) {
  const result = gitIn(cwd, args)
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`)
  return result.stdout
}

function currentConeIn(cwd) {
  const result = gitIn(cwd, ['sparse-checkout', 'list'])
  if (result.status === 0) {
    return result.stdout
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
      .sort()
  }
  assert.match(result.stderr, /not sparse/i)
  return null
}

function readRawSparseListIn(cwd) {
  const result = gitIn(cwd, ['sparse-checkout', 'list'])
  assert.equal(result.status, 0, result.stderr)
  return result.stdout
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
}

function runCliIn(cwd, args, { script = null, viaSymlink = false, customEnv = env } = {}) {
  const targetScript =
    script ?? (cwd === mainRepo ? mainScriptPath : viaSymlink ? linkedSymlinkPath : linkedScriptPath)
  return spawnSync(process.execPath, [targetScript, ...args], {
    cwd,
    encoding: 'utf8',
    env: customEnv
  })
}

const fakePnpm = [
  '#!/usr/bin/env node',
  "const fs = require('node:fs')",
  "const { spawnSync } = require('node:child_process')",
  'const args = process.argv.slice(2)',
  "if (args[0] === '--version') {",
  "  console.log('12.4.0-fake')",
  '  process.exit(0)',
  '}',
  "if (args[0] === 'install') {",
  '  if (process.env.FAKE_PNPM_TOUCH_LOCK) {',
  "    fs.writeFileSync(process.env.FAKE_PNPM_TOUCH_LOCK, 'lock\\n')",
  '  }',
  "  if (process.env.FAKE_PNPM_FAIL_INSTALL === '1') {",
  "    console.error('fake pnpm: frozen install failed')",
  '    process.exit(1)',
  '  }',
  '  const marker = process.env.FAKE_PNPM_MARKER',
  "  const state = spawnSync('git', ['sparse-checkout', 'list'], { encoding: 'utf8' }).status === 0 ? 'sparse' : 'full'",
  "  if (marker) fs.appendFileSync(marker, args.join(' ') + ' ' + state + '\\n')",
  '  process.exit(0)',
  '}',
  "console.error('unexpected pnpm args: ' + args.join(' '))",
  'process.exit(1)'
].join('\n')

try {
  fs.mkdirSync(binDir, { recursive: true })
  fs.writeFileSync(gitConfigFile, '')
  fs.writeFileSync(pnpmMarker, '')
  fs.writeFileSync(path.join(binDir, 'pnpm'), fakePnpm, { mode: 0o755 })

  fs.mkdirSync(mainRepo, { recursive: true })
  gitCheckedIn(mainRepo, ['-c', 'init.defaultBranch=main', 'init'])
  writeRepoFile(mainRepo, 'package.json', '{"name":"fixture","private":true}\n')
  writeRepoFile(mainRepo, 'turbo.json', '{"tasks":{}}\n')
  writeRepoFile(mainRepo, 'pnpm-workspace.yaml', 'packages:\n  - apps/**\n  - packages/**\n')
  writeRepoFile(mainRepo, 'docs/guide.md', '# guide\n')
  writeRepoFile(mainRepo, 'scripts/check.sh', '#!/bin/sh\necho ok\n')
  writeRepoFile(mainRepo, 'apps/interweave/main.go', 'package main\n')
  writeRepoFile(mainRepo, 'apps/interweave/frontend/src/index.ts', 'export const iw = 1\n')
  writeRepoFile(mainRepo, 'apps/react-web-ui-demo/src/index.js', 'export const react = 1\n')
  writeRepoFile(mainRepo, 'apps/vue-web-ui-demo/src/index.js', 'export const vue = 1\n')
  writeRepoFile(mainRepo, 'packages/lib/src/index.js', 'export const lib = 1\n')
  writeRepoFile(mainRepo, 'packages/tool/src/index.js', 'export const tool = 1\n')
  fs.mkdirSync(path.dirname(mainScriptPath), { recursive: true })
  fs.copyFileSync(fileURLToPath(new URL('./sparse-checkout.mjs', import.meta.url)), mainScriptPath)
  gitCheckedIn(mainRepo, ['add', '.'])
  gitCheckedIn(mainRepo, ['-c', 'user.name=Sparse Test', '-c', 'user.email=sparse@example.com', 'commit', '-m', 'init'])

  // 创建真实 linked worktree 并在其内建立 .agents/skills 软链。
  gitCheckedIn(mainRepo, ['worktree', 'add', '-b', 'wt-test', linkedRepo])
  fs.mkdirSync(path.dirname(path.join(linkedRepo, '.agents/skills/apps-sparse-checkout')), { recursive: true })
  fs.symlinkSync('../../skills/apps-sparse-checkout', path.join(linkedRepo, '.agents/skills/apps-sparse-checkout'), 'dir')

  assert.equal(currentConeIn(mainRepo), null, 'main worktree starts full')
  assert.equal(currentConeIn(linkedRepo), null, 'linked worktree starts full')

  const expectedReact = ['apps/react-web-ui-demo', 'docs', 'packages', 'scripts', 'skills']
  const expectedVue = ['apps/vue-web-ui-demo', 'docs', 'packages', 'scripts', 'skills']
  const expectedInterweave = ['apps/interweave', 'docs', 'packages', 'scripts', 'skills']

  // --- 共享主 worktree 强拦截（负向无副作用断言） ---

  const mainStatus = runCliIn(mainRepo, ['--status', '--json'])
  assert.equal(mainStatus.status, 0, mainStatus.stderr)
  assert.equal(JSON.parse(mainStatus.stdout).worktree, 'main')

  const mainDryRun = runCliIn(mainRepo, ['--app', 'react-web-ui-demo', '--dry-run', '--json'])
  assert.equal(mainDryRun.status, 0, mainDryRun.stderr)
  const mainDryReport = JSON.parse(mainDryRun.stdout)
  assert.equal(mainDryReport.worktree, 'main')
  assert.match(mainDryReport.warnings.join('\n'), /shared main worktree/)

  const mainCheck = runCliIn(mainRepo, ['--app', 'react-web-ui-demo', '--check', '--json'])
  assert.equal(mainCheck.status, 1)
  assert.equal(JSON.parse(mainCheck.stdout).worktree, 'main')

  // 即使主 worktree 存在脏文件且传 --allow-dirty，也必须优先报主 worktree 拦截且无任何副作用。
  writeRepoFile(mainRepo, 'apps/vue-web-ui-demo/main-dirty.txt', 'dirty\n')
  const mainRefused = runCliIn(mainRepo, ['--app', 'react-web-ui-demo', '--allow-dirty'])
  assert.equal(mainRefused.status, 1)
  assert.match(mainRefused.stderr, /refusing to enable sparse checkout in the shared main worktree/)
  assert.equal(currentConeIn(mainRepo), null)
  assert.notEqual(gitIn(mainRepo, ['config', '--bool', '--get', 'core.sparseCheckout']).stdout.trim(), 'true')
  assert.equal(fs.existsSync(path.join(mainRepo, '.git/info/sparse-checkout')), false)
  assert.equal(fs.existsSync(path.join(mainRepo, 'apps/vue-web-ui-demo/src/index.js')), true)
  fs.rmSync(path.join(mainRepo, 'apps/vue-web-ui-demo/main-dirty.txt'))

  // 通过 symlink 访问主 worktree 同样识别为 main 并拒绝 --app。
  const mainRepoLink = path.join(tmpRoot, 'main-repo-link')
  fs.symlinkSync(mainRepo, mainRepoLink, 'dir')
  const mainLinkRefused = runCliIn(mainRepoLink, ['--app', 'react-web-ui-demo'], { script: mainScriptPath })
  assert.equal(mainLinkRefused.status, 1)
  assert.match(mainLinkRefused.stderr, /refusing to enable sparse checkout in the shared main worktree/)

  // 主 worktree 的 --restore 仍允许运行（全树时 no-op exit 0）。
  assert.equal(runCliIn(mainRepo, ['--restore', '--json']).status, 0)

  // --- 以下在真实 linked worktree 执行完整契约 ---

  // --help 输出用法并 exit 0。
  const help = runCliIn(linkedRepo, ['--help'])
  assert.equal(help.status, 0, help.stderr)
  assert.match(help.stdout, /--app <dir-name>\.\.\./)
  assert.match(help.stdout, /--allow-dirty/)

  // 经 .agents/skills 软链调用并收缩到 react-web-ui-demo：packages/ 与根目录全部全量保留，主 worktree 不受影响。
  const first = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo', '--json'], { viaSymlink: true })
  assert.equal(first.status, 0, first.stderr)
  const firstReport = JSON.parse(first.stdout)
  assert.equal(firstReport.worktree, 'linked')
  assert.equal(firstReport.allowDirty, false)
  assert.deepEqual(firstReport.apps, ['react-web-ui-demo'])
  assert.deepEqual(firstReport.knownApps, ['interweave', 'react-web-ui-demo', 'vue-web-ui-demo'])
  assert.deepEqual(firstReport.hiddenApps, ['interweave', 'vue-web-ui-demo'])
  assert.deepEqual(firstReport.rootEntries, ['docs', 'packages', 'scripts', 'skills'])
  assert.deepEqual(firstReport.cone, expectedReact)
  assert.equal(firstReport.dependencies.status, 'synced')
  assert.deepEqual(currentConeIn(linkedRepo), expectedReact)
  assert.equal(currentConeIn(mainRepo), null, 'main worktree remains full')
  assert.equal(fs.existsSync(path.join(mainRepo, 'apps/vue-web-ui-demo/src/index.js')), true)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/react-web-ui-demo/src/index.js')), true)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/vue-web-ui-demo/src/index.js')), false)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/interweave/frontend/src/index.ts')), false)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'packages/lib/src/index.js')), true)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'packages/tool/src/index.js')), true)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'docs/guide.md')), true)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'scripts/check.sh')), true)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'turbo.json')), true)
  assert.deepEqual(fs.readFileSync(pnpmMarker, 'utf8').trim().split('\n'), ['install --frozen-lockfile sparse'])

  // 已稀疏态下直接调用 --app 幂等切换目标 App，无需先 --restore 或额外 flag。
  const switched = runCliIn(linkedRepo, ['--app', 'vue-web-ui-demo', '--json'])
  assert.equal(switched.status, 0, switched.stderr)
  assert.deepEqual(currentConeIn(linkedRepo), expectedVue)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/vue-web-ui-demo/src/index.js')), true)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/react-web-ui-demo/src/index.js')), false)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'packages/lib/src/index.js')), true)

  // 重复调用相同 --app 幂等通过。
  const idempotent = runCliIn(linkedRepo, ['--app', 'vue-web-ui-demo', '--json'])
  assert.equal(idempotent.status, 0, idempotent.stderr)
  assert.deepEqual(currentConeIn(linkedRepo), expectedVue)

  // 切换到含嵌套前端的 interweave：保留 apps/interweave 整棵子树。
  const interweave = runCliIn(linkedRepo, ['--app', 'interweave', '--json'])
  assert.equal(interweave.status, 0, interweave.stderr)
  assert.deepEqual(currentConeIn(linkedRepo), expectedInterweave)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/interweave/main.go')), true)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/interweave/frontend/src/index.ts')), true)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/vue-web-ui-demo/src/index.js')), false)

  // --status 只读报告当前状态。
  const status = runCliIn(linkedRepo, ['--status', '--json'])
  assert.equal(status.status, 0, status.stderr)
  const statusReport = JSON.parse(status.stdout)
  assert.equal(statusReport.worktree, 'linked')
  assert.equal(statusReport.sparse, true)
  assert.equal(statusReport.coneMode, 'cone')
  assert.deepEqual(statusReport.visibleApps, ['interweave'])
  assert.deepEqual(statusReport.hiddenApps, ['react-web-ui-demo', 'vue-web-ui-demo'])
  assert.deepEqual(statusReport.cone, expectedInterweave)

  // 稀疏态下校验错误或路径穿越：exit 2，stderr 带 apps-sparse-checkout: 前缀，原 cone 保持不变。
  const badTarget = runCliIn(linkedRepo, ['--app', 'nonexistent'])
  assert.equal(badTarget.status, 2)
  assert.match(badTarget.stderr, /^apps-sparse-checkout: unknown app directory under apps\/: nonexistent/)
  assert.deepEqual(currentConeIn(linkedRepo), expectedInterweave)

  const traversal = runCliIn(linkedRepo, ['--app', '../packages'])
  assert.equal(traversal.status, 2)
  assert.match(traversal.stderr, /^apps-sparse-checkout: invalid app directory name/)
  assert.deepEqual(currentConeIn(linkedRepo), expectedInterweave)

  // --check 在稀疏态下校验一致（0）与漂移（1），且不触发 install。
  const installsBeforeCheck = fs.readFileSync(pnpmMarker, 'utf8')
  const checkOk = runCliIn(linkedRepo, ['--app', 'interweave', '--check', '--json'])
  assert.equal(checkOk.status, 0, checkOk.stderr)
  assert.equal(JSON.parse(checkOk.stdout).matches, true)
  const checkDrift = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo', '--check', '--json'])
  assert.equal(checkDrift.status, 1)
  const driftReport = JSON.parse(checkDrift.stdout)
  assert.equal(driftReport.matches, false)
  assert.deepEqual(driftReport.missing, ['apps/react-web-ui-demo'])
  assert.deepEqual(driftReport.extra, ['apps/interweave'])
  assert.equal(fs.readFileSync(pnpmMarker, 'utf8'), installsBeforeCheck)

  // --dry-run 在稀疏态和全树下都能预览，不修改工作区也不跑 install。
  const drySparse = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo', '--dry-run', '--json'])
  assert.equal(drySparse.status, 0, drySparse.stderr)
  const drySparseReport = JSON.parse(drySparse.stdout)
  assert.equal(drySparseReport.worktree, 'linked')
  assert.equal(drySparseReport.dryRun, true)
  assert.equal(drySparseReport.allowDirty, false)
  assert.deepEqual(drySparseReport.cone, expectedReact)
  assert.equal(drySparseReport.dependencies.status, 'would-sync')
  assert.deepEqual(currentConeIn(linkedRepo), expectedInterweave)
  assert.equal(fs.readFileSync(pnpmMarker, 'utf8'), installsBeforeCheck)

  // --- cone 外未提交改动默认阻断（untracked / staged / cross-cone git mv）+ --allow-dirty ---

  // 1) untracked 脏文件默认阻断，不改 cone 也不跑 install；加 --allow-dirty 才放行并保留告警。
  writeRepoFile(linkedRepo, 'apps/interweave/scratch.txt', 'draft\n')
  const installsBeforeDirtyBlock = fs.readFileSync(pnpmMarker, 'utf8')
  const dirtyBlocked = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo'])
  assert.equal(dirtyBlocked.status, 1)
  assert.match(dirtyBlocked.stderr, /refusing to narrow sparse checkout: 1 uncommitted file\(s\) outside the target cone/)
  assert.match(dirtyBlocked.stderr, /apps\/interweave\/scratch\.txt/)
  assert.deepEqual(currentConeIn(linkedRepo), expectedInterweave)
  assert.equal(fs.readFileSync(pnpmMarker, 'utf8'), installsBeforeDirtyBlock)

  const dirtyAllowed = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo', '--allow-dirty', '--json'])
  assert.equal(dirtyAllowed.status, 0, dirtyAllowed.stderr)
  const dirtyAllowedReport = JSON.parse(dirtyAllowed.stdout)
  assert.equal(dirtyAllowedReport.allowDirty, true)
  assert.deepEqual(dirtyAllowedReport.dirtyOutsideCone, ['apps/interweave/scratch.txt'])
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/interweave/scratch.txt')), true)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/interweave/main.go')), false)
  fs.rmSync(path.join(linkedRepo, 'apps/interweave/scratch.txt'))

  // --restore 恢复全树并执行 pnpm install --frozen-lockfile。
  const installsBeforeRestore = fs.readFileSync(pnpmMarker, 'utf8').trim().split('\n').length
  const restored = runCliIn(linkedRepo, ['--restore', '--json'])
  assert.equal(restored.status, 0, restored.stderr)
  const restoreReport = JSON.parse(restored.stdout)
  assert.equal(restoreReport.worktree, 'linked')
  assert.equal(restoreReport.sparse, false)
  assert.deepEqual(restoreReport.previousCone, expectedReact)
  assert.equal(restoreReport.dependencies.status, 'synced')
  assert.equal(currentConeIn(linkedRepo), null)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/interweave/main.go')), true)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/vue-web-ui-demo/src/index.js')), true)
  const allInstalls = fs.readFileSync(pnpmMarker, 'utf8').trim().split('\n')
  assert.equal(allInstalls.length, installsBeforeRestore + 1)
  assert.equal(allInstalls.at(-1), 'install --frozen-lockfile full')

  // 已全树时再次 --restore 是幂等 no-op，不再重复 install。
  const noopRestore = runCliIn(linkedRepo, ['--restore', '--json'])
  assert.equal(noopRestore.status, 0, noopRestore.stderr)
  const noopRestoreReport = JSON.parse(noopRestore.stdout)
  assert.equal(noopRestoreReport.worktree, 'linked')
  assert.deepEqual(noopRestoreReport.previousCone, [])
  assert.equal(fs.readFileSync(pnpmMarker, 'utf8').trim().split('\n').length, allInstalls.length)

  // 2) staged 修改在 cone 外：默认阻断。
  writeRepoFile(linkedRepo, 'apps/interweave/main.go', 'package main // modified\n')
  gitCheckedIn(linkedRepo, ['add', 'apps/interweave/main.go'])
  const stagedBlocked = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo'])
  assert.equal(stagedBlocked.status, 1)
  assert.match(stagedBlocked.stderr, /apps\/interweave\/main\.go/)
  assert.equal(currentConeIn(linkedRepo), null)
  gitCheckedIn(linkedRepo, ['reset', '--hard', 'HEAD'])

  // 3) 跨 cone git mv：原路径在 cone 外，默认阻断。
  gitCheckedIn(linkedRepo, ['mv', 'apps/vue-web-ui-demo/src/index.js', 'apps/react-web-ui-demo/src/moved.js'])
  const mvBlocked = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo'])
  assert.equal(mvBlocked.status, 1)
  assert.match(mvBlocked.stderr, /apps\/vue-web-ui-demo\/src\/index\.js/)
  assert.equal(currentConeIn(linkedRepo), null)
  gitCheckedIn(linkedRepo, ['reset', '--hard', 'HEAD'])

  // 4) 仅目标 cone 内存在未提交改动时，无需 --allow-dirty 即可正常收缩。
  writeRepoFile(linkedRepo, 'apps/react-web-ui-demo/inside-dirty.txt', 'ok\n')
  const insideDirtyOk = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo', '--json'])
  assert.equal(insideDirtyOk.status, 0, insideDirtyOk.stderr)
  assert.deepEqual(JSON.parse(insideDirtyOk.stdout).dirtyOutsideCone, [])
  fs.rmSync(path.join(linkedRepo, 'apps/react-web-ui-demo/inside-dirty.txt'))
  assert.equal(runCliIn(linkedRepo, ['--restore']).status, 0)

  // 多选所有 App 时告警不会隐藏任何 App。
  const allApps = runCliIn(linkedRepo, ['--app', 'interweave', 'react-web-ui-demo', 'vue-web-ui-demo', '--json'])
  assert.equal(allApps.status, 0, allApps.stderr)
  const allAppsReport = JSON.parse(allApps.stdout)
  assert.deepEqual(allAppsReport.hiddenApps, [])
  assert.match(allAppsReport.warnings.join('\n'), /no app would be hidden/)
  assert.equal(runCliIn(linkedRepo, ['--restore']).status, 0)

  // --- packages/ 被隐藏时的 --status 告警 ---

  gitCheckedIn(linkedRepo, ['sparse-checkout', 'set', '--cone', 'apps/react-web-ui-demo', 'skills'])
  const hiddenPkgStatus = runCliIn(linkedRepo, ['--status', '--json'])
  assert.equal(hiddenPkgStatus.status, 0, hiddenPkgStatus.stderr)
  assert.match(JSON.parse(hiddenPkgStatus.stdout).warnings.join('\n'), /packages\/ is hidden/)
  assert.equal(runCliIn(linkedRepo, ['--restore']).status, 0)

  // --- 非 cone 稀疏态：诊断、带脏切 cone 阻断、含 ! 规则回滚、空规则回滚、回滚失败 ---

  gitCheckedIn(linkedRepo, ['sparse-checkout', 'init', '--no-cone'])
  const setNonCone = spawnSync('git', ['sparse-checkout', 'set', '--no-cone', '--stdin'], {
    cwd: linkedRepo,
    encoding: 'utf8',
    env,
    input: '/*\n!apps/vue-web-ui-demo/\n'
  })
  assert.equal(setNonCone.status, 0, setNonCone.stderr)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/vue-web-ui-demo/src/index.js')), false)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/interweave/main.go')), true)

  const nonConeStatus = runCliIn(linkedRepo, ['--status', '--json'])
  assert.equal(nonConeStatus.status, 0, nonConeStatus.stderr)
  const nonConeStatusReport = JSON.parse(nonConeStatus.stdout)
  assert.equal(nonConeStatusReport.coneMode, 'non-cone')
  assert.deepEqual(nonConeStatusReport.dirtyOutsideCone, [])
  assert.match(nonConeStatusReport.warnings.join('\n'), /dirtyOutsideCone is not evaluated in non-cone mode/)

  // non-cone 态下存在目标 cone 外脏文件时，--app 仍按 targetCone 阻断。
  writeRepoFile(linkedRepo, 'apps/interweave/non-cone-dirty.txt', 'dirty\n')
  const nonConeDirtyBlocked = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo'])
  assert.equal(nonConeDirtyBlocked.status, 1)
  assert.match(nonConeDirtyBlocked.stderr, /apps\/interweave\/non-cone-dirty\.txt/)
  fs.rmSync(path.join(linkedRepo, 'apps/interweave/non-cone-dirty.txt'))

  const nonConeCheck = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo', '--check', '--json'])
  assert.equal(nonConeCheck.status, 1)
  assert.equal(JSON.parse(nonConeCheck.stdout).matches, false)

  // 含 ! 否定规则的 non-cone 起步失败：必须保真回滚为 non-cone 且规则与磁盘可见性不变。
  env.FAKE_PNPM_FAIL_INSTALL = '1'
  const failFromNonCone = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo'])
  assert.equal(failFromNonCone.status, 1)
  assert.match(failFromNonCone.stderr, /note: previous non-cone sparse rules restored/)
  assert.equal(gitIn(linkedRepo, ['config', '--bool', '--get', 'core.sparseCheckoutCone']).stdout.trim(), 'false')
  assert.deepEqual(readRawSparseListIn(linkedRepo), ['/*', '!apps/vue-web-ui-demo/'])
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/vue-web-ui-demo/src/index.js')), false)
  assert.equal(fs.existsSync(path.join(linkedRepo, 'apps/interweave/main.go')), true)

  // 回滚本身失败（存在 <gitDir>/index.lock）：必须报 could not be restored，绝不误报 restored。
  const linkedGitDir = fs.realpathSync(
    path.resolve(linkedRepo, gitCheckedIn(linkedRepo, ['rev-parse', '--git-dir']).trim())
  )
  const indexLockPath = path.join(linkedGitDir, 'index.lock')
  env.FAKE_PNPM_TOUCH_LOCK = indexLockPath
  try {
    const rollbackFailed = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo'])
    assert.equal(rollbackFailed.status, 1)
    assert.match(rollbackFailed.stderr, /note: the previous worktree state could not be restored:/)
    assert.doesNotMatch(rollbackFailed.stderr, /previous non-cone sparse rules restored/)
  } finally {
    delete env.FAKE_PNPM_TOUCH_LOCK
    fs.rmSync(indexLockPath, { force: true })
  }

  // 空规则集（patterns.length === 0）的 non-cone 起步失败：必须清空规则文件，不残留失败的 cone 规则。
  delete env.FAKE_PNPM_FAIL_INSTALL
  const setEmptyNonCone = spawnSync('git', ['sparse-checkout', 'set', '--no-cone', '--stdin'], {
    cwd: linkedRepo,
    encoding: 'utf8',
    env,
    input: ''
  })
  assert.equal(setEmptyNonCone.status, 0, setEmptyNonCone.stderr)
  assert.deepEqual(readRawSparseListIn(linkedRepo), [])
  assert.equal(fs.existsSync(path.join(linkedRepo, 'pnpm-workspace.yaml')), false)

  // 空 non-cone 隐藏根级 pnpm-workspace.yaml 时，--dry-run 仍应预测 would-sync 并包含 pnpm 命令。
  const dryFromEmptyNonCone = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo', '--dry-run', '--json'], {
    script: mainScriptPath
  })
  assert.equal(dryFromEmptyNonCone.status, 0, dryFromEmptyNonCone.stderr)
  const dryFromEmptyNonConeReport = JSON.parse(dryFromEmptyNonCone.stdout)
  assert.equal(dryFromEmptyNonConeReport.dependencies.status, 'would-sync')
  assert.equal(
    dryFromEmptyNonConeReport.commands.some(cmd => cmd[0] === 'pnpm' && cmd.includes('--frozen-lockfile')),
    true
  )

  env.FAKE_PNPM_FAIL_INSTALL = '1'
  const failFromEmptyNonCone = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo'], { script: mainScriptPath })
  assert.equal(failFromEmptyNonCone.status, 1)
  assert.match(failFromEmptyNonCone.stderr, /note: previous non-cone sparse rules restored/)
  assert.equal(gitIn(linkedRepo, ['config', '--bool', '--get', 'core.sparseCheckoutCone']).stdout.trim(), 'false')
  assert.deepEqual(readRawSparseListIn(linkedRepo), [])
  delete env.FAKE_PNPM_FAIL_INSTALL

  assert.equal(runCliIn(linkedRepo, ['--app', 'react-web-ui-demo'], { script: mainScriptPath }).status, 0, '--app repairs non-cone back to cone mode')
  assert.equal(runCliIn(linkedRepo, ['--restore']).status, 0)

  // --- 依赖同步失败回滚：全树起步回全树，稀疏起步恢复原 cone；--restore 保持全树并提示依赖可能陈旧 ---

  env.FAKE_PNPM_FAIL_INSTALL = '1'
  const failFromFull = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo'])
  assert.equal(failFromFull.status, 1)
  assert.match(failFromFull.stderr, /^apps-sparse-checkout: pnpm install --frozen-lockfile failed/)
  assert.match(failFromFull.stderr, /sparse checkout disabled; the worktree is full/)
  assert.equal(currentConeIn(linkedRepo), null)

  delete env.FAKE_PNPM_FAIL_INSTALL
  assert.equal(runCliIn(linkedRepo, ['--app', 'react-web-ui-demo']).status, 0)
  env.FAKE_PNPM_FAIL_INSTALL = '1'
  const failFromSparse = runCliIn(linkedRepo, ['--app', 'vue-web-ui-demo'])
  assert.equal(failFromSparse.status, 1)
  assert.match(failFromSparse.stderr, /note: previous sparse cone restored/)
  assert.deepEqual(currentConeIn(linkedRepo), expectedReact)

  const failOnRestore = runCliIn(linkedRepo, ['--restore'])
  assert.equal(failOnRestore.status, 1)
  assert.match(failOnRestore.stderr, /note: sparse checkout disabled; the worktree is full/)
  assert.match(failOnRestore.stderr, /dependencies may be stale; run pnpm install --frozen-lockfile/)
  assert.equal(currentConeIn(linkedRepo), null)
  delete env.FAKE_PNPM_FAIL_INSTALL

  // --- 依赖跳过分支：缺少 pnpm-workspace.yaml（--app 与 --restore）+ pnpm 不在 PATH ---

  const workspaceFile = path.join(linkedRepo, 'pnpm-workspace.yaml')
  fs.renameSync(workspaceFile, `${workspaceFile}.bak`)
  const installsBeforeSkip = fs.readFileSync(pnpmMarker, 'utf8')
  const skipped = runCliIn(linkedRepo, ['--app', 'vue-web-ui-demo', '--allow-dirty', '--json'])
  assert.equal(skipped.status, 0, skipped.stderr)
  const skippedReport = JSON.parse(skipped.stdout)
  assert.deepEqual(skippedReport.dependencies, {
    status: 'skipped',
    reason: 'no pnpm-workspace.yaml at the repository root'
  })
  assert.match(skippedReport.warnings.join('\n'), /dependencies were not synced/)
  assert.equal(fs.readFileSync(pnpmMarker, 'utf8'), installsBeforeSkip)

  const skippedRestore = runCliIn(linkedRepo, ['--restore', '--json'])
  assert.equal(skippedRestore.status, 0, skippedRestore.stderr)
  const skippedRestoreReport = JSON.parse(skippedRestore.stdout)
  assert.deepEqual(skippedRestoreReport.dependencies, {
    status: 'skipped',
    reason: 'no pnpm-workspace.yaml at the repository root'
  })
  assert.match(skippedRestoreReport.warnings.join('\n'), /dependencies were not synced/)
  fs.renameSync(`${workspaceFile}.bak`, workspaceFile)

  // pnpm 不在 PATH：构造仅包含 git 所在目录的最小 PATH（且确认其中无 pnpm）。
  const gitBinPath = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim()
  const gitOnlyDir = path.join(tmpRoot, 'git-only-bin')
  fs.mkdirSync(gitOnlyDir, { recursive: true })
  fs.symlinkSync(gitBinPath, path.join(gitOnlyDir, 'git'))
  const noPnpmEnv = { ...env, PATH: gitOnlyDir }
  const noPnpmRun = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo', '--json'], { customEnv: noPnpmEnv })
  assert.equal(noPnpmRun.status, 0, noPnpmRun.stderr)
  assert.deepEqual(JSON.parse(noPnpmRun.stdout).dependencies, {
    status: 'skipped',
    reason: 'pnpm is not available on PATH'
  })
  assert.equal(runCliIn(linkedRepo, ['--restore']).status, 0)

  // --- 防自藏护栏：脚本位于即将被隐藏的 apps/<dir>/ 中时拒绝隐藏自身 ---

  const hiddenSkillScript = path.join(linkedRepo, 'apps/vue-web-ui-demo/self-hide-sparse.mjs')
  fs.copyFileSync(linkedScriptPath, hiddenSkillScript)
  try {
    const selfHide = runCliIn(linkedRepo, ['--app', 'react-web-ui-demo', '--allow-dirty'], {
      script: hiddenSkillScript
    })
    assert.equal(selfHide.status, 1)
    assert.match(selfHide.stderr, /the computed cone would hide this skill \(apps\/vue-web-ui-demo\)/)
    assert.equal(currentConeIn(linkedRepo), null)
  } finally {
    fs.rmSync(hiddenSkillScript, { force: true })
  }
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
}

console.log('skills/apps-sparse-checkout/sparse-checkout.test.mjs: all assertions passed')
