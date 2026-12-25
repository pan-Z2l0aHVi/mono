import fs from 'node:fs'
import path from 'node:path'

import { definePlugin, rust } from '@greypan/js-kit'
import { minimatch } from 'minimatch'

import { defineGit, type GitApi } from '../git/git'
import { type Chain, type KitCtx, type Run, defineRunner } from '../runner/runner'
import { errorMessage } from '../shared/errors'
import { byCodeUnit } from '../shared/order'
import { listPnpmWorkspaceManifests, readPnpmWorkspacePatterns } from '../workspace/workspace'

import { defineTurbo, type TurboApi } from './turbo'

const { andThen, err, ok } = rust

// Turbo cache 的正确性依赖：
// 1. 根配置：test 先跑依赖包的 build，build 缓存恢复 dist/**，且 test inputs 不显式把 gitignored 的 dist 拉进 key；
// 2. 包级配置：覆写数组若含 `$TURBO_EXTENDS$` 须仅位于首位；build.env 不得静默丢弃根 `CI` 隔离；
//    test.dependsOn 不得丢弃 `^build`；test.inputs 不得正向匹配 `dist/**` 或退化为无排除项的裸 `["$TURBO_DEFAULT$"]`。

const ITEM_SHAPE = /^[\]a-zA-Z0-9_.$^/*?!-]+$/
const TURBO_EXTENDS = '$TURBO_EXTENDS$'
const GLOB_TASK_ARRAY_KEYS = new Set<string>(['inputs', 'outputs'])
const EXTENDABLE_TASK_ARRAY_KEYS = ['env', 'inputs', 'outputs', 'dependsOn', 'passThroughEnv'] as const
const MATCH_OPTIONS = { dot: true } as const

function globToRegExp(glob: string): RegExp {
  let source = '^'
  for (const char of glob) {
    if (char === '*') source += '.*'
    else if (char === '?') source += '.'
    else source += /[\\^$.*+?()[\]{}|]/.test(char) ? `\\${char}` : char
  }
  return new RegExp(`${source}$`)
}

function mayMatchDist(pattern: string): boolean {
  if (pattern === '$TURBO_DEFAULT$' || pattern === TURBO_EXTENDS) return false
  const normalized = pattern.replaceAll('\\', '/').replace(/^\.\//, '')
  if (normalized.startsWith('/')) return true
  return globToRegExp(normalized.split('/')[0]).test('dist')
}

function requireGlobArray(value: unknown, label: string): rust.Result<string[], string> {
  if (!Array.isArray(value)) return err(`turbo: ${label} must be a bracketed array of strings`)
  for (const item of value) {
    if (typeof item !== 'string' || !ITEM_SHAPE.test(item))
      return err(`turbo: ${label}: unsupported pattern item (extended glob syntax is not interpreted): ${String(item)}`)
  }
  return ok(value as string[])
}

function requireStringArray(value: unknown, label: string): rust.Result<string[], string> {
  if (!Array.isArray(value)) return err(`turbo: ${label} must be a bracketed array of strings`)
  for (const item of value) {
    if (typeof item !== 'string' || item.length === 0)
      return err(`turbo: ${label}: expected non-empty string item, got ${String(item)}`)
  }
  return ok(value as string[])
}

function checkExtendsPosition(items: readonly string[], label: string): rust.Result<void, string> {
  const lastIdx = items.lastIndexOf(TURBO_EXTENDS)
  if (lastIdx > 0) {
    return err(
      `turbo: ${label}: "${TURBO_EXTENDS}" must only appear as the first element in the array (found at index ${lastIdx})`
    )
  }
  return ok(undefined)
}

function checkTestInputsNoDist(inputs: readonly string[], label: string): rust.Result<void, string> {
  for (const item of inputs) {
    if (!item.startsWith('!') && mayMatchDist(item)) {
      return err(
        `turbo: ${label}: positive pattern "${item}" may include dist/**; dist is gitignored and must stay out of the test input key`
      )
    }
  }
  return ok(undefined)
}

interface TurboTaskConfig {
  dependsOn?: unknown
  outputs?: unknown
  inputs?: unknown
  env?: unknown
  passThroughEnv?: unknown
}

interface TurboConfig {
  tasks?: Record<string, TurboTaskConfig | undefined>
}

function indexManifests(tracked: readonly string[], patterns: readonly string[]): string[] {
  const positive = patterns.filter(pattern => !pattern.startsWith('!'))
  const excluded = patterns
    .filter(pattern => pattern.startsWith('!'))
    .map(pattern => pattern.slice(1).replace(/\/+$/, ''))
  return tracked.filter(
    file =>
      positive.some(pattern => minimatch(file, `${pattern.replace(/\/+$/, '')}/package.json`, MATCH_OPTIONS)) &&
      !excluded.some(pattern => minimatch(file, `${pattern}/package.json`, MATCH_OPTIONS))
  )
}

function parseJsonOrThrow(source: string, file: string): TurboConfig {
  try {
    return JSON.parse(source) as TurboConfig
  } catch (error) {
    throw new Error(`cannot parse ${file}: ${errorMessage(error)}`, { cause: error })
  }
}

function listPackageTurboConfigs(root: string, git: GitApi): Array<{ file: string; config: TurboConfig }> {
  const wsYaml = path.join(root, 'pnpm-workspace.yaml')
  if (!fs.existsSync(wsYaml)) return []

  const patterns = readPnpmWorkspacePatterns(root)
  const isGitRepo = fs.existsSync(path.join(root, '.git'))

  let packageDirs: string[]
  let trackedSet: Set<string> | undefined
  if (isGitRepo) {
    const tracked = git.trackedFiles()
    trackedSet = new Set(tracked)
    packageDirs = indexManifests(tracked, patterns).map(file => path.posix.dirname(file))
  } else {
    packageDirs = listPnpmWorkspaceManifests(root).map(file =>
      path.dirname(path.relative(root, file)).split(path.sep).join('/')
    )
  }

  const results: Array<{ file: string; config: TurboConfig }> = []
  for (const dir of [...new Set(packageDirs)].sort(byCodeUnit)) {
    const relFile = dir === '.' ? 'turbo.json' : `${dir}/turbo.json`
    if (relFile === 'turbo.json') continue
    const absFile = path.join(root, relFile)
    if (fs.existsSync(absFile)) {
      const source = fs.readFileSync(absFile, 'utf8')
      results.push({ file: relFile, config: parseJsonOrThrow(source, relFile) })
    } else if (trackedSet?.has(relFile) && !fs.existsSync(path.join(root, dir, 'package.json'))) {
      const source = git.indexFile(relFile)
      results.push({ file: relFile, config: parseJsonOrThrow(source, relFile) })
    }
  }
  return results
}

function validatePackageTurboConfig(file: string, config: TurboConfig): rust.Result<void, string> {
  const tasks = config.tasks
  if (!tasks || typeof tasks !== 'object') return ok(undefined)

  const parsedTasks = new Map<string, Partial<Record<(typeof EXTENDABLE_TASK_ARRAY_KEYS)[number], string[]>>>()
  for (const [taskName, taskCfg] of Object.entries(tasks)) {
    if (!taskCfg || typeof taskCfg !== 'object') continue
    const taskArrays: Partial<Record<(typeof EXTENDABLE_TASK_ARRAY_KEYS)[number], string[]>> = {}
    for (const key of EXTENDABLE_TASK_ARRAY_KEYS) {
      const val = taskCfg[key]
      if (val === undefined) continue
      const label = `${file} tasks.${taskName}.${key}`
      const parsed = GLOB_TASK_ARRAY_KEYS.has(key) ? requireGlobArray(val, label) : requireStringArray(val, label)
      if (!parsed.ok) return err(parsed.error)
      const ext = checkExtendsPosition(parsed.value, label)
      if (!ext.ok) return err(ext.error)
      taskArrays[key] = parsed.value
    }
    parsedTasks.set(taskName, taskArrays)
  }

  const buildEnv = parsedTasks.get('build')?.env
  if (buildEnv !== undefined && buildEnv[0] !== TURBO_EXTENDS && !buildEnv.includes('CI')) {
    return err(
      `turbo: ${file} tasks.build.env overrides root env without "${TURBO_EXTENDS}" (at index 0) or "CI"; local/CI build cache isolation would be lost`
    )
  }

  const testTask = parsedTasks.get('test')
  if (testTask) {
    if (
      testTask.dependsOn !== undefined &&
      testTask.dependsOn[0] !== TURBO_EXTENDS &&
      !testTask.dependsOn.includes('^build')
    ) {
      return err(
        `turbo: ${file} tasks.test.dependsOn must start with "${TURBO_EXTENDS}" or include "^build" so upstream build outputs are restored`
      )
    }

    if (testTask.inputs !== undefined) {
      const noDist = checkTestInputsNoDist(testTask.inputs, `${file} tasks.test.inputs`)
      if (!noDist.ok) return err(noDist.error)
      const preservesMdExclusion =
        testTask.inputs[0] === TURBO_EXTENDS ||
        testTask.inputs.includes('!**/*.md') ||
        testTask.inputs.some(item => item.startsWith('!') && item.endsWith('.md'))
      if (!preservesMdExclusion) {
        return err(
          `turbo: ${file} tasks.test.inputs overrides root inputs without "${TURBO_EXTENDS}" (at index 0), "!**/*.md", or explicit "!<doc>.md" prose exclusions`
        )
      }
    }
  }

  return ok(undefined)
}

/**
 * Turbo 缓存形状的判定，链上以 `turbo: ` 起头归因。覆盖根 `turbo.json` 与全部 workspace 包级 `turbo.json`，只核对配置形状，不执行构建。
 */
export const defineTurboCacheInvariant = (): Chain =>
  defineRunner()
    .use(defineTurbo())
    .use(defineGit())
    .use(
      definePlugin<{ run: Run }, KitCtx & { run: Run } & TurboApi & GitApi>(ctx => ({
        run: () =>
          andThen(ctx.run(), async () => {
            const config = ctx.config<TurboConfig>()
            const test = config.tasks?.test
            const build = config.tasks?.build
            if (!test || typeof test !== 'object') return err('turbo: cannot read tasks.test from turbo.json')
            if (!build || typeof build !== 'object') return err('turbo: cannot read tasks.build from turbo.json')

            if (test.dependsOn === undefined)
              return err('turbo: tasks.test.dependsOn is missing; test must run after upstream builds restore dist')
            const dependsOn = requireStringArray(test.dependsOn, 'tasks.test.dependsOn')
            if (!dependsOn.ok) return err(dependsOn.error)
            if (!dependsOn.value.includes('^build'))
              return err(
                'turbo: tasks.test.dependsOn must include "^build" so cached upstream build outputs are restored before the dependent task runs'
              )

            if (build.outputs === undefined)
              return err('turbo: tasks.build.outputs is missing; build must declare its cacheable outputs')
            const outputs = requireGlobArray(build.outputs, 'tasks.build.outputs')
            if (!outputs.ok) return err(outputs.error)
            if (outputs.value.length === 0)
              return err('turbo: tasks.build.outputs must be a non-empty array of strings containing "dist/**"')
            for (const item of outputs.value) {
              if (item.startsWith('!') && mayMatchDist(item.slice(1)))
                return err(
                  `turbo: tasks.build.outputs: negative pattern "${item}" may exclude dist/** after the output was declared; dist must remain recoverable`
                )
            }
            if (!outputs.value.includes('dist/**'))
              return err(
                'turbo: tasks.build.outputs must include "dist/**" so a cached build restores the package dist tree'
              )

            if (test.inputs !== undefined) {
              const inputs = requireGlobArray(test.inputs, 'tasks.test.inputs')
              if (!inputs.ok) return err(inputs.error)
              const noDist = checkTestInputsNoDist(inputs.value, 'tasks.test.inputs')
              if (!noDist.ok) return err(noDist.error)
            }

            const pkgConfigs = listPackageTurboConfigs(ctx.root, ctx)
            for (const { file, config: pkgConfig } of pkgConfigs) {
              const verdict = validatePackageTurboConfig(file, pkgConfig)
              if (!verdict.ok) return err(verdict.error)
            }

            return ok(undefined)
          })
      }))
    )
