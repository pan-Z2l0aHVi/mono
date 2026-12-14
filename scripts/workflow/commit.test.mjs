import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const repoRoot = path.resolve(import.meta.dirname, '../..')
const commitScript = path.join(repoRoot, 'scripts', 'workflow', 'commit.sh')
const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'greypan-commit-fixture-'))

const baseEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: '1'
}
for (const name of ['HUSKY', 'VP_GIT_HOOKS', 'VITE_GIT_HOOKS']) {
  delete baseEnv[name]
}

function run(command, args, options = {}) {
  const { env = {}, ...spawnOptions } = options
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    ...spawnOptions,
    env: { ...baseEnv, ...env }
  })
  assert.notEqual(result.status, null, `${command} did not run: ${result.error?.message ?? ''}`)
  return result
}

function assertSuccess(result, label) {
  assert.equal(result.status, 0, `${label} failed (${result.status}): ${result.stderr}`)
}

function initRepo(root) {
  fs.mkdirSync(root, { recursive: true })
  assertSuccess(run('git', ['-C', root, 'init', '-b', 'main']), 'fixture git init')
  assertSuccess(run('git', ['-C', root, 'config', 'user.name', 'Fixture']), 'fixture user.name')
  assertSuccess(run('git', ['-C', root, 'config', 'user.email', 'fixture@example.invalid']), 'fixture user.email')
  assertSuccess(run('git', ['-C', root, 'config', 'commit.gpgsign', 'false']), 'fixture gpgsign')
  fs.mkdirSync(path.join(root, '.vite-hooks'), { recursive: true })
  fs.writeFileSync(path.join(root, '.vite-hooks', 'commit-msg'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  fs.writeFileSync(path.join(root, '.vite-hooks', 'pre-commit'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  fs.writeFileSync(path.join(root, 'initial.txt'), 'init\n')
  assertSuccess(run('git', ['-C', root, 'add', '.']), 'fixture stage initial')
  assertSuccess(run('git', ['-C', root, 'commit', '--no-verify', '-m', 'chore(root): init']), 'fixture initial commit')
}

function stageChange(root, filename, content) {
  const target = path.join(root, filename)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, content)
  assertSuccess(run('git', ['-C', root, 'add', filename]), `stage ${filename}`)
}

try {
  const repo = path.join(fixtureRoot, 'repo')
  initRepo(repo)
  const runCommit = (args, options = {}) => run('/bin/bash', [commitScript, ...args], { cwd: repo, ...options })

  // 0. --help 正常输出用法并退出 0
  const helpResult = runCommit(['--help'])
  assertSuccess(helpResult, '--help usage')
  assert.match(helpResult.stdout, /用法:/)

  // 1. --dry 预览格式（含多 scope 与多行 -b）
  const dryResult = runCommit([
    'fix',
    'web-ui,js-kit',
    'handle edge case',
    '-b',
    'First body line',
    '-b',
    'Second body line',
    '--dry'
  ])
  assertSuccess(dryResult, 'dry-run preview')
  assert.match(dryResult.stderr, /fix\(web-ui,js-kit\): handle edge case/)
  assert.match(dryResult.stderr, /First body line/)
  assert.match(dryResult.stderr, /Second body line/)
  assert.match(dryResult.stderr, /dry-run/)

  // 2. 末尾孤立 -b 必须友好报错，不能触发 unbound variable
  const missingBodyVal = runCommit(['feat', 'root', 'test subject', '--dry', '-b'])
  assert.equal(missingBodyVal.status, 1, 'trailing -b without value must exit 1')
  assert.match(missingBodyVal.stderr, /-b 选项缺少参数值/)
  assert.doesNotMatch(missingBodyVal.stderr, /unbound variable/)

  // 3. 未知选项（包括 --no-verify / --dry-run / --amend）必须被拒绝
  for (const unknownFlag of ['--no-verify', '--dry-run', '--amend']) {
    const res = runCommit(['feat', 'root', 'test subject', unknownFlag])
    assert.equal(res.status, 1, `unknown flag ${unknownFlag} must exit 1`)
    assert.match(res.stderr, /未知选项/)
  }

  // 4. 多余位置参数必须被拒绝
  const extraArg = runCommit(['feat', 'root', 'subject', 'unexpected-extra', '--dry'])
  assert.equal(extraArg.status, 1, 'extra positional argument must exit 1')
  assert.match(extraArg.stderr, /多余的位置参数/)

  // 5. 缺少必填参数必须退出 1
  const missingArgs = runCommit(['feat', 'root'])
  assert.equal(missingArgs.status, 1, 'missing subject must exit 1')

  // 6. stash 泄漏守卫：工作区存在未暂存删除时必须阻断
  fs.unlinkSync(path.join(repo, 'initial.txt'))
  const leakedRes = runCommit(['feat', 'root', 'should block', '--dry'])
  assert.equal(leakedRes.status, 1, 'unstaged deletion must trigger stash leak guard')
  assert.match(leakedRes.stderr, /stash 泄漏/)
  assertSuccess(run('git', ['-C', repo, 'checkout', '--', 'initial.txt']), 'restore initial.txt')

  // 7. 缺失 hook dispatcher 时必须阻断（exit 2）
  assertSuccess(run('git', ['-C', repo, 'config', 'core.hooksPath', '.vite-hooks/_']), 'set relative hooksPath')
  stageChange(repo, 'a.txt', 'a\n')
  const missingHooksRes = runCommit(['chore', 'root', 'blocked by missing hooks'])
  assert.equal(missingHooksRes.status, 2, 'missing hook dispatchers must exit 2')
  assert.match(missingHooksRes.stderr, /缺少可执行 Git hook dispatcher/)

  // 8. 显式禁用语义（VP_GIT_HOOKS=0、vp.hooks.disabled=true、core.hooksPath=/dev/null）跳过 dispatcher 检查
  const envDisabledRes = runCommit(['chore', 'root', 'commit with env disabled'], {
    env: { VP_GIT_HOOKS: '0' }
  })
  assertSuccess(envDisabledRes, 'commit when VP_GIT_HOOKS=0')

  stageChange(repo, 'b.txt', 'b\n')
  assertSuccess(run('git', ['-C', repo, 'config', 'vp.hooks.disabled', 'true']), 'enable vp.hooks.disabled')
  const configDisabledRes = runCommit(['chore', 'root', 'commit with config disabled'])
  assertSuccess(configDisabledRes, 'commit when vp.hooks.disabled=true')
  assertSuccess(run('git', ['-C', repo, 'config', '--unset', 'vp.hooks.disabled']), 'unset vp.hooks.disabled')

  stageChange(repo, 'c.txt', 'c\n')
  assertSuccess(run('git', ['-C', repo, 'config', 'core.hooksPath', '/dev/null']), 'set hooksPath=/dev/null')
  const devNullRes = runCommit(['chore', 'root', 'commit with dev null hooks'])
  assertSuccess(devNullRes, 'commit when core.hooksPath=/dev/null')

  // 9. 子目录调用 + 相对 core.hooksPath + 已安装可执行 dispatcher 正常提交
  assertSuccess(run('git', ['-C', repo, 'config', 'core.hooksPath', '.vite-hooks/_']), 'restore relative hooksPath')
  const hooksDir = path.join(repo, '.vite-hooks', '_')
  fs.mkdirSync(hooksDir, { recursive: true })
  fs.writeFileSync(path.join(hooksDir, 'commit-msg'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  fs.writeFileSync(path.join(hooksDir, 'pre-commit'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })

  const subDir = path.join(repo, 'packages', 'sub')
  stageChange(repo, 'packages/sub/file.txt', 'hello\n')
  const subDirCommit = runCommit(['feat', 'sub', 'commit from subdir', '-b', 'Body line'], { cwd: subDir })
  assertSuccess(subDirCommit, 'commit from subdirectory with relative hooksPath')
  const logOut = run('git', ['-C', repo, 'log', '-1', '--format=%B'])
  assertSuccess(logOut, 'read latest commit message')
  assert.equal(logOut.stdout.trim(), 'feat(sub): commit from subdir\n\nBody line')
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true })
}

console.log('scripts/workflow/commit.test.mjs: all assertions passed')
