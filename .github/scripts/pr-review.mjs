// cspell:ignore traj unreviewed
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createActionsRuntime, oneLine as oneLineBase, runCli } from './lib/actions-runtime.mjs'
import { evaluateAutoMergeEligibility, formatAutoMergeEligibilityLine } from './lib/auto-merge-eligibility.mjs'
import { SPAWN_MAX_BUFFER, commandError, createGhClient, isHttp403, resolvePullNumber, run } from './lib/github.mjs'
import {
  DIRECT_ENGINE_NAME,
  DIRECT_ERROR_FILE,
  DIRECT_ERROR_PREFIX,
  DIRECT_RUNTIME_FILE,
  DIRECT_UNUSABLE_FILE,
  classifyDirectPathRisk,
  pickDirectRuntimeMetrics,
  runDirectReview,
  sanitizeDirectError
} from './lib/pr-direct-review.mjs'
import {
  PR_REVIEW_CONFIG_ENV,
  PR_REVIEW_GATE_JOB_NAME,
  PR_REVIEW_JOB_NAME,
  PR_REVIEW_REPORTED_STATUS_CONTEXT,
  PR_REVIEW_CLEARANCE_STATUS_CONTEXT,
  RELEASE_BRANCH
} from './lib/workflow-topology.mjs'

const BASE_BRANCH = 'main'

export const FINDINGS_ARTIFACT = 'pr-review-findings'
export const CONCLUSION_MARKER = 'pr-review-conclusion'
export const LEGACY_CONCLUSION_MARKER = 'codex-review-conclusion'
const CONCLUSION_MARKERS = Object.freeze([CONCLUSION_MARKER, LEGACY_CONCLUSION_MARKER])
export const FINDINGS_FILE = 'review-findings.json'
export const META_FILE = 'review-meta.json'
export const SCOPE_FILE = 'review-scope.json'
export const SPEC_FILE = 'review-spec.json'
export const CONFIG_FILE = 'pr-review-config.json'
export const SEVERITIES = Object.freeze(['Block', 'Should fix', 'Nit'])
export const ADVISORY_AXES = Object.freeze(['standards', 'spec'])
export const ADVISORY_MAX_ITEMS = 3
export const SPEC_ISSUE_TIMEOUT_MS = 4000
export const SPEC_PER_ITEM_BYTES = 6 * 1024
export const SPEC_TOTAL_BYTES = 16 * 1024
export const SPEC_ADR_READ_LIMIT_BYTES = 64 * 1024
export const SPEC_MAX_ISSUES = 3
export const SPEC_MAX_ADRS = 3
export const REPO_QUERY_TIMEOUT_MS = 10_000
export const REPO_QUERY_MAX_PATHS = 300

// 顺序即诊断输出顺序，与 CI 拓扑断言共用同一份名单。密钥只判「有没有」，值从不写进快照、日志或 PR 评论。
export const CONFIG_ENV = PR_REVIEW_CONFIG_ENV

// 入库生成物整批滤出审查输入：它们由 generator 完整重建，没有需要人判断的改动，既不需要 diff
// 也不需要逐行 review，留在 pr.diff 与 changed_paths 里只会淹没真实源码、吃掉大 PR 的审查预算。
// 判据、清单与同步要求见 docs/agents/generated-artifacts.md；路径参考 .claude/settings.json 的 deny
// 名单，按清单取可表达的最小 glob：单文件生成物收到具体文件，目录型产物仍按目录通配。用 glob magic
// 让前导 **/ 同时覆盖嵌套与根级路径；review-scope.json 记 excluded_pathspecs 便于审计。
// 这份名单必须留在取自 PR base 的可信脚本里：从 PR head 的工作树读名单等于让作者自定义审查范围。
export const REVIEW_EXCLUDE_PATHSPECS = Object.freeze([
  ':(exclude,glob)**/generated/**',
  ':(exclude,glob)apps/*/frontend/bindings/**',
  ':(exclude,glob)apps/*-server/internal/gen/**',
  ':(exclude,glob)**/routeTree.gen.ts',
  ':(exclude,glob)**/typed-router.d.ts',
  ':(exclude,glob)**/auto-imports.d.ts',
  ':(exclude,glob)packages/icons/src/index.ts'
])

const FINDING_FIELDS = Object.freeze(['severity', 'file', 'line', 'problem', 'suggestion'])
const COVERAGE_FIELDS = Object.freeze(['inspected', 'uncovered'])
const SHA_PATTERN = /^[0-9a-f]{40,64}$/iu
const FIELD_LIMIT = 700
// 未覆盖清单是给人看的行动提示，不是全量报表；超出部分留在 artifact 里，别把评论撑爆。
const UNCOVERED_LIMIT = 5

// 结论评论只有一条，就地更新会把上一版刷掉。状态轨迹留最近若干条，够回答「这次恢复了吗」。
const TRAJECTORY_LIMIT = 8
const TRAJECTORY_PREFIX = '- 状态轨迹：'
// 轨迹条目会被下一版正文重新解析再写一次，所以只有形状受控的故障码才进条目。
const TRAJECTORY_CODE_PATTERN = /^[A-Za-z0-9_-]{1,40}$/u

// 模型 job 的原始错误只在 CI run 的 job 日志里；写回 job 读它来做分流指引，job 名与 ci.yml 的 `name:` 一致。
const REVIEW_JOB_NAME = PR_REVIEW_JOB_NAME
const GATE_JOB_NAME = PR_REVIEW_GATE_JOB_NAME
// 日志里的 `ERROR:` 被颜色码包住（`ESC[1mESC[31mERROR:`），不先剥掉就找不到 JSON 载荷。
// 匹配对象就是 ESC 控制字符本身，这里的 no-control-regex 告警是误报。
// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\u001b\[[0-9;]*m/gu
// 轨迹历史只从 marker 行的这个字段读回；可见行仅做展示，不参与续写。
const MARKER_TRAJECTORY_FIELD = / traj=(.+) -->$/u
// 读回的轨迹条目必须整条符合形状，否则视为被人工编辑过或被拼坏的字段，不给它续写的资格。
const TRAJECTORY_ENTRY_PATTERN =
  /^(?:\d{2}-\d{2} \d{2}:\d{2}Z )?(reviewed|blocked|stale|unreviewed|error|not_applicable)(?:\([A-Za-z0-9_-]{1,40}\))?(?:\/(none|triggered|exhausted|failed))?$/u

// 空壳与不可用输出都只自动重跑一次：重跑完成会再触发一次 workflow_run，第二次必须停下来转人工。
export const AUTO_RETRY_ERROR_CODES = Object.freeze(['missing_coverage', 'unusable_output'])
export const AUTO_RETRY_LIMIT = 1
export const AUTO_RETRY_STATES = ['none', 'triggered', 'exhausted', 'failed']

// 步骤被跳过或 output 丢失时 state 会是空串；白名单外的任何值都不能当成某个恢复档渲染。
export function normalizeAutoRetryState(value) {
  return AUTO_RETRY_STATES.includes(value) ? value : 'none'
}

/**
 * 结论评论最终用哪一档恢复状态。
 * 兜底判定放在脚本里而不是写成 `state || (outcome == 'failure' && 'failed') || 'none'`：
 * 后者依赖 Actions 表达式「&& / || 返回操作数」这一未明文记录的语义，脚本内判定可做求值级单测。
 * 当 `auto-retry-empty-review` 因 `attempt >= 2` 被 workflow `if:` 跳过时，由无副作用纯函数补算 `'exhausted'`。
 */
export function resolveAutoRetryState(env = process.env, { meta = null, triggerMode = '' } = {}) {
  const state = normalizeAutoRetryState(env.PR_REVIEW_AUTO_RETRY_STATE)
  if (state !== 'none') return state
  // job 级崩溃（未执行到 auto_retry 步骤）或进程级崩溃导致 output 缺失时均归入 failed。
  if (env.PR_REVIEW_AUTO_RETRY_JOB_RESULT === 'failure' || env.PR_REVIEW_AUTO_RETRY_OUTCOME === 'failure') {
    return 'failed'
  }
  if (triggerMode === 'workflow_run' && meta) {
    const decision = autoRetryDecision({
      meta,
      runAttempt: env.WORKFLOW_RUN_ATTEMPT,
      runConclusion: env.PR_REVIEW_RUN_CONCLUSION,
      reportAttempt: env.WORKFLOW_REPORT_ATTEMPT
    })
    if (decision.state === 'exhausted') return 'exhausted'
  }
  return 'none'
}

function emptyCounts() {
  return Object.fromEntries(SEVERITIES.map(severity => [severity, 0]))
}

function requireSha(value, label) {
  if (typeof value !== 'string' || !SHA_PATTERN.test(value)) throw new Error(`${label} is not a commit SHA: ${value}`)
  return value
}

/**
 * `coverage` 是「这次到底查了什么」的唯一凭据，也是空 findings 与「没查就收尾」之间唯一的区分。
 * 结构错了按契约失败处理（整份结论作废）；整个字段缺席则交给 validate 判 `missing_coverage`，
 * 好让故障码说清是「模型没交证据」而不是「输出不可解析」。
 */
function parseCoverage(value) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('review output coverage must be an object')
  const unknown = Object.keys(value).filter(key => !COVERAGE_FIELDS.includes(key))
  if (unknown.length > 0) throw new Error(`review output coverage has unknown fields: ${unknown.join(', ')}`)
  const coverage = {}
  for (const field of COVERAGE_FIELDS) {
    if (!(field in value)) throw new Error(`review output coverage is missing ${field}`)
    if (!Array.isArray(value[field])) throw new Error(`review output coverage.${field} must be an array`)
    coverage[field] = value[field].map((entry, index) => {
      if (typeof entry !== 'string' || entry.trim() === '') {
        throw new Error(`review output coverage.${field}[${index}] must be a non-empty string`)
      }
      return entry.trim()
    })
  }
  return coverage
}

// 模型偶尔把前置推理块或 markdown 围栏写进最终答复：前导的成对闭合 XML 推理标签块（4–12 位 ASCII 字母标签名，
// 如 <reasoning>...</reasoning> 或 <thought>...</thought>），或包住整份 JSON 的围栏。
// 只剥前导完整推理块与整体围栏（推理永远先于结论生成，不剥尾随块），按开闭标签名同名（忽略大小写）配对，
// 且块体内部不跨越同名标签，不做「从散文里抠最外层花括号」。
const LEADING_TAG_OPEN = /^<([a-zA-Z]{4,12})(?:[ \t][^>\n/]*)?>/u
const WHOLE_CODE_FENCE = /^\s*(`{3,})[^\n]*\n([\s\S]*?)\n?\1\s*$/u

function stripLeadingWrapperBlock(text) {
  const trimmed = text.trimStart()
  const match = LEADING_TAG_OPEN.exec(trimmed)
  if (!match) return null
  const openRaw = match[0]
  const tag = match[1]
  const afterOpen = trimmed.slice(openRaw.length)
  const closeMatch = new RegExp(`</${tag}>`, 'iu').exec(afterOpen)
  if (!closeMatch) return null
  const inner = afterOpen.slice(0, closeMatch.index)
  if (new RegExp(`</?${tag}(?=[>\\s/])`, 'iu').test(inner)) return null
  return afterOpen.slice(closeMatch.index + closeMatch[0].length)
}

/**
 * 剥掉 JSON 之外的前导推理块与外层代码围栏，返回剥完的文本与用到的步骤（`reasoning-block` / `code-fence`）。
 * 未闭合的推理块或尾随内容不剥：那时分不清哪一段是推理、哪一段是结论，只能按不可用处理。
 * 调用方把步骤写进结论 meta，清洗过的事实与原始答复一样可审计。
 */
export function normalizeReviewOutput(raw) {
  let text = String(raw).replace(/^\uFEFF/u, '')
  const steps = []
  let changed = true
  while (changed) {
    changed = false
    const stripped = stripLeadingWrapperBlock(text)
    if (stripped !== null) {
      text = stripped
      steps.push('reasoning-block')
      changed = true
      continue
    }
    const fence = WHOLE_CODE_FENCE.exec(text)
    if (fence) {
      text = fence[2]
      steps.push('code-fence')
      changed = true
    }
  }
  return { text: text.trim(), steps: [...new Set(steps)] }
}

/**
 * 先按原样解析，失败后才剥包装层重试。原样合法的输出永不走清洗分支，
 * 因此这条路径只影响本来就会被判 `unusable_output` 的输入。
 */
function parseReviewJson(raw) {
  try {
    return { value: JSON.parse(raw), steps: [] }
  } catch (error) {
    const { text, steps } = normalizeReviewOutput(raw)
    try {
      return { value: JSON.parse(text), steps }
    } catch (normalizedError) {
      const wrapper = steps.length > 0 ? ` after removing ${steps.join(' and ')}` : ''
      const detail = steps.length > 0 ? normalizedError.message : error.message
      throw new Error(`review output is not valid JSON${wrapper}: ${detail}`)
    }
  }
}

/**
 * 模型输出是门禁的唯一输入，必须先过结构校验：未知档位、未知字段或空文本都会让结论不可信，
 * 宁可判「未审查」，也不带着半截 JSON 去拦或放。
 * `summary` 只是评论顶部的一行摘要，缺它不影响档位与阻断判定，因此不做硬校验：
 * 把装饰性字段判成致命错误，代价是整份 findings 作废、门却在绿色里沉默。
 * 返回值里的 `sanitized` 记录这次剥掉了哪层包装；结构校验对剥完的文本照常全量执行。
 */
export function parseReviewFindings(raw) {
  const { value, steps } = parseReviewJson(raw)
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('review output must be a JSON object')
  const summary = typeof value.summary === 'string' ? value.summary.trim() : ''
  const coverage = parseCoverage(value.coverage)
  if (!Array.isArray(value.findings)) throw new Error('review output needs a findings array')

  const findings = value.findings.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`finding ${index} must be an object`)
    }
    const unknown = Object.keys(entry).filter(key => !FINDING_FIELDS.includes(key))
    if (unknown.length > 0) throw new Error(`finding ${index} has unknown fields: ${unknown.join(', ')}`)
    for (const field of FINDING_FIELDS) {
      if (!(field in entry)) throw new Error(`finding ${index} is missing ${field}`)
    }
    if (!SEVERITIES.includes(entry.severity))
      throw new Error(`finding ${index} has unknown severity: ${entry.severity}`)
    for (const field of ['file', 'problem', 'suggestion']) {
      if (typeof entry[field] !== 'string') throw new Error(`finding ${index}.${field} must be a string`)
    }
    if (entry.problem.trim() === '') throw new Error(`finding ${index}.problem must not be empty`)
    if (!Number.isInteger(entry.line) || entry.line < 0) {
      throw new Error(`finding ${index}.line must be a non-negative integer`)
    }
    return {
      severity: entry.severity,
      file: entry.file.trim(),
      line: entry.line,
      problem: entry.problem.trim(),
      suggestion: entry.suggestion.trim()
    }
  })

  const advisory = parseAdvisoryList(value.advisory)
  const counts = emptyCounts()
  for (const finding of findings) counts[finding.severity] += 1
  return { summary, coverage, findings, advisory, counts, sanitized: steps }
}

function parseAdvisoryList(rawAdvisory) {
  if (!Array.isArray(rawAdvisory)) return []
  const items = []
  for (const entry of rawAdvisory) {
    if (items.length >= ADVISORY_MAX_ITEMS) break
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    if (!ADVISORY_AXES.includes(entry.axis)) continue
    if (typeof entry.file !== 'string' || typeof entry.note !== 'string') continue
    const note = entry.note.trim()
    if (!note) continue
    if (!Number.isInteger(entry.line) || entry.line < 0) continue
    items.push({
      axis: entry.axis,
      file: entry.file.trim(),
      line: entry.line,
      note
    })
  }
  return items
}

function extractUncoveredPath(entry) {
  const token = String(entry ?? '')
    .trim()
    .split(/\s+/u)[0]
  if (!token) return ''
  return token.replace(/:\d+(?:-\d+)?$/u, '').replace(/^\.\//u, '')
}

/** 增量结果必须逐项处置历史发现，覆盖记录跨轮累计；本轮已补读的路径自动从历史未覆盖中消解。 */
export function inheritReviewHistory(parsed, raw, prior) {
  // 与本轮结论共用同一条解析路径，否则带包装层的增量输出会在这里二次判死。
  const resolutions = parseReviewJson(raw).value.prior_resolutions
  if (!Array.isArray(resolutions) || resolutions.length !== prior.findings.length)
    throw new Error('incremental review must account for every prior finding')
  const byIndex = new Map()
  for (const entry of resolutions) {
    if (
      !entry ||
      !Number.isInteger(entry.index) ||
      entry.index < 0 ||
      entry.index >= prior.findings.length ||
      typeof entry.resolved !== 'boolean' ||
      typeof entry.evidence !== 'string' ||
      !entry.evidence.trim() ||
      byIndex.has(entry.index)
    )
      throw new Error('invalid prior finding resolution')
    byIndex.set(entry.index, entry)
  }
  const findings = [...parsed.findings, ...prior.findings.filter((_, index) => !byIndex.get(index).resolved)]
  const counts = emptyCounts()
  for (const finding of findings) counts[finding.severity]++
  return {
    ...parsed,
    findings,
    counts,
    coverage: {
      inspected: [...new Set([...prior.coverage.inspected, ...parsed.coverage.inspected])],
      uncovered: [
        ...new Set([
          ...prior.coverage.uncovered.filter(entry => {
            const target = extractUncoveredPath(entry)
            if (!target) return true
            return !parsed.coverage.inspected.some(p => String(p).trim().replace(/^\.\//u, '') === target)
          }),
          ...parsed.coverage.uncovered
        ])
      ]
    }
  }
}

/**
 * `coverage` 是结论的一部分，不是可选装饰：schema 已列为必填，缺了就是模型没按契约输出，
 * 不论有没有 findings 都判 `missing_coverage`——否则交一条 Nit 就能绕开整条覆盖规则。
 * 空 findings 时另外要求清单真的落到本次改动的路径上：只读了判据文档就收尾，正是要区分的早停。
 * 返回空串表示通过，否则返回写进结论的失败原因。diff 为空时整条豁免：那时没有改动可读。
 */
export function coverageGap(parsed, scope) {
  if (scope.empty_diff) return ''
  if (!parsed.coverage) return 'the conclusion carries no coverage list'
  if (parsed.findings.length > 0) return ''
  const inspected = parsed.coverage.inspected ?? []
  if (inspected.length === 0) return 'the review reported no findings without listing a single inspected path'
  const changed = Array.isArray(scope.changed_paths) ? scope.changed_paths : []
  if (!inspected.some(entry => touchesChangedPath(entry, changed)))
    return 'the review reported no findings but inspected none of the changed paths'
  return ''
}

/**
 * 旧结论要被复用，还得先来自当前契约：`coverage` 是这一版才加上的必填字段，
 * 没有它的产物一律不能沿用，否则一次没有证据的审查会借复用回到绿色。
 */
function reuseCoverageGap(parsed, scope) {
  if (!parsed.coverage) return 'the prior conclusion carries no coverage list'
  return coverageGap(parsed, scope)
}

/**
 * `inspected` 里的路径可能带 `./`、`path:line` 后缀或结尾斜杠，按最宽松的方式归一。
 * 只接受与改动文件**完全相等**的路径：写父目录（`docs`）不等于读过 `docs/agents/review.md`，
 * 拿目录当命中会把「哪条改动被看过」这个唯一判据换成「看过某个目录」。
 */
function touchesChangedPath(entry, changed) {
  const normalized = String(entry)
    .trim()
    .replace(/^\.\//u, '')
    .replace(/:\d+(?::\d+)?$/u, '')
    .replace(/\/+$/u, '')
  if (normalized === '') return false
  return changed.includes(normalized)
}

export function resolveReviewRange({ baseSha, headSha, priorHeadSha, command = run }) {
  const base = requireSha(baseSha, 'PR base SHA')
  const head = requireSha(headSha, 'PR head SHA')
  for (const sha of [base, head]) {
    try {
      command('git', ['cat-file', '-e', `${sha}^{commit}`])
    } catch {
      // PR 分支落后 base 时，检出 head 不会带上 base 的最新提交，merge base 之外还要能读到 base。
      command('git', ['fetch', '--no-tags', 'origin', sha])
    }
  }
  const mergeBaseSha = requireSha(command('git', ['merge-base', base, head]).trim(), 'merge base SHA')
  let startSha = mergeBaseSha
  let diffBaseSha = mergeBaseSha
  if (priorHeadSha) {
    const prior = requireSha(priorHeadSha, 'prior review head SHA')
    try {
      command('git', ['cat-file', '-e', `${prior}^{commit}`])
    } catch {
      command('git', ['fetch', '--no-tags', 'origin', prior])
    }
    command('git', ['merge-base', '--is-ancestor', prior, head])
    try {
      command('git', ['merge-base', '--is-ancestor', mergeBaseSha, prior])
      diffBaseSha = prior
    } catch {
      // PR 分支通过 merge commit 合入更新后的 base（如 gh pr update-branch）时，merge-base 前移到
      // 新 base 提交，不再是 prior 的祖先。用 git merge-tree --write-tree 合成 prior 与新 merge-base
      // 的无冲突三方合并树作为 diff 起点，滤掉纯上游 base 改动、只保留 prior 之后 PR 分支的净增量；
      // 存在合并冲突时命令非零退出，由调用方回退全量审查。
      const mergedTree = command('git', ['merge-tree', '--write-tree', prior, mergeBaseSha]).trim()
      diffBaseSha = requireSha(mergedTree, 'incremental merge-tree SHA')
    }
    startSha = prior
  }
  const diff = command('git', ['diff', '--no-color', diffBaseSha, head, '--', ...REVIEW_EXCLUDE_PATHSPECS])
  // 覆盖度判定需要知道「这次到底改了哪些文件」，否则只读了判据文档也能自称审查过。
  const names = command('git', ['diff', '--name-only', '-z', diffBaseSha, head, '--', ...REVIEW_EXCLUDE_PATHSPECS])
  const changedPaths = names.split('\u0000').filter(name => name !== '')
  return {
    baseSha: base,
    headSha: head,
    mergeBaseSha,
    ...(priorHeadSha ? { startSha, ...(diffBaseSha !== startSha ? { diffBaseSha } : {}) } : {}),
    diff,
    changedPaths
  }
}

export function readConclusion(directory) {
  const findingsPath = path.join(directory, FINDINGS_FILE)
  const metaPath = path.join(directory, META_FILE)
  if (!fs.existsSync(metaPath)) return null
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
  if (!fs.existsSync(findingsPath)) return { meta, findings: null }
  const findings = parseReviewFindings(fs.readFileSync(findingsPath, 'utf8'))
  return {
    meta: {
      ...meta,
      findings: findings.findings,
      advisory: findings.advisory,
      summary: findings.summary,
      coverage: findings.coverage
    },
    findings
  }
}

function readTrustedAssetHashes(trustedRoot) {
  const directPromptFile = path.join(trustedRoot, 'pr-review/prompts/review-direct.md')
  const schemaFile = path.join(trustedRoot, 'pr-review/schemas/review-findings.schema.json')
  const turn1SchemaFile = path.join(trustedRoot, 'pr-review/schemas/review-turn1.schema.json')
  if (!fs.existsSync(directPromptFile) || !fs.existsSync(schemaFile) || !fs.existsSync(turn1SchemaFile)) {
    return null
  }
  try {
    const directPromptText = fs.readFileSync(directPromptFile, 'utf8')
    const schemaText = fs.readFileSync(schemaFile, 'utf8')
    const turn1SchemaText = fs.readFileSync(turn1SchemaFile, 'utf8')
    return {
      review_direct_prompt_sha256: createHash('sha256').update(directPromptText).digest('hex'),
      review_schema_sha256: createHash('sha256').update(schemaText).digest('hex'),
      review_turn1_schema_sha256: createHash('sha256').update(turn1SchemaText).digest('hex')
    }
  } catch {
    return null
  }
}

/** 配置快照只保留非密钥字段；指纹把后台配置、排除清单、附加请求头模板哈希与可信审查契约绑成复用键的一部分。 */
export function inspectConfig(env = process.env, { trustedRoot = path.resolve(import.meta.dirname, '..') } = {}) {
  const text = name => (env[name] ?? '').trim()
  const missing = CONFIG_ENV.filter(name => text(name) === '')
  const values = {
    endpoint: text('PR_REVIEW_ENDPOINT'),
    model: text('PR_REVIEW_MODEL'),
    effort: text('PR_REVIEW_EFFORT'),
    key_present: text('PR_REVIEW_API_KEY') !== ''
  }
  // 排除清单、可信 prompt/schema 与附加请求头模板（仅取哈希，绝不落明文到配置快照）也是审查输入：
  // 任意项变更或契约文件缺失（fail-closed 返回空指纹）都不能让旧结论借复用回到绿色。
  const extraHeadersRaw = text('PR_REVIEW_EXTRA_HEADERS')
  const extraHeadersSha256 = extraHeadersRaw ? createHash('sha256').update(extraHeadersRaw).digest('hex') : ''
  const assetHashes = readTrustedAssetHashes(trustedRoot)
  const fingerprint = assetHashes
    ? createHash('sha256')
        .update(
          JSON.stringify({
            engine: DIRECT_ENGINE_NAME,
            ...values,
            excluded_pathspecs: REVIEW_EXCLUDE_PATHSPECS,
            extra_headers_sha256: extraHeadersSha256,
            ...assetHashes
          })
        )
        .digest('hex')
        .slice(0, 16)
    : ''
  return { present: missing.length === 0, missing, config: { ...values, fingerprint } }
}

export function readConfig(env = process.env) {
  const file = path.join(env.RUNNER_TEMP ?? '.', CONFIG_FILE)
  if (!fs.existsSync(file)) return null
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/**
 * `error` 是配置或调用故障，`unreviewed` 是模型跑完却没给出可用结论；两者都是审查链路的故障，
 * 都要让门变红。绿色只留给「已审查」「已过时」与「不适用」——绿色必须意味着有结论可读。
 */
export function deriveConclusion({ meta, findings, liveHeadSha, error, notApplicable = false }) {
  const counts = findings?.counts ?? emptyCounts()
  if (meta?.status === 'error') {
    return {
      status: 'error',
      reason: meta.error ?? 'the PR review failed',
      code: meta.error_code ?? 'unknown',
      counts,
      blocking: true
    }
  }
  // 状态是权威：`unreviewed` 即使带着 findings 也不是「已审查」，
  // findings 只说明这次审查看到了什么，不能把一份不可用的结论洗成绿色。
  if (meta?.status === 'unreviewed') {
    return {
      status: 'unreviewed',
      reason: meta.error ?? error ?? 'the review job produced no conclusion',
      code: meta.error_code ?? 'unusable_output',
      counts,
      blocking: true
    }
  }
  if (error || !findings || !meta) {
    if (notApplicable) {
      return {
        status: 'not_applicable',
        reason: error ?? 'the review job did not run for this pull request',
        counts,
        blocking: false
      }
    }
    return {
      status: 'error',
      reason: error ?? 'the review job produced no conclusion',
      code: 'artifact_missing',
      counts,
      blocking: true
    }
  }
  if (meta.head_sha !== liveHeadSha) {
    return {
      status: 'stale',
      reason: `the PR head moved from ${meta.head_sha} to ${liveHeadSha}`,
      counts,
      blocking: false
    }
  }
  return { status: 'reviewed', reason: '', counts, blocking: counts.Block > 0 }
}

/**
 * 空壳结论是否值得自动重跑一次，以及结论评论该显示哪一档恢复状态。
 *
 * 上限有两个维度，都钉在 AUTO_RETRY_LIMIT：
 * - runAttempt 是触发本次写回 workflow 的 CI run 的 attempt（来自 workflow_run payload）；重跑 CI 后的
 *   新事件里它是 2，用来挡住「第二次写回 workflow 的 run」。
 * - reportAttempt 是写回 run 自己的 attempt（github.run_attempt）。人工 re-run 写回 run 时
 *   payload 仍是原始事件（runAttempt 依旧是 1），只有这个量会递增；不判它就会再 POST 一次
 *   rerun-failed-jobs，突破「每个 CI run 只自动重跑一次」。两个量不能互相替代（ADR-0011）。
 *
 * 顺序按「先排除不该恢复的情形 → 再判上限是否已用尽 → 才允许重跑」分层：CI 非 failure 时
 * 不该因 attempt 已用尽就误报「自动重跑 1 次仍不可用」；字段不可读一律优先于「已用尽」，
 * 否则会拿一个坏掉的值宣称 exhausted，也不符合「任一不可读 → none」的口径。
 *
 * @param {object} input
 * @param {object|null} input.meta 本轮下载的 review-meta.json。
 * @param {number|string|undefined} input.runAttempt 触发写回 workflow 的 CI run 的 attempt；拿不到就不重跑。
 * @param {string|undefined} input.runConclusion 触发写回 workflow 的 CI run 的 conclusion。
 * @param {number|string|undefined} input.reportAttempt 写回 run 自己的 attempt；拿不到就不重跑。
 * @returns {{action: 'rerun'|'skip', state: 'triggered'|'exhausted'|'none', reason: string}}
 *   无副作用；真正的 rerun 由调用方按 action 执行。
 */
export function autoRetryDecision({ meta, runAttempt, runConclusion, reportAttempt }) {
  if (meta?.status !== 'unreviewed' || !AUTO_RETRY_ERROR_CODES.includes(meta?.error_code)) {
    return { action: 'skip', state: 'none', reason: 'the conclusion is not a retryable unreviewed output' }
  }
  // 总闸门最先判：CI 没判红就谈不上恢复，即便拿到的 artifact 是上一轮的旧空壳。
  if (runConclusion !== 'failure') {
    return { action: 'skip', state: 'none', reason: `the CI run concluded ${String(runConclusion)}` }
  }
  const attempt = Number(runAttempt)
  if (!Number.isInteger(attempt) || attempt < 1) {
    return { action: 'skip', state: 'none', reason: `run_attempt is unavailable (${String(runAttempt)})` }
  }
  const report = Number(reportAttempt)
  if (!Number.isInteger(report) || report < 1) {
    return { action: 'skip', state: 'none', reason: `report run_attempt is unavailable (${String(reportAttempt)})` }
  }
  // 两个维度都合法、都为 1 才允许重跑；任一大于上限就停在 exhausted。
  // exhausted 而不是 none：none 会让结论评论退回「人工再重跑一次」的旧指引，把已用掉的上限说成还没用。
  if (attempt > AUTO_RETRY_LIMIT) {
    return { action: 'skip', state: 'exhausted', reason: `run_attempt ${attempt} already used the single auto retry` }
  }
  if (report > AUTO_RETRY_LIMIT) {
    return {
      action: 'skip',
      state: 'exhausted',
      reason: `report workflow was re-run (attempt ${report}); the single auto retry is already used`
    }
  }
  return {
    action: 'rerun',
    state: 'triggered',
    reason:
      meta.error_code === 'unusable_output'
        ? 'first attempt produced an unusable review output'
        : 'first attempt produced an empty review conclusion'
  }
}

/**
 * 评论正文会交给 GitHub 渲染 Markdown。模型文本里的尖括号必须当文本处理，
 * 否则 `<script>` 会变成 HTML；直接删除又会吃掉 `Plugin<ToolchainApi, KitCtx>`。
 * 这里不把「代码段识别正确」当作安全前提：先把所有内容按 HTML 转义，
 * 命中代码段时再包一层自己生成的 `<code>`。即使识别错了，输入也已转义，
 * 最坏结果只是格式不对，不会漏出标签。
 */
function isEscaped(text, index) {
  let backslashes = 0
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor -= 1) backslashes += 1
  return backslashes % 2 === 1
}

function escapeHtml(value) {
  return String(value).replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;')
}

function richText(value) {
  const text = oneLine(value)
  let result = ''
  let index = 0
  while (index < text.length) {
    let tick = text.indexOf('`', index)
    // CommonMark：反斜杠转义的反引号是普通字符；代码段内反斜杠不转义，所以只查开符。
    while (tick !== -1 && isEscaped(text, tick)) tick = text.indexOf('`', tick + 1)
    if (tick === -1) {
      result += escapeHtml(text.slice(index))
      break
    }
    result += escapeHtml(text.slice(index, tick))
    let runEnd = tick
    while (text[runEnd] === '`') runEnd += 1
    const run = runEnd - tick
    let close = -1
    let search = runEnd
    while (search < text.length) {
      const next = text.indexOf('`', search)
      if (next === -1) break
      let end = next
      while (text[end] === '`') end += 1
      if (end - next === run) {
        close = next
        break
      }
      search = end
    }
    if (close === -1) {
      // 没有同长度闭合的 run 是普通文本，后面的合法代码段仍要识别。
      result += escapeHtml(text.slice(tick, runEnd))
      index = runEnd
      continue
    }
    // CommonMark 会去掉代码段首尾各一个空格（内容全是空格时除外）。
    let content = text.slice(runEnd, close)
    if (content.length > 1 && content.startsWith(' ') && content.endsWith(' ') && content.trim() !== '') {
      content = content.slice(1, -1)
    }
    result += `<code>${escapeHtml(content)}</code>`
    index = close + run
  }
  return result
}

function plainText(value) {
  return escapeHtml(oneLine(value))
}

function codeSpan(value) {
  return `<code>${escapeHtml(oneLine(value))}</code>`
}

function oneLine(value) {
  return oneLineBase(value, FIELD_LIMIT)
}

function location(finding) {
  // 路径会进行内代码：换行会断开段落，先折成一行。
  const file = finding.file.replace(/\s+/gu, ' ')
  if (file === '') return finding.line === 0 ? '整体' : `行 ${finding.line}`
  return finding.line === 0 ? file : `${file}:${finding.line}`
}

// 评论是就地更新的：创建时间永远停在第一次写回那一刻，所以「这版结论是什么时候生成的」
// 只能由正文自己说明，否则读者会把一条已刷新的结论当成旧的。
function stamp(value) {
  if (typeof value !== 'string' || value === '') return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = part => String(part).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}Z`
}

/** 结论档位。hidden marker、正文标题与状态轨迹共用这一个判据。 */
export function conclusionVerdict(status) {
  return status.status === 'reviewed' && status.blocking ? 'blocked' : status.status
}

function parseTrajectory(body) {
  if (typeof body !== 'string' || body === '') return []
  // 只认 marker 行。可见的 `- 状态轨迹：` 前缀模型能在 `summary` 或一条 `uncovered` 里原样写出来，
  // 而 marker 需要字面量 `<!--`：所有模型可控文本都过 escapeHtml，产不出这个前缀。
  const markerLine = body
    .split('\n')
    .find(line => CONCLUSION_MARKERS.some(marker => line.startsWith(`<!-- ${marker} `)))
  if (!markerLine) return []
  const field = markerLine.match(MARKER_TRAJECTORY_FIELD)
  if (!field) return []
  const entries = field[1]
    .split('|')
    .map(entry => entry.trim())
    .filter(entry => entry !== '')
  // 形状外置过一次（人工编辑评论）或字段被拼接坏时整行作废，不给它续写的资格。
  if (!entries.every(entry => TRAJECTORY_ENTRY_PATTERN.test(entry))) return []
  return entries
}

/**
 * 状态轨迹的下一版内容：读上一版 marker 里的历史、追加本次、连续重复只留一次、尾部保留最近若干条。
 *
 * 条目形如 `11-09 08:49Z error(model_failed)`；同分钟同档位的重复更新会被去重，所以正文不变时
 * commandReport 的「已是最新」短路仍然成立。故障码按正文 `- 故障码：` 的同一形状写入，只有码本身
 * 形状不受控时才省略。
 *
 * @param {object} input
 * @param {string} [input.previousBody] 评论上一版正文，历史从其 marker 行读取；没有则从头开始。
 * @param {string} input.verdict 本次档位，取 conclusionVerdict。
 * @param {string} [input.code] 本次故障码。
 * @param {string} [input.autoRetry] 恢复档位，只在空壳码上附加。
 * @param {string} [input.generatedAt] 结论生成时间；无效则条目不带时间。
 * @returns {string[]} 含本次的轨迹条目
 */
export function trajectoryEntries({ previousBody = '', verdict, code = '', autoRetry = 'none', generatedAt = '' }) {
  const generated = stamp(generatedAt)
  // 分钟级时间戳是「这版结论什么时候生成」的留痕；年月与同一条评论的「结论生成于」重复。
  const time = generated === '' ? '' : `${generated.slice(5)} `
  const error = code === '' || !TRAJECTORY_CODE_PATTERN.test(code) ? '' : `(${code})`
  const retry = AUTO_RETRY_ERROR_CODES.includes(code) ? `/${normalizeAutoRetryState(autoRetry)}` : ''
  const entry = `${time}${verdict}${error}${retry}`
  const previous = parseTrajectory(previousBody)
  if (previous.at(-1) === entry) return previous
  return [...previous, entry].slice(-TRAJECTORY_LIMIT)
}

const DIRECT_ENGINE_ERROR_LINE = /^(?:\d{4}-\d{2}-\d{2}T\S+\s+)?PR_REVIEW_DIRECT_ERROR:\s*(.+)$/u

/**
 * 从审查 job 日志里取第一条模型错误：
 * 优先匹配直调引擎输出的 `PR_REVIEW_DIRECT_ERROR:` 前缀行，其次回退解析结构化 `ERROR: {...}` JSON 中的 `error.message`。
 */
export function firstModelErrorLine(log) {
  if (typeof log !== 'string' || log === '') return ''
  const lines = log.split('\n')
  for (const rawLine of lines) {
    const line = rawLine.replace(ANSI_PATTERN, '')
    const directMatch = DIRECT_ENGINE_ERROR_LINE.exec(line.trim())
    if (directMatch?.[1]?.trim()) return oneLine(directMatch[1].trim())
  }
  for (const rawLine of lines) {
    const line = rawLine.replace(ANSI_PATTERN, '')
    const index = line.indexOf('ERROR:')
    if (index === -1) continue
    const payload = line.slice(index + 'ERROR:'.length).trim()
    if (!payload.startsWith('{')) continue
    let message
    try {
      message = JSON.parse(payload)?.error?.message
    } catch {
      continue
    }
    if (typeof message === 'string' && message.trim() !== '') return oneLine(message.replace(ANSI_PATTERN, ''))
  }
  return ''
}

/** 尽力取模型 job 日志里的错误：拿不到 job、日志读失败或没有结构化错误都只降级，不能让诊断辅助判红写回 job。 */
export function readModelLegError(adapter, runId) {
  if (typeof runId !== 'string' || !/^\d+$/u.test(runId)) return ''
  try {
    const jobId = adapter.runJobs(runId).find(job => job?.name === REVIEW_JOB_NAME)?.id
    return jobId === undefined ? '' : firstModelErrorLine(adapter.jobLog(jobId))
  } catch {
    return ''
  }
}

/**
 * 同一个「审查失败」背后是四种不同故障，一刀切文案会把「改后台配置」推给只想重跑的读者。
 * 分流口径与 `docs/agents/review.md` 的 `error` 处置一致。
 */
function errorGuidance(code) {
  if (code === 'model_failed') {
    return `本次审查没有跑成：模型 job 自己没跑完。先看 \`${REVIEW_JOB_NAME}\` job 里 \`Review pull request\` 的日志——网关 5xx、输出截断或瞬时错误可直接重跑失败 job（\`gh run rerun --failed\`）或重跑整条 run，只有日志指向配置或模型侧拒绝才改 GitHub 后台。`
  }
  if (code === 'config_missing') {
    return '本次审查没有跑成：检查 GitHub 后台的 secrets/variables 与 CI 日志，配置齐全后重跑。'
  }
  if (code === 'artifact_missing') {
    return '本次审查没有跑成：门禁没拿到审查产物。先核对审查 job 的 `Upload review findings` 与写回 job 的 `Download review findings`，再重跑整条 run。'
  }
  return `本次审查没有跑成：先看 \`${REVIEW_JOB_NAME}\` job 的日志定位故障，再重跑整条 run；只有日志指向后台配置才改 secrets/variables。`
}

export function renderConclusion({
  conclusion,
  meta,
  pullNumber,
  autoRetry = 'none',
  modelError = '',
  trajectory = [],
  autoMergeEligibility = null,
  gateOverride = null,
  clearanceAck = null,
  runUrl = ''
}) {
  const retryState = normalizeAutoRetryState(autoRetry)
  const autoRetryExplained = retryState !== 'none'
  const labels = {
    reviewed: '已审查',
    unreviewed: '未审查',
    stale: '已过时',
    error: '审查失败',
    not_applicable: '不适用'
  }
  const verdict = conclusionVerdict(conclusion)
  const countsTotal = SEVERITIES.reduce((total, severity) => total + (conclusion.counts[severity] ?? 0), 0)
  const countsLine = `- 档位统计：Block ${conclusion.counts.Block} · Should fix ${conclusion.counts['Should fix']} · Nit ${conclusion.counts.Nit}`
  const lines = [
    // 轨迹的历史存在 marker 里而不是正文可见行：可见行的前缀模型能在 `uncovered` 里原样写出来，
    // 而 marker 需要字面量 `<!--`，所有模型可控文本都过 escapeHtml，伪造不出这一行。
    `<!-- ${CONCLUSION_MARKER} sha=${meta?.head_sha ?? 'none'} status=${verdict} blocks=${conclusion.counts.Block}${
      trajectory.length > 0 ? ` traj=${trajectory.join('|')}` : ''
    } -->`,
    '',
    '## PR 审查',
    '',
    `- 结论：**${labels[conclusion.status]}**${conclusion.reason ? `（原因：${richText(conclusion.reason)}）` : ''}`,
    `- 审查快照：\`${meta?.head_sha ?? '无'}\``,
    // 全 0 的档位统计出现在故障或未审查结论上，会被读成「审过了、没问题」。只有结论确实覆盖当前 head，
    // 或清单里本来就有非零档位（空壳结论会带着模型看到的 findings）时才列。
    ...(countsTotal > 0 || conclusion.status === 'reviewed' || conclusion.status === 'stale' ? [countsLine] : []),
    `- 合并判据：\`Block\`、\`error\` 与「未审查」让 \`${GATE_JOB_NAME}\` 变红；已过时与不适用不拦合并，但结论不覆盖当前 head。`,
    // ruleset 的 required 状态是仓库设置，会随配置变化：评论只写判据本身，不硬编码远端状态。
    `- 合并前以当前 head 上 \`${GATE_JOB_NAME}\` 的结论为准；本评论是审查轨迹与发现明细，auto-merge 路径上可能落后于最新 head。`,
    ...(autoMergeEligibility ? [formatAutoMergeEligibilityLine(autoMergeEligibility)] : []),
    ...(gateOverride
      ? [
          `- 人工误判豁免：**已放行 \`${GATE_JOB_NAME}\`**（维护者 \`@${gateOverride.actor}\` · head \`${gateOverride.headSha}\`${
            gateOverride.trustedBaseSha ? ` · base \`${gateOverride.trustedBaseSha.slice(0, 10)}\`` : ''
          }）${gateOverride.commentUrl ? `（[核实评论](${gateOverride.commentUrl})）` : ''}；理由：${codeSpan(gateOverride.reason)}（不触发自动合并，需人工合并）。`
        ]
      : []),
    ...(clearanceAck
      ? [
          `- 人工确认放行：**已放行 \`${PR_REVIEW_CLEARANCE_STATUS_CONTEXT}\`**（维护者 \`@${clearanceAck.actor}\` · head \`${clearanceAck.head_sha}\`）${
            clearanceAck.comment_url ? `（[确认评论](${clearanceAck.comment_url})）` : ''
          }；理由：${codeSpan(clearanceAck.reason)}（仍不触发自动合并，需人工合并）。`
        ]
      : [])
  ]
  if (meta?.review_start_sha && meta.review_start_sha !== meta.merge_base_sha)
    lines.push(`- 增量基线：${codeSpan(meta.review_start_sha)}；累计 ${meta.review_lineage?.length ?? 0} 轮历史记录`)
  if (conclusion.code) {
    lines.push(`- 故障码：\`${plainText(conclusion.code)}\``)
    if (Array.isArray(meta?.missing) && meta.missing.length > 0) {
      lines.push(`- 缺失配置：\`${meta.missing.map(name => plainText(name)).join('`、`')}\``)
    }
    // 模型 job 的真实故障只在 CI run 的 job 日志里；读到了就抄进评论，省掉「自己去翻日志」这一跳。
    if (conclusion.status === 'error' && modelError !== '') {
      lines.push(`- 模型 job 错误：${codeSpan(modelError)}`)
    }
    // 恢复状态统一挂在故障码旁：带 findings 的空壳结论或不可用输出也能看到，不依赖「无 findings」的正文分支。
    if (AUTO_RETRY_ERROR_CODES.includes(conclusion.code) && retryState === 'triggered') {
      lines.push(
        '- 自动恢复：写回 job 已用 `gh run rerun --failed` 重跑审查与门禁 job 一次；等新结论评论，不要手动再重跑。'
      )
    } else if (AUTO_RETRY_ERROR_CODES.includes(conclusion.code) && retryState === 'exhausted') {
      lines.push('- 自动恢复：自动重跑 1 次仍不可用；按 `docs/agents/review.md` 做完整独立审查，或修输出契约。')
    } else if (AUTO_RETRY_ERROR_CODES.includes(conclusion.code) && retryState === 'failed') {
      lines.push(
        '- 自动恢复：自动重跑调用失败；按 `gh run rerun --failed` 手动重跑，并核对写回 job 的 `actions: write` 与运行页错误。'
      )
    } else if (AUTO_RETRY_ERROR_CODES.includes(conclusion.code)) {
      lines.push(
        '- 恢复指引：本次没有触发自动重跑；先看写回 run 运行页 Summary 的「原因」，核对是不是 CI 非 `failure`、产物不是空壳、attempt 字段不可读或注入异常。仅当 CI 确实判 `failure` 且本次产物确属不可用时，才必要时用 `gh run rerun --failed` 重跑一次；CI 已成功时不要重跑，先核对评论头部的 `sha` 是否覆盖当前 head。反复出现就修输出契约或 env 注入，不要连续重跑。'
      )
    }
  }
  if (meta?.model) {
    const downgradeNote = meta?.effort_downgraded === 1 ? '，超时降档' : ''
    lines.push(`- 模型：\`${meta.model}\`（effort \`${meta.effort || 'default'}\`${downgradeNote}）`)
  }
  // 清洗只剥包装层，JSON 本体与结构校验都没变；写出来是为了让「结论来自一份原样不是 JSON 的答复」
  // 留在可见处，读者不必翻 artifact 才知道这一次发生过什么。
  if (Array.isArray(meta?.output_sanitized) && meta.output_sanitized.length > 0) {
    const labels = { 'reasoning-block': '推理标签块', 'code-fence': 'markdown 代码围栏' }
    const steps = meta.output_sanitized.map(step => labels[step] ?? plainText(step))
    lines.push(`- 输出清洗：模型答复外层带 ${steps.join('、')}，已剥离后重新解析；JSON 本体未改动`)
  }
  if (meta?.reused_from) {
    lines.push(
      meta?.reuse_reason === 'zero_incremental_diff'
        ? `- 复用：主干同步后净增量为 0（三方合并无冲突），沿用 run \`${meta.reused_from}\` 的审查结论（含原有 Block 判定），未再调用模型`
        : `- 复用：同一 head 已有结论，来自 run \`${meta.reused_from}\`，未再调用模型`
    )
  }
  const generated = stamp(meta?.generated_at)
  if (generated) lines.push(`- 结论生成于：\`${generated}\`（评论就地更新，创建时间不会变）`)
  // 历史一律写进 marker，所以这条可见行没列出来时下一版仍读得回。可见行的门槛按读感定：
  // 有故障码时即使只有一条也要列（要回答「这是第几次」），其余状态到第二次更新才有信息量，
  // 单条平凡状态只是把上面「结论」那行重说一遍。
  const showTrajectory = trajectory.length > 1 || (trajectory.length === 1 && Boolean(conclusion.code))
  if (showTrajectory) {
    lines.push(`${TRAJECTORY_PREFIX}${plainText(trajectory.join(' → '))}`)
  }
  const coverage = meta?.coverage
    ? { inspected: meta.coverage.inspected ?? [], uncovered: meta.coverage.uncovered ?? [] }
    : null
  // 清单是模型的自我描述，只为「已审查」与「已过时」的结论作证。结论本身被判不可用时它跟着作废：
  // 空清单加上「无未覆盖项」会说成「全都看过了」，与上面那行「未审查」正好相反；「未覆盖」段落
  // 会把这些位置写成待人工复核，作废的清单同样借不起这层含义。
  const auditable = conclusion.status === 'unreviewed' ? null : coverage
  if (conclusion.status === 'unreviewed' && coverage) {
    lines.push('- 覆盖：本次结论作废，覆盖清单不构成审查范围')
  } else if (auditable) {
    const uncovered = auditable.uncovered.length
    lines.push(
      `- 覆盖：检查 ${auditable.inspected.length} 个文件${uncovered > 0 ? `，另有 ${uncovered} 处未覆盖` : '，无未覆盖项'}`
    )
  } else if (conclusion.status === 'reviewed') {
    lines.push('- 覆盖：本次结论没有附覆盖清单，无法核对查过哪些文件')
  }
  lines.push('')

  const findings = [...(meta?.findings ?? [])].sort(
    (left, right) => SEVERITIES.indexOf(left.severity) - SEVERITIES.indexOf(right.severity)
  )
  if (conclusion.status === 'reviewed' && meta?.summary) lines.push(richText(meta.summary), '')
  if (auditable && auditable.uncovered.length > 0) {
    const shown = auditable.uncovered.slice(0, UNCOVERED_LIMIT)
    lines.push('**未覆盖**', '')
    for (const entry of shown) lines.push(`- ${richText(entry)}`)
    if (auditable.uncovered.length > shown.length) {
      lines.push(`- 其余 ${auditable.uncovered.length - shown.length} 处见 \`review-findings.json\``)
    }
    lines.push('')
  }
  if (findings.length === 0) {
    if (conclusion.status === 'reviewed') lines.push('没有需要改动的发现。')
    else if (conclusion.status === 'error') lines.push(errorGuidance(conclusion.code))
    else if (conclusion.status === 'unreviewed')
      lines.push(
        conclusion.code === 'missing_coverage'
          ? autoRetryExplained
            ? '本次没有可用结论：模型没交出覆盖证据，审查 job 一并判红；恢复状态见上方「自动恢复」行。'
            : '本次没有可用结论：模型没交出覆盖证据，审查 job 一并判红；恢复指引见上方故障码。'
          : autoRetryExplained
            ? '本次没有可用结论：模型输出不可用，审查 job 一并判红；恢复状态见上方「自动恢复」行。'
            : '本次没有可用结论：模型输出不可用，审查 job 一并判红；恢复指引见上方故障码。'
      )
    else lines.push('没有可用发现：本次没有拿到模型结论，不能当作已审查。')
  }
  for (const finding of findings) {
    lines.push(`- **${finding.severity}** ${codeSpan(location(finding))} — ${richText(finding.problem)}`)
    if (finding.suggestion) lines.push(`  - 建议：${richText(finding.suggestion)}`)
  }
  const advisoryItems =
    conclusion.status === 'reviewed' && Array.isArray(meta?.advisory) ? parseAdvisoryList(meta.advisory) : []
  if (advisoryItems.length > 0) {
    lines.push(
      '',
      '<details>',
      `<summary>非阻断建议（advisory，共 ${advisoryItems.length} 条，不影响自动合并）</summary>`,
      ''
    )
    for (const item of advisoryItems) {
      lines.push(`- **[${plainText(item.axis)}]** ${codeSpan(location(item))} — ${richText(item.note)}`)
    }
    lines.push('', '</details>')
  }
  if (
    conclusion.status === 'reviewed' &&
    conclusion.blocking &&
    (conclusion.counts?.Block ?? 0) > 0 &&
    !gateOverride &&
    meta?.head_sha
  ) {
    lines.push(
      '',
      '如经人工核实上述 `Block` 确属误判，维护者可在 PR 下发表首行指令评论后对当前 CI run 点击 **Re-run failed jobs** 解封（不触发自动合并）：',
      '',
      '```text',
      `/pr-review-override ${meta.head_sha} <误判核实依据，至少10字>`,
      '```',
      ...(runUrl ? ['', `- 当前 CI run：${runUrl}`] : [])
    )
  }
  if (
    conclusion.status === 'reviewed' &&
    ((conclusion.counts?.['Should fix'] ?? 0) > 0 || (auditable?.uncovered?.length ?? 0) > 0) &&
    !clearanceAck &&
    meta?.head_sha
  ) {
    lines.push(
      '',
      `如需不修改上述 \`Should fix\` / \`未覆盖\` 项直接手动合并，维护者可在 PR 下发表首行指令评论放行 \`${PR_REVIEW_CLEARANCE_STATUS_CONTEXT}\`（仍不触发自动合并；全量重跑 CI 后需重新确认；\`Block\` 请使用 \`/pr-review-override\`）：`,
      '',
      '```text',
      `/pr-review-ack ${meta.head_sha} <确认理由，至少10字>`,
      '```'
    )
  }
  lines.push('', `PR #${pullNumber} 只保留这一条结论 comment，由 \`pr-review-report.yml\` 持续更新。`)
  return lines.join('\n')
}

export const OVERRIDE_COMMAND_PATTERN = /^\/pr-review-override\s+([0-9a-f]{40})\s+(.+)$/iu
export const OVERRIDE_DECISION_PREFIX = 'pr-review-gate-decision-attempt-'
export const OVERRIDE_DECISION_FILE = 'decision.json'
export const OVERRIDE_MAX_COMMENT_PAGES = 10
export const OVERRIDE_MIN_REASON_LENGTH = 10
export const OVERRIDE_MAINTAINERS_FILE = 'override-maintainers.json'

function isPositiveSafeInt(value) {
  return Number.isSafeInteger(value) && value > 0
}

/** 解析单条评论首行的 `/pr-review-override <40位head_sha> <理由>` 指令。 */
export function parseOverrideCommand(body) {
  if (typeof body !== 'string' || body === '') return null
  const firstLine = body.replace(/\r\n/gu, '\n').split('\n')[0].trimEnd()
  const match = firstLine.match(OVERRIDE_COMMAND_PATTERN)
  if (!match) return null
  const sha = match[1].toLowerCase()
  const rawReason = match[2].trim()
  const effectiveLength = rawReason.replace(/[\s\u200B-\u200D\uFEFF]/gu, '').length
  if (effectiveLength < OVERRIDE_MIN_REASON_LENGTH) return null
  return { sha, reason: rawReason }
}

/** 从 PR base 可信目录加载可选的维护者白名单（存在但解析/schema 失败时严格 fail-closed 抛错）。 */
export function loadOverrideMaintainers(trustedRoot) {
  if (!trustedRoot) return null
  const filePath = path.join(trustedRoot, 'pr-review', OVERRIDE_MAINTAINERS_FILE)
  if (!fs.existsSync(filePath)) return null
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch (error) {
    throw new Error(`invalid ${OVERRIDE_MAINTAINERS_FILE}: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`invalid ${OVERRIDE_MAINTAINERS_FILE}: root must be an object`)
  }
  const ids = new Set()
  if (Array.isArray(parsed.user_ids)) {
    for (const id of parsed.user_ids) {
      if (!isPositiveSafeInt(id)) {
        throw new Error(`invalid ${OVERRIDE_MAINTAINERS_FILE}: user_ids must contain only positive safe integers`)
      }
      ids.add(id)
    }
  } else if (Array.isArray(parsed.maintainers)) {
    for (const entry of parsed.maintainers) {
      if (!entry || typeof entry !== 'object' || !isPositiveSafeInt(entry.id)) {
        throw new Error(`invalid ${OVERRIDE_MAINTAINERS_FILE}: each maintainer must have a positive safe integer id`)
      }
      ids.add(entry.id)
    }
  } else {
    throw new Error(`invalid ${OVERRIDE_MAINTAINERS_FILE}: missing user_ids or maintainers array`)
  }
  return { ids }
}

/**
 * 纯只读权限与指令校验：
 * - 仅采信 author.__typename === 'User' 且 databaseId 为正安全整数的评论；
 * - 个人仓允许 OWNER 且 databaseId === repoOwner.databaseId；
 * - 组织仓或额外维护者仅采信 PR base 白名单（组织仓缺失白名单即 fail-closed 抛错）；
 * - 40 位 SHA 精确匹配 livePull.head.sha，多条有效取 createdAt 最新；
 * - 必须提供可解析的 reviewGeneratedAt，且评论时间（updatedAt || createdAt）严格晚于该时间（缺失或不可解析时 fail-closed 返回 null）。
 */
export function evaluateOverrideComments({
  comments = [],
  livePull,
  repoOwner,
  maintainersConfig = null,
  reviewGeneratedAt = ''
}) {
  const liveHeadSha = typeof livePull?.head?.sha === 'string' ? livePull.head.sha.toLowerCase() : ''
  if (!/^[0-9a-f]{40}$/u.test(liveHeadSha)) return null
  const ownerType = repoOwner?.__typename ?? livePull?.base?.repo?.owner?.type ?? ''
  const ownerId = repoOwner?.databaseId ?? livePull?.base?.repo?.owner?.id
  if (ownerType === 'Organization' && !maintainersConfig) {
    const hasCandidate = comments.some(comment => {
      const cmd = parseOverrideCommand(comment?.body)
      return cmd !== null && cmd.sha === liveHeadSha
    })
    if (hasCandidate) {
      throw new Error(
        `organization repository requires ${OVERRIDE_MAINTAINERS_FILE} in PR base for /pr-review-override`
      )
    }
    return null
  }
  const reviewTimestamp = reviewGeneratedAt ? Date.parse(reviewGeneratedAt) : Number.NaN
  if (!Number.isFinite(reviewTimestamp)) return null
  const valid = []
  for (const comment of comments) {
    const cmd = parseOverrideCommand(comment?.body)
    if (!cmd || cmd.sha !== liveHeadSha) continue
    const authorType = comment?.author?.__typename ?? comment?.user?.type ?? ''
    const authorId = comment?.author?.databaseId ?? comment?.user?.id
    const authorLogin = comment?.author?.login ?? comment?.user?.login ?? ''
    const assoc = comment?.authorAssociation ?? comment?.author_association ?? ''
    if (
      !isAuthorizedMaintainer({
        authorType,
        authorId,
        authorLogin,
        authorAssociation: assoc,
        ownerType,
        ownerId,
        maintainersConfig
      })
    ) {
      continue
    }
    const commentId = comment?.databaseId ?? comment?.id
    if (!isPositiveSafeInt(commentId)) continue
    const createdAtStr = String(comment?.createdAt ?? comment?.created_at ?? '')
    const updatedAtStr = String(comment?.updatedAt ?? comment?.updated_at ?? '')
    // 绑定到被豁免的审查结论时间：同一 head 重跑产出新 Block 后，早于新结论的旧豁免自动失效。
    const effectiveAt = Date.parse(updatedAtStr || createdAtStr)
    if (!Number.isFinite(effectiveAt) || effectiveAt <= reviewTimestamp) continue
    valid.push({
      actor: authorLogin,
      actor_id: authorId,
      comment_id: commentId,
      comment_url: String(comment?.url ?? comment?.html_url ?? ''),
      comment_updated_at: String(comment?.updatedAt ?? comment?.updated_at ?? ''),
      created_at: String(comment?.createdAt ?? comment?.created_at ?? ''),
      reason: cmd.reason,
      head_sha: liveHeadSha
    })
  }
  if (valid.length === 0) return null
  valid.sort((left, right) => {
    const tDiff = Date.parse(left.created_at || 0) - Date.parse(right.created_at || 0)
    if (Number.isFinite(tDiff) && tDiff !== 0) return tDiff
    return left.comment_id - right.comment_id
  })
  return valid.at(-1)
}

export const ACK_COMMAND_PATTERN = /^\/pr-review-ack\s+([0-9a-f]{40})\s+(.+)$/iu
export const ACK_PREFIX_PATTERN = /^\/pr-review-ack(?:\s|$)/iu
export const ACK_MIN_REASON_LENGTH = 10

/** 规范化换行并判定评论首行是否以 `/pr-review-ack` 开头。 */
export function matchesAckPrefix(body) {
  if (typeof body !== 'string' || body === '') return false
  const firstLine = body.replace(/\r\n/gu, '\n').split('\n')[0]
  return ACK_PREFIX_PATTERN.test(firstLine)
}

/** 解析单条评论首行的 `/pr-review-ack <40位head_sha> <理由>` 指令。 */
export function parseAckCommand(body) {
  if (typeof body !== 'string' || body === '') return null
  const firstLine = body.replace(/\r\n/gu, '\n').split('\n')[0].trimEnd()
  const match = firstLine.match(ACK_COMMAND_PATTERN)
  if (!match) return null
  const sha = match[1].toLowerCase()
  const rawReason = match[2].trim()
  const effectiveLength = rawReason.replace(/[\s\u200B-\u200D\uFEFF]/gu, '').length
  if (effectiveLength < ACK_MIN_REASON_LENGTH) return null
  return { sha, reason: rawReason }
}

/** 统一维护者身份鉴权：与 `/pr-review-override` 共享个人仓 OWNER 与默认分支白名单模型。 */
export function isAuthorizedMaintainer({
  authorType = '',
  authorId,
  authorLogin = '',
  authorAssociation = '',
  ownerType = '',
  ownerId,
  maintainersConfig = null
}) {
  if (authorType !== 'User') return false
  if (!isPositiveSafeInt(authorId) || !authorLogin) return false
  const assoc = String(authorAssociation ?? '').toUpperCase()
  const isPersonalOwner =
    ownerType === 'User' && isPositiveSafeInt(ownerId) && assoc === 'OWNER' && authorId === ownerId
  const isWhitelisted = Boolean(maintainersConfig?.ids?.has(authorId))
  return isPersonalOwner || isWhitelisted
}

/**
 * 纯只读 `/pr-review-ack` 权限与时间戳校验：
 * - 复用维护者白名单与个人仓 OWNER 权限模型（组织仓缺失白名单 fail-closed 抛错）；
 * - 40 位 SHA 精确匹配 livePull.head.sha；
 * - 严格只采信 `createdAt > reviewGeneratedAt`，禁止使用 `updatedAt`，彻底杜绝编辑旧评论刷新时间戳续期。
 */
export function listValidAckComments({
  comments = [],
  livePull,
  repoOwner,
  maintainersConfig = null,
  reviewGeneratedAt = ''
}) {
  const liveHeadSha = typeof livePull?.head?.sha === 'string' ? livePull.head.sha.toLowerCase() : ''
  if (!/^[0-9a-f]{40}$/u.test(liveHeadSha)) return []
  const ownerType = repoOwner?.__typename ?? livePull?.base?.repo?.owner?.type ?? ''
  const ownerId = repoOwner?.databaseId ?? livePull?.base?.repo?.owner?.id
  if (ownerType === 'Organization' && !maintainersConfig) {
    const hasCandidate = comments.some(comment => {
      const cmd = parseAckCommand(comment?.body)
      return cmd !== null && cmd.sha === liveHeadSha
    })
    if (hasCandidate) {
      throw new Error(`organization repository requires ${OVERRIDE_MAINTAINERS_FILE} in PR base for /pr-review-ack`)
    }
    return []
  }
  const reviewTimestamp = reviewGeneratedAt ? Date.parse(reviewGeneratedAt) : Number.NaN
  if (!Number.isFinite(reviewTimestamp)) return []
  const valid = []
  for (const comment of comments) {
    const cmd = parseAckCommand(comment?.body)
    if (!cmd || cmd.sha !== liveHeadSha) continue
    const authorType = comment?.author?.__typename ?? comment?.user?.type ?? ''
    const authorId = comment?.author?.databaseId ?? comment?.user?.id
    const authorLogin = comment?.author?.login ?? comment?.user?.login ?? ''
    const assoc = comment?.authorAssociation ?? comment?.author_association ?? ''
    if (
      !isAuthorizedMaintainer({
        authorType,
        authorId,
        authorLogin,
        authorAssociation: assoc,
        ownerType,
        ownerId,
        maintainersConfig
      })
    ) {
      continue
    }
    const commentId = comment?.databaseId ?? comment?.id
    if (!isPositiveSafeInt(commentId)) continue
    const createdAtStr = String(comment?.createdAt ?? comment?.created_at ?? '')
    // 严格只认 createdAt：绝不用 updatedAt，防止重跑 CI 后通过编辑旧评论续期。
    const createdAt = Date.parse(createdAtStr)
    if (!Number.isFinite(createdAt) || createdAt <= reviewTimestamp) continue
    valid.push({
      actor: authorLogin,
      actor_id: authorId,
      comment_id: commentId,
      comment_url: String(comment?.url ?? comment?.html_url ?? ''),
      created_at: createdAtStr,
      reason: cmd.reason,
      head_sha: liveHeadSha
    })
  }
  valid.sort((left, right) => {
    const tDiff = Date.parse(left.created_at || 0) - Date.parse(right.created_at || 0)
    if (Number.isFinite(tDiff) && tDiff !== 0) return tDiff
    return left.comment_id - right.comment_id
  })
  return valid
}

export function evaluateAckComments(params) {
  return listValidAckComments(params).at(-1) ?? null
}

/** 判定当前 head 的 `PR review clearance` 状态（独立于 Block 门禁，仅管控 Should fix / uncovered 与非 reviewed 故障态）。 */
export function evaluateClearance({ conclusion, meta, ack = null }) {
  if (!conclusion || conclusion.status !== 'reviewed') {
    return {
      state: 'failure',
      requiresAck: false,
      cleared: false,
      reason: `Review status is ${conclusion?.status ?? 'missing'} (not reviewed)`
    }
  }
  const shouldFixes = conclusion.counts?.['Should fix'] ?? 0
  const uncoveredList =
    meta?.coverage?.uncovered ?? conclusion.coverage?.uncovered ?? (meta?.empty_diff === true ? [] : undefined)
  if (!Array.isArray(uncoveredList)) {
    return {
      state: 'failure',
      requiresAck: false,
      cleared: false,
      reason: 'Missing review coverage metadata'
    }
  }
  const uncovered = uncoveredList.length
  const requiresAck = shouldFixes > 0 || uncovered > 0
  if (!requiresAck) {
    return {
      state: 'success',
      requiresAck: false,
      cleared: true,
      reason:
        (conclusion.counts?.Nit ?? 0) > 0
          ? 'Nit-only findings cleared for manual merge'
          : 'No Should fix or uncovered findings'
    }
  }
  if (ack) {
    return {
      state: 'success',
      requiresAck: true,
      cleared: true,
      reason: `Cleared by @${ack.actor} via /pr-review-ack`
    }
  }
  const parts = []
  if (shouldFixes > 0) parts.push(`${shouldFixes} Should fix`)
  if (uncovered > 0) parts.push(`${uncovered} uncovered`)
  return {
    state: 'failure',
    requiresAck: true,
    cleared: false,
    reason: `Waiting for /pr-review-ack (${parts.join(', ')})`
  }
}

function diagnoseAckRejection({ body, createdAt, liveHeadSha, reviewGeneratedAt, conclusion, clearance }) {
  const firstLine = String(body ?? '')
    .replace(/\r\n/gu, '\n')
    .split('\n')[0]
    .trimEnd()
  const match = firstLine.match(ACK_COMMAND_PATTERN)
  if (!match) {
    return `指令格式不正确：首行须为 \`/pr-review-ack ${liveHeadSha} <确认理由，至少10字>\`（\`Block\` 误判豁免请使用 \`/pr-review-override\`）。`
  }
  const sha = match[1].toLowerCase()
  if (sha !== liveHeadSha.toLowerCase()) {
    return `指令中的 SHA（\`${sha.slice(0, 10)}\`）与当前 PR head（\`${liveHeadSha.slice(0, 10)}\`）不一致，请使用当前 head 重发。`
  }
  const effectiveLength = match[2].trim().replace(/[\s\u200B-\u200D\uFEFF]/gu, '').length
  if (effectiveLength < ACK_MIN_REASON_LENGTH) {
    return `确认理由过短（去空白后需至少 ${ACK_MIN_REASON_LENGTH} 个字符）。`
  }
  const reviewTs = reviewGeneratedAt ? Date.parse(reviewGeneratedAt) : Number.NaN
  const commentTs = createdAt ? Date.parse(createdAt) : Number.NaN
  if (!Number.isFinite(reviewTs) || !Number.isFinite(commentTs) || commentTs <= reviewTs) {
    return '该评论创建时间早于最新一次审查结论（编辑旧评论不会刷新时间戳）；全量重跑 CI 后请发表新评论重新确认。'
  }
  if (conclusion?.status !== 'reviewed') {
    return `当前审查结论为 \`${conclusion?.status ?? 'missing'}\`（非 \`reviewed\`），不可使用 \`/pr-review-ack\` 放行。`
  }
  if (!clearance?.requiresAck) {
    if ((conclusion?.counts?.Block ?? 0) > 0) {
      return '当前 PR 仅存在 `Block` 发现（无 `Should fix` / `uncovered`）；`Block` 误判豁免请使用 `/pr-review-override` 并重跑失败 job。'
    }
    if (clearance?.state === 'failure') {
      return `当前无法通过 \`/pr-review-ack\` 放行（${clearance.reason || '缺少覆盖率等审查元数据'}）；请重跑 CI 审查。`
    }
    return '当前 PR 无需 `/pr-review-ack` 放行。'
  }
  return '未能满足 `/pr-review-ack` 校验条件，请核对评论权限与当前 head。'
}

/** 写回侧强校验门禁豁免决策 artifact，防止伪造或错配评论。 */
export function validateGateOverrideDecision({ decision, expectedHeadSha, repository, status, meta }) {
  if (!decision || typeof decision !== 'object') return null
  if (decision.status !== 'overridden') return null
  if (!expectedHeadSha || decision.head_sha !== expectedHeadSha || meta?.head_sha !== expectedHeadSha) return null
  if (meta?.status !== 'reviewed' || !status || (status.counts?.Block ?? 0) <= 0) return null
  if (!isPositiveSafeInt(decision.actor_id) || typeof decision.actor !== 'string' || !decision.actor.trim()) return null
  if (typeof decision.reason !== 'string' || decision.reason.trim() === '') return null
  const escapedRepo = String(repository ?? '').replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const urlPattern = new RegExp(`^https://github\\.com/${escapedRepo}/pull/\\d+#issuecomment-\\d+$`, 'u')
  const safeUrl =
    typeof decision.comment_url === 'string' && urlPattern.test(decision.comment_url) ? decision.comment_url : ''
  return {
    actor: plainText(decision.actor),
    actorId: decision.actor_id,
    headSha: decision.head_sha,
    trustedBaseSha: typeof decision.trusted_base_sha === 'string' ? plainText(decision.trusted_base_sha) : '',
    commentUrl: safeUrl,
    reason: plainText(decision.reason),
    decidedAt: typeof decision.decided_at === 'string' ? decision.decided_at : ''
  }
}

/** 从当前 workflow_run 的 artifacts 中选取 attempt <= runAttempt 且编号最大的决策 artifact。 */
export function selectLatestGateDecisionArtifact({ artifacts = [], runAttempt }) {
  const maxAttempt = Number.parseInt(String(runAttempt ?? ''), 10)
  let best = null
  for (const item of artifacts) {
    if (!item || item.expired) continue
    const name = String(item.name ?? '')
    if (!name.startsWith(OVERRIDE_DECISION_PREFIX)) continue
    const suffix = name.slice(OVERRIDE_DECISION_PREFIX.length)
    if (!/^\d+$/u.test(suffix)) continue
    const attempt = Number.parseInt(suffix, 10)
    if (Number.isInteger(maxAttempt) && maxAttempt > 0 && attempt > maxAttempt) continue
    if (!best || attempt > best.attempt) best = { name, attempt, id: item.id }
  }
  return best
}

export function createGhReviewAdapter({ repository, spawn = spawnSync, cwd = process.cwd(), env = process.env }) {
  const client = createGhClient({ repository, spawn, cwd, env })

  return {
    pull: number => client.getPull(number),
    // workflow_run 里没有 PR 上下文，只能用 head SHA 反查它属于哪个 PR。
    pulls: sha => client.apiJson(`commits/${sha}/pulls`),
    listComments: number =>
      client.paginateJson(`issues/${number}/comments`, { perPage: 100, maxPages: OVERRIDE_MAX_COMMENT_PAGES }),
    createComment: (number, body) => client.apiJson(`issues/${number}/comments`, { method: 'POST', fields: { body } }),
    updateComment: (commentId, body) =>
      client.apiJson(`issues/comments/${commentId}`, { method: 'PATCH', fields: { body } }),
    createCommitStatus: (
      sha,
      { state, context = PR_REVIEW_REPORTED_STATUS_CONTEXT, description = '', targetUrl = '' }
    ) => {
      const fields = { state, context, description: String(description).slice(0, 140) }
      if (targetUrl) fields.target_url = targetUrl
      return client.apiJson(`statuses/${sha}`, { method: 'POST', fields })
    },
    repoInfo: () => client.apiJson(''),
    runs: headSha =>
      client.apiJson(`actions/runs?head_sha=${headSha}&event=pull_request&status=completed&per_page=20`)
        ?.workflow_runs ?? [],
    workflowRuns: (headSha, { workflowFile = 'ci.yml', maxPages = 5 } = {}) => {
      const all = []
      for (let page = 1; page <= maxPages; page += 1) {
        const res = client.apiJson(
          `actions/workflows/${workflowFile}/runs?head_sha=${headSha}&event=pull_request&status=completed&per_page=100&page=${page}`
        )
        const batch = Array.isArray(res?.workflow_runs) ? res.workflow_runs : []
        all.push(...batch)
        if (batch.length < 100) break
      }
      return all
    },
    listCommentReactions: commentId => client.apiJson(`issues/comments/${commentId}/reactions?per_page=100`) ?? [],
    createCommentReaction: (commentId, content) =>
      client.apiJson(`issues/comments/${commentId}/reactions`, { method: 'POST', fields: { content } }),
    deleteCommentReaction: (commentId, reactionId) =>
      client.execRaw([
        'api',
        '-X',
        'DELETE',
        `repos/${repository}/issues/comments/${commentId}/reactions/${reactionId}`
      ]),
    // rerun-failed-jobs 返回 201 且响应体可能为空，不能走 JSON.parse。
    rerunFailed: runId =>
      client.execRaw(['api', '-X', 'POST', `repos/${repository}/actions/runs/${runId}/rerun-failed-jobs`]),
    artifacts: runId => client.apiJson(`actions/runs/${runId}/artifacts`)?.artifacts ?? [],
    // 仅在失败 run 候选且 gate 未成功时按需下载产物读取 meta.status，判断是否为可信的 reviewed（含 Block 判红）结论。
    readArtifactMeta: (runId, artifactName = FINDINGS_ARTIFACT) => {
      let tmpDir = ''
      try {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-review-reuse-meta-'))
        client.execRaw([
          'run',
          'download',
          String(runId),
          '--name',
          artifactName,
          '--dir',
          tmpDir,
          '--repo',
          repository
        ])
        return readConclusion(tmpDir)?.meta ?? null
      } catch {
        return null
      } finally {
        if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true })
      }
    },
    // jobs 只返回最新 attempt 的那一套；结论评论要的模型 job 错误就在这一套里。
    runJobs: runId => client.listRunJobs(runId),
    // job 日志含 ANSI 转义序列，不加 --allow-escape-sequences 会被 gh 拒绝。
    jobLog: jobId => client.getJobLog(jobId),
    // 使用只读 GraphQL 逆序分页拉取 PR 评论（最多 10 页覆盖最近 1,000 条），避免长 PR 刷评 DoS。
    listPrCommentsReverse: (number, { maxPages = OVERRIDE_MAX_COMMENT_PAGES } = {}) => {
      const [owner, name] = String(repository).split('/')
      const query = `query($owner: String!, $name: String!, $number: Int!, $before: String) {
        repository(owner: $owner, name: $name) {
          owner { __typename ... on User { databaseId } ... on Organization { databaseId } }
          pullRequest(number: $number) {
            comments(last: 100, before: $before) {
              pageInfo { hasPreviousPage startCursor }
              nodes {
                databaseId
                url
                body
                createdAt
                updatedAt
                authorAssociation
                author { __typename login ... on User { databaseId } }
              }
            }
          }
        }
      }`
      const all = []
      let before = null
      let repoOwner = null
      for (let page = 0; page < maxPages; page += 1) {
        const args = [
          'api',
          'graphql',
          '-f',
          `query=${query}`,
          '-f',
          `owner=${owner}`,
          '-f',
          `name=${name}`,
          '-F',
          `number=${number}`
        ]
        if (before) args.push('-f', `before=${before}`)
        const raw = client.execRaw(args)
        const payload = JSON.parse(raw)
        if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
          throw new Error(`GraphQL comments query failed: ${payload.errors.map(e => e.message).join('; ')}`)
        }
        const repo = payload?.data?.repository
        if (!repoOwner && repo?.owner) repoOwner = repo.owner
        const conn = repo?.pullRequest?.comments
        if (Array.isArray(conn?.nodes)) all.push(...conn.nodes)
        if (!conn?.pageInfo?.hasPreviousPage) return { comments: all, repoOwner }
        before = conn.pageInfo.startCursor
      }
      return { comments: all, repoOwner, truncated: true }
    }
  }
}

/** 校验一次 CI run 中的 PR review job 是否成功产出结论（独立于并行 check 单测成败）。 */
function hasPassedReviewJob(jobs) {
  if (!Array.isArray(jobs)) return false
  return jobs.some(job => job?.name === REVIEW_JOB_NAME && job?.conclusion === 'success')
}

/** 同 head 已有可信结论时复用，避免标题编辑、单测偶发失败重跑与手动重跑重复消耗模型调用。 */
export function findReusableRun({ adapter, headSha, currentRunId }) {
  const candidates = adapter
    .runs(headSha)
    .filter(
      entry =>
        entry?.name === 'CI' &&
        entry?.head_sha === headSha &&
        (entry?.conclusion === 'success' || entry?.conclusion === 'failure') &&
        String(entry?.id) !== String(currentRunId)
    )
    .sort((left, right) => Number(right.id) - Number(left.id))

  for (const entry of candidates) {
    let gatePassed = entry.conclusion === 'success'
    if (!gatePassed) {
      if (typeof adapter.runJobs !== 'function') continue
      const jobs = adapter.runJobs(entry.id)
      if (!hasPassedReviewJob(jobs)) continue
      gatePassed = jobs.some(job => job?.name === GATE_JOB_NAME && job?.conclusion === 'success')
    }
    const artifact = (adapter.artifacts(entry.id) ?? []).find(item => item?.name === FINDINGS_ARTIFACT)
    if (!artifact) continue
    if (!gatePassed) {
      // gate 未通过时可能是正常 Block 发现（meta.status === 'reviewed'）或 continue-on-error 模型异常（error/unreviewed）：
      // 仅当产物本身记录为 reviewed 时复用，排除 error/unreviewed 与不可读产物。
      if (typeof adapter.readArtifactMeta !== 'function') continue
      const meta = adapter.readArtifactMeta(entry.id, FINDINGS_ARTIFACT)
      if (meta?.status !== 'reviewed') continue
    }
    return { runId: String(entry.id), artifactId: artifact.id }
  }
  return null
}

/** 从本 PR 的结论评论定位旧 head，并以运行记录验证所属 PR。 */
export function findPriorReviewRun({ adapter, pullNumber, headSha, currentRunId }) {
  if (!pullNumber) return null
  const comments = adapter.listComments(pullNumber) ?? []
  for (const comment of [...comments].reverse()) {
    if (comment?.user?.login !== 'github-actions[bot]') continue
    const marker = String(comment.body ?? '').match(
      /<!-- (?:pr-review|codex-review)-conclusion sha=([0-9a-f]{40,64}) status=(?:reviewed|blocked|stale)\b/iu
    )
    const priorHead = marker?.[1]
    if (!priorHead || priorHead === headSha) continue
    if (!(adapter.pulls(priorHead) ?? []).some(pull => String(pull.number) === String(pullNumber))) continue
    const runs = adapter
      .runs(priorHead)
      .filter(
        entry => entry?.name === 'CI' && entry?.head_sha === priorHead && String(entry?.id) !== String(currentRunId)
      )
      .sort((a, b) => Number(b.id) - Number(a.id))
    for (const entry of runs) {
      const jobs = adapter.runJobs(entry.id)
      if (!hasPassedReviewJob(jobs)) continue
      const hasArtifact = (adapter.artifacts(entry.id) ?? []).some(item => item?.name === FINDINGS_ARTIFACT)
      if (hasArtifact) return { runId: String(entry.id), headSha: priorHead }
    }
  }
  return null
}

/**
 * 同一个 head SHA 可能挂在多个 PR 上（关掉又重开）；取最近更新的那一个，返回完整 PR。
 * open 候选优先：更晚更新的 closed PR 不能遮住仍 open 的 PR。
 * 不过滤 state：合并后的写回 run 仍要解析到 closed PR（回退路径），open 与否由 workflow 层按 pull_state 跳过。
 */
export function findPullForHead({ adapter, headSha }) {
  const candidates = (adapter.pulls(headSha) ?? []).filter(
    pull => pull?.head?.sha === headSha && Number.isFinite(pull?.number)
  )
  const open = candidates.filter(pull => pull?.state === 'open')
  const pool = open.length > 0 ? open : candidates
  pool.sort((left, right) => String(right.updated_at ?? '').localeCompare(String(left.updated_at ?? '')))
  return pool[0] ?? null
}

export function conclusionDirectory(env = process.env) {
  return env.PR_REVIEW_CONCLUSION_DIR ?? path.join(env.RUNNER_TEMP ?? '.', 'pr-review')
}

/**
 * 提示词要把「模型从哪读改动清单」写成同一个函数的产物，否则这句话就成了第二处手抄的常量：
 * 结论目录一挪，模型会照着旧路径读空文件，然后按「diff 太大」提前收尾。
 */
export function scopePath(env = process.env) {
  return path.join(conclusionDirectory(env), SCOPE_FILE)
}

export function specPath(env = process.env) {
  return path.join(conclusionDirectory(env), SPEC_FILE)
}

export function trustedDirectPromptPath(env = process.env) {
  return (
    env.PR_REVIEW_DIRECT_PROMPT_PATH ?? path.join(env.RUNNER_TEMP ?? '.', 'trusted/pr-review/prompts/review-direct.md')
  )
}

export function trustedTurn1SchemaPath(env = process.env) {
  return (
    env.PR_REVIEW_TURN1_SCHEMA_PATH ??
    path.join(env.RUNNER_TEMP ?? '.', 'trusted/pr-review/schemas/review-turn1.schema.json')
  )
}

export function trustedFinalSchemaPath(env = process.env) {
  return (
    env.PR_REVIEW_FINAL_SCHEMA_PATH ??
    path.join(env.RUNNER_TEMP ?? '.', 'trusted/pr-review/schemas/review-findings.schema.json')
  )
}

export function directRuntimePath(env = process.env) {
  return path.join(env.RUNNER_TEMP ?? '.', DIRECT_RUNTIME_FILE)
}

export function directErrorPath(env = process.env) {
  return path.join(env.RUNNER_TEMP ?? '.', DIRECT_ERROR_FILE)
}

export function directUnusablePath(env = process.env) {
  return path.join(env.RUNNER_TEMP ?? '.', DIRECT_UNUSABLE_FILE)
}

export function trustedRepoQueryPath(env = process.env) {
  return (
    env.PR_REVIEW_REPO_QUERY_PATH ??
    path.join(env.RUNNER_TEMP ?? '.', 'trusted/skills/monorepo-change-impact/repo-query.mjs')
  )
}

export function trustedSkillPath(skillName, env = process.env) {
  return path.join(env.RUNNER_TEMP ?? '.', 'trusted/skills', skillName, 'SKILL.md')
}

function decodeGitQuoted(inner) {
  const bytes = []
  let result = ''
  const flush = () => {
    if (bytes.length > 0) {
      result += Buffer.from(bytes).toString('utf8')
      bytes.length = 0
    }
  }
  for (let index = 0; index < inner.length; index += 1) {
    if (inner[index] === '\\' && index + 1 < inner.length) {
      const oct = inner.slice(index + 1, index + 4)
      if (/^[0-7]{3}$/u.test(oct)) {
        bytes.push(Number.parseInt(oct, 8))
        index += 3
        continue
      }
      flush()
      const next = inner[index + 1]
      const escapes = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', a: '\x07', '\\': '\\', '"': '"' }
      result += escapes[next] ?? next
      index += 1
      continue
    }
    flush()
    result += inner[index]
  }
  flush()
  return result
}

function unquoteGitPath(raw, prefix) {
  let text = String(raw ?? '').trim()
  if (text.startsWith('"') && text.endsWith('"') && text.length >= 2) {
    text = decodeGitQuoted(text.slice(1, -1))
  }
  return prefix && text.startsWith(prefix) ? text.slice(prefix.length) : text
}

/**
 * 从已滤除生成物的完整 unified diff 中按文件切出各自区块，不额外启动 git 子进程。
 *
 * @param {string} diff unified diff 文本。
 * @param {string[]} [changedPaths] 已知改动路径列表，用于消歧含空格路径或无 hunk 的模式变更。
 * @returns {Map<string, string>} 路径到单文件 diff 区块的映射。
 */
export function splitDiffByPath(diff, changedPaths = []) {
  const map = new Map()
  if (typeof diff !== 'string' || diff === '') return map
  const known = new Set(changedPaths)
  const blocks = diff.split(/^(?=diff --git )/mu).filter(block => block.startsWith('diff --git '))
  for (const block of blocks) {
    const headerEnd = block.indexOf('\n@@ ')
    const header = headerEnd === -1 ? block : block.slice(0, headerEnd)
    const lines = header.split('\n')
    let matched = null
    for (const line of lines) {
      if (line.startsWith('+++ ') && line !== '+++ /dev/null') {
        const candidate = unquoteGitPath(line.slice(4), 'b/')
        if (known.size === 0 || known.has(candidate)) {
          matched = candidate
          break
        }
      }
      if (line.startsWith('rename to ')) {
        const candidate = unquoteGitPath(line.slice('rename to '.length), '')
        if (known.size === 0 || known.has(candidate)) {
          matched = candidate
          break
        }
      }
    }
    if (!matched) {
      for (const line of lines) {
        if (line.startsWith('--- ') && line !== '--- /dev/null') {
          const candidate = unquoteGitPath(line.slice(4), 'a/')
          if (known.size === 0 || known.has(candidate)) {
            matched = candidate
            break
          }
        }
        if (line.startsWith('rename from ')) {
          const candidate = unquoteGitPath(line.slice('rename from '.length), '')
          if (known.size === 0 || known.has(candidate)) {
            matched = candidate
            break
          }
        }
      }
    }
    if (!matched) {
      const firstLine = lines[0] ?? ''
      const quotedPair = /^diff --git ("(?:[^"\\]|\\.)+"|\S+)\s+("(?:[^"\\]|\\.)+"|\S+)$/u.exec(firstLine)
      if (quotedPair) {
        const candidate = unquoteGitPath(quotedPair[2], 'b/')
        if (known.size === 0 || known.has(candidate)) matched = candidate
      }
      if (!matched) {
        for (const candidate of known) {
          if (firstLine === `diff --git a/${candidate} b/${candidate}`) {
            matched = candidate
            break
          }
        }
      }
      if (!matched) {
        const pair = /^diff --git a\/(.+) b\/\1$/u.exec(firstLine)
        if (pair && (known.size === 0 || known.has(pair[1]))) matched = pair[1]
      }
    }
    if (matched) map.set(matched, block.trimEnd())
  }
  return map
}

/**
 * 按行与 UTF-8 码点边界截断文本，避免在多字节字符中间切开产生替换符。
 *
 * @param {string} text 待截断文本。
 * @param {number} maxBytes 最大 UTF-8 字节数。
 * @returns {{text: string, truncated: boolean, shownBytes: number, totalBytes: number}}
 */
export function truncateUtf8ByLines(text, maxBytes) {
  const source = String(text ?? '')
  const totalBytes = Buffer.byteLength(source, 'utf8')
  if (totalBytes <= maxBytes) return { text: source, truncated: false, shownBytes: totalBytes, totalBytes }
  if (maxBytes <= 0) return { text: '', truncated: true, shownBytes: 0, totalBytes }
  const lines = source.split('\n')
  const kept = []
  let used = 0
  for (const line of lines) {
    const separator = kept.length === 0 ? 0 : 1
    const lineBytes = Buffer.byteLength(line, 'utf8')
    if (used + separator + lineBytes <= maxBytes) {
      kept.push(line)
      used += separator + lineBytes
      continue
    }
    if (kept.length === 0) {
      let partial = ''
      let partialBytes = 0
      for (const char of line) {
        const charBytes = Buffer.byteLength(char, 'utf8')
        if (partialBytes + charBytes > maxBytes) break
        partial += char
        partialBytes += charBytes
      }
      return { text: partial, truncated: true, shownBytes: partialBytes, totalBytes }
    }
    break
  }
  return { text: kept.join('\n'), truncated: true, shownBytes: used, totalBytes }
}

/**
 * 用比内容中任何反引号串都更长的围栏包裹代码块，防止 Markdown 或测试 diff 里的 ``` 提前闭合提示词。
 *
 * @param {string} content 代码块正文。
 * @param {string} [info] 语言标记。
 * @returns {string}
 */
export function wrapCodeFence(content, info = 'diff') {
  const body = String(content ?? '').replace(/\n+$/u, '')
  let maxRun = 2
  for (const match of body.matchAll(/`+/gu)) {
    if (match[0].length > maxRun) maxRun = match[0].length
  }
  const fence = '`'.repeat(Math.max(3, maxRun + 1))
  return `${fence}${info}\n${body}\n${fence}`
}

const ANIMATION_DIFF_PATTERN =
  /\b(?:(?:on)?(?:transition|animation)(?:end|run|start|cancel|iteration|duration|timingfunction|property|delay|name)?|keyframes|cubic-bezier|prefers-reduced-motion|prefersReducedMotion|transform(?:Origin)?|transform-origin|will-change|willChange|clip-path|clipPath|requestAnimationFrame|useReducedMotion|ease-in|ease-out|easeIn|easeOut)\b|@(?:keyframes|starting-style)|:active\b|\bscale\s*\(\s*0\b|\banimate\s*\(/iu
const GESTURE_SPRING_DIFF_PATTERN =
  /\b(?:onPointer(?:Down|Move|Up|Cancel)|pointer(?:down|move|up|cancel)|setPointerCapture|releasePointerCapture|damping(?:Ratio)?|stiffness|velocity|onDrag(?:Start|Move|End|Over|Enter|Leave)?|useDrag|useGesture|useSpring|drag|swipe|gesture|inertia|momentum|overshoot|rubberband|spring)\b/iu
const DOC_EXTENSION_PATTERN = /\.(?:md|mdx|txt)$/iu
const FRONTEND_SOURCE_PATTERN =
  /^(?:packages\/web-ui|apps\/(?:react-web-ui-demo|vue-web-ui-demo|dev-kit-demo|interweave\/frontend))\/.*\.(?:[cm]?[jt]sx?|vue|css|scss|less|html)$/iu
const TEST_HELPER_PATTERN =
  /(?:^|\/)(?:vitest|playwright)\.config\.[^/]+$|(?:^|\/)(?:test-utils|test-helpers)\/|(?:^|\/)test-helpers?\.(?:[cm]?[jt]sx?)$/u
const PUBLIC_BOUNDARY_PATTERN =
  /^packages\/[^/]+\/(?:package\.json|vite\.config\.[^/]+|(?:src\/)?index\.[^/]+|src\/(?:components|adapters|types)\/.*)$|^(?:pnpm-workspace\.yaml|turbo\.json|package\.json)$/u

function extractWorkspaceRoot(filePath) {
  if (filePath === 'apps/interweave/frontend' || filePath.startsWith('apps/interweave/frontend/')) {
    return 'apps/interweave/frontend'
  }
  const match = /^(packages|apps)\/([^/]+)(?:\/|$)/u.exec(filePath)
  return match ? `${match[1]}/${match[2]}` : null
}

function extractChangedDiffLines(fileDiff) {
  if (typeof fileDiff !== 'string' || fileDiff === '') return ''
  const hunkStart = fileDiff.indexOf('\n@@ ')
  if (hunkStart === -1) return ''
  return fileDiff
    .slice(hunkStart + 1)
    .split('\n')
    .filter(
      line => (line.startsWith('+') && !line.startsWith('+++')) || (line.startsWith('-') && !line.startsWith('---'))
    )
    .map(line => line.slice(1))
    .filter(line => !/^\s*(?:\/\/|\/\*|\*+\/|\*\s)/u.test(line))
    .join('\n')
}

/**
 * 根据改动路径与源码 diff 确定性路由审校类 skill：
 * - 自撰审校 skill（test-authoring / monorepo-change-impact）只引用并内嵌 `$RUNNER_TEMP/trusted/skills/`
 *   中的 BASE_SHA 可信副本（不输出 `$skill-name`，防止触发 host skill discovery 加载 PR head 的篡改副本）；
 * - 第三方 vendored UI/动效 skill 只注入轻量检查要点与路径指针（绝不写 `$skill-name`，避免输出表格/问候格式冲突与上下文膨胀）；
 * - 严格过滤测试文件与文档 diff，防止测试夹具或文档词汇误触发；empty_diff 时跳过。
 *
 * @param {object} range resolveReviewRange 的输出或同形状对象。
 * @param {object} [options]
 * @param {Map<string, string>} [options.diffByPath] 预先切分好的单文件 diff 映射。
 * @returns {Array<{
 *   name: string,
 *   mode: 'trusted'|'pointer',
 *   trustedRelativePath?: string,
 *   pointerFiles?: string[],
 *   reason: string,
 *   paths: string[],
 *   focus: string
 * }>}
 */
export function selectReviewSkills(range, { diffByPath } = {}) {
  const changedPaths = (Array.isArray(range?.changedPaths) ? range.changedPaths : [])
    .map(item => String(item).trim().replace(/^\.\//u, ''))
    .filter(Boolean)
  const diff = String(range?.diff ?? '')
  if (changedPaths.length === 0 || Buffer.byteLength(diff, 'utf8') === 0) return []

  const splitDiff = diffByPath ?? splitDiffByPath(diff, changedPaths)
  const routed = []

  const testPaths = changedPaths.filter(
    filePath =>
      classifyDirectPathRisk(filePath).category === 'test' ||
      (TEST_HELPER_PATTERN.test(filePath) && !DOC_EXTENSION_PATTERN.test(filePath))
  )
  if (testPaths.length > 0) {
    routed.push({
      name: 'test-authoring',
      mode: 'trusted',
      trustedRelativePath: 'skills/test-authoring/SKILL.md',
      paths: testPaths,
      reason: '改动包含测试文件、测试配置或测试 helper',
      focus: '核对真实回归价值、行为优先于实现、异步完成信号/超时/退出清理、负向断言边界与测试生命周期。'
    })
  }

  const publicBoundaryPaths = changedPaths.filter(
    filePath =>
      PUBLIC_BOUNDARY_PATTERN.test(filePath) &&
      classifyDirectPathRisk(filePath).category !== 'test' &&
      !DOC_EXTENSION_PATTERN.test(filePath)
  )
  const workspaceCodePaths = changedPaths.filter(
    filePath =>
      extractWorkspaceRoot(filePath) &&
      classifyDirectPathRisk(filePath).category !== 'test' &&
      !DOC_EXTENSION_PATTERN.test(filePath)
  )
  const touchedWorkspaces = [...new Set(workspaceCodePaths.map(extractWorkspaceRoot).filter(Boolean))]
  if (publicBoundaryPaths.length > 0 || touchedWorkspaces.length >= 2) {
    const reason =
      publicBoundaryPaths.length > 0 && touchedWorkspaces.length >= 2
        ? '改动涉及公开包边界且跨 ≥ 2 个 workspace'
        : publicBoundaryPaths.length > 0
          ? '改动命中公开包导出、manifest、类型适配或根编排配置'
          : `改动跨 ${touchedWorkspaces.length} 个 workspace（${touchedWorkspaces.join('、')}）`
    routed.push({
      name: 'monorepo-change-impact',
      mode: 'trusted',
      trustedRelativePath: 'skills/monorepo-change-impact/SKILL.md',
      paths: publicBoundaryPaths.length > 0 ? publicBoundaryPaths : workspaceCodePaths,
      reason,
      focus: '核对公共 exports、peerDependencies、sideEffects、类型适配、直接消费者兼容性及 changeset semver 决策。'
    })
  }

  const frontendSourcePaths = changedPaths.filter(
    filePath => FRONTEND_SOURCE_PATTERN.test(filePath) && classifyDirectPathRisk(filePath).category !== 'test'
  )
  const animationPaths = []
  const gesturePaths = []
  for (const filePath of frontendSourcePaths) {
    const changedLines = extractChangedDiffLines(splitDiff.get(filePath))
    if (!changedLines) continue
    if (ANIMATION_DIFF_PATTERN.test(changedLines)) animationPaths.push(filePath)
    if (GESTURE_SPRING_DIFF_PATTERN.test(changedLines)) gesturePaths.push(filePath)
  }

  if (animationPaths.length > 0) {
    routed.push({
      name: 'review-animations',
      mode: 'pointer',
      pointerFiles: [
        '$RUNNER_TEMP/trusted/.agents/skills-vendored/review-animations/SKILL.md',
        '$RUNNER_TEMP/trusted/.agents/skills-vendored/review-animations/STANDARDS.md'
      ],
      paths: animationPaths,
      reason: '前端非测试源码变更行命中动效/CSS 过渡关键词',
      focus:
        '检查是否出现 `transition: all`、`scale(0)`、`ease-in`、UI 时长 > 300ms、布局属性动画、`transform-origin` 错位、缺少 `prefers-reduced-motion` 或未用 `@media (hover: hover) and (pointer: fine)` 门控；按需读 `$RUNNER_TEMP/trusted/.agents/skills-vendored/review-animations/STANDARDS.md` 取精确阈值（禁止读工作区 `.agents/skills`）。'
    })
    routed.push({
      name: 'emil-design-eng',
      mode: 'pointer',
      pointerFiles: ['$RUNNER_TEMP/trusted/.agents/skills-vendored/emil-design-eng/SKILL.md'],
      paths: animationPaths,
      reason: '前端非测试源码变更行命中动效/交互反馈关键词',
      focus:
        '检查交互频率与克制原则（高频/快捷键不加动画）、强自定义 ease-out 曲线、`:active` 按压反馈、可打断性与弹窗/提示过渡一致；仅采纳判据，按需读 `$RUNNER_TEMP/trusted/.agents/skills-vendored/emil-design-eng/SKILL.md`（禁止读工作区 `.agents/skills`）。'
    })
  }

  if (gesturePaths.length > 0) {
    routed.push({
      name: 'apple-design',
      mode: 'pointer',
      pointerFiles: ['$RUNNER_TEMP/trusted/.agents/skills-vendored/apple-design/SKILL.md'],
      paths: gesturePaths,
      reason: '前端非测试源码变更行命中手势/指针/弹簧物理关键词',
      focus:
        '检查 `pointerdown` 即时反馈、`setPointerCapture` 1:1 跟随与抓取偏移、中断时从当前展示值无缝衔接速度、`damping`/`response` 与动量投影及进出路径对称；按需读 `$RUNNER_TEMP/trusted/.agents/skills-vendored/apple-design/SKILL.md`（禁止读工作区 `.agents/skills`）。'
    })
  }

  return routed
}

function execRepoQuery(scriptPath, args, { cwd, env, timeoutMs = REPO_QUERY_TIMEOUT_MS, spawn = spawnSync }) {
  const result = spawn(process.execPath, [scriptPath, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: SPAWN_MAX_BUFFER
  })
  if (result.status !== 0) throw commandError(scriptPath, args, result, SPAWN_MAX_BUFFER)
  return JSON.parse(result.stdout ?? '{}')
}

/**
 * 命中 `monorepo-change-impact` 时，在 prepare 阶段只读运行 staged 的 `repo-query.mjs`，
 * 把结构化影响面摘要预注入 prompt；加超时与降级兜底，绝不阻塞审查流程。
 *
 * @param {object} range resolveReviewRange 的输出。
 * @param {object} [options]
 * @returns {{
 *   available: boolean,
 *   reason?: string,
 *   verify?: object,
 *   contracts?: object[],
 *   contractDiff?: object,
 *   warnings: string[],
 *   truncatedPathsCount: number
 * }}
 */
export function runRepoImpactQuery(
  range,
  {
    env = process.env,
    repoRoot = process.cwd(),
    repoQueryPath = trustedRepoQueryPath(env),
    timeoutMs = REPO_QUERY_TIMEOUT_MS,
    spawn = spawnSync
  } = {}
) {
  const changedPaths = Array.isArray(range?.changedPaths) ? range.changedPaths : []
  if (changedPaths.length === 0)
    return { available: false, reason: 'no changed paths', warnings: [], truncatedPathsCount: 0 }
  if (!repoQueryPath || !fs.existsSync(repoQueryPath)) {
    return {
      available: false,
      reason: 'staged repo-query.mjs is unavailable',
      warnings: [],
      truncatedPathsCount: 0
    }
  }

  const warnings = []
  const queryPaths = changedPaths.slice(0, REPO_QUERY_MAX_PATHS)
  const truncatedPathsCount = Math.max(0, changedPaths.length - queryPaths.length)
  try {
    const verify = execRepoQuery(repoQueryPath, ['verify', '--root', repoRoot, '--json', '--', ...queryPaths], {
      cwd: repoRoot,
      env,
      timeoutMs,
      spawn
    })

    const contracts = []
    const contractCandidates = (Array.isArray(verify.directWorkspaces) ? verify.directWorkspaces : []).slice(0, 5)
    for (const workspaceName of contractCandidates) {
      try {
        contracts.push(
          execRepoQuery(repoQueryPath, ['contract', '--root', repoRoot, '--json', workspaceName], {
            cwd: repoRoot,
            env,
            timeoutMs,
            spawn
          })
        )
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (!/is not a published package/u.test(message)) {
          warnings.push(`contract(${workspaceName}): ${oneLine(message)}`)
        }
      }
    }

    let contractDiff = null
    const baseRef = range?.diffBaseSha ?? range?.startSha ?? range?.mergeBaseSha ?? ''
    if (baseRef) {
      try {
        contractDiff = execRepoQuery(
          repoQueryPath,
          ['contract-diff', '--root', repoRoot, '--json', '--base', baseRef],
          {
            cwd: repoRoot,
            env,
            timeoutMs,
            spawn
          }
        )
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        warnings.push(`contract-diff(${baseRef}): ${oneLine(message)}`)
      }
    }

    return { available: true, verify, contracts, contractDiff, warnings, truncatedPathsCount }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { available: false, reason: oneLine(message), warnings, truncatedPathsCount }
  }
}

function formatImpactSummary(impactAnalysis) {
  if (!impactAnalysis) return []
  if (!impactAnalysis.available) {
    return impactAnalysis.reason && impactAnalysis.reason !== 'staged repo-query.mjs is unavailable'
      ? ['', `  - 影响面预计算降级：${impactAnalysis.reason}（请按需手动核查）`]
      : []
  }

  const lines = ['', '  - **影响面预计算（来自可信 `repo-query.mjs`）**：']
  const verify = impactAnalysis.verify ?? {}
  const direct =
    Array.isArray(verify.directWorkspaces) && verify.directWorkspaces.length > 0
      ? verify.directWorkspaces
      : ['(root only)']
  const affected =
    Array.isArray(verify.affectedWorkspaces) && verify.affectedWorkspaces.length > 0
      ? verify.affectedWorkspaces
      : ['(none)']
  lines.push(`    - 直接 workspace：${direct.map(item => `\`${item}\``).join('、')}`)
  lines.push(`    - 受影响闭包：${affected.map(item => `\`${item}\``).join('、')}`)
  if (impactAnalysis.truncatedPathsCount > 0) {
    lines.push(`    - 注意：输入路径超过 ${REPO_QUERY_MAX_PATHS} 条上限，仅基于前 ${REPO_QUERY_MAX_PATHS} 条预计算`)
  }
  const risk = verify.risk ?? {}
  const activeRisks = Object.entries(risk)
    .filter(([, value]) => Boolean(value))
    .map(([key]) => `\`${key}\``)
  lines.push(`    - 风险标记：${activeRisks.length > 0 ? activeRisks.join('、') : '无特殊跨包风险'}`)

  for (const contract of impactAnalysis.contracts ?? []) {
    const pkg = contract.package ?? {}
    const consumers =
      Array.isArray(contract.directConsumers) && contract.directConsumers.length > 0
        ? contract.directConsumers.map(item => `\`${item}\``).join('、')
        : '(none)'
    const exportKeys = Object.keys(pkg.exports ?? {})
    const shownExports = exportKeys
      .slice(0, 12)
      .map(item => `\`${item}\``)
      .join('、')
    const moreExports = exportKeys.length > 12 ? ` 等 ${exportKeys.length} 项` : ''
    lines.push(
      `    - 可发布契约 \`${pkg.name}\`（\`sideEffects: ${JSON.stringify(pkg.sideEffects)}\`）：直接消费者 ${consumers}；exports ${shownExports || '(none)'}${moreExports}`
    )
  }

  const diff = impactAnalysis.contractDiff
  if (diff) {
    if (Array.isArray(diff.changes) && diff.changes.length > 0) {
      lines.push(`    - \`contract-diff\`（\`requiresSemverReview=${Boolean(diff.requiresSemverReview)}\`）：`)
      for (const change of diff.changes.slice(0, 8)) {
        const hasSplit =
          Array.isArray(change.semverReview?.deterministicBreaking) ||
          Array.isArray(change.semverReview?.heuristicReview)
        const breakingBump = change.preMajor ? 'minor, 0.x BREAKING' : 'major'
        const flags = hasSplit
          ? [
              ...(change.semverReview?.deterministicBreaking ?? []).map(item => `breaking(${breakingBump}): ${item}`),
              ...(change.semverReview?.heuristicReview ?? []).map(item => `review: ${item}`),
              ...(change.semverReview?.additiveCandidates ?? []).map(item => `additive: ${item}`)
            ]
          : [
              ...(change.semverReview?.breakingCandidates ?? []).map(item => `breaking: ${item}`),
              ...(change.semverReview?.additiveCandidates ?? []).map(item => `additive: ${item}`)
            ]
        lines.push(`      - \`${change.name}\`：${flags.join('；') || 'manifest 字段变更'}`)
      }
    } else {
      lines.push('    - `contract-diff`：无已发布包 manifest 契约变化')
    }
  }

  const requiredChecks = (verify.verification ?? []).filter(item => item.level === 'required').slice(0, 6)
  if (requiredChecks.length > 0) {
    lines.push(`    - 应核对验证面：${requiredChecks.map(item => `\`${item.command}\``).join('、')}`)
  }

  for (const warning of impactAnalysis.warnings ?? []) {
    lines.push(`    - 预计算子查询降级：${warning}`)
  }
  return lines
}

function readTrustedSkillBody(skillName, { env, trustedSkills } = {}) {
  let raw = ''
  if (trustedSkills && typeof trustedSkills === 'object' && typeof trustedSkills[skillName] === 'string') {
    raw = trustedSkills[skillName]
  } else if (env?.RUNNER_TEMP) {
    const filePath = trustedSkillPath(skillName, env)
    if (fs.existsSync(filePath)) raw = fs.readFileSync(filePath, 'utf8')
  }
  if (!raw) return ''
  return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/u, '').trim()
}

const SPEC_COLLABORATOR_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])
const ADR_PATH_PATTERN = /^docs\/adr\/[0-9]{4}-[a-z0-9-]+\.md$/u
const SPEC_ISSUE_REF_PATTERN = /(?:^|[\s([,])(closes|fixes|resolves|refs)(?:\s*:\s*|\s+)#(\d+)\b/giu
const SPEC_ADR_PATH_SCAN_PATTERN = /(?:^|[\s(`"'[])(docs\/adr\/[0-9]{4}-[a-z0-9-]+\.md)(?=$|[\s)`"'\],.;:])/gu

/**
 * 提取 Issue / ADR 引用前剥离 fenced code blocks 与 HTML 注释，避免 PR 模板注释或代码示例误触发抓取。
 *
 * @param {string} markdown
 * @returns {string}
 */
export function stripMarkdownNoise(markdown) {
  return String(markdown ?? '')
    .replace(/(^|\r?\n)([ \t]*)(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?(?:\r?\n\2\3[ \t]*(?=\r?\n|$)|$)/gu, '$1')
    .replace(/<!--[\s\S]*?-->/gu, ' ')
}

/**
 * 从 PR 正文提取显式同仓关联 Issue（区分 closes 与 reference_only）与白名单 ADR 路径。
 * 拒绝跨仓写法（如 other/repo#42）、HTML 注释与代码块内的示例编号。
 *
 * @param {string} body
 * @returns {{issues: Array<{number: number, relation: 'closes'|'reference_only'}>, adrPaths: string[]}}
 */
export function extractSpecReferences(body) {
  const cleaned = stripMarkdownNoise(body)
  const issueMap = new Map()
  for (const match of cleaned.matchAll(SPEC_ISSUE_REF_PATTERN)) {
    const keyword = match[1].toLowerCase()
    const num = Number.parseInt(match[2], 10)
    if (!Number.isInteger(num) || num <= 0) continue
    const relation = keyword === 'refs' ? 'reference_only' : 'closes'
    const existing = issueMap.get(num)
    if (!existing) {
      if (issueMap.size >= SPEC_MAX_ISSUES) continue
      issueMap.set(num, relation)
    } else if (relation === 'closes') {
      issueMap.set(num, 'closes')
    }
  }
  const issues = [...issueMap.entries()].map(([number, relation]) => ({ number, relation }))

  const adrSet = new Set()
  for (const match of cleaned.matchAll(SPEC_ADR_PATH_SCAN_PATTERN)) {
    const candidate = match[1]
    if (!ADR_PATH_PATTERN.test(candidate)) continue
    adrSet.add(candidate)
  }
  return { issues, adrPaths: [...adrSet] }
}

function readPullRequestMetadataFromEvent(env = process.env) {
  const eventPath = (env.GITHUB_EVENT_PATH ?? '').trim()
  if (!eventPath || !fs.existsSync(eventPath)) return null
  try {
    const payload = JSON.parse(fs.readFileSync(eventPath, 'utf8'))
    const pr = payload?.pull_request
    if (!pr || typeof pr !== 'object') return null
    return {
      title: typeof pr.title === 'string' ? pr.title.trim() : '',
      body: typeof pr.body === 'string' ? pr.body.trim() : ''
    }
  } catch {
    return null
  }
}

async function fetchSameRepoIssue(number, { repo, token, fetchImpl }) {
  if (!repo || !token || typeof fetchImpl !== 'function') return null
  const url = `https://api.github.com/repos/${repo}/issues/${number}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), SPEC_ISSUE_TIMEOUT_MS)
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'mono-pr-review'
      },
      signal: controller.signal
    })
    if (!response?.ok) return null
    const data = await response.json()
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null
    // 强校验跳过误指向其他 PR 的编号
    if (data.pull_request) return null
    return {
      number,
      title: typeof data.title === 'string' ? data.title.trim() : '',
      body: typeof data.body === 'string' ? data.body.trim() : '',
      author_association: String(data.author_association ?? '').toUpperCase()
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 在 commandRun 阶段按需采集 PR Spec（title/body、同仓协作者 Issue、PR base 白名单 ADR）。
 * - 增量模式零网络、零 git show，仅产出轻量 Spec 锚点；
 * - 全量模式只读抓取最多 3 条同仓 Issue（非协作者不注正文，失败静默降级）与最多 3 份 PR base ADR（64 KB 读取上限、6 KB 截断、16 KB 总预算）。
 */
export async function collectReviewSpec({
  env = process.env,
  scope = {},
  range = {},
  repoRoot = process.cwd(),
  prEvent = null,
  fetchImpl = globalThis.fetch,
  spawn = spawnSync
} = {}) {
  const pr = prEvent ?? readPullRequestMetadataFromEvent(env)
  if (!pr) return null
  const title = typeof pr.title === 'string' ? pr.title.trim() : ''
  const rawBody = typeof pr.body === 'string' ? pr.body.trim() : ''
  if (!title && !rawBody) return null

  const { issues, adrPaths } = extractSpecReferences(rawBody)
  const changedSet = new Set(
    (Array.isArray(range?.changedPaths) ? range.changedPaths : (scope?.changed_paths ?? [])).map(p =>
      String(p).trim().replace(/^\.\//u, '')
    )
  )
  const modifiedAdrPaths = adrPaths.filter(adrPath => changedSet.has(adrPath))
  const candidateAdrPaths = adrPaths.filter(adrPath => !changedSet.has(adrPath)).slice(0, SPEC_MAX_ADRS)

  if (scope?.incremental) {
    return {
      mode: 'incremental',
      title,
      linked_issues: issues.map(item => ({ number: item.number, relation: item.relation })),
      adr_paths: candidateAdrPaths,
      modified_adr_paths: modifiedAdrPaths
    }
  }

  let remainingBudget = SPEC_TOTAL_BYTES
  let body = ''
  if (rawBody && remainingBudget > 0) {
    const slice = truncateUtf8ByLines(rawBody, Math.min(SPEC_PER_ITEM_BYTES, remainingBudget))
    body = slice.text
    remainingBudget = Math.max(0, remainingBudget - slice.shownBytes)
  }

  const repo = (env.GITHUB_REPOSITORY ?? '').trim()
  const token = (env.GH_TOKEN ?? '').trim()
  const linkedIssues = []
  for (const ref of issues) {
    const fetched = await fetchSameRepoIssue(ref.number, { repo, token, fetchImpl })
    if (!fetched) continue
    const isCollaborator = SPEC_COLLABORATOR_ASSOCIATIONS.has(fetched.author_association)
    if (!isCollaborator) {
      linkedIssues.push({
        number: fetched.number,
        relation: ref.relation,
        title: fetched.title,
        author_association: fetched.author_association,
        body_included: false,
        omitted_reason: 'non-collaborator author'
      })
      continue
    }
    if (!fetched.body || remainingBudget <= 0) {
      linkedIssues.push({
        number: fetched.number,
        relation: ref.relation,
        title: fetched.title,
        author_association: fetched.author_association,
        body_included: false,
        omitted_reason: fetched.body ? 'budget exhausted' : 'empty body'
      })
      continue
    }
    const slice = truncateUtf8ByLines(fetched.body, Math.min(SPEC_PER_ITEM_BYTES, remainingBudget))
    remainingBudget = Math.max(0, remainingBudget - slice.shownBytes)
    linkedIssues.push({
      number: fetched.number,
      relation: ref.relation,
      title: fetched.title,
      author_association: fetched.author_association,
      body_included: true,
      body: slice.text,
      truncated: slice.truncated
    })
  }

  const baseSha = (range?.baseSha ?? scope?.base_sha ?? '').trim()
  const referencedAdrs = []
  if (baseSha && SHA_PATTERN.test(baseSha)) {
    for (const adrPath of candidateAdrPaths) {
      if (remainingBudget <= 0) break
      const res = spawn('git', ['show', `${baseSha}:${adrPath}`], {
        cwd: repoRoot,
        encoding: 'utf8',
        maxBuffer: SPEC_ADR_READ_LIMIT_BYTES + 1024
      })
      if (res.error || res.status !== 0 || typeof res.stdout !== 'string' || !res.stdout.trim()) continue
      const capped =
        Buffer.byteLength(res.stdout, 'utf8') > SPEC_ADR_READ_LIMIT_BYTES
          ? truncateUtf8ByLines(res.stdout, SPEC_ADR_READ_LIMIT_BYTES).text
          : res.stdout
      const slice = truncateUtf8ByLines(capped, Math.min(SPEC_PER_ITEM_BYTES, remainingBudget))
      if (slice.shownBytes === 0) continue
      remainingBudget = Math.max(0, remainingBudget - slice.shownBytes)
      referencedAdrs.push({
        path: adrPath,
        relation: 'reference_only',
        content: slice.text,
        truncated: slice.truncated || Buffer.byteLength(res.stdout, 'utf8') > SPEC_ADR_READ_LIMIT_BYTES
      })
    }
  }

  return {
    mode: 'full',
    title,
    body,
    linked_issues: linkedIssues,
    referenced_adrs: referencedAdrs,
    modified_adr_paths: modifiedAdrPaths
  }
}

/**
 * 上一轮 artifact 必须解到独立目录：它带着上一轮的 `review-scope.json`，
 * 与本轮 `prepare` 写的同名文件放在一起会覆盖掉本次范围（其中的 `changed_paths`），
 * 覆盖判定于是拿到一份对不上当前 diff 的 scope。
 */
export function priorConclusionDirectory(env = process.env) {
  return env.PR_REVIEW_PRIOR_DIR ?? `${conclusionDirectory(env)}-prior`
}

/**
 * 只有「同源仓库、base 是 main、非版本分支、仍开着」的 PR 才接受自动修；
 * 结论评论写回（`allowMerged: true`）额外放行已合并的 PR，避免 auto-merge 竞态下最终结论漏写回。
 * fork PR 拿不到仓库 secret，也没有可信的作者身份；版本分支的 PR 由发布流程自己负责。
 */
export function reviewTarget({ pull, repository, releaseBranch, allowMerged = false }) {
  const isMerged = Boolean(pull?.merged_at || pull?.merged === true)
  if (pull?.state !== 'open' && !(allowMerged && pull?.state === 'closed' && isMerged)) {
    return { ok: false, reason: `the pull request is ${pull?.state ?? 'unknown'}` }
  }
  if (pull?.base?.ref !== BASE_BRANCH)
    return { ok: false, reason: `the PR base is ${pull?.base?.ref ?? 'unknown'}, not ${BASE_BRANCH}` }
  if (pull?.head?.repo?.full_name !== repository) return { ok: false, reason: 'the PR head lives in a fork' }
  if (pull?.head?.ref === releaseBranch)
    return { ok: false, reason: 'the version release branch has no review conclusion' }
  return { ok: true, number: pull.number, headRef: pull.head.ref, headSha: pull.head.sha }
}

function resolveRuntime(runtime, env) {
  if (runtime) return runtime
  if (!env) return createActionsRuntime()
  const merged = {
    ...env,
    GITHUB_OUTPUT: Object.hasOwn(env, 'GITHUB_OUTPUT') ? env.GITHUB_OUTPUT : process.env.GITHUB_OUTPUT,
    GITHUB_STEP_SUMMARY: Object.hasOwn(env, 'GITHUB_STEP_SUMMARY')
      ? env.GITHUB_STEP_SUMMARY
      : process.env.GITHUB_STEP_SUMMARY
  }
  return createActionsRuntime({ env: merged })
}

/**
 * 清洗过包装层就把步骤写进结论 meta：结论本身不变，但「模型答复原样不是 JSON」这件事
 * 必须和原始答复一样留在产物里，供评论与 artifact 审计。
 */
function sanitizedMeta(parsed, fallbackSteps = []) {
  if (Array.isArray(parsed?.sanitized) && parsed.sanitized.length > 0) {
    return { output_sanitized: parsed.sanitized }
  }
  if (Array.isArray(fallbackSteps) && fallbackSteps.length > 0) {
    return { output_sanitized: fallbackSteps }
  }
  return {}
}

function writeConclusion(directory, { findings, meta }) {
  fs.writeFileSync(
    path.join(directory, FINDINGS_FILE),
    `${JSON.stringify(
      {
        summary: findings.summary,
        coverage: findings.coverage,
        findings: findings.findings,
        advisory: Array.isArray(findings.advisory) ? findings.advisory : []
      },
      null,
      2
    )}\n`
  )
  fs.writeFileSync(path.join(directory, META_FILE), `${JSON.stringify(meta, null, 2)}\n`)
}

function readScope(env = process.env) {
  const file = scopePath(env)
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
}

function identityFromEnv(env = process.env) {
  const scope = readScope(env)
  const config = readConfig(env)
  return {
    head_sha: env.PR_REVIEW_HEAD_SHA ?? '',
    base_sha: env.PR_REVIEW_BASE_SHA ?? '',
    // 评论是就地更新的，创建时间永远停在第一次写回那一刻；结论自己的生成时间只能记在这里。
    generated_at: new Date().toISOString(),
    merge_base_sha: scope.merge_base_sha ?? '',
    review_start_sha: scope.review_start_sha ?? scope.merge_base_sha ?? '',
    model: config?.model ?? '',
    effort: config?.effort ?? '',
    config_fingerprint: config?.fingerprint ?? ''
  }
}

function writeErrorMeta(directory, identity, errorCode, reason, missing = [], extra = {}) {
  fs.rmSync(path.join(directory, FINDINGS_FILE), { force: true })
  fs.writeFileSync(
    path.join(directory, META_FILE),
    `${JSON.stringify({ ...identity, status: 'error', error_code: errorCode, error: reason, missing, ...extra }, null, 2)}\n`
  )
}

const REVIEW_STEP_ABORTED_OUTCOMES = new Set(['failure', 'cancelled', 'skipped'])

function readDirectRuntimeMetrics(env = process.env) {
  const file = directRuntimePath(env)
  if (!fs.existsSync(file)) return {}
  try {
    return pickDirectRuntimeMetrics(JSON.parse(fs.readFileSync(file, 'utf8')))
  } catch {
    return {}
  }
}

function readDirectOutputSanitized(env = process.env) {
  const file = directRuntimePath(env)
  if (!fs.existsSync(file)) return []
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!Array.isArray(parsed?.output_sanitized)) return []
    return [
      ...new Set(
        parsed.output_sanitized.filter(step => typeof step === 'string' && step.trim() !== '').map(step => step.trim())
      )
    ]
  } catch {
    return []
  }
}

function readDirectEngineError(env = process.env) {
  const file = directErrorPath(env)
  if (!fs.existsSync(file)) return ''
  try {
    const raw = fs.readFileSync(file, 'utf8').trim()
    return raw ? sanitizeDirectError(raw, env.PR_REVIEW_API_KEY ?? '') : ''
  } catch {
    return ''
  }
}

function readDirectUnusableOutput(env = process.env) {
  const file = directUnusablePath(env)
  if (!fs.existsSync(file)) return null
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return {
      error_code: parsed.error_code === 'missing_coverage' ? 'missing_coverage' : 'unusable_output',
      error: typeof parsed.error === 'string' ? parsed.error : '',
      raw_output: typeof parsed.raw_output === 'string' ? parsed.raw_output : null
    }
  } catch {
    return null
  }
}

function logDirectRuntimeSummary(metrics, uncoveredCount, runtime = createActionsRuntime()) {
  if (!metrics || !metrics.engine) return
  const parts = [
    `engine=${metrics.engine}`,
    `calls=${metrics.api_calls ?? 0}`,
    `turns=${metrics.turns ?? 0}`,
    `ctx=${metrics.context_requests ?? 0}`,
    `retries=${metrics.retry_count ?? 0}`,
    `duration_ms=${metrics.duration_ms ?? 0}`,
    `tokens=${metrics.total_tokens ?? 'n/a'}`,
    `direct_preloaded=${metrics.direct_preloaded_files ?? 0}`,
    `direct_truncated=${metrics.direct_truncated_files ?? 0}`,
    `advisory=${metrics.advisory_count ?? 0}`
  ]
  if (Number.isInteger(uncoveredCount)) parts.push(`uncovered=${uncoveredCount}`)
  parts.push(`cached=${metrics.cached_tokens ?? 'n/a'}`)
  parts.push(`downgraded=${metrics.effort_downgraded ?? 0}`)
  runtime.error(`pr-review metrics: ${parts.join(' ')}`)
  const turnDurations =
    Number.isInteger(metrics.turn1_duration_ms) || Number.isInteger(metrics.turn2_duration_ms)
      ? ` (turn1 \`${metrics.turn1_duration_ms ?? 0} ms\`, turn2 \`${metrics.turn2_duration_ms ?? 0} ms\`)`
      : ''
  const turn2CacheSummary =
    metrics.turn2_input_tokens !== undefined && metrics.turn2_input_tokens !== null
      ? ` · turn2 cache \`${metrics.turn2_cached_tokens ?? 'n/a'}/${metrics.turn2_input_tokens}\``
      : ''
  runtime.appendSummary([
    '## PR review direct runtime',
    '',
    `- Engine: \`${metrics.engine}\`${metrics.effort_downgraded === 1 ? ' (timeout effort downgrade applied)' : ''}`,
    `- API calls: \`${metrics.api_calls ?? 0}\` (turns \`${metrics.turns ?? 0}\`, context lookups \`${metrics.context_requests ?? 0}\`, retries \`${metrics.retry_count ?? 0}\`)`,
    `- Duration: \`${metrics.duration_ms ?? 0} ms\`${turnDurations}`,
    `- Tokens: input \`${metrics.input_tokens ?? 'n/a'}\` · cached \`${metrics.cached_tokens ?? 'n/a'}\` · output \`${metrics.output_tokens ?? 'n/a'}\` · total \`${metrics.total_tokens ?? 'n/a'}\`${turn2CacheSummary}`,
    `- Direct packet: \`${metrics.direct_preloaded_files ?? 0}\` files (\`${metrics.direct_preload_bytes ?? 0}\` bytes, truncated \`${metrics.direct_truncated_files ?? 0}\`)${Number.isInteger(uncoveredCount) ? ` · uncovered \`${uncoveredCount}\`` : ''}`
  ])
}

/** 缺配置是仓库状态故障，不是模型概率性输出：写 error 结论让门变红，且只记变量名不记值。 */
export function commandPreflight({ runtime, env } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['RUNNER_TEMP'])
  const { present, missing, config } = inspectConfig(rt.env)
  const configPath = path.join(required.RUNNER_TEMP, CONFIG_FILE)
  const directory = conclusionDirectory(rt.env)
  fs.mkdirSync(directory, { recursive: true })
  if (!present) {
    fs.rmSync(configPath, { force: true })
    const reason = `missing repository configuration: ${missing.join(', ')}`
    writeErrorMeta(directory, identityFromEnv(rt.env), 'config_missing', reason, missing)
    rt.writeOutputs({ configured: 'false', missing: missing.join(','), fingerprint: '' })
    rt.appendSummary(['## PR review configuration', '', `- Status: **incomplete** — ${reason}`])
    rt.error(`PR review configuration is incomplete: ${missing.join(', ')} (values are never logged)`)
    return
  }
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`)
  rt.writeOutputs({ configured: 'true', missing: '', fingerprint: config.fingerprint })
  rt.appendSummary(['## PR review configuration', '', `- Status: **complete** (fingerprint \`${config.fingerprint}\`)`])
  rt.log(`PR review configuration complete (fingerprint ${config.fingerprint}); values are never logged`)
}

export function commandPrepare({ runtime, env, command = run, priorHeadSha } = {}) {
  const rt = resolveRuntime(runtime, env)
  const effectiveEnv = rt.env
  const required = rt.requireEnv(['PR_REVIEW_BASE_SHA', 'PR_REVIEW_HEAD_SHA', 'RUNNER_TEMP'])
  const range = resolveReviewRange({
    baseSha: required.PR_REVIEW_BASE_SHA,
    headSha: required.PR_REVIEW_HEAD_SHA,
    priorHeadSha,
    command
  })
  const directory = conclusionDirectory(effectiveEnv)
  fs.mkdirSync(directory, { recursive: true })
  const diffBytes = Buffer.byteLength(range.diff)
  const emptyDiff = diffBytes === 0
  fs.writeFileSync(path.join(required.RUNNER_TEMP, 'pr.diff'), range.diff)
  const routedSkills = emptyDiff ? [] : selectReviewSkills(range)
  fs.writeFileSync(
    scopePath(effectiveEnv),
    `${JSON.stringify(
      {
        base_sha: range.baseSha,
        head_sha: range.headSha,
        merge_base_sha: range.mergeBaseSha,
        ...(range.startSha
          ? {
              review_start_sha: range.startSha,
              ...(range.diffBaseSha ? { diff_base_sha: range.diffBaseSha } : {}),
              incremental: true
            }
          : {}),
        diff_bytes: diffBytes,
        empty_diff: emptyDiff,
        changed_paths: range.changedPaths,
        routed_skills: routedSkills.map(item => item.name),
        excluded_pathspecs: REVIEW_EXCLUDE_PATHSPECS
      },
      null,
      2
    )}\n`
  )
  rt.writeOutputs({
    base_sha: range.baseSha,
    head_sha: range.headSha,
    merge_base_sha: range.mergeBaseSha,
    // 注入 PR_REVIEW_START_SHA 供模型按文件执行 git diff：分支合入更新后的 base 时使用合成三方合并树
    // diffBaseSha，使单文件 git diff 与 pr.diff / changed_paths 的起点一致；review-scope.json 仍记前次 head。
    review_start_sha: range.diffBaseSha ?? range.startSha ?? range.mergeBaseSha,
    diff_path: path.join(required.RUNNER_TEMP, 'pr.diff'),
    diff_bytes: String(diffBytes)
  })
  rt.log(
    `review range ${range.startSha ?? range.mergeBaseSha}..${range.headSha} (${diffBytes} bytes, ${range.changedPaths.length} files, routed ${routedSkills.length} skills)`
  )
  return { range, routedSkills }
}

export function validateIncrementalBaseline({ prior, priorScope, expectedHead, expectedBase, config, isBaseAncestor }) {
  const baseMatches =
    prior?.meta?.base_sha === expectedBase ||
    (typeof isBaseAncestor === 'function' &&
      SHA_PATTERN.test(String(prior?.meta?.base_sha ?? '')) &&
      SHA_PATTERN.test(String(expectedBase ?? '')) &&
      isBaseAncestor(prior.meta.base_sha, expectedBase))
  if (
    !prior?.findings?.coverage ||
    prior.meta.status !== 'reviewed' ||
    prior.meta.head_sha !== expectedHead ||
    !baseMatches ||
    !config ||
    !config.fingerprint ||
    prior.meta.config_fingerprint !== config.fingerprint
  )
    throw new Error('prior conclusion is not a compatible baseline')
  if (
    priorScope.head_sha !== prior.meta.head_sha ||
    priorScope.base_sha !== prior.meta.base_sha ||
    JSON.stringify(priorScope.excluded_pathspecs) !== JSON.stringify(REVIEW_EXCLUDE_PATHSPECS) ||
    (priorScope.incremental &&
      (!prior.meta.review_lineage?.length || prior.meta.review_start_sha !== priorScope.review_start_sha))
  )
    throw new Error('prior scope does not match its conclusion')
  if (reuseCoverageGap(prior.findings, priorScope)) throw new Error('prior conclusion lacks coverage evidence')
}

export function commandPrepareIncremental({ runtime, env, command = run } = {}) {
  const rt = resolveRuntime(runtime, env)
  const effectiveEnv = rt.env
  const required = rt.requireEnv(['PR_REVIEW_HEAD_SHA', 'PR_REVIEW_BASE_SHA', 'RUNNER_TEMP'])
  const directory = conclusionDirectory(effectiveEnv)
  try {
    const priorHeadSha = effectiveEnv.PR_REVIEW_PRIOR_HEAD_SHA
    if (!priorHeadSha) throw new Error('no prior review head')
    const priorDir = priorConclusionDirectory(effectiveEnv)
    const prior = readConclusion(priorDir)
    const config = readConfig(effectiveEnv)
    const priorScope = JSON.parse(fs.readFileSync(path.join(priorDir, SCOPE_FILE), 'utf8'))
    const isBaseAncestor = (priorBase, currentBase) => {
      try {
        for (const sha of [priorBase, currentBase]) {
          try {
            command('git', ['cat-file', '-e', `${sha}^{commit}`])
          } catch {
            command('git', ['fetch', '--no-tags', 'origin', sha])
          }
        }
        command('git', ['merge-base', '--is-ancestor', priorBase, currentBase])
        return true
      } catch {
        return false
      }
    }
    validateIncrementalBaseline({
      prior,
      priorScope,
      expectedHead: priorHeadSha,
      expectedBase: required.PR_REVIEW_BASE_SHA,
      config,
      isBaseAncestor
    })
    const range = resolveReviewRange({
      baseSha: required.PR_REVIEW_BASE_SHA,
      headSha: required.PR_REVIEW_HEAD_SHA,
      priorHeadSha,
      command
    })
    if (range.changedPaths.length === 0 && range.diff.trim() === '') {
      fs.mkdirSync(directory, { recursive: true })
      fs.writeFileSync(path.join(required.RUNNER_TEMP, 'pr.diff'), '')
      const hasLineage = Array.isArray(prior.meta.review_lineage) && prior.meta.review_lineage.length > 0
      fs.writeFileSync(
        scopePath(effectiveEnv),
        `${JSON.stringify(
          {
            base_sha: range.baseSha,
            head_sha: range.headSha,
            merge_base_sha: range.mergeBaseSha,
            ...(range.diffBaseSha ? { diff_base_sha: range.diffBaseSha } : {}),
            review_start_sha: prior.meta.head_sha,
            ...(hasLineage ? { incremental: true } : {}),
            diff_bytes: 0,
            empty_diff: true,
            changed_paths: [],
            routed_skills: [],
            excluded_pathspecs: REVIEW_EXCLUDE_PATHSPECS
          },
          null,
          2
        )}\n`
      )
      const priorRunId = effectiveEnv.PR_REVIEW_PRIOR_RUN_ID ?? ''
      const reusedMeta = {
        head_sha: range.headSha,
        base_sha: range.baseSha,
        merge_base_sha: range.mergeBaseSha,
        model: config.model ?? prior.meta.model ?? '',
        effort: config.effort ?? prior.meta.effort ?? '',
        config_fingerprint: config.fingerprint,
        status: 'reviewed',
        reused_from: priorRunId,
        reuse_reason: 'zero_incremental_diff',
        review_start_sha: prior.meta.head_sha,
        ...pickDirectRuntimeMetrics(prior.meta),
        ...(hasLineage ? { review_lineage: prior.meta.review_lineage } : {}),
        ...(Array.isArray(prior.meta.output_sanitized) && prior.meta.output_sanitized.length > 0
          ? { output_sanitized: prior.meta.output_sanitized }
          : {}),
        ...(typeof prior.meta.generated_at === 'string' && prior.meta.generated_at !== ''
          ? { generated_at: prior.meta.generated_at }
          : {})
      }
      writeConclusion(directory, { findings: prior.findings, meta: reusedMeta })
      rt.writeOutputs({
        base_sha: range.baseSha,
        head_sha: range.headSha,
        merge_base_sha: range.mergeBaseSha,
        review_start_sha: prior.meta.head_sha,
        diff_path: path.join(required.RUNNER_TEMP, 'pr.diff'),
        diff_bytes: '0',
        incremental: 'true',
        reused: 'true'
      })
      rt.log(
        `reusing prior conclusion (zero incremental diff) from run ${priorRunId || 'unknown'} for ${priorHeadSha}..${range.headSha}`
      )
      return { incremental: true, reused: true, range }
    }
    for (const name of [FINDINGS_FILE, META_FILE]) fs.rmSync(path.join(directory, name), { force: true })
    commandPrepare({ runtime: rt, command, priorHeadSha })
    rt.writeOutputs({ incremental: 'true', reused: 'false' })
    rt.log(`incremental baseline ${priorHeadSha}`)
    return { incremental: true, reused: false, range }
  } catch (error) {
    // prepare 原先生成的全量范围仍是安全的回退；重新生成也防止部分写入留下混合状态。
    for (const name of [FINDINGS_FILE, META_FILE]) fs.rmSync(path.join(directory, name), { force: true })
    commandPrepare({ runtime: rt, command })
    rt.writeOutputs({ incremental: 'false', reused: 'false' })
    rt.log(`using full review: ${error.message}`)
    return { incremental: false, reused: false }
  }
}

export function commandResolvePull({ runtime, env, adapter } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['GITHUB_REPOSITORY', 'PR_REVIEW_HEAD_SHA'])
  const pull = findPullForHead({
    adapter: adapter ?? createGhReviewAdapter({ repository: required.GITHUB_REPOSITORY, cwd: rt.cwd, env: rt.env }),
    headSha: required.PR_REVIEW_HEAD_SHA
  })
  // pull_state 给写回 workflow 的 checkout/apply 两步用：closed（含合并）时整体 no-op。
  rt.writeOutputs({ pull_number: String(pull?.number ?? ''), pull_state: String(pull?.state ?? '') })
  rt.log(
    pull
      ? `head ${required.PR_REVIEW_HEAD_SHA} belongs to pull request #${pull.number} (${pull.state})`
      : 'no pull request owns this head'
  )
}

export function commandPriorRun({ runtime, env, adapter } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['GITHUB_REPOSITORY', 'GITHUB_RUN_ID', 'PR_REVIEW_HEAD_SHA'])
  const gh = adapter ?? createGhReviewAdapter({ repository: required.GITHUB_REPOSITORY, cwd: rt.cwd, env: rt.env })
  const reuse = findReusableRun({
    adapter: gh,
    headSha: required.PR_REVIEW_HEAD_SHA,
    currentRunId: required.GITHUB_RUN_ID
  })
  const incremental = reuse
    ? null
    : findPriorReviewRun({
        adapter: gh,
        pullNumber: pullNumber({ env: rt.env }),
        headSha: required.PR_REVIEW_HEAD_SHA,
        currentRunId: required.GITHUB_RUN_ID
      })
  rt.writeOutputs({
    prior_run_id: reuse?.runId ?? incremental?.runId ?? '',
    prior_head_sha: incremental?.headSha ?? ''
  })
  rt.log(reuse ? `earlier conclusion available in run ${reuse.runId}` : 'no earlier conclusion for this head')
}

/**
 * 复用要求 head、状态、配置指纹与覆盖清单四者都自洽：配置换了不能沿用旧模型的结论，
 * 缺少覆盖清单的旧契约产物也不能沿用——否则一次没有证据的空结论会借复用这条路回到绿色。
 */
export function commandReuse({ runtime, env } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['PR_REVIEW_HEAD_SHA'])
  // 读上一轮的 artifact，写回本轮的目录；两者的 scope 不能混用。
  const prior = priorConclusionDirectory(rt.env)
  const directory = conclusionDirectory(rt.env)
  const config = readConfig(rt.env)
  let reusable = null
  let failure = ''
  try {
    const conclusion = readConclusion(prior)
    if (!conclusion?.findings) failure = 'no usable conclusion'
    else if (conclusion.meta.head_sha !== required.PR_REVIEW_HEAD_SHA) failure = ''
    else if (rt.env.PR_REVIEW_BASE_SHA && conclusion.meta.base_sha !== rt.env.PR_REVIEW_BASE_SHA)
      failure = 'the PR base changed'
    else if (!config) failure = 'the configuration snapshot is missing'
    else if (!config.fingerprint) failure = 'the review contract fingerprint is missing'
    else if (conclusion.meta.status === 'error' || conclusion.meta.status === 'unreviewed')
      failure = 'the prior run has no reviewable conclusion'
    else if (conclusion.meta.config_fingerprint !== config.fingerprint) failure = 'the repository configuration changed'
    else if (reuseCoverageGap(conclusion.findings, readScope(rt.env)) !== '')
      failure = 'the prior conclusion carries no coverage evidence'
    else reusable = conclusion
  } catch (error) {
    failure = error.message
  }
  if (!reusable) {
    for (const name of [FINDINGS_FILE, META_FILE]) fs.rmSync(path.join(directory, name), { force: true })
    rt.writeOutputs({ reused: 'false', reason: failure })
    rt.log(failure ? `discarded unusable conclusion: ${failure}` : 'no conclusion to reuse')
    return
  }
  writeConclusion(directory, {
    findings: reusable.findings,
    meta: {
      ...reusable.meta,
      reused_from: rt.env.PR_REVIEW_PRIOR_RUN_ID ?? '',
      reuse_reason: 'same_head'
    }
  })
  rt.writeOutputs({ reused: 'true', reason: '' })
  rt.log(`reusing conclusion for ${reusable.meta.head_sha}`)
}

export async function commandRun({
  runtime,
  env,
  repoRoot,
  fetchImpl = globalThis.fetch,
  spawn = spawnSync,
  sleepImpl,
  nowImpl,
  limits = {}
} = {}) {
  const rt = resolveRuntime(runtime, env)
  const resolvedEnv = rt.env
  const resolvedRepoRoot = repoRoot ?? rt.cwd
  const required = rt.requireEnv(['RUNNER_TEMP'])
  const outputPath =
    resolvedEnv.PR_REVIEW_OUTPUT_PATH ?? path.join(required.RUNNER_TEMP, 'pr-review-final-message.json')
  const runtimeFile = directRuntimePath(resolvedEnv)
  const errorFile = directErrorPath(resolvedEnv)
  const unusableFile = directUnusablePath(resolvedEnv)
  for (const stale of [outputPath, runtimeFile, errorFile, unusableFile]) {
    fs.rmSync(stale, { force: true })
  }

  const collectRunExtraSecrets = () => {
    const secrets = []
    try {
      const parsedExtra = JSON.parse(String(resolvedEnv.PR_REVIEW_EXTRA_HEADERS ?? '').trim() || '{}')
      if (parsedExtra && typeof parsedExtra === 'object' && !Array.isArray(parsedExtra)) {
        secrets.push(...Object.values(parsedExtra).filter(value => typeof value === 'string'))
      }
    } catch {
      // ignore malformed extra headers JSON during sanitization
    }
    if (typeof resolvedEnv.GH_TOKEN === 'string' && resolvedEnv.GH_TOKEN.trim() !== '') {
      secrets.push(resolvedEnv.GH_TOKEN.trim())
    }
    return secrets
  }

  try {
    const scope = readScope(resolvedEnv)
    const diffPath = resolvedEnv.PR_REVIEW_DIFF_PATH ?? path.join(required.RUNNER_TEMP, 'pr.diff')
    const diff = fs.existsSync(diffPath) ? fs.readFileSync(diffPath, 'utf8') : ''
    const range = {
      baseSha: scope.base_sha ?? resolvedEnv.PR_REVIEW_BASE_SHA ?? '',
      headSha: scope.head_sha ?? resolvedEnv.PR_REVIEW_HEAD_SHA ?? '',
      mergeBaseSha: scope.merge_base_sha ?? resolvedEnv.PR_REVIEW_MERGE_BASE_SHA ?? '',
      ...(scope.review_start_sha ? { startSha: scope.review_start_sha } : {}),
      ...(scope.diff_base_sha ? { diffBaseSha: scope.diff_base_sha } : {}),
      diff,
      changedPaths: Array.isArray(scope.changed_paths) ? scope.changed_paths : []
    }

    const trustedRoot = path.join(required.RUNNER_TEMP, 'trusted')
    const resolveAsset = (preferred, fallbackRelative) => {
      if (fs.existsSync(preferred)) return preferred
      return path.resolve(import.meta.dirname, fallbackRelative)
    }
    const promptFile = resolveAsset(trustedDirectPromptPath(resolvedEnv), '../pr-review/prompts/review-direct.md')
    const turn1SchemaFile = resolveAsset(
      trustedTurn1SchemaPath(resolvedEnv),
      '../pr-review/schemas/review-turn1.schema.json'
    )
    const finalSchemaFile = resolveAsset(
      trustedFinalSchemaPath(resolvedEnv),
      '../pr-review/schemas/review-findings.schema.json'
    )
    const promptText = fs.readFileSync(promptFile, 'utf8')
    const turn1Schema = JSON.parse(fs.readFileSync(turn1SchemaFile, 'utf8'))
    const finalSchema = JSON.parse(fs.readFileSync(finalSchemaFile, 'utf8'))

    let priorConclusion = null
    if (scope.incremental) {
      try {
        priorConclusion = readConclusion(priorConclusionDirectory(resolvedEnv))
      } catch {
        priorConclusion = null
      }
    }

    const diffByPath = splitDiffByPath(diff, range.changedPaths)
    const routedSkills = scope.empty_diff ? [] : selectReviewSkills(range, { diffByPath })
    const impactAnalysis = routedSkills.some(skill => skill.name === 'monorepo-change-impact')
      ? runRepoImpactQuery(range, { env: resolvedEnv, repoRoot: resolvedRepoRoot, spawn })
      : null
    const reviewSpec = scope.empty_diff
      ? null
      : await collectReviewSpec({
          env: resolvedEnv,
          scope,
          range,
          repoRoot: resolvedRepoRoot,
          fetchImpl,
          spawn
        })
    if (reviewSpec) {
      fs.mkdirSync(conclusionDirectory(resolvedEnv), { recursive: true })
      fs.writeFileSync(specPath(resolvedEnv), `${JSON.stringify(reviewSpec, null, 2)}\n`)
    }

    const result = await runDirectReview({
      env: resolvedEnv,
      range,
      scope,
      priorConclusion,
      routedSkills,
      impactAnalysis,
      reviewSpec,
      promptText,
      turn1Schema,
      finalSchema,
      repoRoot: resolvedRepoRoot,
      trustedRoot: fs.existsSync(trustedRoot) ? trustedRoot : '',
      excludePathspecs: REVIEW_EXCLUDE_PATHSPECS,
      helpers: {
        splitDiffByPath,
        truncateUtf8ByLines,
        wrapCodeFence,
        formatImpactSummary,
        readTrustedSkillBody: skillName => readTrustedSkillBody(skillName, { env: resolvedEnv }),
        normalizeReviewOutput,
        parseReviewFindings,
        coverageGap,
        inheritReviewHistory
      },
      fetchImpl,
      spawn,
      ...(sleepImpl ? { sleepImpl } : {}),
      ...(nowImpl ? { nowImpl } : {}),
      limits
    })

    fs.writeFileSync(runtimeFile, `${JSON.stringify(result.runtime, null, 2)}\n`)
    if (result.kind === 'model_failed') {
      const sanitized = sanitizeDirectError(
        result.errorMessage,
        resolvedEnv.PR_REVIEW_API_KEY ?? '',
        500,
        collectRunExtraSecrets()
      )
      fs.writeFileSync(errorFile, `${sanitized}\n`)
      rt.error(`${DIRECT_ERROR_PREFIX} ${sanitized}`)
      rt.setExitCode(1)
      return result
    }

    // 仅当引擎确认通过全部契约（reviewed）时才写入正式输出；unusable_or_missing_coverage 写入独立诊断文件，
    // 防止 Turn 1 协议失败但正文恰好包含合法 findings/coverage 字段时被 commandValidate 误判为 reviewed（假绿）。
    if (result.kind === 'reviewed') {
      if (typeof result.rawOutput === 'string') {
        fs.writeFileSync(outputPath, `${result.rawOutput}\n`)
      }
    } else {
      fs.rmSync(outputPath, { force: true })
      fs.writeFileSync(
        unusableFile,
        `${JSON.stringify(
          {
            error_code: result.errorCode === 'missing_coverage' ? 'missing_coverage' : 'unusable_output',
            error: sanitizeDirectError(
              result.errorMessage || 'direct review output failed contract validation',
              resolvedEnv.PR_REVIEW_API_KEY ?? '',
              500,
              collectRunExtraSecrets()
            ),
            raw_output: typeof result.rawOutput === 'string' ? result.rawOutput : null
          },
          null,
          2
        )}\n`
      )
    }
    rt.log(
      `direct review finished (${result.kind}, calls=${result.runtime.api_calls}, turns=${result.runtime.turns}, duration_ms=${result.runtime.duration_ms})`
    )
    return result
  } catch (failure) {
    const sanitized = sanitizeDirectError(failure, resolvedEnv.PR_REVIEW_API_KEY ?? '', 500, collectRunExtraSecrets())
    try {
      fs.writeFileSync(errorFile, `${sanitized}\n`)
    } catch {
      // errorFile 无法写入时仍继续输出 stderr 兜底诊断行。
    }
    rt.error(`${DIRECT_ERROR_PREFIX} ${sanitized}`)
    rt.setExitCode(1)
    return {
      ok: false,
      kind: 'model_failed',
      rawOutput: null,
      errorMessage: sanitized,
      runtime: { engine: DIRECT_ENGINE_NAME }
    }
  }
}

export function commandValidate({ runtime, env } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['PR_REVIEW_HEAD_SHA', 'PR_REVIEW_BASE_SHA', 'RUNNER_TEMP'])
  const directory = conclusionDirectory(rt.env)
  fs.mkdirSync(directory, { recursive: true })
  const identity = identityFromEnv(rt.env)
  const config = readConfig(rt.env)
  const reusedPath = path.join(directory, FINDINGS_FILE)
  const directMetrics = readDirectRuntimeMetrics(rt.env)
  const directOutputSanitized = readDirectOutputSanitized(rt.env)

  if (!config) {
    const metaPath = path.join(directory, META_FILE)
    const existing = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : null
    if (existing?.status === 'error' && existing?.error_code === 'config_missing') {
      rt.writeOutputs({ blocks: '0', reason: existing.error })
      rt.error(`review is error: ${existing.error}`)
      return
    }
    writeErrorMeta(directory, identity, 'config_missing', 'the PR review configuration preflight did not run')
    rt.writeOutputs({ blocks: '0', reason: 'configuration missing' })
    rt.error('review is error: configuration preflight did not run')
    return
  }

  if (fs.existsSync(reusedPath)) {
    const parsed = parseReviewFindings(fs.readFileSync(reusedPath, 'utf8'))
    const metaPath = path.join(directory, META_FILE)
    const prior = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {}
    // 兜底：正常路径上 `reuse` 与 `prepare-incremental` 已经挡掉了没有覆盖清单的旧产物，
    // 这里再判一次，免得任何其它写入口把一次没有证据的空结论洗成绿色。
    const gap = reuseCoverageGap(parsed, readScope(rt.env))
    if (gap !== '') {
      // findings 留着：结论不可用由 status 表达，把已经看到的 Block 丢掉只会让作者少一条线索。
      writeConclusion(directory, {
        findings: parsed,
        meta: { ...identity, status: 'unreviewed', error_code: 'missing_coverage', error: gap }
      })
      rt.writeOutputs({ blocks: String(parsed.counts.Block), reason: gap })
      rt.error(`review is unreviewed: ${gap}`)
      return
    }
    const reusedFrom =
      typeof prior.reused_from === 'string' && prior.reused_from !== ''
        ? prior.reused_from
        : (rt.env.PR_REVIEW_PRIOR_RUN_ID ?? '')
    const meta = {
      ...identity,
      status: 'reviewed',
      reused_from: reusedFrom,
      ...pickDirectRuntimeMetrics(prior)
    }
    if (typeof prior.reuse_reason === 'string' && prior.reuse_reason !== '') meta.reuse_reason = prior.reuse_reason
    if (Array.isArray(prior.review_lineage) && prior.review_lineage.length > 0) {
      meta.review_lineage = prior.review_lineage
      if (typeof prior.review_start_sha === 'string') meta.review_start_sha = prior.review_start_sha
    }
    if (Array.isArray(prior.output_sanitized) && prior.output_sanitized.length > 0) {
      meta.output_sanitized = prior.output_sanitized
    }
    // 复用的结论是上一次生成的：它没记时间就不写，绝不拿当前时间冒充它的生成时间。
    if (typeof prior.generated_at === 'string' && prior.generated_at !== '') meta.generated_at = prior.generated_at
    else delete meta.generated_at
    writeConclusion(directory, { findings: parsed, meta })
    rt.writeOutputs({ blocks: String(parsed.counts.Block), reason: 'reused conclusion' })
    rt.log(`reused conclusion: Block ${parsed.counts.Block}`)
    return
  }

  const stepOutcome = (rt.env.PR_REVIEW_STEP_OUTCOME ?? '').trim()
  const reviewStepAborted = REVIEW_STEP_ABORTED_OUTCOMES.has(stepOutcome)
  const outputPath = path.join(required.RUNNER_TEMP, 'pr-review-final-message.json')
  const directUnusable = !fs.existsSync(outputPath) ? readDirectUnusableOutput(rt.env) : null
  if (directUnusable && !reviewStepAborted) {
    const reason = directUnusable.error || 'direct review output failed contract validation'
    if (directUnusable.error_code === 'missing_coverage' && directUnusable.raw_output) {
      let partial = null
      try {
        partial = parseReviewFindings(directUnusable.raw_output)
      } catch {
        partial = null
      }
      if (partial) {
        const partialUncovered = Array.isArray(partial?.coverage?.uncovered) ? partial.coverage.uncovered.length : 0
        const partialDirectExtra = directMetrics.engine ? { ...directMetrics, uncovered_count: partialUncovered } : {}
        writeConclusion(directory, {
          findings: partial,
          meta: {
            ...identity,
            status: 'unreviewed',
            error_code: 'missing_coverage',
            error: reason,
            ...sanitizedMeta(partial, directOutputSanitized),
            ...partialDirectExtra
          }
        })
        logDirectRuntimeSummary(directMetrics, partialUncovered, rt)
        rt.writeOutputs({ blocks: String(partial.counts.Block), reason })
        rt.error(`review is unreviewed: ${reason}`)
        rt.error(
          'Rerun the failed jobs with `gh run rerun --failed`; a repeat means the review output contract needs fixing.'
        )
        return
      }
    }
    fs.rmSync(reusedPath, { force: true })
    fs.writeFileSync(
      path.join(directory, META_FILE),
      `${JSON.stringify({ ...identity, status: 'unreviewed', error_code: directUnusable.error_code, error: reason, ...sanitizedMeta(null, directOutputSanitized), ...directMetrics }, null, 2)}\n`
    )
    logDirectRuntimeSummary(directMetrics, undefined, rt)
    rt.writeOutputs({ blocks: '0', reason })
    rt.error(`review is unreviewed: ${reason}`)
    return
  }
  let parsed = null
  let error = ''
  if (!fs.existsSync(outputPath)) {
    error = 'the review step produced no output file'
  } else {
    try {
      parsed = parseReviewFindings(fs.readFileSync(outputPath, 'utf8'))
    } catch (failure) {
      error = failure.message
    }
  }

  if (!parsed) {
    fs.rmSync(reusedPath, { force: true })
    // continue-on-error 掩住的是 conclusion，不是 outcome：模型步骤失败、超时取消或因前置故障跳过都是 error，不能伪装成「未审查」。
    if (reviewStepAborted) {
      const modelError = readDirectEngineError(rt.env)
      const abortedReason =
        stepOutcome === 'failure' ? error : `review step ended with outcome=${stepOutcome} (${error})`
      writeErrorMeta(directory, identity, 'model_failed', abortedReason, [], {
        ...directMetrics,
        ...(modelError ? { model_error: modelError } : {})
      })
      logDirectRuntimeSummary(directMetrics, undefined, rt)
      rt.writeOutputs({ blocks: '0', reason: abortedReason })
      rt.error(`review is error: ${abortedReason}`)
      return
    }
    fs.writeFileSync(
      path.join(directory, META_FILE),
      `${JSON.stringify({ ...identity, status: 'unreviewed', error_code: 'unusable_output', error, ...directMetrics }, null, 2)}\n`
    )
    logDirectRuntimeSummary(directMetrics, undefined, rt)
    rt.writeOutputs({ blocks: '0', reason: error })
    rt.error(`review is unreviewed: ${error}`)
    return
  }

  // 覆盖清单是结论的一部分，也是空 findings 与「没查就收尾」唯一的区分；判据见 `coverageGap`。
  const scope = readScope(rt.env)
  const gap = coverageGap(parsed, scope)
  const uncoveredCount = Array.isArray(parsed?.coverage?.uncovered) ? parsed.coverage.uncovered.length : 0
  const directRuntimeExtra = directMetrics.engine ? { ...directMetrics, uncovered_count: uncoveredCount } : {}
  if (gap !== '') {
    // findings 留着：结论不可用由 status 表达，把已经看到的 Block 丢掉只会让作者少一条线索。
    writeConclusion(directory, {
      findings: parsed,
      meta: {
        ...identity,
        status: 'unreviewed',
        error_code: 'missing_coverage',
        error: gap,
        ...sanitizedMeta(parsed, directOutputSanitized),
        ...directRuntimeExtra
      }
    })
    logDirectRuntimeSummary(directMetrics, uncoveredCount, rt)
    rt.writeOutputs({ blocks: String(parsed.counts.Block), reason: gap })
    rt.error(`review is unreviewed: ${gap}`)
    rt.error(
      'Rerun the failed jobs with `gh run rerun --failed`; a repeat means the review output contract needs fixing.'
    )
    return
  }

  let resolutions
  let lineage
  if (scope.incremental) {
    try {
      const prior = readConclusion(priorConclusionDirectory(rt.env))
      if (!prior?.findings?.coverage || prior.meta.head_sha !== scope.review_start_sha)
        throw new Error('baseline unavailable')
      const raw = fs.readFileSync(outputPath, 'utf8')
      // 与 `parseReviewFindings` / `inheritReviewHistory` 同一条解析路径：带包装层的增量答复
      // 不该在这里被判成不可用的输出。
      resolutions = parseReviewJson(raw).value.prior_resolutions
      parsed = inheritReviewHistory(parsed, raw, prior.findings)
      lineage = [
        ...(Array.isArray(prior.meta.review_lineage) ? prior.meta.review_lineage : []),
        {
          head_sha: prior.meta.head_sha,
          findings: prior.findings.findings,
          resolutions
        }
      ]
    } catch (failure) {
      try {
        const prior = readConclusion(priorConclusionDirectory(rt.env))
        if (prior?.findings?.coverage) {
          const unresolved = prior.findings.findings.map((_, index) => ({
            index,
            resolved: false,
            evidence: '未能核实'
          }))
          parsed = inheritReviewHistory(parsed, JSON.stringify({ prior_resolutions: unresolved }), prior.findings)
        }
      } catch {
        // 没有可读取的历史结论时仍判未审查，不能把缺失数据视作已解决。
      }
      const mergedUncoveredCount = Array.isArray(parsed?.coverage?.uncovered) ? parsed.coverage.uncovered.length : 0
      const mergedDirectExtra = directMetrics.engine ? { ...directMetrics, uncovered_count: mergedUncoveredCount } : {}
      writeConclusion(directory, {
        findings: parsed,
        meta: {
          ...identity,
          status: 'unreviewed',
          error_code: 'unusable_output',
          error: failure.message,
          ...sanitizedMeta(parsed, directOutputSanitized),
          ...mergedDirectExtra
        }
      })
      logDirectRuntimeSummary(directMetrics, mergedUncoveredCount, rt)
      rt.writeOutputs({ blocks: String(parsed.counts.Block), reason: failure.message })
      rt.error(`incremental review is unreviewed: ${failure.message}`)
      return
    }
  }
  const normalizedFindings =
    scope.empty_diff && !parsed.coverage ? { ...parsed, coverage: { inspected: [], uncovered: [] } } : parsed
  const finalUncoveredCount = Array.isArray(normalizedFindings?.coverage?.uncovered)
    ? normalizedFindings.coverage.uncovered.length
    : 0
  const finalDirectExtra = directMetrics.engine ? { ...directMetrics, uncovered_count: finalUncoveredCount } : {}
  writeConclusion(directory, {
    findings: normalizedFindings,
    meta: {
      ...identity,
      status: 'reviewed',
      reused_from: '',
      ...(scope.empty_diff ? { empty_diff: true } : {}),
      ...sanitizedMeta(normalizedFindings, directOutputSanitized),
      ...finalDirectExtra,
      ...(lineage ? { review_lineage: lineage } : {})
    }
  })
  logDirectRuntimeSummary(directMetrics, finalUncoveredCount, rt)
  rt.writeOutputs({ blocks: String(parsed.counts.Block), reason: '' })
  if (parsed.summary === '') rt.log('review output carries no summary; the conclusion stands on its findings')
  if (parsed.coverage) {
    rt.log(
      `review coverage: ${parsed.coverage.inspected.length} inspected, ${parsed.coverage.uncovered.length} uncovered`
    )
  }
  rt.log(
    `review conclusion: Block ${parsed.counts.Block}, Should fix ${parsed.counts['Should fix']}, Nit ${parsed.counts.Nit}`
  )
}

function pullNumber({ allowRefFallback = true, env = process.env } = {}) {
  return resolvePullNumber({
    explicit: env.PR_REVIEW_PULL_NUMBER,
    ref: env.GITHUB_REF,
    allowRefFallback
  })
}

function evaluateGate(
  adapter,
  pull = null,
  { pullNumber: resolvedNumber, env = process.env, hasLiveToken = Boolean(env.GH_TOKEN || env.GITHUB_TOKEN) } = {}
) {
  const directory = conclusionDirectory(env)
  let conclusion = null
  let readError = ''
  try {
    conclusion = readConclusion(directory)
  } catch (error) {
    readError = error.message
  }
  const number = resolvedNumber ?? pullNumber({ env })
  if (readError === '') {
    if (!conclusion) {
      if (!number) readError = 'CI did not run for a pull request'
      else {
        const runConclusion = env.PR_REVIEW_RUN_CONCLUSION ?? ''
        readError = runConclusion
          ? `the review artifact is missing (CI run ${runConclusion})`
          : 'the review artifact is missing'
      }
    } else if (!conclusion.findings && !['error', 'unreviewed'].includes(conclusion.meta?.status)) {
      readError = conclusion.meta.error ?? 'the review conclusion carries no findings'
    }
  }
  let liveHeadSha = env.PR_REVIEW_LIVE_HEAD_SHA ?? ''
  let livePull = pull
  if (number && (!liveHeadSha || (hasLiveToken && typeof adapter?.pull === 'function'))) {
    livePull = livePull ?? adapter.pull(number)
    if (!liveHeadSha) {
      liveHeadSha = requireSha(livePull.head.sha, 'live PR head SHA')
    }
  }
  return {
    conclusion,
    number,
    liveHeadSha,
    pull: livePull,
    status: deriveConclusion({
      meta: conclusion?.meta ?? null,
      findings: conclusion?.findings ?? null,
      liveHeadSha: liveHeadSha || conclusion?.meta?.head_sha || 'unknown',
      error: readError,
      notApplicable: env.PR_REVIEW_NOT_APPLICABLE === 'true'
    })
  }
}

export function commandGate({ runtime, env, adapter } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['GITHUB_REPOSITORY'])
  const gh = adapter ?? createGhReviewAdapter({ repository: required.GITHUB_REPOSITORY, cwd: rt.cwd, env: rt.env })
  const evaluated = evaluateGate(gh, null, {
    env: rt.env,
    hasLiveToken: Boolean(adapter || rt.env.GH_TOKEN || rt.env.GITHUB_TOKEN)
  })
  const { conclusion, liveHeadSha, pull: livePull } = evaluated
  let { status } = evaluated
  let overrideDecision = null
  const eventHeadSha = String(rt.env.PR_REVIEW_HEAD_SHA ?? '').trim()
  const eventBaseRef = String(rt.env.PR_REVIEW_BASE_REF ?? '').trim()
  const trustedBaseSha = String(rt.env.PR_REVIEW_TRUSTED_BASE_SHA ?? '').trim()
  const runId = String(rt.env.GITHUB_RUN_ID ?? '').trim()
  const serverUrl = String(rt.env.GITHUB_SERVER_URL ?? 'https://github.com').replace(/\/$/u, '')
  const runUrl = runId ? `${serverUrl}/${required.GITHUB_REPOSITORY}/actions/runs/${runId}` : ''

  // Maintainer 误判豁免判定（严格 5 步顺序：同仓非 fork -> head_sha & base.ref 双重一致 -> reviewed + Block > 0 -> 纯只读权限与指令校验 -> 末步复核 auto_merge）
  if (
    status.status === 'reviewed' &&
    status.blocking &&
    status.counts.Block > 0 &&
    conclusion?.meta?.status === 'reviewed' &&
    (conclusion?.findings?.counts?.Block ?? status.counts.Block) > 0 &&
    livePull &&
    typeof gh.listPrCommentsReverse === 'function'
  ) {
    const sameRepo = livePull.head?.repo != null && livePull.head.repo.id === livePull.base?.repo?.id
    const headConsistent =
      Boolean(liveHeadSha) &&
      conclusion.meta.head_sha === liveHeadSha &&
      (!eventHeadSha || eventHeadSha === liveHeadSha)
    const baseRefConsistent = !eventBaseRef || livePull.base?.ref === eventBaseRef
    if (sameRepo && headConsistent && baseRefConsistent) {
      const trustedRoot =
        rt.env.PR_REVIEW_TRUSTED_ROOT || (rt.env.RUNNER_TEMP ? path.join(rt.env.RUNNER_TEMP, 'trusted') : '')
      const maintainersConfig = loadOverrideMaintainers(trustedRoot)
      const {
        comments,
        repoOwner,
        truncated: commentsTruncated = false
      } = gh.listPrCommentsReverse(livePull.number, {
        maxPages: OVERRIDE_MAX_COMMENT_PAGES
      })
      const reviewGeneratedAt = String(conclusion?.meta?.generated_at ?? '')
      if (!Number.isFinite(Date.parse(reviewGeneratedAt))) {
        status = {
          ...status,
          code: status.code || 'override_timestamp_unbound',
          reason: [
            status.reason,
            '结论缺少可用 generated_at，/pr-review-override 已按 fail-closed 禁用；请重跑审查后再试'
          ]
            .filter(Boolean)
            .join('；')
        }
      }
      const matched = evaluateOverrideComments({
        comments,
        livePull,
        repoOwner,
        maintainersConfig,
        reviewGeneratedAt
      })
      if (commentsTruncated) {
        rt.appendSummary(['- Comment history: truncated to latest 1,000 comments during override scan'])
      }
      if (matched) {
        if (livePull.auto_merge != null) {
          status = {
            ...status,
            blocking: true,
            code: 'override_auto_merge_blocked',
            reason: `命中 /pr-review-override 豁免但 PR 已开启 auto-merge；请先关闭 auto-merge 再重跑 ${GATE_JOB_NAME}`
          }
        } else {
          overrideDecision = {
            status: 'overridden',
            head_sha: liveHeadSha,
            trusted_base_sha: trustedBaseSha,
            actor: matched.actor,
            actor_id: matched.actor_id,
            comment_id: matched.comment_id,
            comment_url: matched.comment_url,
            comment_updated_at: matched.comment_updated_at,
            reason: matched.reason,
            comment_history_truncated: commentsTruncated,
            decided_at: new Date().toISOString()
          }
          const decisionDir =
            rt.env.PR_REVIEW_DECISION_DIR ||
            (rt.env.RUNNER_TEMP ? path.join(rt.env.RUNNER_TEMP, 'pr-review-gate-decision') : '')
          if (decisionDir) {
            fs.mkdirSync(decisionDir, { recursive: true })
            fs.writeFileSync(
              path.join(decisionDir, OVERRIDE_DECISION_FILE),
              `${JSON.stringify(overrideDecision, null, 2)}\n`
            )
          }
          rt.writeOutputs({ gate_overridden: 'true', decision_dir: decisionDir })
          status = {
            ...status,
            blocking: false,
            code: 'overridden',
            reason: `maintainer @${matched.actor} overrode Block at ${liveHeadSha}: ${matched.reason}`
          }
        }
      }
    } else if (sameRepo && headConsistent && !baseRefConsistent) {
      status = {
        ...status,
        status: 'stale',
        blocking: true,
        code: 'base_ref_changed',
        reason: `PR base branch changed (${eventBaseRef} -> ${livePull.base?.ref ?? 'unknown'}); /pr-review-override rejected`
      }
    }
  }
  if (!overrideDecision) {
    rt.writeOutputs({ gate_overridden: 'false', decision_dir: '' })
  }

  // 双层 fail-closed 前置阻断：PR 已开启 auto-merge 时，若新提交引入 Should fix / Nit / uncovered，
  // 必须由 required check 立即判红拦截，防止 GitHub 服务端在 workflow_run 异步撤销前抢跑合并。
  if (status.status === 'reviewed' && !status.blocking && !overrideDecision && livePull?.auto_merge != null) {
    const strict = evaluateAutoMergeEligibility({
      conclusion: status,
      meta: conclusion?.meta ?? null,
      pr: livePull,
      expectedHeadSha: liveHeadSha,
      repository: required.GITHUB_REPOSITORY
    })
    if (!strict.eligible) {
      status = {
        ...status,
        blocking: true,
        code: 'auto_merge_strict_gate',
        reason: `auto-merge 已开启，触发严格 0/0/0/0 门禁（${strict.reason}）；撤销 auto-merge 后若需人工合并，重跑 ${GATE_JOB_NAME} 即可`
      }
    }
  }
  rt.appendSummary([
    `## ${GATE_JOB_NAME}`,
    '',
    `- Status: **${status.status}**`,
    ...(status.code ? [`- Code: \`${plainText(status.code)}\``] : []),
    `- Reviewed head: \`${conclusion?.meta?.head_sha ?? 'none'}\``,
    `- Live head: \`${liveHeadSha || 'none'}\``,
    `- Block ${status.counts.Block} · Should fix ${status.counts['Should fix']} · Nit ${status.counts.Nit}`,
    ...(trustedBaseSha ? [`- Trusted base: \`${trustedBaseSha}\``] : []),
    ...(overrideDecision
      ? [
          `- Override: **@${plainText(overrideDecision.actor)}** (\`${overrideDecision.head_sha}\`)`,
          `- Override reason: ${codeSpan(overrideDecision.reason)}`
        ]
      : []),
    ...(status.reason ? [`- Reason: ${richText(status.reason)}`] : []),
    ...(status.blocking && status.status === 'reviewed' && status.counts.Block > 0 && liveHeadSha
      ? [
          '',
          '如经核实确属误判，维护者可发表首行指令评论后对本 run 点击 **Re-run failed jobs**：',
          '',
          '```text',
          `/pr-review-override ${liveHeadSha} <误判核实依据，至少10字>`,
          '```',
          ...(runUrl ? [`- Run URL: ${runUrl}`] : [])
        ]
      : [])
  ])
  rt.log(`pr review gate: ${status.status} (Block ${status.counts.Block})${status.reason ? `: ${status.reason}` : ''}`)
  if (status.blocking) {
    if (status.status === 'error') {
      rt.error(`PR review failed (${status.code}): ${status.reason}`)
      rt.error('Fix the repository configuration or the model invocation, then rerun CI.')
    } else if (status.status === 'unreviewed') {
      rt.error(`PR review produced no usable conclusion (${status.code}): ${status.reason}`)
      // missing_coverage 与 unusable_output 都会由 check-review-output.mjs 让审查 job 一并判红，
      // 统一提示用 --failed 重跑审查与门禁 job。
      rt.error(
        'Rerun the failed jobs with `gh run rerun --failed`; a repeat means the review output contract needs fixing.'
      )
    } else if (status.code === 'auto_merge_strict_gate') {
      rt.error(`Strict auto-merge gate blocked merge at ${liveHeadSha}: ${status.reason}`)
      rt.error(`Disable auto-merge and rerun \`${GATE_JOB_NAME}\` if you want to merge manually with 0 Block findings.`)
    } else {
      rt.error(`Block findings must be fixed before merge: ${status.counts.Block} at ${liveHeadSha}`)
    }
    rt.setExitCode(1)
  }
  return status
}

/** 在上传豁免决策 artifact 之后、job 退出前最后一步实时复核 livePr.auto_merge，压窄抢跑窗口。 */
export function commandVerifyNoAutomerge({ runtime, env, adapter } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['GITHUB_REPOSITORY'])
  const number = pullNumber({ env: rt.env })
  if (!number) throw new Error('pull number is missing for verify-no-automerge')
  const gh = adapter ?? createGhReviewAdapter({ repository: required.GITHUB_REPOSITORY, cwd: rt.cwd, env: rt.env })
  const livePull = gh.pull(number)
  const expectedHeadSha = String(rt.env.PR_REVIEW_HEAD_SHA ?? '').trim()
  if (expectedHeadSha && livePull?.head?.sha !== expectedHeadSha) {
    rt.error(
      `PR #${number} head advanced during override gate (${expectedHeadSha} -> ${livePull?.head?.sha ?? 'unknown'})`
    )
    rt.setExitCode(1)
    return { ok: false, reason: 'head_advanced' }
  }
  if (livePull?.auto_merge != null) {
    rt.error(
      `PR #${number} enabled auto-merge before override exit; blocking merge to preserve no-auto-merge invariant`
    )
    rt.setExitCode(1)
    return { ok: false, reason: 'auto_merge_enabled' }
  }
  rt.log(`verify-no-automerge: PR #${number} auto_merge is disabled at ${livePull?.head?.sha ?? 'unknown'}`)
  return { ok: true }
}

/** 写回侧前置核查：本地结论无 Block 时 0 API 短路；仅当存在 Block 且 PR review gate 为 success 时定位决策 artifact。 */
export function commandResolveGateDecision({ runtime, env, adapter } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['GITHUB_REPOSITORY', 'WORKFLOW_RUN_ID'])
  if (rt.env.PR_REVIEW_CONCLUSION_DIR) {
    try {
      const local = readConclusion(rt.env.PR_REVIEW_CONCLUSION_DIR)
      if (local?.meta) {
        const blockCount = Number(local.findings?.counts?.Block ?? 0)
        if (local.meta.status !== 'reviewed' || blockCount === 0) {
          rt.writeOutputs({ decision_artifact_name: '' })
          rt.log(
            `resolve-gate-decision: local conclusion (${local.meta.status}, Block ${blockCount}) needs no override decision; skipping API calls`
          )
          return null
        }
      }
    } catch {
      // 本地产物不可解析时保守回落到远端 API 查询，绝不漏判合法 override。
    }
  }
  const gh = adapter ?? createGhReviewAdapter({ repository: required.GITHUB_REPOSITORY, cwd: rt.cwd, env: rt.env })
  const jobs = gh.runJobs(required.WORKFLOW_RUN_ID) ?? []
  const gateJob = jobs.find(job => job?.name === GATE_JOB_NAME)
  if (!gateJob || gateJob.conclusion !== 'success') {
    rt.writeOutputs({ decision_artifact_name: '' })
    rt.log(`resolve-gate-decision: ${GATE_JOB_NAME} conclusion is ${gateJob?.conclusion ?? 'missing'}; skipping`)
    return null
  }
  const artifacts = gh.artifacts(required.WORKFLOW_RUN_ID) ?? []
  const picked = selectLatestGateDecisionArtifact({ artifacts, runAttempt: rt.env.WORKFLOW_RUN_ATTEMPT })
  rt.writeOutputs({ decision_artifact_name: picked?.name ?? '' })
  rt.log(
    picked
      ? `resolve-gate-decision: selected ${picked.name} (attempt ${picked.attempt})`
      : 'resolve-gate-decision: no override decision artifact found'
  )
  return picked
}

// workflow_run 的 token 权限有三处会被降级：job permissions、仓库 Workflow permissions、组织策略。
// 读写 PR 的 403 都必须带着排查清单失败，不能只留一句 "Resource not accessible by integration"。
export function withPermissionDiagnosis(number) {
  return action => {
    try {
      return action()
    } catch (error) {
      if (!isHttp403(error)) {
        throw error
      }
      throw new Error(
        `the write-back token cannot access PR #${number} or its comments. Check (1) report-conclusion grants ` +
          `pull-requests: write, (2) Settings > Actions > General > Workflow permissions allows write, ` +
          `(3) no organization policy downgrades the workflow_run token. Original: ${error.message}`
      )
    }
  }
}

// 写回 workflow 的绿色必须能读懂：同一个 success，既可能是「发了评论」，也可能是「什么都没发」。
// 所以每条返回路径都往运行页写一行结果，把「没发」的原因留在 Summary 里而不是只留在日志。
function appendReportSummary({ number, status, meta, outcome, runtime, autoRetry }) {
  const counts = status?.counts
  const resolvedAutoRetry =
    autoRetry ??
    resolveAutoRetryState(runtime.env, { meta, triggerMode: String(runtime.env.PR_REVIEW_TRIGGER_MODE ?? '').trim() })
  runtime.appendSummary([
    '## PR 审查结论写回',
    '',
    `- PR：#${number}`,
    `- 结果：${outcome}`,
    ...(status
      ? [
          `- 结论：**${status.status}**`,
          `- 档位：Block ${counts.Block} · Should fix ${counts['Should fix']} · Nit ${counts.Nit}`,
          `- 审查快照：\`${meta?.head_sha ?? '无'}\``
        ]
      : []),
    ...(resolvedAutoRetry === 'none' ? [] : [`- 自动恢复：\`${plainText(resolvedAutoRetry)}\``]),
    `- 本运行只写回既有结论；是否拦合并由 CI run 的 \`${GATE_JOB_NAME}\` 判定。`
  ])
}

/**
 * 写回 job 唯一的动作类写操作：对第一次 attempt 的空壳结论触发一次 --failed 重跑。
 *
 * run_attempt 与 run conclusion 由 workflow_run payload 注入，写回 run 自身的 attempt 由 github.run_attempt
 * 注入；两者共同钉住「只重跑一次」，不再额外发 GET。
 * 所有异常都收敛成 state=failed 并以 0 退出（annotation + Summary 留痕），步骤 output 一定写入，
 * 不依赖「失败步骤的 output 是否被 runner 保留」，结论评论也就不会退回误导性的手动重跑指引。
 */
export function commandAutoRetry({ runtime, env, adapter } = {}) {
  const rt = resolveRuntime(runtime, env)
  const effectiveEnv = rt.env
  let runId = ''
  let attempt = 'unknown'
  let reportAttempt = 'unknown'
  let decision = { action: 'skip', state: 'none', reason: 'auto retry did not start' }
  try {
    const required = rt.requireEnv(['GITHUB_REPOSITORY', 'WORKFLOW_RUN_ID'])
    runId = required.WORKFLOW_RUN_ID
    attempt = String(effectiveEnv.WORKFLOW_RUN_ATTEMPT ?? 'unknown')
    reportAttempt = String(effectiveEnv.WORKFLOW_REPORT_ATTEMPT ?? 'unknown')
    const metaPath = path.join(conclusionDirectory(effectiveEnv), META_FILE)
    const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : null
    decision = autoRetryDecision({
      meta,
      runAttempt: effectiveEnv.WORKFLOW_RUN_ATTEMPT,
      runConclusion: effectiveEnv.PR_REVIEW_RUN_CONCLUSION,
      reportAttempt: effectiveEnv.WORKFLOW_REPORT_ATTEMPT
    })
    if (decision.action === 'rerun') {
      const client =
        adapter ?? createGhReviewAdapter({ repository: required.GITHUB_REPOSITORY, cwd: rt.cwd, env: effectiveEnv })
      client.rerunFailed(runId)
    }
    rt.log(`auto retry for run ${runId}: ${decision.action} (${decision.reason})`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    decision = { action: 'skip', state: 'failed', reason: `auto retry failed: ${oneLine(message)}` }
    rt.error(`::error title=PR review auto retry failed::${oneLine(message)}`)
  }
  rt.writeOutputs({ retried: decision.action === 'rerun' ? 'true' : 'false', state: decision.state })
  rt.appendSummary([
    '## PR 审查空壳结论自动恢复',
    '',
    `- 触发 run：\`${runId || 'unknown'}\`（CI attempt \`${plainText(attempt)}\` / 写回 run attempt \`${plainText(reportAttempt)}\`）`,
    `- 动作：**${decision.action === 'rerun' ? '已重跑失败 job 一次' : '跳过'}**`,
    `- 原因：${decision.reason}`,
    `- 恢复状态：\`${decision.state}\``,
    '- 上限：CI run 与写回 run 自身的 attempt 都必须为 1；任一已重跑过就转人工完整独立审查。'
  ])
  return decision
}

/**
 * 结论评论的两项附加输入：读回的状态轨迹与按需取的模型 job 错误。
 *
 * 单独成函数是为了让 commandReport 的接线可被断言——env 名、门控故障码、`conclusionVerdict`
 * 与上一版正文这几处任何一笔写错，只会在生产评论上静默消失，YAML 侧的拓扑断言拦不住。
 *
 * @param {object} input
 * @param {object} input.adapter GitHub 只读/写回适配器
 * @param {object} input.status deriveConclusion 的结果
 * @param {object|null} input.meta review-meta.json
 * @param {object|undefined} input.existing 已存在的持久评论
 * @param {string} input.autoRetry 归一化后的自动恢复档位
 * @param {object} [input.env] 注入的环境变量表
 * @returns {{modelError: string, trajectory: string[]}} renderConclusion 的两个可选入参
 */
export function conclusionRenderExtras({ adapter, status, meta, existing, autoRetry, env = process.env }) {
  let modelError = ''
  if (status.status === 'error' && status.code === 'model_failed') {
    const persisted =
      typeof meta?.model_error === 'string' ? oneLine(meta.model_error.replace(ANSI_PATTERN, '')).trim() : ''
    modelError = persisted || readModelLegError(adapter, env.WORKFLOW_RUN_ID ?? '')
  }
  return {
    modelError,
    trajectory: trajectoryEntries({
      previousBody: existing?.body ?? '',
      verdict: conclusionVerdict(status),
      code: status.code ?? '',
      autoRetry,
      generatedAt: meta?.generated_at ?? ''
    })
  }
}

export function commandReport({ runtime, env, adapter } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['GITHUB_REPOSITORY'])
  const number = pullNumber({ allowRefFallback: false, env: rt.env })
  if (!number) throw new Error('PR_REVIEW_PULL_NUMBER is missing')
  const gh = adapter ?? createGhReviewAdapter({ repository: required.GITHUB_REPOSITORY, cwd: rt.cwd, env: rt.env })
  const call = withPermissionDiagnosis(number)
  const pull = call(() => gh.pull(number))
  const target = reviewTarget({
    pull,
    repository: required.GITHUB_REPOSITORY,
    releaseBranch: RELEASE_BRANCH,
    allowMerged: true
  })
  if (!target.ok) {
    rt.log(`conclusion report skipped for #${number}: ${target.reason}`)
    appendReportSummary({ number, outcome: `未写回：${target.reason}`, runtime: rt })
    return
  }
  const { conclusion, status } = call(() => evaluateGate(gh, pull, { pullNumber: number, env: rt.env }))
  const meta = conclusion?.meta ?? null
  // 已合并的 PR 只放行与最终合入 head_sha 精确匹配的结论写回，防止较早结束的旧 run 覆盖已合入评论。
  if (pull.state === 'closed' && (meta?.head_sha ?? '') !== target.headSha) {
    const reason = 'the merged pull request head does not match this conclusion'
    rt.log(`conclusion report skipped for #${number}: ${reason}`)
    appendReportSummary({ number, status, meta, outcome: `未写回：${reason}`, runtime: rt })
    return
  }
  const autoRetry = resolveAutoRetryState(rt.env)
  const existing = call(() => gh.listComments(number)).find(comment =>
    CONCLUSION_MARKERS.some(marker => (comment.body ?? '').includes(marker))
  )
  const extras = conclusionRenderExtras({ adapter: gh, status, meta, existing, autoRetry, env: rt.env })
  const autoMergeEligibility =
    pull.state === 'open'
      ? evaluateAutoMergeEligibility({
          conclusion: status,
          meta,
          pr: pull,
          expectedHeadSha: target.headSha,
          workflowConclusion: rt.env.PR_REVIEW_RUN_CONCLUSION || undefined,
          repository: required.GITHUB_REPOSITORY
        })
      : null
  let gateOverride = null
  const decisionDir = rt.env.PR_REVIEW_DECISION_DIR || ''
  if (decisionDir && fs.existsSync(path.join(decisionDir, OVERRIDE_DECISION_FILE))) {
    try {
      const rawDecision = JSON.parse(fs.readFileSync(path.join(decisionDir, OVERRIDE_DECISION_FILE), 'utf8'))
      gateOverride = validateGateOverrideDecision({
        decision: rawDecision,
        expectedHeadSha: target.headSha,
        repository: required.GITHUB_REPOSITORY,
        status,
        meta
      })
    } catch {
      gateOverride = null
    }
  }
  const runId = String(rt.env.WORKFLOW_RUN_ID ?? '').trim()
  const serverUrl = String(rt.env.GITHUB_SERVER_URL ?? 'https://github.com').replace(/\/$/u, '')
  const runUrl = runId ? `${serverUrl}/${required.GITHUB_REPOSITORY}/actions/runs/${runId}` : ''
  const body = renderConclusion({
    conclusion: status,
    meta,
    pullNumber: number,
    autoRetry,
    autoMergeEligibility,
    gateOverride,
    runUrl,
    ...extras
  })
  if (existing?.body === body) {
    rt.log(`conclusion comment ${existing.id} already current`)
    appendReportSummary({ number, status, meta, outcome: `结论评论 #${existing.id} 已是最新，未改动`, runtime: rt })
    return
  }
  if (existing) {
    call(() => gh.updateComment(existing.id, body))
    rt.log(`updated conclusion comment ${existing.id} (${status.status})`)
    appendReportSummary({ number, status, meta, outcome: `已更新结论评论 #${existing.id}`, runtime: rt })
    return
  }
  const created = call(() => gh.createComment(number, body))
  rt.log(`created conclusion comment ${created.id} (${status.status})`)
  appendReportSummary({ number, status, meta, outcome: `已创建结论评论 #${created.id}`, runtime: rt })
}

export function commandReportStatus({ runtime, env, adapter } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['GITHUB_REPOSITORY', 'PR_REVIEW_HEAD_SHA'])
  const headSha = requireSha(required.PR_REVIEW_HEAD_SHA, 'PR_REVIEW_HEAD_SHA')
  const number = pullNumber({ allowRefFallback: false, env: rt.env })
  const commentOutcome = String(rt.env.PR_REVIEW_COMMENT_OUTCOME ?? '').trim()
  const runId = String(rt.env.WORKFLOW_RUN_ID ?? rt.env.GITHUB_RUN_ID ?? '').trim()
  const serverUrl = String(rt.env.GITHUB_SERVER_URL ?? 'https://github.com').replace(/\/$/u, '')
  const targetUrl = runId ? `${serverUrl}/${required.GITHUB_REPOSITORY}/actions/runs/${runId}` : ''
  const gh = adapter ?? createGhReviewAdapter({ repository: required.GITHUB_REPOSITORY, cwd: rt.cwd, env: rt.env })
  const ok = commentOutcome === 'success'
  const state = ok ? 'success' : 'failure'
  const label = number ? `PR #${number}` : headSha.slice(0, 7)
  const description = ok
    ? `Review conclusion comment posted for ${label}`
    : `Failed to post review conclusion comment for ${label} (outcome=${commentOutcome || 'unknown'})`
  gh.createCommitStatus(headSha, {
    state,
    context: PR_REVIEW_REPORTED_STATUS_CONTEXT,
    description,
    targetUrl
  })
  rt.log(`reported commit status '${PR_REVIEW_REPORTED_STATUS_CONTEXT}': ${state} (${description})`)
  return { state, context: PR_REVIEW_REPORTED_STATUS_CONTEXT, description, headSha }
}

function syncCommandReaction(gh, commentId, desired) {
  if (!isPositiveSafeInt(commentId)) return
  if (
    typeof gh.listCommentReactions !== 'function' ||
    typeof gh.createCommentReaction !== 'function' ||
    typeof gh.deleteCommentReaction !== 'function'
  ) {
    return
  }
  const managed = new Set(['rocket', 'confused'])
  try {
    const existing = gh.listCommentReactions(commentId) ?? []
    let hasDesired = false
    for (const reaction of existing) {
      const isBot = reaction?.user?.login === 'github-actions[bot]'
      if (!isBot || !managed.has(reaction?.content)) continue
      if (desired && reaction.content === desired) {
        hasDesired = true
        continue
      }
      if (isPositiveSafeInt(reaction?.id)) {
        gh.deleteCommentReaction(commentId, reaction.id)
      }
    }
    if (desired && !hasDesired) {
      gh.createCommentReaction(commentId, desired)
    }
  } catch {
    // reaction 同步失败不得阻断核心状态机与 fail-closed 上报。
  }
}

/**
 * Job 1 (`resolve-target`)：跨 PR 无锁前置门禁。
 * - `workflow_run`：按 head_sha 反查 PR 并校验同仓/main/非发版分支。
 * - `issue_comment`：先完成只读维护者身份鉴权，未授权者绝不进入 Job 2 的按 PR 串行锁。
 */
export function commandResolveTarget({ runtime, env, adapter } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['GITHUB_REPOSITORY'])
  const eventName = String(rt.env.GITHUB_EVENT_NAME ?? 'workflow_run').trim()
  const gh = adapter ?? createGhReviewAdapter({ repository: required.GITHUB_REPOSITORY, cwd: rt.cwd, env: rt.env })
  const skip = (reason, triggerMode = eventName) => {
    rt.writeOutputs({
      pull_number: '',
      pull_state: '',
      head_sha: '',
      trigger_mode: triggerMode,
      is_revocation: 'false'
    })
    rt.log(`resolve-target skipped: ${reason}`)
    return { pull_number: '', trigger_mode: triggerMode, skipped: true, reason }
  }

  if (eventName === 'issue_comment') {
    const number = pullNumber({ allowRefFallback: false, env: rt.env })
    if (!number) return skip('missing PR number in issue_comment', 'issue_comment')
    const action = String(rt.env.PR_REVIEW_COMMENT_ACTION ?? '').trim()
    const body = String(rt.env.PR_REVIEW_COMMENT_BODY ?? '')
    const prevBody = String(rt.env.PR_REVIEW_COMMENT_PREV_BODY ?? '')
    const currMatch = matchesAckPrefix(body)
    const prevMatch = action === 'edited' && matchesAckPrefix(prevBody)
    if (!currMatch && !prevMatch) {
      return skip('comment does not match /pr-review-ack prefix', 'issue_comment')
    }
    const isRevocation = action === 'deleted' || (action === 'edited' && prevMatch && !currMatch)
    const trustedRoot = rt.env.RUNNER_TEMP ? path.join(rt.env.RUNNER_TEMP, 'trusted') : ''
    const maintainersConfig = loadOverrideMaintainers(trustedRoot)
    const repoInfo = typeof gh.repoInfo === 'function' ? gh.repoInfo() : null
    const ownerType = repoInfo?.owner?.type ?? ''
    const ownerId = repoInfo?.owner?.id
    if (ownerType === 'Organization' && !maintainersConfig) {
      return skip(`organization repo missing ${OVERRIDE_MAINTAINERS_FILE}`, 'issue_comment')
    }
    const authorType = String(rt.env.PR_REVIEW_COMMENT_AUTHOR_TYPE ?? '').trim()
    const authorId = Number(rt.env.PR_REVIEW_COMMENT_AUTHOR_ID ?? '')
    const authorLogin = String(rt.env.PR_REVIEW_COMMENT_AUTHOR_LOGIN ?? '').trim()
    const authorAssociation = String(rt.env.PR_REVIEW_COMMENT_AUTHOR_ASSOC ?? '').trim()
    if (
      !isAuthorizedMaintainer({
        authorType,
        authorId,
        authorLogin,
        authorAssociation,
        ownerType,
        ownerId,
        maintainersConfig
      })
    ) {
      return skip(`unauthorized comment author @${authorLogin || 'unknown'}`, 'issue_comment')
    }
    const pull = gh.pull(number)
    const target = reviewTarget({
      pull,
      repository: required.GITHUB_REPOSITORY,
      releaseBranch: RELEASE_BRANCH,
      allowMerged: false
    })
    if (!target.ok) return skip(target.reason, 'issue_comment')
    rt.writeOutputs({
      pull_number: String(number),
      pull_state: String(pull.state ?? 'open'),
      head_sha: target.headSha,
      trigger_mode: 'issue_comment',
      is_revocation: isRevocation ? 'true' : 'false'
    })
    rt.log(`resolve-target accepted issue_comment (${action}, revocation=${isRevocation}) for PR #${number}`)
    return {
      pull_number: String(number),
      head_sha: target.headSha,
      trigger_mode: 'issue_comment',
      is_revocation: isRevocation
    }
  }

  const headSha = requireSha(rt.requireEnv(['PR_REVIEW_HEAD_SHA']).PR_REVIEW_HEAD_SHA, 'PR_REVIEW_HEAD_SHA')
  const pull = findPullForHead({ adapter: gh, headSha })
  if (!pull) return skip('no pull request owns this head', 'workflow_run')
  const target = reviewTarget({
    pull,
    repository: required.GITHUB_REPOSITORY,
    releaseBranch: RELEASE_BRANCH,
    allowMerged: true
  })
  if (!target.ok) return skip(target.reason, 'workflow_run')
  rt.writeOutputs({
    pull_number: String(pull.number),
    pull_state: String(pull.state ?? ''),
    head_sha: headSha,
    trigger_mode: 'workflow_run',
    is_revocation: 'false'
  })
  rt.log(`resolve-target accepted workflow_run for PR #${pull.number} (${pull.state})`)
  return { pull_number: String(pull.number), head_sha: headSha, trigger_mode: 'workflow_run', is_revocation: false }
}

/**
 * Job 2 前置定位：在串行锁内重查实时 PR 与对应的最新有效 `ci.yml` run（分页过滤）。
 */
export function commandResolveCiRun({ runtime, env, adapter } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['GITHUB_REPOSITORY'])
  const number = pullNumber({ allowRefFallback: false, env: rt.env })
  if (!number) throw new Error('PR_REVIEW_PULL_NUMBER is missing')
  const triggerMode = String(rt.env.PR_REVIEW_TRIGGER_MODE ?? 'workflow_run').trim()
  const gh = adapter ?? createGhReviewAdapter({ repository: required.GITHUB_REPOSITORY, cwd: rt.cwd, env: rt.env })
  const pull = gh.pull(number)
  const target = reviewTarget({
    pull,
    repository: required.GITHUB_REPOSITORY,
    releaseBranch: RELEASE_BRANCH,
    allowMerged: triggerMode === 'workflow_run'
  })
  if (!target.ok) {
    rt.writeOutputs({
      run_id: '',
      run_conclusion: '',
      run_attempt: '',
      head_sha: '',
      should_download: 'false',
      skip_reason: target.reason
    })
    rt.log(`resolve-ci-run skipped for #${number}: ${target.reason}`)
    return { should_download: false, skip_reason: target.reason }
  }

  if (triggerMode === 'workflow_run') {
    const headSha = requireSha(rt.requireEnv(['PR_REVIEW_HEAD_SHA']).PR_REVIEW_HEAD_SHA, 'PR_REVIEW_HEAD_SHA')
    if (pull.state === 'open' && pull.head?.sha !== headSha) {
      rt.writeOutputs({
        run_id: '',
        run_conclusion: '',
        run_attempt: '',
        head_sha: headSha,
        should_download: 'false',
        skip_reason: 'head_moved'
      })
      rt.log(`resolve-ci-run skipped for #${number}: live head moved to ${pull.head?.sha}`)
      return { should_download: false, skip_reason: 'head_moved' }
    }
    const runId = String(rt.env.WORKFLOW_RUN_ID ?? '').trim()
    const runConclusion = String(rt.env.PR_REVIEW_RUN_CONCLUSION ?? '').trim()
    const runAttempt = String(rt.env.WORKFLOW_RUN_ATTEMPT ?? '1').trim()
    rt.writeOutputs({
      run_id: runId,
      run_conclusion: runConclusion,
      run_attempt: runAttempt,
      head_sha: headSha,
      should_download: runId ? 'true' : 'false',
      skip_reason: runId ? '' : 'missing_run_id'
    })
    return { should_download: Boolean(runId), run_id: runId, head_sha: headSha }
  }

  // issue_comment 路径：按 ci.yml 精确分页查找最新含 pr-review-findings 产物的已完成 pull_request run。
  const liveHeadSha = target.headSha
  const runs = (
    typeof gh.workflowRuns === 'function'
      ? gh.workflowRuns(liveHeadSha, { workflowFile: 'ci.yml' })
      : gh.runs(liveHeadSha)
  )
    .filter(entry => entry?.head_sha === liveHeadSha && entry?.conclusion !== 'cancelled')
    .sort((left, right) => Number(right.id) - Number(left.id))

  for (const entry of runs) {
    const artifacts = gh.artifacts(entry.id) ?? []
    const artifact = artifacts.find(item => item?.name === FINDINGS_ARTIFACT && !item?.expired)
    if (!artifact) continue
    rt.writeOutputs({
      run_id: String(entry.id),
      run_conclusion: String(entry.conclusion ?? ''),
      run_attempt: String(entry.run_attempt ?? '1'),
      head_sha: liveHeadSha,
      should_download: 'true',
      skip_reason: ''
    })
    rt.log(`resolve-ci-run matched CI run #${entry.id} for PR #${number} (${liveHeadSha.slice(0, 7)})`)
    return { should_download: true, run_id: String(entry.id), head_sha: liveHeadSha }
  }

  rt.writeOutputs({
    run_id: '',
    run_conclusion: '',
    run_attempt: '',
    head_sha: liveHeadSha,
    should_download: 'false',
    skip_reason: 'no_valid_artifact'
  })
  rt.log(`resolve-ci-run found no non-expired ${FINDINGS_ARTIFACT} artifact for PR #${number} (${liveHeadSha})`)
  return { should_download: false, head_sha: liveHeadSha, skip_reason: 'no_valid_artifact' }
}

/**
 * Job 2 核心单写者：幂等写回结论评论并按 fail-closed 顺序上报双 commit status
 * (`PR review reported` 与 `PR review clearance`)，同时同步 `/pr-review-ack` 反馈。
 */
export function commandReconcileReport({ runtime, env, adapter } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['GITHUB_REPOSITORY'])
  const number = pullNumber({ allowRefFallback: false, env: rt.env })
  if (!number) throw new Error('PR_REVIEW_PULL_NUMBER is missing')
  const triggerMode = String(rt.env.PR_REVIEW_TRIGGER_MODE ?? 'workflow_run').trim()
  const isRevocation = String(rt.env.PR_REVIEW_IS_REVOCATION ?? 'false').trim() === 'true'
  const findingsOutcome = String(rt.env.PR_REVIEW_FINDINGS_OUTCOME ?? 'success').trim()
  const skipReason = String(rt.env.PR_REVIEW_SKIP_REASON ?? '').trim()
  const commentId = Number(rt.env.PR_REVIEW_COMMENT_ID ?? '')
  const commentAction = String(rt.env.PR_REVIEW_COMMENT_ACTION ?? '').trim()
  const commentBody = String(rt.env.PR_REVIEW_COMMENT_BODY ?? '')
  const commentCreatedAt = String(rt.env.PR_REVIEW_COMMENT_CREATED_AT ?? '')
  const runId = String(rt.env.WORKFLOW_RUN_ID ?? rt.env.GITHUB_RUN_ID ?? '').trim()
  const serverUrl = String(rt.env.GITHUB_SERVER_URL ?? 'https://github.com').replace(/\/$/u, '')
  const targetUrl = runId ? `${serverUrl}/${required.GITHUB_REPOSITORY}/actions/runs/${runId}` : ''

  const gh = adapter ?? createGhReviewAdapter({ repository: required.GITHUB_REPOSITORY, cwd: rt.cwd, env: rt.env })
  const call = withPermissionDiagnosis(number)
  const pull = call(() => gh.pull(number))
  const target = reviewTarget({
    pull,
    repository: required.GITHUB_REPOSITORY,
    releaseBranch: RELEASE_BRANCH,
    allowMerged: triggerMode === 'workflow_run'
  })
  if (!target.ok) {
    rt.log(`reconcile-report skipped for #${number}: ${target.reason}`)
    appendReportSummary({ number, outcome: `未写回：${target.reason}`, runtime: rt })
    return { skipped: true, reason: target.reason }
  }

  const liveHeadSha = target.headSha
  if (findingsOutcome !== 'success') {
    if (triggerMode === 'issue_comment') {
      // fail-closed：撤回路径或无产物时绝不置绿；若是撤回则显式回写 failure。
      if (isRevocation && pull.state === 'open') {
        gh.createCommitStatus(liveHeadSha, {
          state: 'failure',
          context: PR_REVIEW_CLEARANCE_STATUS_CONTEXT,
          description: `Ack revoked but review artifact unavailable for PR #${number}`,
          targetUrl
        })
      }
      if (commentAction === 'created' || commentAction === 'edited') {
        if (isRevocation) {
          syncCommandReaction(gh, commentId, null)
        } else {
          syncCommandReaction(gh, commentId, 'confused')
          const msg =
            skipReason === 'no_valid_artifact'
              ? `未能处理 \`/pr-review-ack\`：未找到当前 head（\`${liveHeadSha.slice(0, 10)}\`）对应的有效审查产物（可能 CI 尚未完成或产物已过期），请先等待或重跑 CI。`
              : `未能处理 \`/pr-review-ack\`：下载当前 head（\`${liveHeadSha.slice(0, 10)}\`）的审查产物失败，请稍后重试或重跑 CI。`
          call(() => gh.createComment(number, msg))
        }
      }
    }
    return { skipped: true, reason: skipReason || `findings=${findingsOutcome}` }
  }

  const { conclusion, status } = call(() => evaluateGate(gh, pull, { pullNumber: number, env: rt.env }))
  const meta = conclusion?.meta ?? null
  if ((meta?.head_sha ?? '') !== liveHeadSha) {
    const reason =
      pull.state === 'closed'
        ? 'the merged pull request head does not match this conclusion'
        : `conclusion head (${meta?.head_sha ?? 'none'}) does not match live PR head (${liveHeadSha})`
    rt.log(`reconcile-report skipped for #${number}: ${reason}`)
    appendReportSummary({ number, status, meta, outcome: `未写回：${reason}`, runtime: rt })
    return { skipped: true, reason }
  }

  const autoRetry = resolveAutoRetryState(rt.env, { meta, triggerMode })
  const trustedRoot = rt.env.RUNNER_TEMP ? path.join(rt.env.RUNNER_TEMP, 'trusted') : ''
  const maintainersConfig = loadOverrideMaintainers(trustedRoot)

  const resolveCommentNumericId = comment => {
    for (const raw of [comment?.databaseId, comment?.id]) {
      if (raw === undefined || raw === null || raw === '') continue
      const parsed = typeof raw === 'number' ? raw : Number(raw)
      if (Number.isSafeInteger(parsed) && parsed > 0) return parsed
    }
    return null
  }

  const findExistingConclusionComment = comments => {
    const matches = []
    for (const comment of Array.isArray(comments) ? comments : []) {
      if (!CONCLUSION_MARKERS.some(marker => (comment?.body ?? '').includes(marker))) continue
      const numericId = resolveCommentNumericId(comment)
      if (numericId !== null) matches.push({ comment, numericId })
    }
    matches.sort((left, right) => left.numericId - right.numericId)
    return matches[0] ?? null
  }

  const commentPage =
    typeof gh.listPrCommentsReverse === 'function'
      ? call(() => gh.listPrCommentsReverse(number))
      : { comments: call(() => gh.listComments(number)), repoOwner: pull?.base?.repo?.owner ?? null }

  let clearanceAck = null
  let validAckIds = new Set()
  let clearance = { state: 'success', requiresAck: false, cleared: true, reason: '' }
  if (pull.state === 'open') {
    const uncoveredList = meta?.coverage?.uncovered ?? status.coverage?.uncovered
    const shouldScanAck =
      triggerMode === 'issue_comment' ||
      (status.counts?.['Should fix'] ?? 0) > 0 ||
      (Array.isArray(uncoveredList) && uncoveredList.length > 0)
    try {
      if (shouldScanAck) {
        const validAcks = listValidAckComments({
          comments: commentPage.comments,
          livePull: pull,
          repoOwner: commentPage.repoOwner,
          maintainersConfig,
          reviewGeneratedAt: meta?.generated_at ?? ''
        })
        validAckIds = new Set(validAcks.map(item => String(item.comment_id)))
        clearanceAck = validAcks.at(-1) ?? null
      }
      // 对所有 open PR 无条件执行 evaluateClearance，防止非 reviewed / 缺 coverage 漏判 failure。
      clearance = evaluateClearance({ conclusion: status, meta, ack: clearanceAck })
    } catch (error) {
      // 重算异常：先强制 fail-closed 上报 clearance = failure。
      gh.createCommitStatus(liveHeadSha, {
        state: 'failure',
        context: PR_REVIEW_CLEARANCE_STATUS_CONTEXT,
        description: `Clearance evaluation failed for PR #${number}`,
        targetUrl
      })
      throw error
    }
  }

  let existingMatch = findExistingConclusionComment(commentPage.comments)
  // 超长 PR（>1,000 条评论）且最新 1,000 条中未命中既有结论评论时，回退一次 REST listComments 查找早期持久评论。
  if (!existingMatch && commentPage.truncated && typeof gh.listComments === 'function') {
    existingMatch = findExistingConclusionComment(call(() => gh.listComments(number)))
  }
  const existing = existingMatch?.comment ?? null
  const existingId = existingMatch?.numericId ?? null
  const extras = conclusionRenderExtras({ adapter: gh, status, meta, existing, autoRetry, env: rt.env })
  const autoMergeEligibility =
    pull.state === 'open'
      ? evaluateAutoMergeEligibility({
          conclusion: status,
          meta,
          pr: pull,
          expectedHeadSha: liveHeadSha,
          workflowConclusion: rt.env.PR_REVIEW_RUN_CONCLUSION || undefined,
          repository: required.GITHUB_REPOSITORY
        })
      : null
  let gateOverride = null
  const decisionDir = rt.env.PR_REVIEW_DECISION_DIR || ''
  if (decisionDir && fs.existsSync(path.join(decisionDir, OVERRIDE_DECISION_FILE))) {
    try {
      const rawDecision = JSON.parse(fs.readFileSync(path.join(decisionDir, OVERRIDE_DECISION_FILE), 'utf8'))
      gateOverride = validateGateOverrideDecision({
        decision: rawDecision,
        expectedHeadSha: liveHeadSha,
        repository: required.GITHUB_REPOSITORY,
        status,
        meta
      })
    } catch {
      gateOverride = null
    }
  }
  const runUrl = runId ? `${serverUrl}/${required.GITHUB_REPOSITORY}/actions/runs/${runId}` : ''
  const body = renderConclusion({
    conclusion: status,
    meta,
    pullNumber: number,
    autoRetry,
    autoMergeEligibility,
    gateOverride,
    clearanceAck,
    runUrl,
    ...extras
  })

  const writeConclusionComment = () => {
    if (existing && existing.body === body) {
      rt.log(`conclusion comment ${existingId} already current`)
      appendReportSummary({
        number,
        status,
        meta,
        outcome: `结论评论 #${existingId} 已是最新，未改动`,
        runtime: rt,
        autoRetry
      })
      return
    }
    if (existing && existingId !== null) {
      call(() => gh.updateComment(existingId, body))
      rt.log(`updated conclusion comment ${existingId} (${status.status})`)
      appendReportSummary({
        number,
        status,
        meta,
        outcome: `已更新结论评论 #${existingId}`,
        runtime: rt,
        autoRetry
      })
      return
    }
    const created = call(() => gh.createComment(number, body))
    rt.log(`created conclusion comment ${created.id} (${status.status})`)
    appendReportSummary({
      number,
      status,
      meta,
      outcome: `已创建结论评论 #${created.id}`,
      runtime: rt,
      autoRetry
    })
  }

  // 已合入 PR 仅补写结论评论，不覆写已合入提交的 commit status。
  if (pull.state !== 'open') {
    writeConclusionComment()
    return { mergedBackfill: true }
  }

  const label = `PR #${number}`
  // Fail-closed 写入顺序：
  // - 未放行时先上报 clearance = failure（确保即使后续评论 API 失败也不残留 success），再写评论与 reported；
  // - 放行时先写评论成功后再依次上报 reported = success 与 clearance = success。
  if (clearance.state !== 'success') {
    gh.createCommitStatus(liveHeadSha, {
      state: 'failure',
      context: PR_REVIEW_CLEARANCE_STATUS_CONTEXT,
      description: clearance.reason,
      targetUrl
    })
    try {
      writeConclusionComment()
      gh.createCommitStatus(liveHeadSha, {
        state: 'success',
        context: PR_REVIEW_REPORTED_STATUS_CONTEXT,
        description: `Review conclusion comment posted for ${label}`,
        targetUrl
      })
    } catch (error) {
      gh.createCommitStatus(liveHeadSha, {
        state: 'failure',
        context: PR_REVIEW_REPORTED_STATUS_CONTEXT,
        description: `Failed to post review conclusion comment for ${label}`,
        targetUrl
      })
      throw error
    }
  } else {
    try {
      writeConclusionComment()
    } catch (error) {
      gh.createCommitStatus(liveHeadSha, {
        state: 'failure',
        context: PR_REVIEW_REPORTED_STATUS_CONTEXT,
        description: `Failed to post review conclusion comment for ${label}`,
        targetUrl
      })
      throw error
    }
    gh.createCommitStatus(liveHeadSha, {
      state: 'success',
      context: PR_REVIEW_REPORTED_STATUS_CONTEXT,
      description: `Review conclusion comment posted for ${label}`,
      targetUrl
    })
    gh.createCommitStatus(liveHeadSha, {
      state: 'success',
      context: PR_REVIEW_CLEARANCE_STATUS_CONTEXT,
      description: clearance.reason,
      targetUrl
    })
  }

  // issue_comment 反馈（清理互斥 reaction；主动撤回不加 😕、不发拒收提示）。
  if (triggerMode === 'issue_comment' && (commentAction === 'created' || commentAction === 'edited')) {
    if (isRevocation) {
      syncCommandReaction(gh, commentId, null)
    } else if (clearance.requiresAck && validAckIds.has(String(commentId))) {
      syncCommandReaction(gh, commentId, 'rocket')
    } else {
      syncCommandReaction(gh, commentId, 'confused')
      const reasonText = diagnoseAckRejection({
        body: commentBody,
        createdAt: commentCreatedAt,
        liveHeadSha,
        reviewGeneratedAt: meta?.generated_at ?? '',
        conclusion: status,
        clearance
      })
      call(() => gh.createComment(number, `未能应用 \`/pr-review-ack\`：${reasonText}`))
    }
  }

  return {
    reported: 'success',
    clearance: clearance.state,
    clearanceReason: clearance.reason,
    ackActor: clearanceAck?.actor ?? null
  }
}

/**
 * Job 4 (`report-not-applicable`)：校验 `changeset-release/main` 发版 PR 作者可信后，
 * 同时上报 `PR review reported = success` 与 `PR review clearance = success`；非授权作者 fail-closed 拒绝。
 */
export function commandReportExempt({ runtime, env, adapter } = {}) {
  const rt = resolveRuntime(runtime, env)
  const required = rt.requireEnv(['GITHUB_REPOSITORY', 'PR_REVIEW_HEAD_SHA'])
  const headSha = requireSha(required.PR_REVIEW_HEAD_SHA, 'PR_REVIEW_HEAD_SHA')
  const runId = String(rt.env.WORKFLOW_RUN_ID ?? rt.env.GITHUB_RUN_ID ?? '').trim()
  const serverUrl = String(rt.env.GITHUB_SERVER_URL ?? 'https://github.com').replace(/\/$/u, '')
  const targetUrl = runId ? `${serverUrl}/${required.GITHUB_REPOSITORY}/actions/runs/${runId}` : ''
  const gh = adapter ?? createGhReviewAdapter({ repository: required.GITHUB_REPOSITORY, cwd: rt.cwd, env: rt.env })
  const pull = findPullForHead({ adapter: gh, headSha })
  if (!pull || pull.state !== 'open') {
    throw new Error(`exempt status refused: no open PR found for ${headSha}`)
  }
  if (
    pull.head?.ref !== RELEASE_BRANCH ||
    pull.base?.ref !== 'main' ||
    pull.head?.repo?.full_name !== required.GITHUB_REPOSITORY
  ) {
    throw new Error(`exempt status refused: PR #${pull.number} is not a same-repo ${RELEASE_BRANCH} -> main PR`)
  }
  const trustedRoot = rt.env.RUNNER_TEMP ? path.join(rt.env.RUNNER_TEMP, 'trusted') : ''
  const maintainersConfig = loadOverrideMaintainers(trustedRoot)
  const repoInfo = typeof gh.repoInfo === 'function' ? gh.repoInfo() : null
  const ownerType = repoInfo?.owner?.type ?? pull.base?.repo?.owner?.type ?? ''
  const ownerId = repoInfo?.owner?.id ?? pull.base?.repo?.owner?.id
  const authorType = pull.user?.type ?? ''
  const authorLogin = pull.user?.login ?? ''
  const authorId = pull.user?.id
  const authorAssoc = pull.author_association ?? ''
  const trustedReleaseBots = new Set(['github-actions[bot]', 'greypan-merge-bot[bot]'])
  const isReleaseBot = authorType === 'Bot' && trustedReleaseBots.has(authorLogin)
  const isMaintainer = isAuthorizedMaintainer({
    authorType,
    authorId,
    authorLogin,
    authorAssociation: authorAssoc,
    ownerType,
    ownerId,
    maintainersConfig
  })
  if (!isReleaseBot && !isMaintainer) {
    throw new Error(`exempt status refused: unauthorized author @${authorLogin || 'unknown'} on ${RELEASE_BRANCH}`)
  }
  gh.createCommitStatus(headSha, {
    state: 'success',
    context: PR_REVIEW_REPORTED_STATUS_CONTEXT,
    description: 'Release branch PR exempt from review report',
    targetUrl
  })
  gh.createCommitStatus(headSha, {
    state: 'success',
    context: PR_REVIEW_CLEARANCE_STATUS_CONTEXT,
    description: 'Release branch PR exempt from review clearance',
    targetUrl
  })
  rt.log(`reported exempt statuses for ${RELEASE_BRANCH} PR #${pull.number} (author=@${authorLogin})`)
  return {
    pullNumber: pull.number,
    author: authorLogin,
    contexts: [PR_REVIEW_REPORTED_STATUS_CONTEXT, PR_REVIEW_CLEARANCE_STATUS_CONTEXT]
  }
}

const commands = {
  preflight: commandPreflight,
  prepare: commandPrepare,
  run: commandRun,
  'prior-run': commandPriorRun,
  'prepare-incremental': commandPrepareIncremental,
  'resolve-pull': commandResolvePull,
  reuse: commandReuse,
  validate: commandValidate,
  gate: commandGate,
  'verify-no-automerge': commandVerifyNoAutomerge,
  'resolve-gate-decision': commandResolveGateDecision,
  'auto-retry': commandAutoRetry,
  'resolve-target': commandResolveTarget,
  'resolve-ci-run': commandResolveCiRun,
  report: commandReport,
  'report-status': commandReportStatus,
  'reconcile-report': commandReconcileReport,
  'report-exempt': commandReportExempt
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    await runCli(commands, { scriptName: 'pr-review.mjs' })
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
