export const RELEASE_BRANCH = 'changeset-release/main'
export const REQUIRED_CONTEXT = 'check'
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

// `wails-verify.yml` 仅在三端执行根目录 `go test .`（验证数据目录变体），不跑 `backend/**` Go 单测。
export const WAILS_VERIFY_NON_BUILD_EXCLUSIONS = Object.freeze([
  ...TURBO_BUILD_NON_INPUT_EXCLUSIONS,
  '!apps/interweave/backend/**/*_test.go'
])

// `backend-verify.yml` 仅验证多架构 Docker 构建，与 `apps/*-server/.dockerignore` 同源排除文档与 Go 单测。
export const BACKEND_VERIFY_NON_BUILD_EXCLUSIONS = Object.freeze([...NON_BUILD_DOC_EXCLUSIONS, '!**/*_test.go'])

// `wails-verify.yml` 的 workspace 依赖触发路径收窄表：默认对 `@greypan/interweave-frontend`
// 依赖图闭包里的每个 workspace 包要求 `<dir>/**`；仅当包内只有特定子路径会被前端 `vite.config.ts`
// 在构建期求值导入（其余源码属于仓库门禁/策略脚本，不参与原生打包）时，在此显式声明所需触发路径，
// 避免无关改动误触发三端原生 Wails 构建。
export const WAILS_VERIFY_SCOPED_WORKSPACE_PATHS = Object.freeze({
  '@greypan/monorepo-kit': Object.freeze([
    'packages/monorepo-kit/package.json',
    'packages/monorepo-kit/vite.config.ts',
    'packages/monorepo-kit/src/vite/**',
    'packages/monorepo-kit/src/shared/**'
  ])
})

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
  job: FAST_CHECK_JOB_NAME,
  shell: 'bash',
  runs: ['pnpm run check-policy']
}

function unquote(value) {
  const plain = value.replace(/\s+#\s.*$/, '')
  return plain.startsWith("'") && plain.endsWith("'") ? plain.slice(1, -1) : plain
}

// This reader covers only the workflow shapes used by the assertions below; workflow YAML remains authoritative.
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

  for (const line of text.split(/\r?\n/)) {
    const top = line.match(/^([A-Za-z-]+):(?:\s*(.*))?$/)
    if (top) {
      section = ['on', 'jobs', 'permissions'].includes(top[1]) ? top[1] : null
      trigger = null
      triggerPaths = false
      job = null
      jobPermissions = false
      step = null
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
      const list = line.match(/^ {4}(branches|types):\s*\[(.*)\]$/)
      if (list && trigger) {
        trigger[list[1]] = list[2]
          .split(',')
          .map(entry => unquote(entry.trim()))
          .filter(Boolean)
        continue
      }
      if (line === '    paths:') {
        triggerPaths = true
        trigger.paths = []
        continue
      }
      const pathEntry = line.match(/^ {6}- '(.*?)'$/)
      if (triggerPaths && pathEntry) trigger.paths.push(pathEntry[1])
      continue
    }

    if (section === 'permissions') {
      const grant = line.match(/^ {2}([a-z-]+):\s*(.*)$/)
      if (grant) parsed.permissions[grant[1]] = unquote(grant[2])
      continue
    }

    if (section !== 'jobs') continue

    const jobStart = line.match(/^ {2}([a-z0-9-]+):$/)
    if (jobStart) {
      job = jobStart[1]
      jobPermissions = false
      step = null
      parsed.jobs[job] = { name: undefined, needs: [], if: undefined, continueOnError: undefined, permissions: {} }
      parsed.stepIdsByJob[job] = []
      continue
    }
    if (job === null) continue

    if (/^ {4}\S/.test(line)) jobPermissions = line === '    permissions:'
    if (jobPermissions) {
      const grant = line.match(/^ {6}([a-z-]+):\s*(.*)$/)
      if (grant) parsed.jobs[job].permissions[grant[1]] = unquote(grant[2])
      continue
    }

    const jobField = line.match(/^ {4}(name|needs|if|continue-on-error):\s*(.*)$/)
    if (jobField) {
      const [, field, raw] = jobField
      const value = unquote(raw)
      if (field === 'needs') {
        parsed.jobs[job].needs = value
          .replace(/^\[|\]$/g, '')
          .split(',')
          .map(entry => unquote(entry.trim()))
          .filter(Boolean)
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

  for (const line of text.split(/\r?\n/)) {
    if (/^[A-Za-z-]+:/.test(line)) {
      job = null
      inJobEnv = false
      continue
    }
    const jobStart = line.match(/^ {2}([a-z0-9-]+):$/)
    if (jobStart) {
      job = jobStart[1]
      inJobEnv = false
      continue
    }
    if (job === null) continue
    if (/^ {4}\S/.test(line)) inJobEnv = line === '    env:'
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

  for (const line of text.split(/\r?\n/)) {
    if (/^[A-Za-z-]+:/.test(line)) {
      if (step) closeStep()
      job = null
      continue
    }
    const jobStart = line.match(/^ {2}([a-z0-9-]+):$/)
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
    if (!inWith) {
      const field = line.match(/^ {8}([a-z-]+):\s*(.*)$/)
      if (!field) continue
      inWith = field[1] === 'with'
      if (field[1] === 'uses') recordUse(field[2])
      continue
    }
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

  for (const line of text.split(/\r?\n/)) {
    if (/^[A-Za-z-]+:/.test(line)) {
      close()
      job = null
      continue
    }
    const jobStart = line.match(/^ {2}([a-z0-9-]+):$/)
    if (jobStart) {
      close()
      job = jobStart[1]
      continue
    }
    if (job === null) continue
    if (/^ {6}- /.test(line)) {
      close()
      block = `${line}\n`
      continue
    }
    if (block === null) continue
    if (/^ {4}\S/.test(line)) {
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

  for (const line of text.split(/\r?\n/)) {
    if (/^[A-Za-z-]+:/.test(line)) {
      close()
      job = null
      continue
    }
    const jobStart = line.match(/^ {2}([a-z0-9-]+):$/)
    if (jobStart) {
      close()
      job = jobStart[1]
      continue
    }
    if (job === null) continue
    if (/^ {6}- /.test(line)) {
      close()
      block = `${line}\n`
      continue
    }
    if (block === null) continue
    if (/^ {4}\S/.test(line)) {
      close()
      continue
    }
    block += `${line}\n`
  }
  close()
  return violations
}
