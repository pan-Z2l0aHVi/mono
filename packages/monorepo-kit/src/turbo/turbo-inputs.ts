import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { definePlugin, rust } from '@greypan/js-kit'

import { defineExec, type ExecApi } from '../exec/exec'
import { type Chain, type KitCtx, type Run, defineRunner } from '../runner/runner'

import { defineTurbo, type TurboApi } from './turbo'

const { andThen, err, ok } = rust

// 包构建会读包目录之外的输入（工具链生成物、共享配置），它们的缓存键必须同时覆盖这些输入，
// 又不能被文档与测试文件污染。本检查在隔离的 workspace 副本里跑 Turbo 的 `--dry=json`，
// 既不读也不写真实应用的缓存，只看任务哈希。包名、包目录与输入清单都是消费仓库的事实，
// 经 options 传入。

const DEFAULT_TASKS: readonly string[] = ['build', 'test']

export interface TurboInput {
  /** 仓库相对路径 */
  readonly path: string
  /** fixture 里的初始内容 */
  readonly contents: string
  /** 失败信息里用来指认这条输入的名字 */
  readonly label: string
  /** 改动后的内容，必须与初始内容不同 */
  readonly change: string
}

export interface TurboInputsOptions {
  /** fixture 临时目录前缀，也是这条输入清单的名字 */
  readonly name: string
  /** `--filter` 使用的包名 */
  readonly packageName: string
  /** 包目录，仓库相对 */
  readonly packageDir: string
  /** 要校验的 Turbo 任务名列表；省略时默认同时校验 `['build', 'test']` */
  readonly tasks?: readonly string[]
  /** 从真实仓库原样复制进 fixture 的文件（Turbo 配置、模块清单等） */
  readonly copiedFiles: readonly string[]
  /** 改动后必须让每个目标任务失效的文件 */
  readonly requiredInputs: readonly TurboInput[]
  /** 改动后不得让任何目标任务失效的文件 */
  readonly ignoredInputs: readonly TurboInput[]
}

function writeFixture(root: string, relativePath: string, contents: string): void {
  const absolutePath = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true })
  fs.writeFileSync(absolutePath, contents)
}

/**
 * Turbo 输入覆盖面判定，链上以 `turbo: ` 起头归因。dry-run 的退出码、输出形状与任务缺席
 * 都是判定失败而不是崩检，所以逐条转成 `Err` 返回。
 */
export const defineTurboInputs = (options: TurboInputsOptions): Chain => {
  const { name, packageName, packageDir, tasks = DEFAULT_TASKS, copiedFiles, requiredInputs, ignoredInputs } = options

  return defineRunner()
    .use(defineExec())
    .use(defineTurbo())
    .use(
      definePlugin<{ run: Run }, KitCtx & { run: Run } & ExecApi & TurboApi>(ctx => ({
        run: () =>
          andThen(ctx.run(), async () => {
            if (tasks.length === 0) return err('turbo: tasks must not be empty')

            const turboCli = ctx.cli()
            if (!fs.existsSync(turboCli))
              return err(`turbo: Turbo executable not found at ${turboCli}; install workspace dependencies first`)

            const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`))

            try {
              writeFixture(
                fixtureRoot,
                'package.json',
                JSON.stringify({ name: 'turbo-fixture', private: true, packageManager: 'pnpm@12.31.0' })
              )
              writeFixture(fixtureRoot, 'pnpm-workspace.yaml', `packages:\n  - ${packageDir}\n`)
              writeFixture(
                fixtureRoot,
                'pnpm-lock.yaml',
                `lockfileVersion: '9.0'\nsettings:\n  autoInstallPeers: true\n  excludeLinksFromLockfile: false\nimporters:\n  .: {}\n  ${packageDir}: {}\n`
              )
              for (const file of copiedFiles) {
                const destination = path.join(fixtureRoot, file)
                fs.mkdirSync(path.dirname(destination), { recursive: true })
                fs.copyFileSync(path.join(ctx.root, file), destination)
              }
              const scripts = Object.fromEntries(tasks.map(task => [task, `echo ${task}`]))
              writeFixture(
                fixtureRoot,
                `${packageDir}/package.json`,
                JSON.stringify({
                  name: packageName,
                  private: true,
                  scripts
                })
              )
              for (const input of [...requiredInputs, ...ignoredInputs]) {
                writeFixture(fixtureRoot, input.path, input.contents)
              }

              const fixtureEnv = {
                ...ctx.env,
                TURBO_CACHE_DIR: path.join(fixtureRoot, '.turbo'),
                TURBO_TELEMETRY_DISABLED: '1'
              }

              function hashes(): rust.Result<readonly string[], string> {
                const result = ctx.exec(
                  process.execPath,
                  [turboCli, 'run', ...tasks, `--filter=${packageName}`, '--dry=json'],
                  { cwd: fixtureRoot, env: fixtureEnv, stdio: 'pipe' }
                )
                if (!result.ok)
                  return err(`turbo: turbo ${tasks.join(' ')} dry-run failed: ${ctx.failureEvidence(result)}`)
                let output: { tasks?: Array<{ taskId: string; hash: string }> }
                try {
                  output = JSON.parse(result.stdout) as { tasks?: Array<{ taskId: string; hash: string }> }
                } catch {
                  return err(`turbo: turbo ${tasks.join(' ')} dry-run printed no JSON`)
                }
                const values: string[] = []
                for (const task of tasks) {
                  const target = (output.tasks ?? []).find(item => item.taskId === `${packageName}#${task}`)
                  if (!target) return err(`turbo: turbo dry-run must contain ${packageName}#${task}`)
                  values.push(target.hash)
                }
                return ok(values)
              }

              const baseline = hashes()
              if (!baseline.ok) return err(baseline.error)
              const baselineHashes = baseline.value

              function checkInputs(
                inputs: readonly TurboInput[],
                expectInvalidate: boolean
              ): rust.Result<undefined, string> {
                for (const input of inputs) {
                  writeFixture(fixtureRoot, input.path, input.change)
                  try {
                    const after = hashes()
                    if (!after.ok) return err(after.error)
                    for (const [index, task] of tasks.entries()) {
                      const unchanged = after.value[index] === baselineHashes[index]
                      if (expectInvalidate ? unchanged : !unchanged) {
                        return err(
                          `turbo: ${input.label} ${expectInvalidate ? 'must invalidate' : 'must not invalidate'} ${task}`
                        )
                      }
                    }
                  } finally {
                    writeFixture(fixtureRoot, input.path, input.contents)
                  }
                }
                return ok(undefined)
              }

              const requiredCheck = checkInputs(requiredInputs, true)
              if (!requiredCheck.ok) return err(requiredCheck.error)

              const ignoredCheck = checkInputs(ignoredInputs, false)
              if (!ignoredCheck.ok) return err(ignoredCheck.error)

              return ok(undefined)
            } finally {
              fs.rmSync(fixtureRoot, { recursive: true, force: true })
            }
          })
      }))
    )
}
