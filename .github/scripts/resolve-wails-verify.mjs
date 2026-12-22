import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createActionsRuntime } from './lib/actions-runtime.mjs'
import { RELEASE_BRANCH, matchesWorkflowTriggerPaths, parseWorkflow } from './lib/workflow-topology.mjs'

const WAILS_WORKFLOW_REL_PATH = '.github/workflows/wails-verify.yml'
const HEX_SHA_PATTERN = /^[0-9a-f]{40,64}$/iu

export const ALLOWED_SEMANTIC_FILES = Object.freeze(['package.json', 'turbo.json'])

export const PACKAGE_JSON_PURE_METADATA_KEYS = Object.freeze([
  'description',
  'keywords',
  'author',
  'license',
  'homepage',
  'repository',
  'bugs',
  'funding'
])

export const PACKAGE_JSON_LIFECYCLE_SCRIPTS = Object.freeze([
  'preinstall',
  'install',
  'postinstall',
  'preprepare',
  'prepare',
  'postprepare',
  'pnpm:devPreinstall',
  'prepack',
  'pack',
  'postpack',
  'prepublish',
  'prepublishOnly',
  'publish',
  'postpublish'
])

export const TURBO_JSON_ALLOWED_TOP_KEYS = Object.freeze(['$schema', 'ui'])

export const TURBO_JSON_ALLOWED_NON_BUILD_TASKS = Object.freeze([
  'test',
  'dev',
  '//#check-generated-parity',
  'check-generated',
  'generate:proto'
])

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function deepEqual(left, right) {
  if (Object.is(left, right)) return true
  if (typeof left !== typeof right || left === null || right === null) return false
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    for (let i = 0; i < left.length; i += 1) {
      if (!deepEqual(left[i], right[i])) return false
    }
    return true
  }
  if (!isPlainObject(left) || !isPlainObject(right)) return false
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length) return false
  for (const key of leftKeys) {
    if (!Object.prototype.hasOwnProperty.call(right, key)) return false
    if (!deepEqual(left[key], right[key])) return false
  }
  return true
}

/**
 * 解析 `git cat-file -p HEAD` 输出的原始提交头，提取全部 `parent <sha>` 行。
 * 仅读取第一个空行之前的提交头，避免提交信息正文里的 `parent ...` 误判；
 * 在 `--depth=1` 浅克隆下 `.git/shallow` 会截断 `git rev-list --parents`，但原始 commit 对象仍保留真实 parent 头。
 *
 * @param {string} commitObjectText `git cat-file -p HEAD` 的标准输出。
 * @returns {string[]}
 */
export function parseCommitParents(commitObjectText) {
  const parents = []
  for (const line of String(commitObjectText ?? '').split(/\r?\n/u)) {
    if (line === '') break
    const match = line.match(/^parent ([0-9a-f]{40,64})$/iu)
    if (match) parents.push(match[1].toLowerCase())
  }
  return parents
}

/**
 * 校验根目录 `package.json` 的变更是否完全落在非构建影响白名单内：
 * 仅允许纯元数据字段与非生命周期 `scripts` 变更；其余字段（含依赖、engines、packageManager、type、pnpm、overrides、未知键及生命周期脚本）一律 fail-closed 触发构建。
 *
 * @param {unknown} baseJson
 * @param {unknown} headJson
 * @returns {{ skippable: boolean, reason: string }}
 */
export function evaluateRootPackageJsonDiff(baseJson, headJson) {
  if (!isPlainObject(baseJson) || !isPlainObject(headJson)) {
    return { skippable: false, reason: 'root package.json is not a plain JSON object' }
  }

  const pureMetadataKeys = new Set(PACKAGE_JSON_PURE_METADATA_KEYS)
  const lifecycleScripts = new Set(PACKAGE_JSON_LIFECYCLE_SCRIPTS)
  const topKeys = new Set([...Object.keys(baseJson), ...Object.keys(headJson)])
  for (const key of topKeys) {
    if (deepEqual(baseJson[key], headJson[key])) continue
    if (pureMetadataKeys.has(key)) continue
    if (key === 'scripts') {
      const baseScripts = baseJson.scripts === undefined ? {} : baseJson.scripts
      const headScripts = headJson.scripts === undefined ? {} : headJson.scripts
      if (!isPlainObject(baseScripts) || !isPlainObject(headScripts)) {
        return { skippable: false, reason: 'root package.json scripts is not a plain object' }
      }
      const scriptNames = new Set([...Object.keys(baseScripts), ...Object.keys(headScripts)])
      for (const scriptName of scriptNames) {
        if (deepEqual(baseScripts[scriptName], headScripts[scriptName])) continue
        if (lifecycleScripts.has(scriptName)) {
          return {
            skippable: false,
            reason: `root package.json modified lifecycle script "${scriptName}"`
          }
        }
      }
      continue
    }
    return { skippable: false, reason: `root package.json modified build-sensitive key "${key}"` }
  }

  return { skippable: true, reason: 'root package.json only changed metadata or non-lifecycle scripts' }
}

function normalizeDependsOnTaskNames(entry) {
  if (typeof entry !== 'string') return []
  const trimmed = entry.trim()
  if (!trimmed) return []
  const names = new Set([trimmed])
  const withoutCaret = trimmed.startsWith('^') ? trimmed.slice(1) : trimmed
  if (withoutCaret) names.add(withoutCaret)
  const hashIndex = withoutCaret.indexOf('#')
  if (hashIndex !== -1 && hashIndex + 1 < withoutCaret.length) {
    names.add(withoutCaret.slice(hashIndex + 1))
  }
  return [...names]
}

function collectBuildDependsOn(turboJson, targetSet) {
  if (!isPlainObject(turboJson) || !isPlainObject(turboJson.tasks)) return
  for (const [taskName, taskConfig] of Object.entries(turboJson.tasks)) {
    if (taskName !== 'build' && !taskName.endsWith('#build')) continue
    if (!isPlainObject(taskConfig) || !Array.isArray(taskConfig.dependsOn)) continue
    for (const dep of taskConfig.dependsOn) {
      for (const normalized of normalizeDependsOnTaskNames(dep)) {
        targetSet.add(normalized)
      }
    }
  }
}

function discoverSubpackageTurboConfigs(repoRoot) {
  const configs = []
  const roots = [path.join(repoRoot, 'apps', 'interweave'), path.join(repoRoot, 'packages')]

  const walk = (dir, depth) => {
    if (depth > 3 || !fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'bin' || entry.name === '.git') {
        continue
      }
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1)
      } else if (entry.isFile() && entry.name === 'turbo.json') {
        configs.push(fullPath)
      }
    }
  }

  for (const root of roots) walk(root, 0)
  return configs
}

/**
 * 校验根目录 `turbo.json` 的变更是否完全落在非构建任务白名单内：
 * 仅允许 `$schema`、`ui` 与已知非构建任务（且不匹配 `*#build`，也不被根或子包 `tasks.build.dependsOn` 引用）。
 *
 * @param {unknown} baseJson
 * @param {unknown} headJson
 * @param {{ repoRoot?: string, subpackageTurboConfigs?: unknown[] }} [options]
 * @returns {{ skippable: boolean, reason: string }}
 */
export function evaluateRootTurboJsonDiff(baseJson, headJson, { repoRoot, subpackageTurboConfigs } = {}) {
  if (!isPlainObject(baseJson) || !isPlainObject(headJson)) {
    return { skippable: false, reason: 'root turbo.json is not a plain JSON object' }
  }

  const buildDependsOnTasks = new Set()
  collectBuildDependsOn(baseJson, buildDependsOnTasks)
  collectBuildDependsOn(headJson, buildDependsOnTasks)

  if (Array.isArray(subpackageTurboConfigs)) {
    for (const cfg of subpackageTurboConfigs) {
      if (!isPlainObject(cfg)) {
        return { skippable: false, reason: 'subpackage turbo.json is not a plain JSON object' }
      }
      collectBuildDependsOn(cfg, buildDependsOnTasks)
    }
  } else if (repoRoot) {
    let configPaths
    try {
      configPaths = discoverSubpackageTurboConfigs(repoRoot)
    } catch (error) {
      return {
        skippable: false,
        reason: `failed to scan subpackage turbo.json files: ${error instanceof Error ? error.message : String(error)}`
      }
    }
    for (const cfgPath of configPaths) {
      let parsed
      try {
        parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
      } catch (error) {
        return {
          skippable: false,
          reason: `failed to parse subpackage turbo.json (${path.relative(repoRoot, cfgPath)}): ${error.message}`
        }
      }
      if (!isPlainObject(parsed)) {
        return {
          skippable: false,
          reason: `subpackage turbo.json is not a plain object (${path.relative(repoRoot, cfgPath)})`
        }
      }
      collectBuildDependsOn(parsed, buildDependsOnTasks)
    }
  }

  const allowedTopKeys = new Set(TURBO_JSON_ALLOWED_TOP_KEYS)
  const allowedNonBuildTasks = new Set(TURBO_JSON_ALLOWED_NON_BUILD_TASKS)
  const topKeys = new Set([...Object.keys(baseJson), ...Object.keys(headJson)])
  for (const key of topKeys) {
    if (deepEqual(baseJson[key], headJson[key])) continue
    if (allowedTopKeys.has(key)) continue
    if (key === 'tasks') {
      const baseTasks = baseJson.tasks === undefined ? {} : baseJson.tasks
      const headTasks = headJson.tasks === undefined ? {} : headJson.tasks
      if (!isPlainObject(baseTasks) || !isPlainObject(headTasks)) {
        return { skippable: false, reason: 'root turbo.json tasks is not a plain object' }
      }
      const taskNames = new Set([...Object.keys(baseTasks), ...Object.keys(headTasks)])
      for (const taskName of taskNames) {
        if (deepEqual(baseTasks[taskName], headTasks[taskName])) continue
        if (taskName === 'build' || taskName.endsWith('#build')) {
          return { skippable: false, reason: `root turbo.json modified build task "${taskName}"` }
        }
        if (!allowedNonBuildTasks.has(taskName)) {
          return { skippable: false, reason: `root turbo.json modified non-allowlisted task "${taskName}"` }
        }
        if (buildDependsOnTasks.has(taskName)) {
          return {
            skippable: false,
            reason: `root turbo.json task "${taskName}" is referenced by build dependsOn`
          }
        }
      }
      continue
    }
    return { skippable: false, reason: `root turbo.json modified build-sensitive key "${key}"` }
  }

  return { skippable: true, reason: 'root turbo.json only changed $schema, ui, or non-build tasks' }
}

function runGit(args, { cwd, spawn = spawnSync }) {
  const result = spawn('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024
  })
  if (result.error) {
    return { ok: false, stdout: '', stderr: result.error.message }
  }
  if (result.status !== 0) {
    return {
      ok: false,
      stdout: result.stdout ?? '',
      stderr: (result.stderr ?? '').trim() || `git ${args[0]} exited with status ${result.status}`
    }
  }
  return { ok: true, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

function buildDecision({ shouldBuild, skipReason = '', detail, triggeredFiles = [] }) {
  return {
    shouldBuild,
    skipReason: shouldBuild ? '' : skipReason,
    detail,
    triggeredFiles
  }
}

/**
 * 评估本次 Wails 验证是否可以跳过三端原生构建（默认 fail-closed：`shouldBuild: true`）。
 *
 * @param {object} [options]
 * @param {Record<string, string | undefined>} [options.env]
 * @param {string} [options.repoRoot]
 * @param {typeof spawnSync} [options.spawn]
 * @returns {{ shouldBuild: boolean, skipReason: string, detail: string, triggeredFiles: string[] }}
 */
export function resolveWailsVerify({ env = process.env, repoRoot = process.cwd(), spawn = spawnSync } = {}) {
  const eventName = String(env.GITHUB_EVENT_NAME ?? '').trim()
  if (eventName && eventName !== 'pull_request') {
    return buildDecision({
      shouldBuild: true,
      detail: `event "${eventName}" always runs full Wails build`
    })
  }

  const headRef = String(env.PR_HEAD_REF ?? '').trim()
  if (headRef === RELEASE_BRANCH) {
    return buildDecision({
      shouldBuild: true,
      detail: `release branch "${RELEASE_BRANCH}" always runs full Wails build`
    })
  }

  const baseSha = String(env.PR_BASE_SHA ?? '')
    .trim()
    .toLowerCase()
  const headSha = String(env.PR_HEAD_SHA ?? '')
    .trim()
    .toLowerCase()
  if (!HEX_SHA_PATTERN.test(baseSha) || !HEX_SHA_PATTERN.test(headSha)) {
    return buildDecision({
      shouldBuild: true,
      detail: 'PR_BASE_SHA or PR_HEAD_SHA is missing or invalid (fail-closed)'
    })
  }

  // 使用 `git cat-file -p HEAD` 读取原始 commit 头，兼容 `--depth=1` 浅克隆（.git/shallow 会令 rev-list 丢失父节点）。
  const catHead = runGit(['cat-file', '-p', 'HEAD'], { cwd: repoRoot, spawn })
  if (!catHead.ok) {
    return buildDecision({
      shouldBuild: true,
      detail: `failed to inspect HEAD commit object: ${catHead.stderr}`
    })
  }
  const parents = parseCommitParents(catHead.stdout)
  if (parents.length !== 2 || parents[0] !== baseSha || parents[1] !== headSha) {
    return buildDecision({
      shouldBuild: true,
      detail: `HEAD is not the merge commit of (${baseSha.slice(0, 8)}, ${headSha.slice(0, 8)})`
    })
  }

  const hasBase = runGit(['cat-file', '-e', `${baseSha}^{commit}`], { cwd: repoRoot, spawn })
  if (!hasBase.ok) {
    const fetched = runGit(['fetch', '--no-tags', '--depth=1', 'origin', baseSha], { cwd: repoRoot, spawn })
    if (!fetched.ok) {
      return buildDecision({
        shouldBuild: true,
        detail: `failed to fetch PR base commit ${baseSha.slice(0, 8)}: ${fetched.stderr}`
      })
    }
  }

  const diffResult = runGit(['diff', '--name-only', '-z', baseSha, 'HEAD'], { cwd: repoRoot, spawn })
  if (!diffResult.ok) {
    return buildDecision({
      shouldBuild: true,
      detail: `failed to diff PR base against HEAD: ${diffResult.stderr}`
    })
  }
  const changedFiles = diffResult.stdout.split('\0').filter(Boolean)
  if (changedFiles.length === 0) {
    return buildDecision({
      shouldBuild: true,
      detail: 'git diff returned no changed files (fail-closed)'
    })
  }

  // Stage 1：复用 workflow-topology.mjs 的权威触发路径解析，过滤掉非触发文件。
  const workflowPath = path.join(repoRoot, WAILS_WORKFLOW_REL_PATH)
  let triggerPaths
  try {
    const workflow = parseWorkflow(fs.readFileSync(workflowPath, 'utf8'))
    const prTrigger = workflow.triggers.find(item => item.on === 'pull_request')
    triggerPaths = prTrigger?.paths
  } catch (error) {
    return buildDecision({
      shouldBuild: true,
      detail: `failed to parse ${WAILS_WORKFLOW_REL_PATH}: ${error.message}`
    })
  }
  if (!Array.isArray(triggerPaths) || triggerPaths.length === 0) {
    return buildDecision({
      shouldBuild: true,
      detail: `${WAILS_WORKFLOW_REL_PATH} pull_request.paths is missing or empty (fail-closed)`
    })
  }

  const triggeredFiles = changedFiles.filter(file => matchesWorkflowTriggerPaths(file, triggerPaths))
  if (triggeredFiles.length === 0) {
    return buildDecision({
      shouldBuild: true,
      detail: 'no changed files matched wails-verify.yml trigger paths (fail-closed)'
    })
  }

  const allowedSemanticFiles = new Set(ALLOWED_SEMANTIC_FILES)
  const nonSemanticFiles = triggeredFiles.filter(file => !allowedSemanticFiles.has(file))
  if (nonSemanticFiles.length > 0) {
    return buildDecision({
      shouldBuild: true,
      detail: `build-relevant files changed: ${nonSemanticFiles.slice(0, 5).join(', ')}${nonSemanticFiles.length > 5 ? ` (+${nonSemanticFiles.length - 5} more)` : ''}`,
      triggeredFiles
    })
  }

  // Stage 2：纯 Node JSON.parse 严格白名单语义分析（仅 package.json / turbo.json）。
  const reasons = []
  for (const file of triggeredFiles) {
    const baseShow = runGit(['show', `${baseSha}:${file}`], { cwd: repoRoot, spawn })
    if (!baseShow.ok) {
      return buildDecision({
        shouldBuild: true,
        detail: `failed to read base ${file}: ${baseShow.stderr}`,
        triggeredFiles
      })
    }
    const headFilePath = path.join(repoRoot, file)
    if (!fs.existsSync(headFilePath)) {
      return buildDecision({
        shouldBuild: true,
        detail: `head ${file} is missing or deleted (fail-closed)`,
        triggeredFiles
      })
    }
    let baseJson
    let headJson
    try {
      baseJson = JSON.parse(baseShow.stdout)
      headJson = JSON.parse(fs.readFileSync(headFilePath, 'utf8'))
    } catch (error) {
      return buildDecision({
        shouldBuild: true,
        detail: `failed to parse JSON for ${file}: ${error.message}`,
        triggeredFiles
      })
    }

    const verdict =
      file === 'package.json'
        ? evaluateRootPackageJsonDiff(baseJson, headJson)
        : evaluateRootTurboJsonDiff(baseJson, headJson, { repoRoot })

    if (!verdict.skippable) {
      return buildDecision({
        shouldBuild: true,
        detail: verdict.reason,
        triggeredFiles
      })
    }
    reasons.push(verdict.reason)
  }

  const skipReason = reasons.join('; ')
  return buildDecision({
    shouldBuild: false,
    skipReason,
    detail: skipReason,
    triggeredFiles
  })
}

export function runResolveWailsVerify({ runtime = createActionsRuntime(), spawn = spawnSync } = {}) {
  let decision
  try {
    decision = resolveWailsVerify({ env: runtime.env, repoRoot: runtime.cwd, spawn })
  } catch (error) {
    decision = buildDecision({
      shouldBuild: true,
      detail: `unexpected error while resolving Wails build scope (fail-closed): ${error instanceof Error ? error.message : String(error)}`
    })
  }
  runtime.writeOutputs({
    should_build: decision.shouldBuild ? 'true' : 'false',
    skip_reason: decision.skipReason
  })
  runtime.appendSummary([
    '## Wails Semantic Build Gate',
    '',
    `- Decision: \`should_build=${decision.shouldBuild ? 'true' : 'false'}\``,
    `- Reason: ${decision.detail}`,
    ...(decision.triggeredFiles.length > 0
      ? [`- Triggered files: ${decision.triggeredFiles.map(file => `\`${file}\``).join(', ')}`]
      : [])
  ])
  runtime.log(`wails-verify gate: should_build=${decision.shouldBuild} (${decision.detail})`)
  return decision
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runResolveWailsVerify()
}
