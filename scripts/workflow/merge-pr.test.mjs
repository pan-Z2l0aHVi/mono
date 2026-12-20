import assert from 'node:assert/strict'

import { evaluateMergeDecision, parseArgs, parseConclusionComment, runMergePr, touchesWorkflows } from './merge-pr.mjs'

const HEAD_SHA = '1111111111111111111111111111111111111111'
const OLD_SHA = '0000000000000000000000000000000000000000'

function makePr(overrides = {}) {
  return {
    number: 1027,
    state: 'OPEN',
    isDraft: false,
    headRefOid: HEAD_SHA,
    headRefName: 'feat/demo',
    baseRefName: 'main',
    isCrossRepository: false,
    mergeStateStatus: 'CLEAN',
    labels: [],
    files: [{ path: 'apps/interweave/frontend/src/App.vue' }],
    comments: [],
    ...overrides
  }
}

function makeComment({
  author = 'github-actions[bot]',
  sha = HEAD_SHA,
  status = 'reviewed',
  blocks = 0,
  shouldFix = 0,
  nits = 0,
  uncovered = 0,
  includeCoverageLine = true,
  extra = ''
} = {}) {
  const coverageLine =
    uncovered > 0 ? `- 覆盖：检查 3 个文件，另有 ${uncovered} 处未覆盖` : '- 覆盖：检查 3 个文件，无未覆盖项'
  const lines = [
    `<!-- pr-review-conclusion sha=${sha} status=${status} blocks=${blocks} -->`,
    '',
    '## PR 审查',
    '',
    `- 结论：**已审查**`,
    `- 审查快照：\`${sha}\``,
    `- 档位统计：Block ${blocks} · Should fix ${shouldFix} · Nit ${nits}`,
    ...(includeCoverageLine ? [coverageLine] : [])
  ]
  if (uncovered > 0) {
    lines.push('', '**未覆盖**', '', '- `apps/interweave/frontend/src/foo.ts`')
  }
  if (shouldFix > 0) {
    lines.push('', '- **Should fix** `foo.ts:10` — missing boundary check', '  - 建议：Add guard')
  }
  if (nits > 0) {
    lines.push('', '- **Nit** `foo.ts:20` — simplify branch')
  }
  if (extra) lines.push('', extra)
  return {
    id: 1,
    author: { login: author },
    url: 'https://github.com/org/repo/pull/1027#issuecomment-1',
    body: lines.join('\n')
  }
}

// 1. parseArgs
{
  const parsed = parseArgs([
    '1027',
    '--repo',
    'pan-Z2l0aHVi/mono',
    '--no-wait',
    '--ack-should-fix',
    'verified safe in follow-up issue',
    '--ack-nit',
    'minor wording deferred intentionally',
    '--manual',
    '--dry-run'
  ])
  assert.equal(parsed.prNumber, 1027)
  assert.equal(parsed.repo, 'pan-Z2l0aHVi/mono')
  assert.equal(parsed.wait, false)
  assert.equal(parsed.manual, true)
  assert.equal(parsed.dryRun, true)
  assert.equal(parsed.ackShouldFix, 'verified safe in follow-up issue')
  assert.equal(parsed.ackNit, 'minor wording deferred intentionally')
}

// 2. parseConclusionComment extracts counts, uncovered, findings, and anchored override
{
  const comment = makeComment({
    status: 'blocked',
    blocks: 1,
    shouldFix: 1,
    nits: 2,
    uncovered: 1,
    extra: `- 人工误判豁免：**已放行 \`PR review gate\`**（维护者 \`@alice\` · head \`${HEAD_SHA}\`）`
  })
  const parsed = parseConclusionComment([comment], HEAD_SHA)
  assert.equal(parsed.headMatches, true)
  assert.equal(parsed.status, 'blocked')
  assert.equal(parsed.author, 'github-actions[bot]')
  assert.deepEqual(parsed.counts, { Block: 1, 'Should fix': 1, Nit: 2 })
  assert.equal(parsed.uncoveredCount, 1)
  assert.equal(parsed.uncoveredItems.length, 1)
  assert.equal(parsed.findings.length, 2)
  assert.equal(parsed.hasValidOverride, true)
}

// 3. Rejects spoofed comment from untrusted author
{
  const real = makeComment({ status: 'blocked', blocks: 1, author: 'github-actions[bot]' })
  const spoofed = makeComment({ status: 'reviewed', blocks: 0, author: 'random-user' })
  const parsed = parseConclusionComment([real, spoofed], HEAD_SHA)
  assert.equal(parsed.author, 'github-actions[bot]')
  assert.equal(parsed.status, 'blocked')
  assert.equal(parsed.counts.Block, 1)
}

// 4. Rejects override line whose head SHA does not match live headRefOid (even though marker has HEAD_SHA)
{
  const comment = makeComment({
    status: 'blocked',
    blocks: 1,
    extra: `- 人工误判豁免：**已放行 \`PR review gate\`**（维护者 \`@alice\` · head \`${OLD_SHA}\`）`
  })
  const parsed = parseConclusionComment([comment], HEAD_SHA)
  assert.equal(parsed.hasValidOverride, false)
  const decision = evaluateMergeDecision({
    pr: makePr({ comments: [comment] }),
    conclusion: parsed,
    args: parseArgs(['1027'])
  })
  assert.equal(decision.action, 'reject')
  assert.match(decision.reason, /Block finding/)
}

// 5. Rejects overridden blocked conclusion missing coverage line
{
  const comment = makeComment({
    status: 'blocked',
    blocks: 1,
    includeCoverageLine: false,
    extra: `- 人工误判豁免：**已放行 \`PR review gate\`**（维护者 \`@alice\` · head \`${HEAD_SHA}\`）`
  })
  const parsed = parseConclusionComment([comment], HEAD_SHA)
  assert.equal(parsed.hasCoverageLine, false)
  const decision = evaluateMergeDecision({
    pr: makePr({ comments: [comment] }),
    conclusion: parsed,
    args: parseArgs(['1027'])
  })
  assert.equal(decision.action, 'reject')
  assert.match(decision.reason, /coverage/)
}

// 6. Rejects lagging SHA
{
  const pr = makePr({ comments: [makeComment({ sha: OLD_SHA })] })
  const conclusion = parseConclusionComment(pr.comments, HEAD_SHA)
  const decision = evaluateMergeDecision({ pr, conclusion, args: parseArgs(['1027']) })
  assert.equal(decision.action, 'reject')
  assert.match(decision.reason, /matches current head/)
}

// 7. Rejects Should fix, Nit, and uncovered unless explicitly acknowledged with >=10 chars
{
  const pr = makePr({ comments: [makeComment({ shouldFix: 1, nits: 1, uncovered: 1 })] })
  const conclusion = parseConclusionComment(pr.comments, HEAD_SHA)

  const denied = evaluateMergeDecision({ pr, conclusion, args: parseArgs(['1027', '--ack-nit', 'too short']) })
  assert.equal(denied.action, 'reject')
  assert.match(denied.reason, /Should fix/)
  assert.match(denied.reason, /Nit/)
  assert.match(denied.reason, /uncovered/)

  const allowed = evaluateMergeDecision({
    pr,
    conclusion,
    args: parseArgs([
      '1027',
      '--ack-should-fix',
      'tracked in follow-up issue #1032',
      '--ack-nit',
      'style nit deferred to cleanup PR',
      '--ack-uncovered',
      'manually reviewed foo.ts completely'
    ])
  })
  assert.equal(allowed.action, 'merge')
  assert.equal(allowed.acks.length, 3)
}

// 8. Defers clean 0/0/0/0 PR to greypan-merge-bot unless --manual or workflow touched
{
  const pr = makePr({ mergeStateStatus: 'BEHIND', comments: [makeComment()] })
  const conclusion = parseConclusionComment(pr.comments, HEAD_SHA)

  const deferred = evaluateMergeDecision({ pr, conclusion, args: parseArgs(['1027']) })
  assert.equal(deferred.action, 'defer_to_bot')
  assert.match(deferred.reason, /gh pr update-branch 1027/)

  const manual = evaluateMergeDecision({ pr, conclusion, args: parseArgs(['1027', '--manual']) })
  assert.equal(manual.action, 'merge')

  const workflowPr = makePr({
    files: [{ path: '.github/workflows/pr-review-report.yml' }],
    comments: [makeComment()]
  })
  const workflowDecision = evaluateMergeDecision({
    pr: workflowPr,
    conclusion: parseConclusionComment(workflowPr.comments, HEAD_SHA),
    args: parseArgs(['1027'])
  })
  assert.equal(workflowDecision.action, 'merge')
}

// 9. runMergePr posts audit comment and merges with --match-head-commit and --repo
{
  const calls = []
  const pr = makePr({ comments: [makeComment({ nits: 1 })] })
  const execGh = args => {
    calls.push(args)
    if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify(pr)
    return ''
  }
  const result = await runMergePr({
    argv: ['1027', '--repo', 'pan-Z2l0aHVi/mono', '--no-wait', '--ack-nit', 'non-blocking naming nit accepted'],
    execGh,
    log: () => {}
  })
  assert.equal(result.exitCode, 0)
  assert.equal(calls.length, 3)
  assert.deepEqual(calls[0].slice(0, 5), ['pr', 'view', '1027', '--repo', 'pan-Z2l0aHVi/mono'])
  assert.deepEqual(calls[1].slice(0, 5), ['pr', 'comment', '1027', '--repo', 'pan-Z2l0aHVi/mono'])
  assert.deepEqual(calls[2], [
    'pr',
    'merge',
    '1027',
    '--repo',
    'pan-Z2l0aHVi/mono',
    '--squash',
    '--match-head-commit',
    HEAD_SHA
  ])
}

// 10. touchesWorkflows fails closed when files is missing or hits gh 100-file truncation limit
{
  assert.equal(touchesWorkflows(null), true)
  assert.equal(touchesWorkflows(undefined), true)
  assert.equal(touchesWorkflows(Array.from({ length: 100 }, (_, i) => ({ path: `src/file-${i}.ts` }))), true)
  assert.equal(touchesWorkflows([{ path: 'src/app.ts' }]), false)
  assert.equal(touchesWorkflows([{ path: '.github/workflows/ci.yml' }]), true)
}

console.log('scripts/workflow/merge-pr.test.mjs: all assertions passed')
