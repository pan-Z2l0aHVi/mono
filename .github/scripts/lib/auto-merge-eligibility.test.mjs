import assert from 'node:assert/strict'

import {
  evaluateAutoMergeEligibility,
  formatAutoMergeEligibilityLine,
  hasNoAutoMergeLabel,
  isAlreadyMergeableGraphQlError,
  isMergeConflictOrBehindError,
  isUnstableGraphQlError,
  isWorkflowPermissionError,
  NO_AUTO_MERGE_LABEL
} from './auto-merge-eligibility.mjs'

const SHA = '1111111111111111111111111111111111111111'
const OTHER_SHA = '2222222222222222222222222222222222222222'

function makePr(overrides = {}) {
  return {
    number: 101,
    state: 'open',
    draft: false,
    labels: [],
    base: { ref: 'main', repo: { full_name: 'pan-Z2l0aHVi/mono' } },
    head: { ref: 'feat/demo', sha: SHA, repo: { full_name: 'pan-Z2l0aHVi/mono' } },
    ...overrides
  }
}

function makeConclusion(overrides = {}) {
  return {
    status: 'reviewed',
    counts: { Block: 0, 'Should fix': 0, Nit: 0 },
    ...overrides
  }
}

function makeMeta(overrides = {}) {
  return {
    head_sha: SHA,
    coverage: { inspected: ['a.ts'], uncovered: [] },
    ...overrides
  }
}

// 1. Happy path: 0 Block / 0 Should fix / 0 Nit / 0 uncovered
{
  const result = evaluateAutoMergeEligibility({
    conclusion: makeConclusion(),
    meta: makeMeta(),
    pr: makePr(),
    expectedHeadSha: SHA,
    workflowConclusion: 'success',
    repository: 'pan-Z2l0aHVi/mono'
  })
  assert.equal(result.eligible, true)
  assert.equal(result.code, 'eligible')
  assert.match(formatAutoMergeEligibilityLine(result), /以 Queue run 结论为准.*\*\*资格满足\*\*/)
}

// 2. Findings present (Block / Should fix / Nit)
for (const [severity, label] of [
  ['Block', 'Block=1'],
  ['Should fix', 'Should fix=1'],
  ['Nit', 'Nit=1']
]) {
  const counts = { Block: 0, 'Should fix': 0, Nit: 0, [severity]: 1 }
  const result = evaluateAutoMergeEligibility({
    conclusion: makeConclusion({ counts }),
    meta: makeMeta(),
    pr: makePr(),
    expectedHeadSha: SHA,
    workflowConclusion: 'success'
  })
  assert.equal(result.eligible, false)
  assert.equal(result.code, 'findings_present')
  assert.ok(result.reason.includes(label))
}

// 3. Uncovered paths or missing coverage fail closed
{
  const uncovered = evaluateAutoMergeEligibility({
    conclusion: makeConclusion(),
    meta: makeMeta({ coverage: { inspected: ['a.ts'], uncovered: ['b.ts:10 not checked'] } }),
    pr: makePr(),
    expectedHeadSha: SHA,
    workflowConclusion: 'success'
  })
  assert.equal(uncovered.eligible, false)
  assert.equal(uncovered.code, 'uncovered_present')

  const missingCoverage = evaluateAutoMergeEligibility({
    conclusion: makeConclusion(),
    meta: { head_sha: SHA },
    pr: makePr(),
    expectedHeadSha: SHA,
    workflowConclusion: 'success'
  })
  assert.equal(missingCoverage.eligible, false)
  assert.equal(missingCoverage.code, 'missing_coverage')
}

// 4. PR guards: draft, no-auto-merge label, fork, release branch, closed, non-main base
{
  assert.equal(
    evaluateAutoMergeEligibility({
      conclusion: makeConclusion(),
      meta: makeMeta(),
      pr: makePr({ draft: true }),
      expectedHeadSha: SHA
    }).code,
    'draft_pr'
  )
  assert.equal(
    evaluateAutoMergeEligibility({
      conclusion: makeConclusion(),
      meta: makeMeta(),
      pr: makePr({ labels: [{ name: NO_AUTO_MERGE_LABEL }] }),
      expectedHeadSha: SHA
    }).code,
    'no_auto_merge_label'
  )
  assert.equal(hasNoAutoMergeLabel(makePr({ labels: [{ name: NO_AUTO_MERGE_LABEL }] })), true)
  assert.equal(
    evaluateAutoMergeEligibility({
      conclusion: makeConclusion(),
      meta: makeMeta(),
      pr: makePr({ head: { ref: 'feat/fork', sha: SHA, repo: { full_name: 'someone/mono' } } }),
      expectedHeadSha: SHA
    }).code,
    'fork_pr'
  )
  assert.equal(
    evaluateAutoMergeEligibility({
      conclusion: makeConclusion(),
      meta: makeMeta(),
      pr: makePr({ head: { ref: 'changeset-release/main', sha: SHA, repo: { full_name: 'pan-Z2l0aHVi/mono' } } }),
      expectedHeadSha: SHA
    }).code,
    'release_branch'
  )
}

// 5. Three-way SHA binding and optional workflowConclusion
{
  assert.equal(
    evaluateAutoMergeEligibility({
      conclusion: makeConclusion(),
      meta: makeMeta({ head_sha: OTHER_SHA }),
      pr: makePr(),
      expectedHeadSha: SHA
    }).code,
    'head_sha_mismatch'
  )
  assert.equal(
    evaluateAutoMergeEligibility({
      conclusion: makeConclusion(),
      meta: makeMeta(),
      pr: makePr(),
      expectedHeadSha: OTHER_SHA
    }).code,
    'head_sha_mismatch'
  )
  assert.equal(
    evaluateAutoMergeEligibility({
      conclusion: makeConclusion(),
      meta: makeMeta(),
      pr: makePr(),
      expectedHeadSha: SHA,
      workflowConclusion: 'failure'
    }).code,
    'ci_not_success'
  )
  // Optional workflowConclusion omitted (review gate phase)
  assert.equal(
    evaluateAutoMergeEligibility({
      conclusion: makeConclusion(),
      meta: makeMeta(),
      pr: makePr(),
      expectedHeadSha: SHA
    }).eligible,
    true
  )
}

// 6. Error classifiers
{
  assert.equal(isAlreadyMergeableGraphQlError('GraphQL: Pull request is in clean status'), true)
  assert.equal(isAlreadyMergeableGraphQlError('GraphQL: Pull request is in has_hooks status'), true)
  assert.equal(isAlreadyMergeableGraphQlError('GraphQL: Pull request is in unstable status'), false)
  assert.equal(isUnstableGraphQlError('GraphQL: Pull request is in unstable status'), true)
  assert.equal(isUnstableGraphQlError('Pull request Pull request is in unstable status'), true)
  assert.equal(isUnstableGraphQlError('GraphQL: Pull request is in clean status'), false)
  assert.equal(
    isWorkflowPermissionError(
      'gh: refusing to allow a GitHub App to create or update workflow `.github/workflows/ci.yml` without `workflows` permission (HTTP 422)'
    ),
    true
  )
  assert.equal(isWorkflowPermissionError('HTTP 422 expected_head_sha does not match'), false)
  assert.equal(isMergeConflictOrBehindError('gh: Pull Request is not mergeable (HTTP 405)'), true)
  assert.equal(isMergeConflictOrBehindError('gh: Head branch was modified (HTTP 409)'), true)
}

// 7. Missing or non-integer counts fail closed
{
  for (const badCounts of [
    null,
    undefined,
    {},
    { Block: 0, 'Should fix': 0, Nit: Number.NaN },
    { Block: -1, 'Should fix': 0, Nit: 0 }
  ]) {
    const res = evaluateAutoMergeEligibility({
      conclusion: makeConclusion({ counts: badCounts }),
      meta: makeMeta(),
      pr: makePr(),
      expectedHeadSha: SHA,
      workflowConclusion: 'success'
    })
    assert.equal(res.eligible, false)
    assert.equal(res.code, 'missing_counts')
  }
}

console.log('.github/scripts/lib/auto-merge-eligibility.test.mjs: all assertions passed')
