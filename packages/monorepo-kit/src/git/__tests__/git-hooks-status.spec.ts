import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterAll, describe, it } from 'vite-plus/test'

import { defineGitHooksStatus } from '../git-hooks-status'

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'git-hooks-status-'))

const required = ['commit-msg', 'pre-commit']
const gitHooks = defineGitHooksStatus({
  required,
  installHint:
    'Run `node scripts/maintenance/install-git-hooks.mjs` directly; a plain `pnpm install` only runs prepare when the lockfile or node_modules change (`pnpm install --force` also works). When core.hooksPath points outside .vite-hooks, vp config leaves that path alone and only the installer repairs it.'
})
// 能力插件不进链：env 挂在 make 上（它会 spawn git 读配置），所以留一条进程环境里的 PATH；
// 但三个 hook 开关键必须抠掉，否则开发者 shell 里的 HUSKY=0 会让 inspect 一律早退成 ok。
// 关闭与否只由 inspect 的 env 入参决定。
const hookSwitches = ['HUSKY', 'VP_GIT_HOOKS', 'VITE_GIT_HOOKS']
const globalConfig = path.join(fixtureRoot, 'gitconfig')
fs.writeFileSync(globalConfig, '')

// 隔离变量必须落进被测代码的那份 env：`make({ env })` 起 git 子进程时不继承后来才写进
// process.env 的值，只写全局等于没隔离（开发者 ~/.gitconfig 里的 vp.hooks.disabled 仍会生效）。
// helper 与被测代码共用这一份显式环境，两边才跑在同一套 Git 配置下，也不污染进程环境。
const isolatedGitEnv: NodeJS.ProcessEnv = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !hookSwitches.includes(name) && !name.startsWith('GIT_CONFIG_'))
  ),
  GIT_CONFIG_GLOBAL: globalConfig,
  GIT_CONFIG_NOSYSTEM: '1',
  HOME: path.join(fixtureRoot, 'home'),
  XDG_CONFIG_HOME: path.join(fixtureRoot, 'xdg')
}
const inspect = (repo: string, env: NodeJS.ProcessEnv = {}) =>
  gitHooks.make({ root: repo, env: { ...isolatedGitEnv, ...env } }).inspectGitHooks()

function git(repo: string, args: readonly string[]): string {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8', env: isolatedGitEnv })
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`)
  return result.stdout.trim()
}

function initRepo(name: string): string {
  const repo = path.join(fixtureRoot, name)
  fs.mkdirSync(repo)
  git(repo, ['init', '--quiet'])
  return repo
}

function installHooks(hooksDir: string, names: readonly string[], mode = 0o755): void {
  fs.mkdirSync(hooksDir, { recursive: true })
  for (const name of names) {
    fs.writeFileSync(path.join(hooksDir, name), '#!/bin/sh\nexit 0\n')
    fs.chmodSync(path.join(hooksDir, name), mode)
  }
}

describe('git-hooks-status', () => {
  it('fails when hooks directory itself does not exist', () => {
    // 目录本身不存在：两条都 missing，并且修复命令要先给直接安装器，因为普通 pnpm install 在
    // 依赖已就绪时不会重跑 prepare。
    const missingRepo = initRepo('missing')
    const missingHooks = path.join(fixtureRoot, 'missing-hooks')
    git(missingRepo, ['config', 'core.hooksPath', missingHooks])
    const missing = inspect(missingRepo)
    assert.equal(missing.level, 'fail')
    assert.match(missing.detail, /commit-msg \(missing\)/)
    assert.match(missing.detail, /pre-commit \(missing\)/)
    assert.match(missing.detail, /hooks directory itself does not exist/)
    assert.match(missing.detail, /node scripts\/maintenance\/install-git-hooks\.mjs/)
    assert.match(missing.detail, /pnpm install --force/)
  })

  it('names only the missing hook when partially installed', () => {
    // 只缺一个 hook：fail 必须点名缺的那个，而不是笼统报两项。
    const partialRepo = initRepo('partial')
    const partialHooks = path.join(fixtureRoot, 'partial-hooks')
    installHooks(partialHooks, ['commit-msg'])
    git(partialRepo, ['config', 'core.hooksPath', partialHooks])
    const partial = inspect(partialRepo)
    assert.equal(partial.level, 'fail')
    assert.match(partial.detail, /pre-commit \(missing\)/)
    assert.doesNotMatch(partial.detail, /commit-msg \(missing\)/)
  })

  // 内容在但丢失执行位；Windows 上 X_OK 等价于 F_OK，跳过该分支。
  it.skipIf(process.platform === 'win32')('fails when hooks exist but are not executable', () => {
    const notExecutableRepo = initRepo('notExecutable')
    const notExecutableHooks = path.join(fixtureRoot, 'notExecutable-hooks')
    installHooks(notExecutableHooks, ['commit-msg', 'pre-commit'], 0o644)
    git(notExecutableRepo, ['config', 'core.hooksPath', notExecutableHooks])
    const notExecutableResult = inspect(notExecutableRepo)
    assert.equal(notExecutableResult.level, 'fail')
    assert.match(notExecutableResult.detail, /commit-msg \(not executable\)/)
    assert.match(notExecutableResult.detail, /pre-commit \(not executable\)/)
  })

  it('resolves relative core.hooksPath against repository root', () => {
    const relativeRepo = initRepo('relative')
    const relativeHooks = path.join(relativeRepo, 'hook-dir')
    installHooks(relativeHooks, ['commit-msg', 'pre-commit'])
    git(relativeRepo, ['config', 'core.hooksPath', 'hook-dir'])
    const relative = inspect(relativeRepo)
    assert.equal(relative.level, 'ok')
    assert.match(relative.detail, /installed and executable at .*hook-dir/)
  })

  it('reports ok when core.hooksPath is /dev/null', () => {
    const devNullRepo = initRepo('dev-null')
    git(devNullRepo, ['config', 'core.hooksPath', '/dev/null'])
    const result = inspect(devNullRepo)
    assert.equal(result.level, 'ok')
    assert.match(result.detail, /core\.hooksPath=\/dev\/null/)
  })

  it('reports ok when disabled by local vp.hooks.disabled preference', () => {
    const preferenceRepo = initRepo('preference')
    git(preferenceRepo, ['config', 'core.hooksPath', path.join(fixtureRoot, 'preference-hooks')])
    git(preferenceRepo, ['config', 'vp.hooks.disabled', 'true'])
    const preference = inspect(preferenceRepo)
    assert.equal(preference.level, 'ok')
    assert.match(preference.detail, /disabled by the local Vite\+ preference/)
  })

  it('reports ok when disabled by hook switch environment variables', () => {
    const environmentRepo = initRepo('environment')
    git(environmentRepo, ['config', 'core.hooksPath', path.join(fixtureRoot, 'environment-hooks')])
    for (const name of ['HUSKY', 'VP_GIT_HOOKS', 'VITE_GIT_HOOKS']) {
      const environment = inspect(environmentRepo, { [name]: '0' })
      assert.equal(environment.level, 'ok', `${name}=0 must disable the check`)
      assert.match(environment.detail, /disabled by the environment/)
    }
  })

  it('fails when a hook path is occupied by a directory', () => {
    const directoryRepo = initRepo('directory')
    const directoryHooks = path.join(fixtureRoot, 'directory-hooks')
    installHooks(directoryHooks, ['pre-commit'])
    fs.mkdirSync(path.join(directoryHooks, 'commit-msg'))
    git(directoryRepo, ['config', 'core.hooksPath', directoryHooks])
    const directory = inspect(directoryRepo)
    assert.equal(directory.level, 'fail')
    assert.match(directory.detail, /commit-msg \(not a file\)/)
  })

  it('fails cleanly with ELOOP when a hook is a symlink loop', () => {
    // hook 自己是一个循环符号链接：stat 抛 ELOOP，必须落成 fail 诊断而不是把异常抛给调用方。
    // throwIfNoEntry 只吃掉 ENOENT/ENOTDIR，ELOOP 与 EACCES 仍会抛；这里用 ELOOP 是因为 CI 可能以 root 跑，权限位拦不住它。
    const loopRepo = initRepo('loop')
    const loopHooks = path.join(fixtureRoot, 'loop-hooks')
    installHooks(loopHooks, ['commit-msg'])
    fs.symlinkSync(path.join(loopHooks, 'pre-commit'), path.join(loopHooks, 'pre-commit'))
    git(loopRepo, ['config', 'core.hooksPath', loopHooks])
    const loop = inspect(loopRepo)
    assert.equal(loop.level, 'fail')
    assert.match(loop.detail, /pre-commit \(ELOOP\)/)
    assert.doesNotMatch(loop.detail, /commit-msg \(/)
  })

  it('warns on invalid boolean value for vp.hooks.disabled', () => {
    const invalidRepo = initRepo('invalid')
    git(invalidRepo, ['config', 'core.hooksPath', path.join(fixtureRoot, 'invalid-hooks')])
    git(invalidRepo, ['config', 'vp.hooks.disabled', 'maybe'])
    const invalid = inspect(invalidRepo)
    assert.equal(invalid.level, 'warn')
    assert.match(invalid.detail, /cannot read vp\.hooks\.disabled/)
  })
})

// process.env 从未被改写，无需恢复；只收掉夹具目录。
afterAll(() => {
  fs.rmSync(fixtureRoot, { recursive: true, force: true })
})
