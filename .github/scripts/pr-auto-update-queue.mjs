import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { createActionsRuntime } from './lib/actions-runtime.mjs'
import {
  DEFAULT_BASE_BRANCH,
  NO_AUTO_MERGE_LABEL,
  RELEASE_BRANCH,
  evaluateAutoMergeEligibility,
  hasNoAutoMergeLabel,
  isAlreadyMergeableGraphQlError,
  isMergeConflictOrBehindError,
  isUnstableGraphQlError,
  isWorkflowPermissionError
} from './lib/auto-merge-eligibility.mjs'
import { createGhClient, isHttp422 } from './lib/github.mjs'
import {
  AUTO_MERGE_TRIGGER_WORKFLOW_PATHS,
  PR_REVIEW_GATE_JOB_NAMES,
  PR_REVIEW_JOB_NAMES,
  FAST_CHECK_JOB_NAME,
  REQUIRED_CONTEXT
} from './lib/workflow-topology.mjs'
import { readConclusion } from './pr-review.mjs'

export { AUTO_MERGE_TRIGGER_WORKFLOW_PATHS, DEFAULT_BASE_BRANCH, NO_AUTO_MERGE_LABEL, RELEASE_BRANCH, isHttp422 }

export const RUNNING_CHECK_STATUSES = Object.freeze(['queued', 'in_progress'])
export const FAILED_CHECK_CONCLUSIONS = Object.freeze(['failure', 'cancelled', 'timed_out'])
export const FAILED_RUN_CONCLUSIONS = Object.freeze([
  'failure',
  'timed_out',
  'cancelled',
  'action_required',
  'startup_failure',
  'stale'
])
export const IGNORED_RECONCILE_CONCLUSIONS = Object.freeze(['cancelled', 'skipped'])
export const RECONCILE_ACTION_MERGED_CLEAN_PR = 'merged_clean_pr'

const PULLS_PER_PAGE = 100
const MAX_PULL_PAGES = 10

const ENABLE_AUTO_MERGE_MUTATION = `
mutation EnableAutoMerge($pullRequestId: ID!, $mergeMethod: PullRequestMergeMethod!) {
  enablePullRequestAutoMerge(input: { pullRequestId: $pullRequestId, mergeMethod: $mergeMethod }) {
    pullRequest { number }
  }
}
`

const DISABLE_AUTO_MERGE_MUTATION = `
mutation DisableAutoMerge($pullRequestId: ID!) {
  disablePullRequestAutoMerge(input: { pullRequestId: $pullRequestId }) {
    pullRequest { number }
  }
}
`

/**
 * 同仓安全围栏：只允许未关闭、目标为 main、非 draft、无 no-auto-merge 标签、已开启 auto-merge 且 head 与 base 同属当前仓库的 PR。
 *
 * @param {object} pr Pull Request 对象。
 * @param {object} [options]
 * @param {string} [options.baseBranch='main'] 目标基分支名。
 * @param {string} [options.repository=''] 期望的 `owner/repo`；为空时不额外限定。
 * @returns {boolean}
 */
export function isEligibleQueuePr(pr, { baseBranch = DEFAULT_BASE_BRANCH, repository = '' } = {}) {
  if (!pr || pr.state !== 'open') return false
  if (pr.base?.ref !== baseBranch) return false
  if (pr.draft) return false
  if (hasNoAutoMergeLabel(pr)) return false
  if (pr.auto_merge == null) return false
  const headRepo = pr.head?.repo?.full_name
  const baseRepo = pr.base?.repo?.full_name
  if (typeof headRepo !== 'string' || headRepo === '' || headRepo !== baseRepo) return false
  if (repository && baseRepo !== repository) return false
  if (typeof pr.head?.sha !== 'string' || pr.head.sha === '') return false
  if (!Number.isInteger(pr.number) || pr.number <= 0) return false
  return true
}

/**
 * 从单次提交的 check-runs 集合（或测试传入的映射条目）提取 required check 状态。
 *
 * @param {Map<string, unknown>|Record<string, unknown>|undefined} checkStatusBySha 按 head SHA 索引的检查状态。
 * @param {string} headSha PR 当前 head SHA。
 * @param {string} [checkName=REQUIRED_CONTEXT] required check 名称。
 * @returns {{status?: string, conclusion?: string|null}|null}
 */
export function resolveRequiredCheck(checkStatusBySha, headSha, checkName = REQUIRED_CONTEXT) {
  if (!checkStatusBySha || typeof headSha !== 'string' || headSha === '') return null
  const entry = checkStatusBySha instanceof Map ? checkStatusBySha.get(headSha) : checkStatusBySha[headSha]
  if (!entry) return null
  const runs = Array.isArray(entry) ? entry : Array.isArray(entry.check_runs) ? entry.check_runs : null
  if (runs) {
    const matching = runs.filter(run => run?.name === checkName)
    if (matching.length === 0) return null
    const running = matching.find(run => RUNNING_CHECK_STATUSES.includes(run?.status))
    return running ?? matching.at(-1)
  }
  if (typeof entry === 'object' && (!entry.name || entry.name === checkName)) return entry
  return null
}

function classifySkippedPr(pr, checkRun) {
  if (pr.mergeable_state === 'dirty') {
    return { prNumber: pr.number, headSha: pr.head.sha, reason: 'merge_conflict', mergeableState: pr.mergeable_state }
  }
  if (FAILED_CHECK_CONCLUSIONS.includes(checkRun?.conclusion)) {
    return {
      prNumber: pr.number,
      headSha: pr.head.sha,
      reason: `check_${checkRun.conclusion}`,
      conclusion: checkRun.conclusion
    }
  }
  if (!pr.mergeable_state || pr.mergeable_state === 'unknown') {
    return {
      prNumber: pr.number,
      headSha: pr.head.sha,
      reason: 'mergeable_unknown',
      mergeableState: pr.mergeable_state ?? 'unknown'
    }
  }
  if (pr.mergeable_state !== 'behind') {
    return {
      prNumber: pr.number,
      headSha: pr.head.sha,
      reason: `not_behind_${pr.mergeable_state}`,
      mergeableState: pr.mergeable_state
    }
  }
  return null
}

/**
 * 按 FIFO 队列与单头防雪崩状态机决定本次是否推进队头 PR。
 *
 * @param {object[]} prs 候选 PR 列表。
 * @param {Map<string, unknown>|Record<string, unknown>} [checkStatusBySha={}] 按 head SHA 索引的 check 状态。
 * @param {object} [options]
 * @param {string} [options.baseBranch='main'] 目标基分支。
 * @param {string} [options.repository=''] 期望仓库 `owner/repo`。
 * @param {string} [options.checkName=REQUIRED_CONTEXT] required check 名称。
 * @param {Set<number>} [options.excludedNumbers] 本次运行中已确认跳过的 PR 编号（例如 workflow 权限拒绝）。
 * @returns {{
 *   action: 'update'|'noop',
 *   reason: string,
 *   prNumber?: number,
 *   expectedHeadSha?: string,
 *   pr?: object,
 *   eligibleCount: number,
 *   skipped: Array<{prNumber: number, headSha: string, reason: string, mergeableState?: string, conclusion?: string}>
 * }}
 */
export function selectNextPrToUpdate(
  prs,
  checkStatusBySha = {},
  { baseBranch = DEFAULT_BASE_BRANCH, repository = '', checkName = REQUIRED_CONTEXT, excludedNumbers = new Set() } = {}
) {
  const eligible = (Array.isArray(prs) ? prs : [])
    .filter(pr => isEligibleQueuePr(pr, { baseBranch, repository }))
    .sort((left, right) => left.number - right.number)

  if (eligible.length === 0) {
    return { action: 'noop', reason: 'empty_queue', eligibleCount: 0, skipped: [] }
  }

  const entries = eligible.map(pr => ({
    pr,
    fastCheckRun: resolveRequiredCheck(checkStatusBySha, pr.head.sha, FAST_CHECK_JOB_NAME),
    checkRun: resolveRequiredCheck(checkStatusBySha, pr.head.sha, checkName),
    // gate 升 required 后，审查链的 review/gate 在途同样代表该 head 的证据尚未落定：
    // 此时抢跑 update-branch 会触发 per-branch cancel-in-progress 取消在途审查，反复全量重跑。
    reviewRuns: PR_REVIEW_JOB_NAMES.map(name => resolveRequiredCheck(checkStatusBySha, pr.head.sha, name)),
    gateRuns: PR_REVIEW_GATE_JOB_NAMES.map(name => resolveRequiredCheck(checkStatusBySha, pr.head.sha, name))
  }))

  // 只要队列中已有非 dirty 且未被排除的 PR 在跑 fast-check / required check / 审查链任一环，立即停在 noop——behind 也算：
  // update-branch 会以新 head 取代该 head，正在进行的检查或审查随之被取消、白跑一轮。等它跑完再推进。
  for (const { pr, fastCheckRun, checkRun, reviewRuns, gateRuns } of entries) {
    if (excludedNumbers.has(pr.number)) continue
    const runningRun = [fastCheckRun, checkRun, ...reviewRuns, ...gateRuns].find(run =>
      RUNNING_CHECK_STATUSES.includes(run?.status)
    )
    if (pr.mergeable_state !== 'dirty' && runningRun) {
      const skipped = entries
        .filter(item => item.pr.number !== pr.number)
        .map(item => classifySkippedPr(item.pr, item.checkRun))
        .filter(Boolean)
      return {
        action: 'noop',
        reason: 'head_pr_running',
        prNumber: pr.number,
        eligibleCount: eligible.length,
        skipped
      }
    }
  }

  const skipped = []
  for (const { pr, checkRun } of entries) {
    if (excludedNumbers.has(pr.number)) continue
    const skip = classifySkippedPr(pr, checkRun)
    if (skip) {
      skipped.push(skip)
      continue
    }
    return {
      action: 'update',
      reason: 'update_head_behind_pr',
      prNumber: pr.number,
      expectedHeadSha: pr.head.sha,
      pr,
      eligibleCount: eligible.length,
      skipped
    }
  }

  return { action: 'noop', reason: 'no_behind_pr', eligibleCount: eligible.length, skipped }
}

export function formatQueueSummary(decision) {
  const lines = ['## PR 自动推进队列', '']
  lines.push(
    `- 符合条件队列（open / main / 非 draft / 无 \`${NO_AUTO_MERGE_LABEL}\` / 已开 auto-merge / 同仓）：\`${decision.eligibleCount}\` 个`
  )
  if (decision.action === 'update') {
    lines.push(`- 动作：**已推进队头 PR #${decision.prNumber}**（\`expected_head_sha: ${decision.expectedHeadSha}\`）`)
  } else if (decision.reason === 'update_branch_422') {
    lines.push(`- 动作：**跳过推进 PR #${decision.prNumber}**（API 返回 422：head 已变化或存在冲突，已安全忽略）`)
  } else {
    const blocker = decision.prNumber ? `（运行中 PR：#${decision.prNumber}）` : ''
    lines.push(`- 动作：**无须更新（noop）** — \`${decision.reason}\`${blocker}`)
  }
  if (Array.isArray(decision.skipped) && decision.skipped.length > 0) {
    lines.push('', '### 已跳过 PR', '')
    for (const item of decision.skipped) {
      lines.push(`- PR #${item.prNumber}：\`${item.reason}\``)
    }
  }
  return `${lines.join('\n')}\n`
}

export function formatReconcileSummary(result) {
  const lines = ['## PR 自动合并状态收敛', '']
  if (result.prNumber) lines.push(`- PR：#${result.prNumber}`)
  if (result.headSha) lines.push(`- Head SHA：\`${result.headSha}\``)
  if (result.mergeStateStatus) lines.push(`- MergeStateStatus：\`${result.mergeStateStatus}\``)
  lines.push(`- 动作：**${result.action}**（\`${result.reason}\`）`)
  if (result.detail) lines.push(`- 说明：${result.detail}`)
  return `${lines.join('\n')}\n`
}

export function createGhQueueAdapter({ repository, spawn = spawnSync, cwd = process.cwd(), env = process.env }) {
  const client = createGhClient({ repository, spawn, cwd, env })
  // reconcile 阶段主客户端持有 App 写 token（无 actions: read）；只读查询 workflow runs 使用单独的只读 GITHUB_TOKEN。
  const readToken = env?.PR_QUEUE_READ_TOKEN ?? ''
  const readClient = readToken
    ? createGhClient({ repository, spawn, cwd, env: { ...env, GH_TOKEN: readToken } })
    : client

  const graphqlJson = (query, variables = {}) => {
    const args = ['api', 'graphql', '-f', `query=${query}`]
    for (const [key, value] of Object.entries(variables)) {
      if (typeof value === 'number') args.push('-F', `${key}=${value}`)
      else args.push('-f', `${key}=${value}`)
    }
    const stdout = client.execRaw(args)
    const parsed = JSON.parse(stdout)
    if (Array.isArray(parsed?.errors) && parsed.errors.length > 0) {
      const messages = parsed.errors.map(err => err?.message || JSON.stringify(err)).join('; ')
      const error = new Error(`GraphQL error: ${messages}`)
      error.diagnostic = messages
      error.graphqlErrors = parsed.errors
      throw error
    }
    return parsed?.data ?? {}
  }

  return {
    listOpenPulls: (baseBranch = DEFAULT_BASE_BRANCH) =>
      client.paginateJson(`pulls?state=open&base=${encodeURIComponent(baseBranch)}&sort=created&direction=asc`, {
        perPage: PULLS_PER_PAGE,
        maxPages: MAX_PULL_PAGES,
        nonArrayMessage: 'gh api returned a non-array pulls list'
      }),
    pull: number => client.getPull(number),
    listCiRunsForSha: sha =>
      readClient.apiJson(
        `actions/workflows/ci.yml/runs?head_sha=${encodeURIComponent(sha)}&event=pull_request&per_page=100`
      )?.workflow_runs ?? [],
    listPullRequestRunsForSha: sha => {
      const data = readClient.apiJson(
        `actions/runs?head_sha=${encodeURIComponent(sha)}&event=pull_request&per_page=100`
      )
      return {
        totalCount: typeof data?.total_count === 'number' ? data.total_count : 0,
        runs: Array.isArray(data?.workflow_runs) ? data.workflow_runs : []
      }
    },
    checkRuns: sha => client.apiJson(`commits/${sha}/check-runs?per_page=100`)?.check_runs ?? [],
    enableAutoMerge: (pullRequestId, mergeMethod = 'SQUASH') =>
      graphqlJson(ENABLE_AUTO_MERGE_MUTATION, { pullRequestId, mergeMethod }),
    disableAutoMerge: pullRequestId => graphqlJson(DISABLE_AUTO_MERGE_MUTATION, { pullRequestId }),
    squashMergePull: (number, expectedHeadSha) =>
      client.apiJson(`pulls/${number}/merge`, {
        method: 'PUT',
        fields: { merge_method: 'squash', sha: expectedHeadSha },
        allowEmpty: true
      }),
    updateBranch: (number, expectedHeadSha) =>
      client.apiJson(`pulls/${number}/update-branch`, {
        method: 'PUT',
        fields: { expected_head_sha: expectedHeadSha },
        allowEmpty: true
      })
  }
}

/**
 * 解析 `workflow_run (CI)` 对应的同仓 open PR 及该 `head_sha` 最新的 `CI` run。
 * 抗乱序/取消守卫：若最新 run 仍在运行或为 cancelled/skipped，返回 `shouldReconcile: false`。
 */
export function runResolveLatestCi({
  runtime = createActionsRuntime(),
  repository = runtime.env.GITHUB_REPOSITORY ?? '',
  headSha = runtime.env.PR_QUEUE_HEAD_SHA ?? '',
  triggerPath = runtime.env.PR_QUEUE_TRIGGER_PATH ?? '',
  baseBranch = DEFAULT_BASE_BRANCH,
  releaseBranch = RELEASE_BRANCH,
  adapter
} = {}) {
  if (!repository) throw new Error('GITHUB_REPOSITORY is missing')
  const writeOutputs = fields => {
    runtime.writeOutputs(fields)
  }
  if (!AUTO_MERGE_TRIGGER_WORKFLOW_PATHS.includes(triggerPath)) {
    const out = {
      should_reconcile: 'false',
      pull_number: '',
      latest_run_id: '',
      latest_run_conclusion: '',
      should_download_artifact: 'false',
      skip_reason: 'trigger_not_allowlisted'
    }
    writeOutputs(out)
    runtime.log(`resolve-latest-ci: skip (trigger_not_allowlisted: ${triggerPath || 'missing'})`)
    runtime.annotate(
      'notice',
      'PR auto-merge skip',
      `触发源 ${triggerPath || '(empty)'} 不在 auto-merge 白名单，已忽略`
    )
    return out
  }
  if (!headSha) {
    const out = {
      should_reconcile: 'false',
      pull_number: '',
      latest_run_id: '',
      latest_run_conclusion: '',
      should_download_artifact: 'false',
      skip_reason: 'missing_head_sha'
    }
    writeOutputs(out)
    runtime.log('resolve-latest-ci: skip (missing_head_sha)')
    runtime.annotate('notice', 'PR auto-merge skip', '缺少 head_sha，已跳过自动合并状态收敛')
    return out
  }

  const client = adapter ?? createGhQueueAdapter({ repository, cwd: runtime.cwd, env: runtime.env })
  const openPulls = client.listOpenPulls(baseBranch)
  const matched = (Array.isArray(openPulls) ? openPulls : []).find(
    pr =>
      pr?.state === 'open' &&
      pr?.base?.ref === baseBranch &&
      pr?.head?.sha === headSha &&
      pr?.head?.repo?.full_name === repository &&
      pr?.base?.repo?.full_name === repository &&
      pr?.head?.ref !== releaseBranch
  )

  if (!matched) {
    const out = {
      should_reconcile: 'false',
      pull_number: '',
      latest_run_id: '',
      latest_run_conclusion: '',
      should_download_artifact: 'false',
      skip_reason: 'no_matching_open_pr'
    }
    writeOutputs(out)
    runtime.log(`resolve-latest-ci: skip (no matching open PR for ${headSha})`)
    runtime.annotate('notice', 'PR auto-merge skip', `未找到 head=${headSha} 对应的同仓 open PR，已跳过`)
    return out
  }

  const runs = client.listCiRunsForSha(headSha)
  const latestRun = (Array.isArray(runs) ? runs : [])
    .filter(run => Number.isInteger(run?.id))
    .sort((left, right) => right.id - left.id)[0]

  if (!latestRun) {
    const out = {
      should_reconcile: 'false',
      pull_number: String(matched.number),
      latest_run_id: '',
      latest_run_conclusion: '',
      should_download_artifact: 'false',
      skip_reason: 'no_ci_run_found'
    }
    writeOutputs(out)
    runtime.log(`resolve-latest-ci: skip PR #${matched.number} (no CI run found for ${headSha})`)
    runtime.annotate('notice', `PR #${matched.number} auto-merge skip`, `未找到 head=${headSha} 的 CI run，已跳过`)
    return out
  }

  if (latestRun.status !== 'completed') {
    const out = {
      should_reconcile: 'false',
      pull_number: String(matched.number),
      latest_run_id: String(latestRun.id),
      latest_run_conclusion: latestRun.conclusion ?? '',
      should_download_artifact: 'false',
      skip_reason: `latest_ci_${latestRun.status}`
    }
    writeOutputs(out)
    runtime.log(`resolve-latest-ci: skip PR #${matched.number} (latest CI run ${latestRun.id} is ${latestRun.status})`)
    runtime.annotate(
      'notice',
      `PR #${matched.number} auto-merge skip`,
      `最新 CI run ${latestRun.id} 处于 ${latestRun.status}，跳过本次收敛`
    )
    return out
  }

  if (IGNORED_RECONCILE_CONCLUSIONS.includes(latestRun.conclusion)) {
    const out = {
      should_reconcile: 'false',
      pull_number: String(matched.number),
      latest_run_id: String(latestRun.id),
      latest_run_conclusion: latestRun.conclusion,
      should_download_artifact: 'false',
      skip_reason: `latest_ci_${latestRun.conclusion}`
    }
    writeOutputs(out)
    runtime.log(
      `resolve-latest-ci: skip PR #${matched.number} (latest CI run ${latestRun.id} concluded ${latestRun.conclusion})`
    )
    runtime.annotate(
      'notice',
      `PR #${matched.number} auto-merge skip`,
      `最新 CI run ${latestRun.id} 结论为 ${latestRun.conclusion}，跳过本次收敛`
    )
    return out
  }

  const out = {
    should_reconcile: 'true',
    pull_number: String(matched.number),
    latest_run_id: String(latestRun.id),
    latest_run_conclusion: latestRun.conclusion ?? '',
    should_download_artifact: latestRun.conclusion === 'success' ? 'true' : 'false',
    skip_reason: ''
  }
  writeOutputs(out)
  runtime.log(
    `resolve-latest-ci: PR #${matched.number} latest CI run ${latestRun.id} (${latestRun.conclusion ?? 'unknown'})`
  )
  return out
}

/**
 * Stage 1：根据最新已完成 CI run 与审查产物，对目标 PR 执行幂等自动合并状态收敛：
 * - 入口按 `AUTO_MERGE_TRIGGER_WORKFLOW_PATHS` 校验触发源路径，防止 PR 分支同名 workflow 冒充；
 * - 满足 0/0/0/0 且未开启 auto-merge：尝试 enablePullRequestAutoMerge(SQUASH)，
 *   若 GraphQL 报 clean/has_hooks 拒绝则以 sha 锁定执行 PUT /merge（405/409 回退重试 enablePullRequestAutoMerge，
 *   403/422 workflow 权限拒绝记录跳过不中断下游队列）；
 *   若 GraphQL 报 unstable 拒绝，则按同 head PR workflow runs 独立快照做因果分类（pending 等后续事件；failed/异常显式失败）；
 * - 不满足条件且已开启 auto-merge：主动调用 disablePullRequestAutoMerge 撤销。
 */
export function runReconcileAutoMerge({
  runtime = createActionsRuntime(),
  repository = runtime.env.GITHUB_REPOSITORY ?? '',
  pullNumber = Number(runtime.env.PR_QUEUE_PULL_NUMBER ?? 0),
  expectedHeadSha = runtime.env.PR_QUEUE_HEAD_SHA ?? '',
  workflowConclusion = runtime.env.PR_QUEUE_CI_CONCLUSION ?? '',
  conclusionDir = runtime.env.PR_QUEUE_CONCLUSION_DIR ?? '',
  triggerPath = runtime.env.PR_QUEUE_TRIGGER_PATH ?? '',
  triggerRunId = Number(runtime.env.PR_QUEUE_TRIGGER_RUN_ID ?? 0),
  triggerConclusion = runtime.env.PR_QUEUE_TRIGGER_CONCLUSION ?? '',
  baseBranch = DEFAULT_BASE_BRANCH,
  releaseBranch = RELEASE_BRANCH,
  adapter,
  summaryPath
} = {}) {
  if (!repository) throw new Error('GITHUB_REPOSITORY is missing')
  const writeSummary = result => {
    runtime.writeOutputs({ action: result.action ?? '', reason: result.reason ?? '' })
    const summary = formatReconcileSummary(result)
    if (summaryPath !== undefined) {
      if (summaryPath) {
        fs.mkdirSync(path.dirname(summaryPath), { recursive: true })
        fs.appendFileSync(summaryPath, summary)
      }
    } else {
      const envSummary = runtime.env.GITHUB_STEP_SUMMARY
      if (envSummary && envSummary.trim()) fs.mkdirSync(path.dirname(envSummary), { recursive: true })
      runtime.appendSummary(summary)
    }
    return result
  }

  if (!AUTO_MERGE_TRIGGER_WORKFLOW_PATHS.includes(triggerPath)) {
    const detail = `触发源 ${triggerPath || '(empty)'} 不在 auto-merge 白名单，已忽略`
    runtime.log(`reconcile: noop (trigger_not_allowlisted: ${triggerPath || 'missing'})`)
    runtime.annotate('notice', 'PR auto-merge noop', detail)
    return writeSummary({
      action: 'noop',
      reason: 'trigger_not_allowlisted',
      prNumber: pullNumber || 0,
      headSha: expectedHeadSha,
      detail
    })
  }

  if (!Number.isInteger(pullNumber) || pullNumber <= 0 || !expectedHeadSha) {
    runtime.log('reconcile: noop (missing pullNumber or expectedHeadSha)')
    runtime.annotate('notice', 'PR auto-merge noop', '缺少目标 PR 编号或 head_sha，跳过收敛')
    return writeSummary({
      action: 'noop',
      reason: 'missing_target',
      prNumber: pullNumber || 0,
      headSha: expectedHeadSha
    })
  }

  if (IGNORED_RECONCILE_CONCLUSIONS.includes(workflowConclusion)) {
    runtime.log(`reconcile: noop PR #${pullNumber} (ignored conclusion ${workflowConclusion})`)
    runtime.annotate('notice', `PR #${pullNumber} auto-merge noop`, `CI 结论为 ${workflowConclusion}，跳过收敛`)
    return writeSummary({
      action: 'noop',
      reason: `ignored_ci_${workflowConclusion}`,
      prNumber: pullNumber,
      headSha: expectedHeadSha
    })
  }

  const client = adapter ?? createGhQueueAdapter({ repository, cwd: runtime.cwd, env: runtime.env })
  const livePr = client.pull(pullNumber)
  if (!livePr || livePr.state !== 'open') {
    runtime.log(`reconcile: noop PR #${pullNumber} (not open)`)
    runtime.annotate('notice', `PR #${pullNumber} auto-merge noop`, 'PR 已非 open 状态，跳过收敛')
    return writeSummary({ action: 'noop', reason: 'pr_not_open', prNumber: pullNumber, headSha: expectedHeadSha })
  }
  if (livePr.head?.sha !== expectedHeadSha) {
    runtime.log(`reconcile: noop PR #${pullNumber} (live head ${livePr.head?.sha} != ${expectedHeadSha})`)
    runtime.annotate(
      'notice',
      `PR #${pullNumber} auto-merge noop`,
      `PR head 已推进至 ${livePr.head?.sha ?? 'unknown'}，旧事件跳过`
    )
    return writeSummary({
      action: 'noop',
      reason: 'head_sha_advanced',
      prNumber: pullNumber,
      headSha: expectedHeadSha
    })
  }

  let loaded = null
  if (workflowConclusion === 'success' && conclusionDir) {
    try {
      loaded = readConclusion(conclusionDir)
    } catch {
      loaded = null
    }
  }

  const conclusionSummary = loaded
    ? { status: loaded.meta?.status ?? 'missing', counts: loaded.findings?.counts ?? null }
    : null

  const eligibility = evaluateAutoMergeEligibility({
    conclusion: conclusionSummary,
    meta: loaded?.meta ?? null,
    pr: livePr,
    expectedHeadSha,
    workflowConclusion,
    repository,
    baseBranch,
    releaseBranch
  })

  if (!eligibility.eligible) {
    if (livePr.auto_merge != null) {
      const pullRequestId = livePr.node_id
      if (!pullRequestId) throw new Error(`PR #${pullNumber} is missing node_id`)
      client.disableAutoMerge(pullRequestId)
      runtime.log(`reconcile: disabled auto-merge on PR #${pullNumber} (${eligibility.code})`)
      runtime.annotate(
        'warning',
        `PR #${pullNumber} auto-merge`,
        `已撤销 auto-merge（${eligibility.code}：${eligibility.reason}）`
      )
      return writeSummary({
        action: 'disabled_auto_merge',
        reason: eligibility.code,
        prNumber: pullNumber,
        headSha: expectedHeadSha,
        detail: eligibility.reason
      })
    }
    runtime.log(`reconcile: noop PR #${pullNumber} (${eligibility.code})`)
    runtime.annotate(
      'notice',
      `PR #${pullNumber} auto-merge noop`,
      `未满足自动合并条件（${eligibility.code}：${eligibility.reason}）`
    )
    return writeSummary({
      action: 'noop',
      reason: eligibility.code,
      prNumber: pullNumber,
      headSha: expectedHeadSha,
      detail: eligibility.reason
    })
  }

  if (livePr.auto_merge != null) {
    runtime.log(`reconcile: noop PR #${pullNumber} (already_enabled)`)
    runtime.annotate('notice', `PR #${pullNumber} auto-merge noop`, 'auto-merge 已开启，无需重复操作')
    return writeSummary({
      action: 'noop',
      reason: 'already_enabled',
      prNumber: pullNumber,
      headSha: expectedHeadSha,
      detail: eligibility.reason
    })
  }

  const pullRequestId = livePr.node_id
  if (!pullRequestId) throw new Error(`PR #${pullNumber} is missing node_id`)

  const skipWorkflowPermissionDenied = detail => {
    const message = detail || 'PR 触及 .github/workflows/**，GitHub App 缺少 workflows 权限，需人工合并'
    runtime.log(`reconcile: skipped PR #${pullNumber} (workflow_permission_denied)`)
    runtime.annotate('warning', `PR #${pullNumber} auto-merge`, message)
    return writeSummary({
      action: 'skip',
      reason: 'workflow_permission_denied',
      prNumber: pullNumber,
      headSha: expectedHeadSha,
      detail: message
    })
  }

  const classifyUnstable = () => {
    const snapshot = client.listPullRequestRunsForSha(expectedHeadSha)
    const runs = Array.isArray(snapshot?.runs) ? snapshot.runs : []
    const totalCount = typeof snapshot?.totalCount === 'number' ? snapshot.totalCount : runs.length

    if (totalCount > runs.length) {
      const detail = `PR #${pullNumber} head ${expectedHeadSha} 的 workflow runs 快照被截断（total_count=${totalCount} > ${runs.length}），按 fail-closed 失败`
      runtime.log(`reconcile: error PR #${pullNumber} (runs_snapshot_truncated)`)
      runtime.annotate('error', `PR #${pullNumber} auto-merge`, detail)
      runtime.setExitCode(1)
      return writeSummary({
        action: 'error',
        reason: 'runs_snapshot_truncated',
        prNumber: pullNumber,
        headSha: expectedHeadSha,
        detail
      })
    }

    const byPath = new Map()
    for (const run of runs) {
      if (!run?.path || !Number.isInteger(run?.id)) continue
      const prev = byPath.get(run.path)
      if (!prev || run.id > prev.id) byPath.set(run.path, run)
    }

    const others = [...byPath.values()].filter(run => run.id !== triggerRunId)
    const pending = others.filter(run => run.status !== 'completed')
    const failed = others.filter(run => run.status === 'completed' && FAILED_RUN_CONCLUSIONS.includes(run.conclusion))

    // 触发 run 的权威状态来自事件，但仅当它仍是该 path 的最新 run（或快照尚未收录该 path）时生效，防迟到事件误判红。
    const latestForTrigger = byPath.get(triggerPath)
    if (
      (!latestForTrigger || latestForTrigger.id === triggerRunId) &&
      FAILED_RUN_CONCLUSIONS.includes(triggerConclusion)
    ) {
      failed.push({ path: triggerPath, conclusion: triggerConclusion })
    }

    if (pending.length > 0) {
      const pendingPaths = pending.map(run => run.path).join(', ')
      const detail = `平台返回 UNSTABLE，尚有 PR workflow 在途（${pendingPaths}），等待后续完成事件触发收敛`
      runtime.log(`reconcile: noop PR #${pullNumber} (checks_pending: ${pendingPaths})`)
      runtime.annotate('notice', `PR #${pullNumber} auto-merge`, detail)
      return writeSummary({
        action: 'noop',
        reason: 'checks_pending',
        prNumber: pullNumber,
        headSha: expectedHeadSha,
        detail
      })
    }

    if (failed.length > 0) {
      const failedSummary = failed
        .map(run =>
          run.conclusion === 'cancelled' ? `${run.path} (cancelled，如需继续请重跑)` : `${run.path} (${run.conclusion})`
        )
        .join(', ')
      const detail = `平台返回 UNSTABLE，检测到未通过的 PR workflow：${failedSummary}`
      runtime.log(`reconcile: error PR #${pullNumber} (checks_failed: ${failedSummary})`)
      runtime.annotate('error', `PR #${pullNumber} auto-merge`, detail)
      runtime.setExitCode(1)
      return writeSummary({
        action: 'error',
        reason: 'checks_failed',
        prNumber: pullNumber,
        headSha: expectedHeadSha,
        detail
      })
    }

    const detail =
      '平台拒绝 UNSTABLE，但同 head 的 PR workflow 快照无 pending/failed（可能来自 commit status 或第三方 App check），请人工核查'
    runtime.log(`reconcile: error PR #${pullNumber} (unstable_unexplained)`)
    runtime.annotate('error', `PR #${pullNumber} auto-merge`, detail)
    runtime.setExitCode(1)
    return writeSummary({
      action: 'error',
      reason: 'unstable_unexplained',
      prNumber: pullNumber,
      headSha: expectedHeadSha,
      detail
    })
  }

  try {
    client.enableAutoMerge(pullRequestId, 'SQUASH')
    runtime.log(`reconcile: enabled auto-merge (SQUASH) on PR #${pullNumber}`)
    runtime.annotate('notice', `PR #${pullNumber} auto-merge`, '已开启原生 auto-merge (SQUASH)')
    return writeSummary({
      action: 'enabled_auto_merge',
      reason: 'eligible_0_findings',
      prNumber: pullNumber,
      headSha: expectedHeadSha,
      detail: eligibility.reason
    })
  } catch (enableError) {
    if (isWorkflowPermissionError(enableError)) {
      return skipWorkflowPermissionDenied(
        'PR 触及 .github/workflows/**，GitHub App 缺少 workflows 权限，已跳过并需人工合并（不阻塞后续队列）'
      )
    }
    if (isAlreadyMergeableGraphQlError(enableError)) {
      try {
        client.squashMergePull(pullNumber, expectedHeadSha)
        runtime.log(`reconcile: merged CLEAN PR #${pullNumber} (squash, sha=${expectedHeadSha})`)
        runtime.annotate(
          'notice',
          `PR #${pullNumber} auto-merge`,
          `已通过 sha 锁定执行 squash 合并（${expectedHeadSha}）`
        )
        return writeSummary({
          action: RECONCILE_ACTION_MERGED_CLEAN_PR,
          reason: 'already_clean_squash_merge',
          prNumber: pullNumber,
          headSha: expectedHeadSha,
          detail: 'PR 已满足全部合并条件，已通过 sha 锁定执行 squash 合并'
        })
      } catch (mergeError) {
        if (isWorkflowPermissionError(mergeError)) {
          return skipWorkflowPermissionDenied(
            'PR 触及 .github/workflows/**，GitHub App 缺少 workflows 权限，已跳过并需人工合并'
          )
        }
        if (isMergeConflictOrBehindError(mergeError)) {
          client.enableAutoMerge(pullRequestId, 'SQUASH')
          runtime.log(`reconcile: merge returned 405/409, fell back to enableAutoMerge on PR #${pullNumber}`)
          runtime.annotate(
            'notice',
            `PR #${pullNumber} auto-merge`,
            '直接合并遇 405/409，已回退开启 auto-merge 并交由下游队列推进'
          )
          return writeSummary({
            action: 'enabled_auto_merge',
            reason: 'merge_raced_fallback_auto_merge',
            prNumber: pullNumber,
            headSha: expectedHeadSha,
            detail: '直接合并时 main 刚前进（405/409），已回退开启 auto-merge 并交由下游队列推进'
          })
        }
        throw mergeError
      }
    }
    if (isUnstableGraphQlError(enableError)) {
      return classifyUnstable()
    }
    throw enableError
  }
}

export function runAutoUpdateQueue({
  runtime = createActionsRuntime(),
  repository = runtime.env.GITHUB_REPOSITORY ?? '',
  baseBranch = DEFAULT_BASE_BRANCH,
  adapter,
  summaryPath
} = {}) {
  if (!repository) throw new Error('GITHUB_REPOSITORY is missing')
  const client = adapter ?? createGhQueueAdapter({ repository, cwd: runtime.cwd, env: runtime.env })
  const listed = client.listOpenPulls(baseBranch)
  const candidates = (Array.isArray(listed) ? listed : []).filter(pr =>
    isEligibleQueuePr(pr, { baseBranch, repository })
  )

  // pulls list 不带 mergeable_state，只对通过围栏的候选 PR 逐个读详情与当前 head 的 check-runs。
  const fullPulls = candidates.map(candidate => client.pull(candidate.number))
  const checkStatusBySha = new Map()
  for (const pr of fullPulls) {
    if (typeof pr?.head?.sha === 'string' && pr.head.sha !== '' && !checkStatusBySha.has(pr.head.sha)) {
      checkStatusBySha.set(pr.head.sha, client.checkRuns(pr.head.sha))
    }
  }

  const excludedNumbers = new Set()
  const extraSkipped = []
  let finalDecision = null

  while (true) {
    const decision = selectNextPrToUpdate(fullPulls, checkStatusBySha, {
      baseBranch,
      repository,
      excludedNumbers
    })
    const mergedSkipped = [...extraSkipped, ...(decision.skipped ?? [])]
    if (decision.action !== 'update') {
      finalDecision = { ...decision, skipped: mergedSkipped }
      runtime.log(
        `queue noop (${finalDecision.reason}${finalDecision.prNumber ? `, PR #${finalDecision.prNumber}` : ''}, eligible=${finalDecision.eligibleCount})`
      )
      break
    }

    try {
      client.updateBranch(decision.prNumber, decision.expectedHeadSha)
      finalDecision = { ...decision, skipped: mergedSkipped }
      runtime.log(`updated PR #${decision.prNumber} (expected_head_sha=${decision.expectedHeadSha})`)
      break
    } catch (error) {
      if (isWorkflowPermissionError(error)) {
        excludedNumbers.add(decision.prNumber)
        extraSkipped.push({
          prNumber: decision.prNumber,
          headSha: decision.expectedHeadSha,
          reason: 'workflow_permission_denied'
        })
        runtime.log(`skipped PR #${decision.prNumber} (workflow_permission_denied); continuing to next queued PR`)
        runtime.annotate(
          'warning',
          `PR #${decision.prNumber} auto-update queue`,
          'PR 触及 .github/workflows/**，GitHub App 缺少 workflows 权限，已跳过并需人工合并'
        )
        continue
      }
      if (!isHttp422(error)) throw error
      finalDecision = {
        action: 'noop',
        reason: 'update_branch_422',
        prNumber: decision.prNumber,
        expectedHeadSha: decision.expectedHeadSha,
        eligibleCount: decision.eligibleCount,
        skipped: mergedSkipped
      }
      runtime.log(`skipped PR #${decision.prNumber} after 422 response: ${error.message}`)
      break
    }
  }

  const summary = formatQueueSummary(finalDecision)
  if (summaryPath !== undefined) {
    if (summaryPath) {
      fs.mkdirSync(path.dirname(summaryPath), { recursive: true })
      fs.appendFileSync(summaryPath, summary)
    }
  } else {
    const envSummary = runtime.env.GITHUB_STEP_SUMMARY
    if (envSummary && envSummary.trim()) {
      fs.mkdirSync(path.dirname(envSummary), { recursive: true })
    }
    runtime.appendSummary(summary)
  }
  return finalDecision
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const command = process.argv[2] ?? 'advance'
  try {
    if (command === 'resolve-latest-ci') {
      runResolveLatestCi()
    } else if (command === 'reconcile') {
      runReconcileAutoMerge()
    } else if (command === 'advance') {
      runAutoUpdateQueue()
    } else {
      throw new Error(`unknown command: ${command}`)
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
