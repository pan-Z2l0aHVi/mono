#!/usr/bin/env node
// 受控 PR 合并脚本：强制等待绑定当前 headRefOid 的可信 pr-review-conclusion 评论落盘，
// 精确解析 Block / Should fix / Nit / 未覆盖清单，按 fail-closed 规则拦截或显式 --ack 留痕，
// 最后锁定 --match-head-commit 执行 squash 合并（禁止 --admin 与无条件 --auto）。

import { spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

export const CONCLUSION_MARKERS = Object.freeze(['pr-review-conclusion', 'codex-review-conclusion'])
export const TRUSTED_COMMENT_AUTHORS = Object.freeze(['github-actions[bot]', 'github-actions'])
export const RELEASE_BRANCH = 'changeset-release/main'
export const NO_AUTO_MERGE_LABEL = 'no-auto-merge'
export const DEFAULT_TIMEOUT_SEC = 180
export const DEFAULT_POLL_INTERVAL_SEC = 3
export const MIN_ACK_REASON_LENGTH = 10

/**
 * 解析命令行参数。
 */
export function parseArgs(argv) {
  const args = {
    prNumber: null,
    repo: '',
    wait: true,
    timeoutSec: DEFAULT_TIMEOUT_SEC,
    pollIntervalSec: DEFAULT_POLL_INTERVAL_SEC,
    ackShouldFix: '',
    ackNit: '',
    ackUncovered: '',
    manual: false,
    dryRun: false
  }
  const tokens = [...argv]
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (token === '--no-wait') {
      args.wait = false
    } else if (token === '--wait') {
      args.wait = true
    } else if (token === '--manual') {
      args.manual = true
    } else if (token === '--dry-run') {
      args.dryRun = true
    } else if (token === '--repo' && i + 1 < tokens.length) {
      args.repo = String(tokens[++i]).trim()
    } else if (token === '--pr' && i + 1 < tokens.length) {
      args.prNumber = parsePositiveInt(tokens[++i], '--pr')
    } else if (token === '--timeout-sec' && i + 1 < tokens.length) {
      args.timeoutSec = parsePositiveInt(tokens[++i], '--timeout-sec')
    } else if (token === '--poll-interval-sec' && i + 1 < tokens.length) {
      args.pollIntervalSec = parsePositiveInt(tokens[++i], '--poll-interval-sec')
    } else if (token === '--ack-should-fix' && i + 1 < tokens.length) {
      args.ackShouldFix = String(tokens[++i]).trim()
    } else if (token === '--ack-nit' && i + 1 < tokens.length) {
      args.ackNit = String(tokens[++i]).trim()
    } else if (token === '--ack-uncovered' && i + 1 < tokens.length) {
      args.ackUncovered = String(tokens[++i]).trim()
    } else if (token.startsWith('--')) {
      throw new Error(`Unknown flag: ${token}`)
    } else if (args.prNumber === null) {
      args.prNumber = parsePositiveInt(token, 'PR number')
    } else {
      throw new Error(`Unexpected positional argument: ${token}`)
    }
  }
  if (!args.prNumber) {
    throw new Error(
      'Usage: node scripts/workflow/merge-pr.mjs <PR> [--repo owner/repo] [--no-wait] [--timeout-sec N] [--ack-should-fix "..."] [--ack-nit "..."] [--ack-uncovered "..."] [--manual] [--dry-run]'
    )
  }
  return args
}

function parsePositiveInt(raw, label) {
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${label} must be a positive integer (got: ${raw})`)
  }
  return value
}

function isTrustedAuthor(comment) {
  const login = typeof comment?.author?.login === 'string' ? comment.author.login : ''
  return TRUSTED_COMMENT_AUTHORS.includes(login)
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 从 PR 评论列表中提取并解析最新一条由可信机器人发表的 PR Review Report 结论评论。
 */
export function parseConclusionComment(comments, expectedHeadSha) {
  if (!Array.isArray(comments)) return null
  const matched = [...comments].reverse().find(comment => {
    if (!isTrustedAuthor(comment)) return false
    const body = String(comment?.body ?? '')
    return body.split(/\r?\n/u).some(line => CONCLUSION_MARKERS.some(marker => line.startsWith(`<!-- ${marker} `)))
  })
  if (!matched) return null

  const body = String(matched.body ?? '')
  const lines = body.split(/\r?\n/u)
  const markerLine = lines.find(line => CONCLUSION_MARKERS.some(marker => line.startsWith(`<!-- ${marker} `))) ?? ''
  const shaMatch = markerLine.match(/\bsha=([0-9a-f]{40}|none)\b/iu)
  const statusMatch = markerLine.match(/\bstatus=([a-z_]+)\b/iu)
  const blocksMatch = markerLine.match(/\bblocks=(\d+)\b/iu)

  const sha = shaMatch ? shaMatch[1].toLowerCase() : ''
  const status = statusMatch ? statusMatch[1].toLowerCase() : ''
  const markerBlocks = blocksMatch ? Number(blocksMatch[1]) : null

  const countsMatch = body.match(/档位统计：Block\s+(\d+)\s*·\s*Should fix\s+(\d+)\s*·\s*Nit\s+(\d+)/u)
  const counts = countsMatch
    ? { Block: Number(countsMatch[1]), 'Should fix': Number(countsMatch[2]), Nit: Number(countsMatch[3]) }
    : { Block: markerBlocks ?? 0, 'Should fix': 0, Nit: 0 }

  let uncoveredCount = 0
  const uncoveredMatch = body.match(/另有\s+(\d+)\s*处未覆盖/u)
  if (uncoveredMatch) {
    uncoveredCount = Number(uncoveredMatch[1])
  } else if (body.includes('无未覆盖项')) {
    uncoveredCount = 0
  }

  const uncoveredItems = []
  let inUncovered = false
  for (const line of lines) {
    if (line.trim() === '**未覆盖**') {
      inUncovered = true
      continue
    }
    if (inUncovered) {
      if (line.trim() === '') {
        if (uncoveredItems.length > 0) break
        continue
      }
      if (line.startsWith('- ')) uncoveredItems.push(line.slice(2).trim())
      else break
    }
  }

  const findings = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const findingMatch = line.match(/^- \*\*(Block|Should fix|Nit)\*\*\s+(.+)$/u)
    if (!findingMatch) continue
    const nextLine = lines[i + 1] ?? ''
    const suggestion = nextLine.startsWith('  - 建议：') ? nextLine.slice('  - 建议：'.length).trim() : ''
    findings.push({ severity: findingMatch[1], summary: findingMatch[2].trim(), suggestion })
  }

  const overrideRe = expectedHeadSha
    ? new RegExp(
        `^- 人工误判豁免：\\*\\*已放行 \`PR review gate\`\\*\\*（维护者 \`@[A-Za-z0-9-]+(?:\\[bot\\])?\` · head \`${escapeRegExp(expectedHeadSha)}\``,
        'iu'
      )
    : null
  const hasValidOverride = Boolean(overrideRe && lines.some(line => overrideRe.test(line)))

  const headMatches = Boolean(expectedHeadSha) && sha === expectedHeadSha.toLowerCase()
  const hasCountsLine = Boolean(countsMatch)
  const hasCoverageLine =
    Boolean(uncoveredMatch) || body.includes('无未覆盖项') || (status !== 'reviewed' && status !== 'blocked')

  return {
    commentId: matched.id ?? null,
    url: matched.url ?? matched.html_url ?? '',
    author: matched.author?.login ?? '',
    sha,
    status,
    counts,
    uncoveredCount,
    uncoveredItems,
    findings,
    hasValidOverride,
    headMatches,
    hasCountsLine,
    hasCoverageLine
  }
}

export const GH_PR_VIEW_FILES_LIMIT = 100

export function touchesWorkflows(files) {
  // gh pr view --json files 最多返回前 100 个文件；缺失/非数组或达到上限时保守按触及 workflow 处理（fail-closed）。
  if (!Array.isArray(files) || files.length >= GH_PR_VIEW_FILES_LIMIT) return true
  return files.some(file => {
    const filePath = typeof file === 'string' ? file : String(file?.path ?? '')
    return filePath.startsWith('.github/workflows/')
  })
}

export function hasNoAutoMergeLabel(pr) {
  const labels = pr?.labels
  if (!Array.isArray(labels)) return false
  return labels.some(label => (typeof label === 'string' ? label : label?.name) === NO_AUTO_MERGE_LABEL)
}

function validateAckReason(reason, flagName) {
  if (!reason) return { ok: false, error: `missing ${flagName}` }
  if (reason.length < MIN_ACK_REASON_LENGTH) {
    return { ok: false, error: `${flagName} reason must be at least ${MIN_ACK_REASON_LENGTH} characters` }
  }
  return { ok: true, reason }
}

/**
 * 评估 PR 是否允许执行受控合并（纯函数，无副作用）。
 */
export function evaluateMergeDecision({ pr, conclusion, args }) {
  if (!pr || String(pr.state).toUpperCase() !== 'OPEN') {
    return { action: 'reject', reason: `PR state is ${pr?.state ?? 'unknown'} (expected OPEN).` }
  }
  if (pr.isDraft) {
    return { action: 'reject', reason: 'PR is still a Draft.' }
  }
  if (!conclusion || !conclusion.headMatches) {
    return {
      action: 'reject',
      reason: `No trusted pr-review-conclusion comment matches current head ${pr.headRefOid} (found sha=${conclusion?.sha ?? 'none'}).`
    }
  }
  if (conclusion.status !== 'reviewed' && conclusion.status !== 'blocked') {
    return {
      action: 'reject',
      reason: `Review conclusion status is '${conclusion.status}' (must be 'reviewed' or overridden 'blocked').`
    }
  }
  if (!conclusion.hasCountsLine) {
    return { action: 'reject', reason: 'Review conclusion comment is missing the severity counts line.' }
  }
  if (!conclusion.hasCoverageLine) {
    return { action: 'reject', reason: 'Review conclusion comment is missing coverage status.' }
  }

  const { Block: blocks = 0, 'Should fix': shouldFixes = 0, Nit: nits = 0 } = conclusion.counts
  const uncovered = conclusion.uncoveredCount ?? 0

  if (blocks > 0 && !conclusion.hasValidOverride) {
    return {
      action: 'reject',
      reason: `Review has ${blocks} Block finding(s) without a valid maintainer /pr-review-override on ${pr.headRefOid}.`
    }
  }

  const ackChecks = [
    {
      kind: 'Should fix',
      label: 'Should fix finding(s)',
      count: shouldFixes,
      reason: args.ackShouldFix,
      flag: '--ack-should-fix'
    },
    { kind: 'Nit', label: 'Nit finding(s)', count: nits, reason: args.ackNit, flag: '--ack-nit' },
    {
      kind: 'Uncovered',
      label: 'uncovered path(s)',
      count: uncovered,
      reason: args.ackUncovered,
      flag: '--ack-uncovered'
    }
  ]
  const acks = []
  const missingAcks = []
  for (const item of ackChecks) {
    if (item.count <= 0) continue
    const check = validateAckReason(item.reason, item.flag)
    if (check.ok) acks.push({ kind: item.kind, count: item.count, reason: check.reason })
    else missingAcks.push(`${item.count} ${item.label} (${check.error})`)
  }

  if (missingAcks.length > 0) {
    return {
      action: 'reject',
      reason: `Merge blocked pending explicit acknowledgment: ${missingAcks.join('; ')}.`
    }
  }

  const isCleanZero = blocks === 0 && shouldFixes === 0 && nits === 0 && uncovered === 0
  const workflowModified = touchesWorkflows(pr.files)
  const isReleaseBranch = pr.headRefName === RELEASE_BRANCH
  const isSameRepo = pr.isCrossRepository === false

  if (isCleanZero && isSameRepo && !isReleaseBranch && !hasNoAutoMergeLabel(pr) && !workflowModified && !args.manual) {
    const mergeState = String(pr.mergeStateStatus ?? '').toUpperCase()
    const behindHint = mergeState === 'BEHIND' ? ` Run: gh pr update-branch ${pr.number}` : ''
    return {
      action: 'defer_to_bot',
      reason: `PR #${pr.number} is clean (0/0/0/0) and eligible for greypan-merge-bot auto-merge.${behindHint} Pass --manual to merge explicitly.`
    }
  }

  return {
    action: 'merge',
    headRefOid: pr.headRefOid,
    acks,
    reason: acks.length > 0 ? 'All non-zero findings explicitly acknowledged.' : 'Ready for controlled squash merge.'
  }
}

export function formatAckComment(headSha, acks) {
  const lines = [`### Controlled merge acknowledgment (\`${headSha.slice(0, 7)}\`)`, '']
  for (const ack of acks) {
    lines.push(`- **${ack.kind}** (${ack.count}): ${ack.reason}`)
  }
  lines.push('', 'Merged via `scripts/workflow/merge-pr.mjs` with `--match-head-commit`.')
  return lines.join('\n')
}

export function formatConclusionReport(conclusion) {
  const { Block: b = 0, 'Should fix': s = 0, Nit: n = 0 } = conclusion.counts
  const lines = [
    `PR Review Conclusion (sha=${conclusion.sha.slice(0, 7)}, status=${conclusion.status}, author=${conclusion.author}):`,
    `  Block ${b} · Should fix ${s} · Nit ${n} · Uncovered ${conclusion.uncoveredCount}`
  ]
  if (conclusion.uncoveredItems.length > 0) {
    lines.push('  Uncovered items:')
    for (const item of conclusion.uncoveredItems) lines.push(`    - ${item}`)
  }
  if (conclusion.findings.length > 0) {
    lines.push('  Findings:')
    for (const f of conclusion.findings) {
      lines.push(`    - [${f.severity}] ${f.summary}`)
      if (f.suggestion) lines.push(`      -> ${f.suggestion}`)
    }
  }
  return lines.join('\n')
}

function defaultExecGh(args) {
  const result = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })
  if (result.status !== 0) {
    throw new Error(`gh ${args.join(' ')} failed (${result.status}): ${(result.stderr || result.stdout).trim()}`)
  }
  return result.stdout
}

export async function runMergePr({ argv = process.argv.slice(2), execGh = defaultExecGh, log = console.log } = {}) {
  const args = parseArgs(argv)
  const repoArgs = args.repo ? ['--repo', args.repo] : []
  const fields =
    'number,state,isDraft,headRefOid,headRefName,baseRefName,isCrossRepository,mergeStateStatus,labels,files,comments'
  const deadline = Date.now() + args.timeoutSec * 1000

  let pr = null
  let conclusion = null

  while (true) {
    const raw = execGh(['pr', 'view', String(args.prNumber), ...repoArgs, '--json', fields])
    pr = JSON.parse(raw)
    conclusion = parseConclusionComment(pr.comments, pr.headRefOid)
    if (conclusion?.headMatches || !args.wait || Date.now() >= deadline) break
    log(
      `Waiting for trusted pr-review-conclusion comment matching ${pr.headRefOid.slice(0, 7)} (current=${conclusion?.sha?.slice(0, 7) || 'none'})...`
    )
    await delay(args.pollIntervalSec * 1000)
  }

  if (conclusion) log(formatConclusionReport(conclusion))

  const decision = evaluateMergeDecision({ pr, conclusion, args })
  if (decision.action === 'reject') {
    log(`MERGE REJECTED: ${decision.reason}`)
    return { exitCode: 1, decision, pr, conclusion }
  }
  if (decision.action === 'defer_to_bot') {
    log(`DEFER TO BOT: ${decision.reason}`)
    return { exitCode: 0, decision, pr, conclusion }
  }

  if (decision.acks.length > 0) {
    const ackBody = formatAckComment(decision.headRefOid, decision.acks)
    if (args.dryRun) {
      log(`[dry-run] Would post acknowledgment comment:\n${ackBody}`)
    } else {
      execGh(['pr', 'comment', String(args.prNumber), ...repoArgs, '--body', ackBody])
      log('Posted acknowledgment audit comment.')
    }
  }

  if (args.dryRun) {
    log(
      `[dry-run] Would run: gh pr merge ${args.prNumber} ${repoArgs.join(' ')} --squash --match-head-commit ${decision.headRefOid}`.replace(
        /\s+/g,
        ' '
      )
    )
    return { exitCode: 0, decision, pr, conclusion }
  }

  execGh(['pr', 'merge', String(args.prNumber), ...repoArgs, '--squash', '--match-head-commit', decision.headRefOid])
  log(`Merged PR #${args.prNumber} (squash, match-head-commit=${decision.headRefOid}).`)
  return { exitCode: 0, decision, pr, conclusion }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const { exitCode } = await runMergePr()
    process.exitCode = exitCode
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
