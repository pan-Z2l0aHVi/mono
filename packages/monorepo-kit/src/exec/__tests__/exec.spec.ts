import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { it } from 'vite-plus/test'

import { commandOutput, defineExec, exec, failureEvidence } from '../exec'

it('exec', () => {
  assert.equal(
    commandOutput({ ok: false, status: 3, stdout: 'partial output', stderr: 'Error: boom\n' }),
    'partial output\nError: boom',
    'stdout 与 stderr 必须分行，拼在一起会造出一个不存在的字符串'
  )
  assert.equal(commandOutput({ ok: false, stdout: '', stderr: 'Error: boom\n' }), 'Error: boom')
  assert.equal(commandOutput({ ok: false, stdout: 'only stdout', stderr: '' }), 'only stdout')

  // spawn 失败时 Node 给的是 status: null、两路输出 undefined；归一后才能用 `=== undefined`
  // 判「命令起不来」，否则报出 `exit null` 这种不存在的退出码。
  const spawnFailure = exec('definitely-not-an-installed-command-greypan', [])
  assert.equal(spawnFailure.ok, false)
  assert.equal(spawnFailure.status, undefined)
  assert.match(failureEvidence(spawnFailure), /could not be launched/)
})

it('defineExec 的 options.env 补进注入环境，而不是整份替换', () => {
  const made = defineExec().make({
    root: process.cwd(),
    env: { PATH: process.env.PATH ?? '', INJECTED: 'from-ctx' }
  })
  const result = made.exec(
    process.execPath,
    ['-e', 'process.stdout.write(process.env.INJECTED + "/" + process.env.EXTRA)'],
    { env: { EXTRA: 'from-options' } }
  )

  assert.equal(result.ok, true, `command failed: ${commandOutput(result)}`)
  assert.equal(result.stdout, 'from-ctx/from-options')
})

it('默认隔离捕获 stderr，不向父进程泄漏且失败时写入 ExecResult.stderr', () => {
  // 在独立子进程中调用 exec() 并显式监听其 OS 级 stderr（fd 2）：
  // 若 exec() 未设 stdio: ['ignore', 'pipe', 'pipe']，孙进程会直接继承 fd 2 把标记写到此处并触发断言失败。
  // 注：探针直接经 Node 原生 TS 类型剥离加载 ../exec.ts，前提是 exec.ts 仅含可擦除 TS 语法且上游 @greypan/js-kit 已构建。
  const execModuleUrl = pathToFileURL(path.resolve(import.meta.dirname, '../exec.ts')).href
  const probe = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      [
        `import { exec } from ${JSON.stringify(execModuleUrl)}`,
        `const okRes = exec(process.execPath, ['-e', 'process.stderr.write("quiet-ok-stderr"); process.stdout.write("ok")'])`,
        `const failRes = exec(process.execPath, ['-e', 'process.stderr.write("captured-failure-stderr\\\\n"); process.exit(2)'])`,
        `process.stdout.write(JSON.stringify({ okRes, failRes }))`
      ].join('\n')
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  )

  assert.equal(
    probe.status,
    0,
    `probe 进程加载或执行失败（请核对上游构建产物与 TS 语法，status=${probe.status}）: ${probe.stderr}`
  )
  assert.doesNotMatch(probe.stderr, /quiet-ok-stderr|captured-failure-stderr/, '子进程 stderr 不得经 fd 2 泄漏到父进程')
  assert.match(probe.stdout, /^\{/, `probe stdout 非预期 JSON（stdout=${probe.stdout}, stderr=${probe.stderr}）`)

  const { okRes, failRes } = JSON.parse(probe.stdout) as {
    okRes: ReturnType<typeof exec>
    failRes: ReturnType<typeof exec>
  }
  assert.equal(okRes.ok, true)
  assert.equal(okRes.stdout, 'ok')
  assert.equal(okRes.stderr, undefined)

  assert.equal(failRes.ok, false)
  assert.equal(failRes.status, 2)
  assert.match(failRes.stderr ?? '', /captured-failure-stderr/)
  assert.match(failureEvidence(failRes), /captured-failure-stderr/)
})
