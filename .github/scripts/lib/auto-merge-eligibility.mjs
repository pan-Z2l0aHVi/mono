// Shared auto-merge eligibility and GitHub API error classifiers.
// Consumed by codex-gate (read-only), codex-review-report (read-only comment summary),
// and pr-auto-update-queue (privileged auto-merge / atomic squash merge / revocation).

import { RELEASE_BRANCH } from './workflow-topology.mjs'

export { RELEASE_BRANCH }
export const DEFAULT_BASE_BRANCH = 'main'
export const NO_AUTO_MERGE_LABEL = 'no-auto-merge'

const ALREADY_MERGEABLE_GRAPHQL_RE = /is in (?:clean|has_hooks) status/iu
const UNSTABLE_GRAPHQL_RE = /is in unstable status/iu
const WORKFLOW_PERMISSION_RE =
  /refusing to allow (?:a github app|an oauth app) to create or update workflow|without `?workflows`? permission/iu
const HTTP_403_OR_422_RE = /\bHTTP\s+(?:403|422)\b|\b(?:403\s+Forbidden|422\s+Unprocessable)\b/iu
const HTTP_405_OR_409_RE = /\bHTTP\s+(?:405|409)\b|\b(?:405\s+Method Not Allowed|409\s+Conflict)\b/iu

function diagnosticText(error) {
  if (typeof error === 'string') return error
  if (typeof error?.diagnostic === 'string' && error.diagnostic !== '') return error.diagnostic
  return typeof error?.message === 'string' ? error.message : ''
}

export function hasNoAutoMergeLabel(pr) {
  if (!Array.isArray(pr?.labels)) return false
  return pr.labels.some(label => (typeof label === 'string' ? label : label?.name) === NO_AUTO_MERGE_LABEL)
}

export function isAlreadyMergeableGraphQlError(error) {
  return ALREADY_MERGEABLE_GRAPHQL_RE.test(diagnosticText(error))
}

export function isUnstableGraphQlError(error) {
  return UNSTABLE_GRAPHQL_RE.test(diagnosticText(error))
}

export function isWorkflowPermissionError(error) {
  const text = diagnosticText(error)
  return WORKFLOW_PERMISSION_RE.test(text) && HTTP_403_OR_422_RE.test(text)
}

export function isMergeConflictOrBehindError(error) {
  return HTTP_405_OR_409_RE.test(diagnosticText(error))
}

/**
 * 统一判定一个 PR 是否满足「0 Block / 0 Should fix / 0 Nit / 0 uncovered」自动合并资格。
 *
 * @param {object} input
 * @param {object|null} [input.conclusion] `deriveConclusion` 产出的审查结论（含 `status` 与 `counts`）
 * @param {object|null} [input.meta] 审查产物 `review-meta.json`（含 `head_sha` 与 `coverage.uncovered`）
 * @param {object|null} [input.pr] GitHub Pull Request 实时对象
 * @param {string} [input.expectedHeadSha=''] 平台事件可信 head SHA（例如 `workflow_run.head_sha` 或 `liveHeadSha`）
 * @param {string} [input.workflowConclusion] 可选分阶段参数；在 `workflow_run` 侧传入，须为 `'success'`
 * @param {string} [input.repository=''] 期望仓库 `owner/repo`；为空时不额外限定
 * @param {string} [input.baseBranch='main'] 目标基分支
 * @param {string} [input.releaseBranch='changeset-release/main'] 排除的发版分支
 * @returns {{ eligible: boolean, code: string, reason: string }}
 */
export function evaluateAutoMergeEligibility({
  conclusion = null,
  meta = null,
  pr = null,
  expectedHeadSha = '',
  workflowConclusion,
  repository = '',
  baseBranch = DEFAULT_BASE_BRANCH,
  releaseBranch = RELEASE_BRANCH
} = {}) {
  if (workflowConclusion !== undefined && workflowConclusion !== 'success') {
    return {
      eligible: false,
      code: 'ci_not_success',
      reason: `CI 未成功（${workflowConclusion || 'unknown'}）`
    }
  }
  if (!pr || pr.state !== 'open') {
    return { eligible: false, code: 'pr_not_open', reason: 'PR 未处于 open 状态' }
  }
  if (pr.base?.ref !== baseBranch) {
    return { eligible: false, code: 'wrong_base_branch', reason: `base 分支不是 ${baseBranch}` }
  }
  const headRepo = pr.head?.repo?.full_name
  const baseRepo = pr.base?.repo?.full_name
  if (typeof headRepo !== 'string' || headRepo === '' || headRepo !== baseRepo) {
    return { eligible: false, code: 'fork_pr', reason: '来自 fork 仓库，不自动合并' }
  }
  if (repository && baseRepo !== repository) {
    return { eligible: false, code: 'repository_mismatch', reason: '目标仓库与当前仓库不一致' }
  }
  if (pr.head?.ref === releaseBranch) {
    return { eligible: false, code: 'release_branch', reason: '版本发布 PR 保持人工合并' }
  }
  if (pr.draft) {
    return { eligible: false, code: 'draft_pr', reason: 'Draft PR（人工刹车）' }
  }
  if (hasNoAutoMergeLabel(pr)) {
    return { eligible: false, code: 'no_auto_merge_label', reason: `已打 \`${NO_AUTO_MERGE_LABEL}\` 标签（人工刹车）` }
  }

  const prHeadSha = typeof pr.head?.sha === 'string' ? pr.head.sha : ''
  const metaHeadSha = typeof meta?.head_sha === 'string' ? meta.head_sha : ''
  const trustedHeadSha = typeof expectedHeadSha === 'string' ? expectedHeadSha : ''
  if (!prHeadSha || !metaHeadSha || !trustedHeadSha || prHeadSha !== metaHeadSha || prHeadSha !== trustedHeadSha) {
    return {
      eligible: false,
      code: 'head_sha_mismatch',
      reason: '审查快照 SHA 与实时 PR head 不一致'
    }
  }

  if (!conclusion || conclusion.status !== 'reviewed') {
    return {
      eligible: false,
      code: `review_${conclusion?.status ?? 'missing'}`,
      reason: `审查结论为 ${conclusion?.status ?? 'missing'}，未达到 reviewed`
    }
  }

  const counts = conclusion.counts
  const blocks = counts?.Block
  const shouldFixes = counts?.['Should fix']
  const nits = counts?.Nit
  if (
    !counts ||
    typeof counts !== 'object' ||
    !Number.isInteger(blocks) ||
    !Number.isInteger(shouldFixes) ||
    !Number.isInteger(nits) ||
    blocks < 0 ||
    shouldFixes < 0 ||
    nits < 0
  ) {
    return {
      eligible: false,
      code: 'missing_counts',
      reason: '缺少有效的审查档位统计（counts）'
    }
  }
  if (blocks > 0 || shouldFixes > 0 || nits > 0) {
    const parts = []
    if (blocks > 0) parts.push(`Block=${blocks}`)
    if (shouldFixes > 0) parts.push(`Should fix=${shouldFixes}`)
    if (nits > 0) parts.push(`Nit=${nits}`)
    return {
      eligible: false,
      code: 'findings_present',
      reason: `存在未清空发现（${parts.join(' · ')}）`
    }
  }

  const uncovered = meta?.coverage?.uncovered ?? conclusion.coverage?.uncovered
  if (!Array.isArray(uncovered)) {
    return {
      eligible: false,
      code: 'missing_coverage',
      reason: '缺少 coverage.uncovered 清单'
    }
  }
  if (uncovered.length > 0) {
    return {
      eligible: false,
      code: 'uncovered_present',
      reason: `存在 ${uncovered.length} 处未覆盖路径，需人工复核`
    }
  }

  return {
    eligible: true,
    code: 'eligible',
    reason: '满足 0 Block / 0 Should fix / 0 Nit / 0 未覆盖'
  }
}

export function formatAutoMergeEligibilityLine(eligibility) {
  const brakeHint = `暂缓合并请设为 Draft 或事前添加 \`${NO_AUTO_MERGE_LABEL}\` 标签（已开启后即时刹车请转回 Draft 或点击 Disable auto-merge）`
  if (eligibility?.eligible) {
    return `- 自动合并资格（由队列 workflow 异步执行，以 Queue run 结论为准）：**资格满足**（${eligibility.reason}）；${brakeHint}。`
  }
  const reason = eligibility?.reason || '未满足自动合并条件'
  return `- 自动合并资格（由队列 workflow 异步执行，以 Queue run 结论为准）：**未自动开启**（原因：${reason}）；${brakeHint}。`
}
