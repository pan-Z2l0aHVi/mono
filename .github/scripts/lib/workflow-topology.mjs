import fs from 'node:fs'
import path from 'node:path'

export const RELEASE_BRANCH = 'changeset-release/main'
export const REQUIRED_CONTEXT = 'check'
// 保留导出以向后兼容过渡期队列对历史 fast-check check run 的在途检测。
export const FAST_CHECK_JOB_NAME = 'fast-check'
// 防雪崩忙碌判定要看的审查链 check run 名；与 ci.yml 两条 job 的 name 一致，
// gate 升 required 后 review/gate 在途同样代表审查证据未落定。
export const PR_REVIEW_JOB_NAME = 'PR review'
export const PR_REVIEW_GATE_JOB_NAME = 'PR review gate'
// 异步写回 workflow (pr-review-report.yml) 落盘结论评论后上报的独立 commit status 名；
// 纳入 main protection ruleset 后可彻底消除「PR review gate 绿 -> 评论落盘」10–30s 竞态窗口。
export const PR_REVIEW_REPORTED_STATUS_CONTEXT = 'PR review reported'
// 人工合并放行状态检查：Should fix > 0 或 uncovered > 0 时未获维护者 /pr-review-ack 确认即判红，
// 仅 Nit 或 0/0/0/0 或已确认时判绿，与 PR review reported 职责分离。
export const PR_REVIEW_CLEARANCE_STATUS_CONTEXT = 'PR review clearance'

// 允许触发 pr-auto-update-queue.yml 自动合并状态收敛的 PR workflow 路径白名单（唯一权威定义，见 ADR-0011）。
// 使用仓库内路径而非 display name，防止 PR 分支新增同名 workflow 冒充触发源。
export const AUTO_MERGE_TRIGGER_WORKFLOW_PATHS = Object.freeze([
  '.github/workflows/ci.yml',
  '.github/workflows/wails-verify.yml',
  '.github/workflows/backend-verify.yml'
])

// 允许沿用 major tag 的最小 GitHub 官方基础 Action 白名单（不含 actions/create-github-app-token 等高权 action）。
export const ALLOWED_TAGGED_ACTIONS = Object.freeze([
  'actions/checkout',
  'actions/cache',
  'actions/cache/restore',
  'actions/cache/save',
  'actions/upload-artifact',
  'actions/download-artifact',
  'actions/upload-pages-artifact',
  'actions/deploy-pages'
])

const ALLOWED_TAGGED_ACTION_SET = new Set(ALLOWED_TAGGED_ACTIONS)

// 唯一允许保留默认 persist-credentials（用于 git push tag）的发布 job 白名单。
export const PERSIST_CREDENTIALS_ALLOWLIST = Object.freeze({
  'wails-release.yml': Object.freeze(['publish']),
  'backend-images.yml': Object.freeze(['publish']),
  'extensions-release.yml': Object.freeze(['publish'])
})

// 重型构建验证 workflow 与 Turbo/Docker 共享的非构建输入排除契约（唯一权威定义）：
// 文档与单测由 `ci.yml` 全量覆盖；重型构建验证 workflow 须在全部正向 `paths` 之后追加对应的全局排除，
// 避免改文档或单测时误触发三端原生打包或双架构容器构建。
export const NON_BUILD_DOC_EXCLUSIONS = Object.freeze(['!**/*.md'])

export const JS_TEST_EXCLUSIONS = Object.freeze([
  '!**/__tests__/**',
  '!**/*.spec.ts',
  '!**/*.spec.tsx',
  '!**/*.spec.mjs',
  '!**/*.test.ts',
  '!**/*.test.tsx',
  '!**/*.test.mjs'
])

export const TURBO_BUILD_NON_INPUT_EXCLUSIONS = Object.freeze([...NON_BUILD_DOC_EXCLUSIONS, ...JS_TEST_EXCLUSIONS])

// `wails-verify.yml` 仅在三端执行原生打包与根目录 `go test .`（验证数据目录变体），
// 不跑 `backend/**` Go 单测，且排除纯前端源码与静态资源（保留 frontend 构建配置与 bindings 触发）。
export const WAILS_VERIFY_NON_BUILD_EXCLUSIONS = Object.freeze([
  ...TURBO_BUILD_NON_INPUT_EXCLUSIONS,
  '!apps/interweave/backend/**/*_test.go',
  '!apps/interweave/frontend/src/**',
  '!apps/interweave/frontend/public/**'
])

// `backend-verify.yml` 仅验证多架构 Docker 构建，与 `apps/*-server/.dockerignore` 同源排除文档与 Go 单测。
export const BACKEND_VERIFY_NON_BUILD_EXCLUSIONS = Object.freeze([...NON_BUILD_DOC_EXCLUSIONS, '!**/*_test.go'])

function globToRegExp(pattern) {
  let regex = '^'
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i]
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          regex += '(?:.*/)?'
          i += 2
        } else {
          regex += '.*'
          i += 1
        }
      } else {
        regex += '[^/]*'
      }
    } else if (ch === '?') {
      regex += '[^/]'
    } else {
      regex += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    }
  }
  regex += '$'
  return new RegExp(regex)
}

function matchSinglePattern(normalized, pattern) {
  return globToRegExp(pattern).test(normalized)
}

/** 按 GitHub Actions `paths` 顺序求值语义判定文件路径是否命中规则集合（支持 `**`、`*`、`?` 通配与 `!` 否定排除）。 */
export function matchesWorkflowTriggerPaths(filePath, patterns) {
  const normalized = filePath.replaceAll('\\', '/').replace(/^\.\//, '')
  let matched = false
  for (const rawPattern of patterns) {
    if (rawPattern.startsWith('!')) {
      if (matched && matchSinglePattern(normalized, rawPattern.slice(1))) matched = false
    } else if (!matched && matchSinglePattern(normalized, rawPattern)) {
      matched = true
    }
  }
  return matched
}

// 模型参数只能来自 GitHub 后台。CI 定义里的字面量或 `||` 兜底会让后台配置永远不生效。
// `PR_REVIEW_DIRECT_REVIEW_ENV` 约束直调审查引擎审查步骤（step 级 env:）。
export const PR_REVIEW_DIRECT_REVIEW_ENV = Object.freeze({
  PR_REVIEW_API_KEY: 'secrets.PR_REVIEW_API_KEY',
  PR_REVIEW_ENDPOINT: 'vars.PR_REVIEW_ENDPOINT',
  PR_REVIEW_MODEL: 'vars.PR_REVIEW_MODEL',
  PR_REVIEW_EFFORT: 'vars.PR_REVIEW_EFFORT',
  PR_REVIEW_EXTRA_HEADERS: 'vars.PR_REVIEW_EXTRA_HEADERS'
})

export const PR_REVIEW_CONFIG_ENV = Object.freeze([
  'PR_REVIEW_API_KEY',
  'PR_REVIEW_ENDPOINT',
  'PR_REVIEW_MODEL',
  'PR_REVIEW_EFFORT'
])

// `staged-clean` 由 `check-code` 的 `vp check` 覆盖，不在 required job 里重复执行。
export const requiredPolicyStep = {
  name: 'Check repository policies',
  job: REQUIRED_CONTEXT,
  shell: 'bash',
  runs: ['pnpm run check-policy']
}

const JOB_ID_PATTERN = /^ {2}([A-Za-z0-9_-]+):\s*(?:#.*)?$/
const BLOCK_SCALAR_HEADER = /^[|>](?:[+-]\d*|\d+[+-]?)?\s*(?:#.*)?$/

function stripInlineComment(raw) {
  let quote = null
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (quote) {
      if (quote === "'" && ch === "'" && raw[i + 1] === "'") {
        i += 1
      } else if (quote === '"' && ch === '\\') {
        i += 1
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      continue
    }
    if (ch === '#' && (i === 0 || /\s/.test(raw[i - 1]))) {
      return raw.slice(0, i).trimEnd()
    }
  }
  return raw.trimEnd()
}

function unquote(value) {
  const plain = stripInlineComment(String(value ?? '')).trim()
  if (plain.startsWith("'") && plain.endsWith("'") && plain.length >= 2) {
    return plain.slice(1, -1).replaceAll("''", "'")
  }
  if (plain.startsWith('"') && plain.endsWith('"') && plain.length >= 2) {
    return plain.slice(1, -1)
  }
  return plain
}

function leadingSpaces(line) {
  let count = 0
  while (count < line.length && line[count] === ' ') count += 1
  return count
}

/**
 * 缩进感知的 YAML 块标量（`|` / `>` 及变体）行迭代器：
 * - 列表项 `- key: |` 的基准列为 `key` 起始列（`lineIndent + 2`），防止同级字段被误吞；
 * - 对每一行标注 `inBlockScalar`、`blockKey`、`lineNumber`（1-based），便于解析器与安全门禁共用。
 */
function scanYamlLines(text) {
  const rawLines = text.split(/\r?\n/)
  const scanned = []
  let block = null

  for (let index = 0; index < rawLines.length; index += 1) {
    const line = rawLines[index]
    const trimmed = line.trim()
    const indent = leadingSpaces(line)

    if (block !== null) {
      if (trimmed === '') {
        scanned.push({ line, lineNumber: index + 1, indent, inBlockScalar: true, blockKey: block.key })
        continue
      }
      if (indent > block.baseIndent) {
        scanned.push({ line, lineNumber: index + 1, indent, inBlockScalar: true, blockKey: block.key })
        continue
      }
      block = null
    }

    const isComment = trimmed.startsWith('#')
    scanned.push({ line, lineNumber: index + 1, indent, inBlockScalar: false, blockKey: null, isComment })

    if (isComment || trimmed === '') continue
    const listKeyMatch = line.match(/^( *)- ([A-Za-z0-9_-]+):\s*(.*)$/)
    if (listKeyMatch && BLOCK_SCALAR_HEADER.test(listKeyMatch[3].trim())) {
      block = { baseIndent: listKeyMatch[1].length + 2, key: listKeyMatch[2] }
      continue
    }
    const mapKeyMatch = line.match(/^( *)([A-Za-z0-9_-]+):\s*(.*)$/)
    if (mapKeyMatch && BLOCK_SCALAR_HEADER.test(mapKeyMatch[3].trim())) {
      block = { baseIndent: mapKeyMatch[1].length, key: mapKeyMatch[2] }
    }
  }
  return scanned
}

function applyInlinePermission(target, rawValue) {
  const normalized = unquote(rawValue)
  if (!normalized || normalized === '{}') return
  if (normalized === 'write-all') {
    target['write-all'] = 'write'
  } else if (normalized === 'read-all') {
    target['read-all'] = 'read'
  } else {
    target[normalized] = normalized
  }
}

// This reader covers the workflow shapes used by the assertions below; workflow YAML remains authoritative.
export function parseWorkflow(text) {
  const parsed = {
    triggers: [],
    permissions: {},
    jobs: {},
    steps: {},
    stepIds: [],
    stepIdsByJob: {},
    stepJobs: {},
    stepShells: {},
    stepContinueOnError: {}
  }
  let section = null
  let trigger = null
  let triggerPaths = false
  let job = null
  let jobPermissions = false
  let step = null

  for (const { line, inBlockScalar, isComment } of scanYamlLines(text)) {
    if (inBlockScalar || isComment) continue

    const top = line.match(/^([A-Za-z-]+):(?:\s*(.*))?$/)
    if (top) {
      section = ['on', 'jobs', 'permissions'].includes(top[1]) ? top[1] : null
      trigger = null
      triggerPaths = false
      job = null
      jobPermissions = false
      step = null
      if (section === 'permissions' && top[2]) {
        applyInlinePermission(parsed.permissions, top[2])
      }
      continue
    }

    if (section === 'on') {
      const start = line.match(/^ {2}([a-z_]+):/)
      if (start) {
        trigger = { on: start[1] }
        parsed.triggers.push(trigger)
        triggerPaths = false
        continue
      }
      if (/^ {4}\S/.test(line) && !/^ {4}paths:\s*(?:#.*)?$/.test(line)) {
        triggerPaths = false
      }
      const list = line.match(/^ {4}(branches|types):\s*\[(.*)\]\s*(?:#.*)?$/)
      if (list && trigger) {
        trigger[list[1]] = list[2]
          .split(',')
          .map(entry => unquote(entry.trim()))
          .filter(Boolean)
        continue
      }
      if (/^ {4}paths:\s*(?:#.*)?$/.test(line)) {
        triggerPaths = true
        if (trigger) trigger.paths = []
        continue
      }
      const pathEntry = line.match(/^ {6}-\s+(.*)$/)
      if (triggerPaths && trigger && pathEntry) trigger.paths.push(unquote(pathEntry[1]))
      continue
    }

    if (section === 'permissions') {
      const grant = line.match(/^ {2}([a-z-]+):\s*(.*)$/)
      if (grant) parsed.permissions[grant[1]] = unquote(grant[2])
      continue
    }

    if (section !== 'jobs') continue

    const jobStart = line.match(JOB_ID_PATTERN)
    if (jobStart) {
      job = jobStart[1]
      jobPermissions = false
      step = null
      parsed.jobs[job] = {
        name: undefined,
        needs: [],
        if: undefined,
        continueOnError: undefined,
        timeoutMinutes: undefined,
        permissions: {}
      }
      parsed.stepIdsByJob[job] = []
      continue
    }
    if (job === null) continue

    if (/^ {4}\S/.test(line)) {
      const permLine = line.match(/^ {4}permissions:(?:\s*(.*))?$/)
      jobPermissions = Boolean(permLine && !unquote(permLine[1] ?? ''))
      if (permLine && permLine[1]) {
        applyInlinePermission(parsed.jobs[job].permissions, permLine[1])
      }
      if (permLine) continue
    }
    if (jobPermissions) {
      const grant = line.match(/^ {6}([a-z-]+):\s*(.*)$/)
      if (grant) parsed.jobs[job].permissions[grant[1]] = unquote(grant[2])
      continue
    }

    const jobField = line.match(/^ {4}(name|needs|if|continue-on-error|timeout-minutes):\s*(.*)$/)
    if (jobField) {
      const [, field, raw] = jobField
      const value = unquote(raw)
      if (field === 'needs') {
        parsed.jobs[job].needs = value
          .replace(/^\[|\]$/g, '')
          .split(',')
          .map(entry => unquote(entry.trim()))
          .filter(Boolean)
      } else if (field === 'timeout-minutes') {
        parsed.jobs[job].timeoutMinutes = /^\d+$/.test(value) ? Number(value) : value
      } else {
        parsed.jobs[job][field === 'continue-on-error' ? 'continueOnError' : field] = value
      }
      continue
    }

    const stepStartId = line.match(/^ {6}- id:\s*(.*)$/)
    if (stepStartId) {
      step = unquote(stepStartId[1])
      parsed.stepIds.push(step)
      parsed.stepIdsByJob[job].push(step)
      parsed.stepJobs[step] = job
      continue
    }

    const nestedId = line.match(/^ {8}id:\s*(.*)$/)
    if (nestedId) {
      const id = unquote(nestedId[1])
      parsed.stepIds.push(id)
      parsed.stepIdsByJob[job].push(id)
      parsed.stepJobs[id] = job
      if (step === null) step = id
      continue
    }

    const stepStart = line.match(/^ {6}- name:\s*(.*)$/)
    if (/^ {6}- /.test(line)) {
      step = stepStart ? unquote(stepStart[1]) : null
      if (step) parsed.stepJobs[step] = job
      continue
    }

    const stepIf = line.match(/^ {8}if:\s*(.*)$/)
    if (stepIf && step) {
      parsed.steps[step] = unquote(stepIf[1])
      continue
    }
    const stepShell = line.match(/^ {8}shell:\s*(.*)$/)
    if (stepShell && step) {
      parsed.stepShells[step] = unquote(stepShell[1])
      continue
    }
    const stepContinueOnError = line.match(/^ {8}continue-on-error:\s*(.*)$/)
    if (stepContinueOnError && step) parsed.stepContinueOnError[step] = unquote(stepContinueOnError[1])
  }
  return parsed
}

/** 逐行核对直调审查步骤（step 级 env）的模型配置唯一来源；缺一行、写成字面量、加兜底或把密钥放进 vars 都算违约。 */
export function prReviewDirectEnvViolations(stepText) {
  const violations = []
  const seen = new Set()
  for (const line of stepText.split(/\r?\n/)) {
    for (const [key, source] of Object.entries(PR_REVIEW_DIRECT_REVIEW_ENV)) {
      const match = line.match(new RegExp(`^\\s+${key}:\\s*(.*)$`))
      if (!match) continue
      seen.add(key)
      const expected = '${{ ' + source + ' }}'
      if (match[1].trim() !== expected) violations.push({ key, found: match[1].trim(), expected })
    }
  }
  for (const key of Object.keys(PR_REVIEW_DIRECT_REVIEW_ENV)) {
    if (!seen.has(key)) violations.push({ key, found: 'missing', expected: 'declared in pr-review step env' })
  }
  return violations
}

// GitHub 在 jobs.<job_id>.env 只接受 github、needs、strategy、matrix、vars、secrets、inputs 这些上下文。
// 引用 runner 或 steps 不是「这一步失败」，而是整个 workflow 文件被判 invalid：一个 job 都不会创建，
// PR 上连这个 check 都不会出现。YAML 结构本身合法，所以严格的 YAML 解析器也发现不了，只能按位置判。
export function jobEnvContextViolations(text) {
  const violations = []
  let job = null
  let inJobEnv = false

  for (const { line, inBlockScalar, isComment } of scanYamlLines(text)) {
    if (inBlockScalar || isComment) continue
    if (/^[A-Za-z-]+:/.test(line)) {
      job = null
      inJobEnv = false
      continue
    }
    const jobStart = line.match(JOB_ID_PATTERN)
    if (jobStart) {
      job = jobStart[1]
      inJobEnv = false
      continue
    }
    if (job === null) continue
    if (/^ {4}\S/.test(line)) inJobEnv = /^ {4}env:\s*(?:#.*)?$/.test(line)
    if (/^ {6}- /.test(line)) inJobEnv = false
    if (!inJobEnv) continue

    // 变量名不是只能大写：小写键在 job 级 env 同样会让整个文件被判 invalid，判据不能只认大写。
    const entry = line.match(/^ {6}([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/)
    if (!entry) continue
    for (const match of entry[2].matchAll(/\b(runner|steps)\./g))
      violations.push({ job, key: entry[1], context: match[1] })
  }
  return violations
}

// 本地 action（uses: ./...）从 job 自己的工作区解析。工作区检出到 pull_request.base.sha 时，
// 本 PR 新建的 action 在 base 里还不存在，action 连解析都过不去——不是某一步失败，是这道门整个跑不起来。
// 被审查的改动改不了门禁执行的脚本，靠的是 stage-pr-review-inputs 从 base 的对象里读脚本，而不是把整个工作区检出到 base；
// 于是 PR job 必须显式传 base-sha：不传就从工作区（head）读，读到的正是被审查的那份改动。
// 写回 workflow 由 workflow_run 触发，没有 PR payload，它的工作区就是默认分支，留空才是对的，所以第二个判据只看 if 里
// 引用了 github.event.pull_request 的 job。
export function localActionBootstrapViolations(text) {
  const jobs = []
  let job = null
  let step = null
  let inWith = false

  const recordUse = raw => {
    const target = unquote(raw)
    if (!target.startsWith('./')) return
    const name = target.split('/').pop()
    job.localActions.push(name)
    if (step) step.action = name
  }
  const closeStep = () => {
    if (step?.action === 'stage-pr-review-inputs' && !step.pinned) job.unpinnedStaging.push(step)
    step = null
    inWith = false
  }

  for (const { line, inBlockScalar, isComment } of scanYamlLines(text)) {
    if (inBlockScalar || isComment) continue
    if (/^[A-Za-z-]+:/.test(line)) {
      if (step) closeStep()
      job = null
      continue
    }
    const jobStart = line.match(JOB_ID_PATTERN)
    if (jobStart) {
      if (step) closeStep()
      job = { id: jobStart[1], prLeg: false, localActions: [], baseCheckout: false, unpinnedStaging: [] }
      jobs.push(job)
      continue
    }
    if (job === null) continue

    if (/^ {4}\S/.test(line)) {
      if (step) closeStep()
      const jobIf = line.match(/^ {4}if:\s*(.*)$/)
      if (jobIf) job.prLeg = jobIf[1].includes('github.event.pull_request')
      continue
    }
    const stepStart = line.match(/^ {6}- (.*)$/)
    if (stepStart) {
      closeStep()
      step = { action: null, pinned: false }
      const inline = stepStart[1].match(/^uses:\s*(.*)$/)
      if (inline) recordUse(inline[1])
      continue
    }
    const field = line.match(/^ {8}([a-z-]+):\s*(.*)$/)
    if (field) {
      inWith = field[1] === 'with'
      if (field[1] === 'uses') recordUse(field[2])
      continue
    }
    if (!inWith) continue
    const input = line.match(/^ {10}([a-z0-9-]+):\s*(.*)$/)
    if (!input) continue
    if (input[1] === 'ref' && input[2].includes('github.event.pull_request.base.sha')) job.baseCheckout = true
    if (input[1] === 'base-sha' && step?.action === 'stage-pr-review-inputs') step.pinned = true
  }
  if (step) closeStep()

  const violations = []
  for (const record of jobs) {
    if (record.localActions.length === 0) continue
    if (record.baseCheckout)
      violations.push({ job: record.id, rule: 'base-checkout', detail: record.localActions.join(', ') })
    if (record.prLeg && record.unpinnedStaging.length > 0)
      violations.push({ job: record.id, rule: 'unpinned-staging', detail: `${record.unpinnedStaging.length} step(s)` })
  }
  return violations
}

// 需要向 GitHub 开口才要凭据，所以表里记的是命令而不是脚本：prepare 只读本地文件，run 需只读抓取同仓关联 Issue。
const ghCommands = {
  'pr-review.mjs': [
    'prior-run',
    'run',
    'gate',
    'verify-no-automerge',
    'resolve-gate-decision',
    'resolve-pull',
    'resolve-target',
    'resolve-ci-run',
    'auto-retry',
    'report',
    'report-status',
    'reconcile-report',
    'report-exempt'
  ]
}

// gh 只认 GH_TOKEN，runner 不会替普通步骤注入 GITHUB_TOKEN：缺凭据不是「跳过这一步」，
// 而是它非零退出、整个 job 变红。判定按步骤块做，因为 env 只在步骤级生效。
export function ghTokenStepViolations(text) {
  const violations = []
  let job = null
  let block = null

  const labelOf = stepBlock => {
    const named = stepBlock.match(/^ {6}- name:\s*(.*)$/m) ?? stepBlock.match(/^ {8}name:\s*(.*)$/m)
    if (named) return unquote(named[1])
    const used = stepBlock.match(/^ {6}- uses:\s*(.*)$/m)
    return used ? unquote(used[1]) : 'unnamed step'
  }
  const close = () => {
    if (block === null) return
    const commands = [...block.matchAll(/scripts\/(pr-review\.mjs)" ([a-z-]+)/g)].filter(match =>
      ghCommands[match[1]]?.includes(match[2])
    )
    if (commands.length > 0 && !/^ {10}GH_TOKEN:/m.test(block))
      violations.push({ job, step: labelOf(block), commands: commands.map(match => match[2]).join(', ') })
    block = null
  }

  for (const { line, inBlockScalar } of scanYamlLines(text)) {
    if (!inBlockScalar && /^[A-Za-z-]+:/.test(line)) {
      close()
      job = null
      continue
    }
    const jobStart = !inBlockScalar ? line.match(JOB_ID_PATTERN) : null
    if (jobStart) {
      close()
      job = jobStart[1]
      continue
    }
    if (job === null) continue
    if (!inBlockScalar && /^ {6}- /.test(line)) {
      close()
      block = `${line}\n`
      continue
    }
    if (block === null) continue
    if (!inBlockScalar && /^ {4}\S/.test(line)) {
      close()
      continue
    }
    block += `${line}\n`
  }
  close()
  return violations
}

// download-artifact@v7 只有在显式给出 github-token 时才会用 repository/run-id 跨 run 查找：
// 源码里 `if (inputs.token) { options.findBy = { workflowRunId: inputs.runID } }`。
// 缺 token 会静默退化成「只查当前 workflow run」，写回 job 与结论复用都拿不到产物。
export function crossRunArtifactViolations(text) {
  const violations = []
  let job = null
  let block = null

  const close = () => {
    if (block === null) return
    const named = block.match(/^ {6}- name:\s*(.*)$/m)
    if (
      /^ {6,8}(?:- )?uses: actions\/download-artifact@/m.test(block) &&
      /^ {8,}run-id:/m.test(block) &&
      !/^ {8,}github-token:\s*\$\{\{\s*(?:github\.token|secrets\.GITHUB_TOKEN)\s*\}\}\s*$/m.test(block)
    ) {
      violations.push({ job, step: named ? unquote(named[1]) : 'unnamed step' })
    }
    block = null
  }

  for (const { line, inBlockScalar } of scanYamlLines(text)) {
    if (!inBlockScalar && /^[A-Za-z-]+:/.test(line)) {
      close()
      job = null
      continue
    }
    const jobStart = !inBlockScalar ? line.match(JOB_ID_PATTERN) : null
    if (jobStart) {
      close()
      job = jobStart[1]
      continue
    }
    if (job === null) continue
    if (!inBlockScalar && /^ {6}- /.test(line)) {
      close()
      block = `${line}\n`
      continue
    }
    if (block === null) continue
    if (!inBlockScalar && /^ {4}\S/.test(line)) {
      close()
      continue
    }
    block += `${line}\n`
  }
  close()
  return violations
}

/**
 * 全局第三方 Action / Docker 镜像 40 位 SHA pinning 门禁（同时覆盖 workflows 与复合 action）。
 * 仅允许 `./` 本地 action 及 `ALLOWED_TAGGED_ACTIONS` 最小官方基础白名单使用 tag，其余均须锁定 40 位 hex SHA 或 sha256 digest。
 */
export function unpinnedActionViolations(text) {
  const violations = []
  for (const { line, lineNumber, inBlockScalar, isComment } of scanYamlLines(text)) {
    if (inBlockScalar || isComment) continue
    const match = line.match(/^\s*(?:-\s+)?uses:\s*(.+)$/)
    if (!match) continue
    const target = unquote(match[1])
    if (!target || target.startsWith('./')) continue
    if (target.startsWith('docker://')) {
      if (!/@sha256:[0-9a-f]{64}$/i.test(target)) {
        violations.push({ lineNumber, uses: target, reason: 'docker image must pin @sha256 digest' })
      }
      continue
    }
    const atIndex = target.lastIndexOf('@')
    if (atIndex <= 0) {
      violations.push({ lineNumber, uses: target, reason: 'missing @ref' })
      continue
    }
    const actionName = target.slice(0, atIndex)
    const ref = target.slice(atIndex + 1)
    if (ALLOWED_TAGGED_ACTION_SET.has(actionName)) {
      if (!/^(?:v\d+(?:\.\d+)*|[0-9a-f]{40})$/.test(ref)) {
        violations.push({
          lineNumber,
          uses: target,
          reason: `allowlisted action ${actionName} must pin a major/semver tag (vN) or 40-char SHA`
        })
      }
      continue
    }
    if (!/^[0-9a-f]{40}$/.test(ref)) {
      violations.push({
        lineNumber,
        uses: target,
        reason: `action ${actionName} must be pinned to a 40-char commit SHA`
      })
    }
  }
  return violations
}

/** 全局 job timeout-minutes 门禁：防止遗漏导致默认 360 分钟挂死。 */
export function missingTimeoutViolations(text) {
  const parsed = parseWorkflow(text)
  const violations = []
  for (const [jobId, job] of Object.entries(parsed.jobs)) {
    if (typeof job.timeoutMinutes !== 'number' || !Number.isInteger(job.timeoutMinutes) || job.timeoutMinutes <= 0) {
      violations.push({ job: jobId, found: job.timeoutMinutes })
    }
  }
  return violations
}

/**
 * 全局防 Shell 表达式注入门禁（同时覆盖 6 格 workflow 与 4 格复合 action）。
 * 仅跳过 `run:` 外部的 YAML 级 `#` 注释；凡进入单行 `run:`、多行 plain/quoted `run:` 续行、
 * 或多行 `run: |`/`>` block scalar 内部，含 `#` 开头的 shell 注释行在内一律严禁出现 `${{ ... }}`
 * （GitHub Actions 会先于 shell 展开插值）。
 */
export function shellExpressionInjectionViolations(text) {
  const violations = []
  let multilineScalarRunIndent = null

  for (const { line, lineNumber, indent, inBlockScalar, blockKey, isComment } of scanYamlLines(text)) {
    if (inBlockScalar) {
      multilineScalarRunIndent = null
      if (blockKey === 'run' && line.includes('${{')) {
        violations.push({ lineNumber, snippet: line.trim() })
      }
      continue
    }

    if (multilineScalarRunIndent !== null) {
      const trimmed = line.trim()
      if (trimmed === '') continue
      if (indent > multilineScalarRunIndent) {
        if (line.includes('${{')) {
          violations.push({ lineNumber, snippet: trimmed })
        }
        continue
      }
      multilineScalarRunIndent = null
    }

    if (isComment) continue
    const listRun = line.match(/^( *)- run:\s*(.*)$/)
    const mapRun = !listRun ? line.match(/^( *)run:\s*(.*)$/) : null
    if (!listRun && !mapRun) continue
    const runKeyIndent = listRun ? listRun[1].length + 2 : mapRun[1].length
    const value = (listRun ? listRun[2] : mapRun[2]).trim()
    if (BLOCK_SCALAR_HEADER.test(value)) continue
    if (value.includes('${{')) {
      violations.push({ lineNumber, snippet: line.trim() })
    }
    multilineScalarRunIndent = runKeyIndent
  }
  return violations
}

function collectStepBlocks(text) {
  const scanned = scanYamlLines(text)
  const isCompositeAction = scanned.some(
    ({ line, inBlockScalar, isComment }) => !inBlockScalar && !isComment && /^runs:\s*(?:#.*)?$/.test(line)
  )
  const stepIndent = isCompositeAction ? 4 : 6
  const fieldIndent = stepIndent + 2
  const blocks = []
  let section = null
  let job = isCompositeAction ? 'composite' : null
  let current = null

  const close = () => {
    if (current) {
      blocks.push(current)
      current = null
    }
  }

  for (const entry of scanned) {
    const { line, lineNumber, indent, inBlockScalar, isComment } = entry
    if (!isCompositeAction && !inBlockScalar && !isComment) {
      const topSection = line.match(/^([A-Za-z-]+):/)
      if (topSection) {
        close()
        section = topSection[1]
        job = null
        continue
      }
      if (section !== 'jobs') continue
      const jobStart = line.match(JOB_ID_PATTERN)
      if (jobStart) {
        close()
        job = jobStart[1]
        continue
      }
    }
    if (job === null) continue
    if (!inBlockScalar && !isComment && indent === stepIndent && line.slice(stepIndent).startsWith('- ')) {
      close()
      current = { job, startLine: lineNumber, stepIndent, fieldIndent, entries: [entry] }
      continue
    }
    if (current === null) continue
    if (!inBlockScalar && !isComment && line.trim() !== '' && indent < fieldIndent) {
      close()
      continue
    }
    current.entries.push(entry)
  }
  close()
  return blocks
}

function parseCheckoutStep(block) {
  let usesCheckout = false
  let persistFalse = false
  let coneMode = true
  let inWith = false
  let collectingPaths = false
  const sparsePaths = []
  const withIndent = block.fieldIndent + 2

  for (const { line, lineNumber, indent, inBlockScalar, blockKey, isComment } of block.entries) {
    if (inBlockScalar) {
      if (collectingPaths && blockKey === 'sparse-checkout') {
        const entry = line.trim()
        if (entry && !entry.startsWith('#')) sparsePaths.push({ path: entry, lineNumber })
      }
      continue
    }
    collectingPaths = false
    if (isComment) continue

    const isStepHeader = indent === block.stepIndent && line.slice(block.stepIndent).startsWith('- ')
    const normalized = isStepHeader ? line.slice(block.stepIndent + 2).trim() : line.trim()

    if (isStepHeader || indent === block.fieldIndent) {
      const usesMatch = normalized.match(/^uses:\s*(.+)$/)
      if (usesMatch && unquote(usesMatch[1]).startsWith('actions/checkout@')) {
        usesCheckout = true
      }
      const field = normalized.match(/^([a-z-]+):/)
      if (field) inWith = field[1] === 'with'
    } else if (inWith && indent === withIndent) {
      const persistInput = normalized.match(/^persist-credentials:\s*(.+)$/)
      if (persistInput && unquote(persistInput[1]) === 'false') {
        persistFalse = true
      }
      const coneMatch = normalized.match(/^sparse-checkout-cone-mode:\s*(.+)$/)
      if (coneMatch && unquote(coneMatch[1]) === 'false') {
        coneMode = false
      }
      const sparseMatch = normalized.match(/^sparse-checkout:\s*(.*)$/)
      if (sparseMatch) {
        const val = sparseMatch[1].trim()
        if (BLOCK_SCALAR_HEADER.test(val)) {
          collectingPaths = true
        } else {
          const single = unquote(val)
          if (single) sparsePaths.push({ path: single, lineNumber })
        }
      }
    }
  }

  return { usesCheckout, persistFalse, coneMode, sparsePaths }
}

/**
 * 全局 `actions/checkout` `persist-credentials: false` 门禁（覆盖 workflow 与复合 action）。
 * 仅 `allowPersistJobs` 中显式列出的 job 允许保留默认凭据。
 */
export function checkoutPersistCredentialsViolations(text, { allowPersistJobs = [] } = {}) {
  const allowed = new Set(allowPersistJobs)
  const violations = []
  for (const block of collectStepBlocks(text)) {
    const { usesCheckout, persistFalse } = parseCheckoutStep(block)
    if (usesCheckout && !persistFalse && !allowed.has(block.job)) {
      violations.push({ job: block.job, lineNumber: block.startLine })
    }
  }
  return violations
}

/**
 * 全局 `sparse-checkout` 目录校验：
 * `actions/checkout` 默认开启 cone mode（仅接受仓库内已有相对目录路径），传入单文件路径或越界路径会在 checkout 阶段失效或越权。
 */
export function sparseCheckoutPathViolations(text, repoRoot) {
  const violations = []
  const resolvedRoot = path.resolve(repoRoot)
  for (const block of collectStepBlocks(text)) {
    const { usesCheckout, coneMode, sparsePaths } = parseCheckoutStep(block)
    if (!usesCheckout || !coneMode || sparsePaths.length === 0) continue
    for (const item of sparsePaths) {
      if (path.isAbsolute(item.path)) {
        violations.push({
          job: block.job,
          lineNumber: item.lineNumber,
          path: item.path,
          reason: 'sparse-checkout cone mode requires a relative repository directory'
        })
        continue
      }
      const target = path.resolve(resolvedRoot, item.path)
      const rel = path.relative(resolvedRoot, target)
      const insideRepo = rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
      if (!insideRepo || !fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
        violations.push({
          job: block.job,
          lineNumber: item.lineNumber,
          path: item.path,
          reason: 'sparse-checkout cone mode requires an existing repository directory'
        })
      }
    }
  }
  return violations
}

const NODE_POST_20_API_PATTERNS = [
  { name: 'import.meta.main', pattern: /\bimport\.meta\.main\b/u },
  { name: 'RegExp.escape', pattern: /\bRegExp\.escape\b/u },
  { name: 'Error.isError', pattern: /\bError\.isError\b/u },
  { name: 'fs.globSync', pattern: /\bfs\.globSync\b/u },
  { name: 'fs.glob', pattern: /\bfs\.glob\s*\(/u },
  { name: 'Object.groupBy', pattern: /\bObject\.groupBy\b/u },
  { name: 'Map.groupBy', pattern: /\bMap\.groupBy\b/u },
  { name: 'Promise.withResolvers', pattern: /\bPromise\.withResolvers\b/u },
  { name: 'URL.parse', pattern: /\bURL\.parse\b/u },
  {
    name: 'Set.prototype set methods (Node 22+)',
    pattern: /\.\s*(?:union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\s*\(/u
  }
]

const NODE_SQLITE_IMPORT_PATTERN = /(?:\b(?:from|import)\s+|\b(?:import|require)\s*\(\s*)['"]node:sqlite['"]/u
const REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'case',
  'throw',
  'typeof',
  'void',
  'delete',
  'in',
  'of',
  'yield',
  'await',
  'new',
  'else',
  'do'
])

/**
 * 剥离 JS 注释、字符串字面量与正则字面量（保留模板字符串 `${...}` 内可执行表达式与行结构），
 * 防止注释/规则表文本误报，同时避免模板插值或关键字后正则字面量致盲。
 */
function stripJsNonCode(source, { keepStrings = false } = {}) {
  let out = ''
  let state = 'code'
  let inRegexClass = false
  let lastSigChar = ''
  let lastWord = ''
  /** @type {Array<{ braceDepth: number }>} */
  const templateExprStack = []

  const canStartRegex = () =>
    lastSigChar === '' || '([{:;,=!?&|+-*~^%<>'.includes(lastSigChar) || REGEX_PRECEDING_KEYWORDS.has(lastWord)

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
    const next = source[i + 1]
    if (state === 'line_comment') {
      if (ch === '\n') {
        state = 'code'
        out += '\n'
      }
      continue
    }
    if (state === 'block_comment') {
      if (ch === '*' && next === '/') {
        state = 'code'
        i += 1
      } else if (ch === '\n') {
        out += '\n'
      }
      continue
    }
    if (state === 'single' || state === 'double') {
      if (keepStrings) out += ch
      else if (ch === '\n') out += '\n'
      if (ch === '\\' && next !== undefined) {
        if (keepStrings) out += next
        i += 1
        continue
      }
      if ((state === 'single' && ch === "'") || (state === 'double' && ch === '"')) {
        state = 'code'
        lastSigChar = ')'
        lastWord = ''
      }
      continue
    }
    if (state === 'template') {
      if (ch === '\\' && next !== undefined) {
        if (keepStrings) out += ch + next
        i += 1
        continue
      }
      if (ch === '$' && next === '{') {
        templateExprStack.push({ braceDepth: 1 })
        state = 'code'
        out += '${'
        lastSigChar = '{'
        lastWord = ''
        i += 1
        continue
      }
      if (ch === '`') {
        if (keepStrings) out += ch
        state = 'code'
        lastSigChar = ')'
        lastWord = ''
        continue
      }
      if (keepStrings) out += ch
      else if (ch === '\n') out += '\n'
      continue
    }
    if (state === 'regex') {
      if (ch === '\\' && next !== undefined) {
        i += 1
        continue
      }
      if (ch === '[') inRegexClass = true
      else if (ch === ']') inRegexClass = false
      else if (ch === '/' && !inRegexClass) {
        state = 'code'
        lastSigChar = ')'
        lastWord = ''
      } else if (ch === '\n') {
        state = 'code'
        out += '\n'
      }
      continue
    }
    if (ch === '/' && next === '/') {
      state = 'line_comment'
      i += 1
      continue
    }
    if (ch === '/' && next === '*') {
      state = 'block_comment'
      i += 1
      continue
    }
    if (ch === '/' && canStartRegex()) {
      state = 'regex'
      inRegexClass = false
      continue
    }
    if (ch === "'") {
      state = 'single'
      if (keepStrings) out += ch
      continue
    }
    if (ch === '"') {
      state = 'double'
      if (keepStrings) out += ch
      continue
    }
    if (ch === '`') {
      state = 'template'
      if (keepStrings) out += ch
      continue
    }
    if (templateExprStack.length > 0) {
      const top = templateExprStack.at(-1)
      if (ch === '{') {
        top.braceDepth += 1
      } else if (ch === '}') {
        top.braceDepth -= 1
        if (top.braceDepth === 0) {
          templateExprStack.pop()
          state = 'template'
          out += '}'
          continue
        }
      }
    }
    out += ch
    if (/[A-Za-z0-9_$]/.test(ch)) {
      lastWord = /[A-Za-z0-9_$]/.test(lastSigChar) ? lastWord + ch : ch
      lastSigChar = ch
    } else if (!/\s/.test(ch)) {
      lastSigChar = ch
      lastWord = ''
    }
  }
  return out
}

/** 扫描脱离 `mise` 的 CI 生产脚本，拦截 Node 21/22/24+ 专属标准库/语法 API（锁定 Node 20.11+ LTS 兼容基线）。 */
export function nodeLtsApiViolations(sourceCode) {
  const codeOnly = stripJsNonCode(sourceCode, { keepStrings: false })
  const codeWithStrings = stripJsNonCode(sourceCode, { keepStrings: true })
  const violations = []
  for (const { name, pattern } of NODE_POST_20_API_PATTERNS) {
    if (pattern.test(codeOnly)) {
      violations.push({ api: name })
    }
  }
  if (NODE_SQLITE_IMPORT_PATTERN.test(codeWithStrings)) {
    violations.push({ api: 'node:sqlite' })
  }
  return violations
}
