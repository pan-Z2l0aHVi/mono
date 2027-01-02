// cspell:ignore buildvcs ldflags noprofile norc unreviewed GOMODCACHE gomod gobuild libwebkitgtk mmacosx govulncheck vulncheck
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'

import { RECONCILE_ACTION_MERGED_CLEAN_PR } from '../pr-auto-update-queue.mjs'
import {
  AUTO_RETRY_LIMIT,
  AUTO_RETRY_STATES,
  CONFIG_ENV,
  autoRetryDecision,
  priorConclusionDirectory,
  resolveAutoRetryState
} from '../pr-review.mjs'

import {
  ALLOWED_TAGGED_ACTIONS,
  AUTO_MERGE_TRIGGER_WORKFLOW_PATHS,
  PERSIST_CREDENTIALS_ALLOWLIST,
  PR_REVIEW_CONFIG_ENV,
  PR_REVIEW_DIRECT_REVIEW_ENV,
  PR_REVIEW_GATE_JOB_NAME,
  PR_REVIEW_JOB_NAME,
  FAST_CHECK_JOB_NAME,
  RELEASE_BRANCH,
  REQUIRED_CONTEXT,
  BACKEND_VERIFY_NON_BUILD_EXCLUSIONS,
  TURBO_BUILD_NON_INPUT_EXCLUSIONS,
  WAILS_VERIFY_NON_BUILD_EXCLUSIONS,
  checkoutPersistCredentialsViolations,
  prReviewDirectEnvViolations,
  crossRunArtifactViolations,
  ghTokenStepViolations,
  jobEnvContextViolations,
  localActionBootstrapViolations,
  matchesWorkflowTriggerPaths,
  missingTimeoutViolations,
  nodeLtsApiViolations,
  parseWorkflow,
  requiredPolicyStep,
  shellExpressionInjectionViolations,
  sparseCheckoutPathViolations,
  unpinnedActionViolations
} from './workflow-topology.mjs'

// 显式码元比较，既满足 require-array-sort-compare，也保持 `.sort()` 默认的排序结果。
const compareStrings = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

const repoRoot = path.resolve(import.meta.dirname, '../../..')
const workflowDir = path.join(repoRoot, '.github/workflows')
const workflowFiles = fs
  .readdirSync(workflowDir)
  .filter(file => file.endsWith('.yml'))
  .sort()
const workflowText = Object.fromEntries(
  workflowFiles.map(file => [file, fs.readFileSync(path.join(workflowDir, file), 'utf8')])
)
const parsed = Object.fromEntries(workflowFiles.map(file => [file, parseWorkflow(workflowText[file])]))

function workflowJob(text, id) {
  const start = text.indexOf(`\n  ${id}:\n`)
  assert.notEqual(start, -1, `job ${id} must exist`)
  const rest = text.slice(start + 1)
  const next = /^ {2}[a-z0-9-]+:\s*$/gm
  next.lastIndex = rest.indexOf('\n') + 1
  const match = next.exec(rest)
  return match ? rest.slice(0, match.index) : rest
}

function namedStep(text, name) {
  const start = text.indexOf(`      - name: ${name}\n`)
  assert.notEqual(start, -1, `step ${name} must exist`)
  const rest = text.slice(start)
  const next = /\n {6}- /.exec(rest.slice(1))
  return next ? rest.slice(0, next.index + 1) : rest
}

function assertCheckoutRef(text, jobId, expected) {
  assert.ok(workflowJob(text, jobId).includes(`ref: ${expected}`), `${jobId} must checkout ${expected}`)
}

function runTexts(block) {
  const runs = []
  const lines = block.split(/\r?\n/)
  for (let index = 0; index < lines.length; index++) {
    const inline = lines[index].match(/^ {8}run:\s*(\S.*)$/)
    if (inline && !/^\|[+-]?$/.test(inline[1])) {
      runs.push(inline[1])
      continue
    }
    if (!/^ {8}run:\s*\|[+-]?\s*$/.test(lines[index])) continue
    const body = []
    for (index++; index < lines.length && /^ {10,}\S/.test(lines[index]); index++) body.push(lines[index].trim())
    index--
    runs.push(body.join('\n'))
  }
  return runs
    .join('\n')
    .replace(/\\\n\s*/g, ' ')
    .split('\n')
    .filter(Boolean)
}

const EXPECTED_CHECK_IF =
  "${{ github.event_name != 'push' && github.event_name != 'schedule' && !(github.event_name == 'workflow_dispatch' && inputs.warm_only) && !cancelled() }}"

function assertRequiredCheckContract(text) {
  const workflow = parseWorkflow(text)
  const requiredCheck = workflow.jobs[REQUIRED_CONTEXT]
  assert.ok(requiredCheck, 'required check job must exist')
  assert.equal(workflow.jobs[FAST_CHECK_JOB_NAME], undefined, 'fast-check must stay merged into single-stage check')
  assert.deepEqual(requiredCheck.needs, [], 'required check must run directly with no upstream needs')
  assert.equal(
    requiredCheck.if,
    EXPECTED_CHECK_IF,
    'required check must skip cache-only pushes, schedules, and warm-only dispatches while honoring cancellation'
  )
  assert.equal(requiredCheck.continueOnError, undefined, 'required check must propagate failures')
  assert.ok(
    requiredCheck.name === undefined || requiredCheck.name === REQUIRED_CONTEXT,
    'required check display name must stay equal to REQUIRED_CONTEXT'
  )
  assert.deepEqual(requiredCheck.permissions, {}, 'required check must not elevate PR permissions')
}

function assertPolicyStepContract(text) {
  const workflow = parseWorkflow(text)
  const policy = requiredPolicyStep
  assert.equal(workflow.stepJobs[policy.name], policy.job, 'policy step must belong to check')
  assert.equal(workflow.stepShells[policy.name], policy.shell, 'policy step must use fail-fast Bash')
  assert.equal(workflow.steps[policy.name], undefined, 'policy step must always run')
  assert.equal(workflow.stepContinueOnError[policy.name], undefined, 'policy errors must fail the step')
  assert.equal(
    workflow.jobs[policy.job]?.if,
    EXPECTED_CHECK_IF,
    'check job must skip cache-only pushes, schedules, and warm-only dispatches while honoring cancellation'
  )
  assert.equal(workflow.jobs[policy.job]?.continueOnError, undefined, 'check job must propagate failures')
  assert.deepEqual(runTexts(namedStep(text, policy.name)), policy.runs)
  assertRequiredCheckContract(text)
}

function assertChangesetStepContract(text) {
  const workflow = parseWorkflow(text)
  const name = 'Check changesets'
  const step = namedStep(text, name)
  assert.equal(workflow.stepJobs[name], REQUIRED_CONTEXT, 'changeset validation must run in required check')
  assert.equal(
    workflow.steps[name],
    `github.event_name == 'pull_request' && github.head_ref != '${RELEASE_BRANCH}'`,
    'changeset validation must run only for PRs outside the version branch'
  )
  assert.equal(workflow.stepContinueOnError[name], undefined, 'changeset validation errors must fail the step')
  assert.ok(step.includes('PR_BASE_SHA: ${{ github.event.pull_request.base.sha }}'))
  assert.ok(step.includes('PR_HEAD_SHA: ${{ github.event.pull_request.head.sha }}'))
  assert.deepEqual(runTexts(step), ['pnpm run check-changeset --base "$PR_BASE_SHA" --head "$PR_HEAD_SHA"'])
}

function assertPrTitleStepContract(text) {
  const workflow = parseWorkflow(text)
  const checkJob = workflowJob(text, REQUIRED_CONTEXT)
  const readerName = 'Read PR title'
  const reader = namedStep(checkJob, readerName)
  const prepareName = 'Prepare base PR title rule'
  const prepare = namedStep(checkJob, prepareName)
  const checkerName = 'Check PR title'
  const checker = namedStep(checkJob, checkerName)
  const setup = checkJob.indexOf('      - uses: ./.github/actions/setup-deps\n')

  assert.equal(workflow.stepJobs[readerName], REQUIRED_CONTEXT, 'PR title lookup must belong to required check')
  assert.equal(workflow.steps[readerName], "github.event_name == 'pull_request'", 'title lookup must run only for PRs')
  assert.equal(workflow.permissions['pull-requests'], 'read', 'title lookup must have read-only PR permission')
  assert.ok(reader.includes('.pull_request.base.sha // empty'), 'title lookup must read the PR base SHA')
  assert.ok(reader.includes('GH_TOKEN: ${{ github.token }}'), 'title API fallback must use the workflow token')
  assert.ok(reader.includes('gh api --jq .title'), 'title API fallback must read the PR title')
  assert.ok(reader.includes('gh api --jq .base.sha'), 'title API fallback must read the PR base SHA')
  assert.ok(
    reader.includes('printf \'%s\' "$title" > "$RUNNER_TEMP/pr-title"'),
    'title lookup must persist to a temp file'
  )
  assert.ok(
    reader.includes('printf \'%s\' "$base_sha" > "$RUNNER_TEMP/pr-base-sha"'),
    'title lookup must persist the base SHA'
  )

  assert.equal(
    workflow.stepJobs[prepareName],
    REQUIRED_CONTEXT,
    'trusted checker preparation must belong to required check'
  )
  assert.equal(
    workflow.steps[prepareName],
    "github.event_name == 'pull_request'",
    'trusted checker preparation must run only for PRs'
  )
  assert.ok(prepare.includes('git cat-file -e "$base_sha^{commit}"'), 'trusted base commit must be present')
  assert.ok(prepare.includes('git show "$base_sha:commitlint.config.js"'), 'rule must come from the PR base')
  assert.ok(
    prepare.includes('git show "$base_sha:.github/scripts/check-pr-title.mjs"'),
    'checker must come from the PR base once it exists there'
  )
  assert.ok(
    prepare.includes('cp .github/scripts/check-pr-title.mjs "$RUNNER_TEMP/check-pr-title.mjs"'),
    'the first rollout must be able to introduce its checker'
  )
  assert.equal(workflow.stepJobs[checkerName], REQUIRED_CONTEXT, 'PR title check must belong to required check')
  assert.equal(workflow.steps[checkerName], "github.event_name == 'pull_request'", 'title check must run only for PRs')
  assert.ok(checker.includes('COMMITLINT_CONFIG_PATH: ${{ runner.temp }}/commitlint.config.mjs'))
  assert.deepEqual(runTexts(checker), ['node "$RUNNER_TEMP/check-pr-title.mjs"'])
  assert.ok(
    setup > -1 && checkJob.indexOf(`      - name: ${readerName}\n`) < setup,
    'title lookup must run before dependency setup'
  )
  assert.ok(
    checkJob.indexOf(`      - name: ${prepareName}\n`) < setup,
    'trusted checker preparation must run before dependency setup'
  )
  assert.ok(checkJob.indexOf(`      - name: ${checkerName}\n`) < setup, 'title check must run before dependency setup')

  const trigger = workflow.triggers.find(item => item.on === 'pull_request')
  assert.deepEqual(
    trigger.types,
    ['opened', 'synchronize', 'reopened', 'edited', 'ready_for_review'],
    'editing the title and ready_for_review must rerun CI'
  )
}

function assertPrTitleCheckerBehavior() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-title-check-'))
  try {
    const titlePath = path.join(directory, 'title')
    const configPath = path.join(directory, 'commitlint.config.mjs')
    fs.copyFileSync(path.join(repoRoot, 'commitlint.config.js'), configPath)

    function check(title) {
      fs.writeFileSync(titlePath, title)
      return spawnSync(process.execPath, [path.join(repoRoot, '.github/scripts/check-pr-title.mjs')], {
        encoding: 'utf8',
        env: {
          ...process.env,
          COMMITLINT_CONFIG_PATH: configPath,
          GITHUB_REF: 'refs/pull/54/merge',
          PR_TITLE_PATH: titlePath
        }
      })
    }

    const english = check('ci(root): enforce English commit messages')
    assert.equal(english.status, 0, english.stderr)
    assert.match(english.stdout, /PR title is English/)

    const cjk = check('#319 radio/checkbox 把 role 挂在 label 上')
    assert.equal(cjk.status, 1)
    assert.match(cjk.stderr, /gh pr edit 54 --title/)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

function assertPullRequestValidationIsReadOnly(workflow) {
  for (const [name, permission] of Object.entries(workflow.permissions)) {
    assert.ok(permission === 'read' || permission === 'none', `${name} must not grant write access to PR validation`)
  }
  for (const [jobId, job] of Object.entries(workflow.jobs)) {
    for (const [name, permission] of Object.entries(job.permissions)) {
      assert.ok(
        permission === 'read' || permission === 'none',
        `${jobId}.${name} must not grant write access to PR validation`
      )
    }
  }
}

// The single required CI context must run all policy checks and propagate any failure.
{
  const ci = workflowText['ci.yml']
  const ciWorkflow = parsed['ci.yml']
  assert.match(
    ci,
    /group: \$\{\{ github\.workflow \}\}-\$\{\{ github\.head_ref \|\| github\.ref_name \}\}-\$\{\{ github\.event_name \}\}/,
    'cache-only main pushes must not cancel a full workflow_dispatch check'
  )
  assert.match(
    ci,
    /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/,
    'ci.yml must only cancel in-progress runs on pull_request so main cache warmups are not aborted'
  )
  const expectedWarmIf =
    "${{ github.event_name == 'push' || github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.warm_only) }}"
  const prepareWarm = workflowJob(ci, 'prepare-warm')
  const cacheWarmup = workflowJob(ci, 'warm-ci-caches')
  const wailsWarmup = workflowJob(ci, 'warm-wails-caches')
  assert.deepEqual(ciWorkflow.jobs.check.needs, [])
  assert.deepEqual(ciWorkflow.jobs['pr-review'].needs, [])
  assert.deepEqual(ciWorkflow.jobs['pr-review-gate'].needs, ['pr-review'])
  assert.equal(ciWorkflow.jobs['prepare-warm'].if, expectedWarmIf)
  assert.equal(ciWorkflow.jobs['warm-ci-caches'].if, expectedWarmIf)
  assert.deepEqual(ciWorkflow.jobs['warm-wails-caches'].needs, ['prepare-warm'])
  assert.equal(ciWorkflow.jobs['warm-wails-caches'].if, "${{ needs.prepare-warm.outputs.run_wails == 'true' }}")
  assert.equal(
    ciWorkflow.jobs['warm-wails-caches'].continueOnError,
    "${{ matrix.target == 'macOS' && github.event_name != 'workflow_dispatch' }}",
    'only automated macOS cache warmups should be non-blocking'
  )
  assert.equal(ciWorkflow.jobs.check.if, EXPECTED_CHECK_IF)
  assert.match(prepareWarm, /timeout-minutes: 5/)
  assert.match(cacheWarmup, /timeout-minutes: 35/)
  assert.match(wailsWarmup, /timeout-minutes: 25/)
  assert.match(workflowJob(ci, REQUIRED_CONTEXT), /timeout-minutes: 25/)
  const assertWarmOnlyMainGuard = block => {
    const guardStep = namedStep(block, 'Require main ref for warm_only dispatch')
    assert.match(
      guardStep,
      /if: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.warm_only && github\.ref != 'refs\/heads\/main' \}\}/
    )
    assert.doesNotMatch(guardStep, /continue-on-error:\s*true/)
    assert.ok(runTexts(guardStep).includes('exit 1'), 'warm_only main ref guard must exit non-zero')
  }
  assertWarmOnlyMainGuard(prepareWarm)
  assertWarmOnlyMainGuard(cacheWarmup)
  assert.throws(() => assertWarmOnlyMainGuard(cacheWarmup.replace('exit 1', 'true')))
  assert.match(prepareWarm, /mise-install: 'node'/)
  assert.match(prepareWarm, /skip-install: 'true'/)
  assert.match(prepareWarm, /cache-save: 'true'/)
  const pushPathsBlock = ci.match(/ {2}push:\n[\s\S]*? {4}paths:\n((?: {6}- '[^']+'\n)+)/)?.[1] ?? ''
  const pushPaths = [...pushPathsBlock.matchAll(/ {6}- '([^']+)'/g)].map(match => match[1])
  assert.ok(!pushPaths.includes('apps/interweave/**/*.go'), 'ci.yml push.paths must not trigger on every Go file edit')
  assert.ok(
    !pushPaths.includes('apps/interweave/build/**'),
    'ci.yml push.paths must narrow apps/interweave/build/** to Taskfile.yml only so version bumps do not trigger cache warmups'
  )
  for (const requiredPushPath of [
    '.mise.toml',
    'pnpm-lock.yaml',
    'cspell.json',
    'apps/*/go.mod',
    'apps/*/go.sum',
    'apps/interweave/extensions/*/backend/go.mod',
    'apps/interweave/extensions/*/backend/go.sum',
    'apps/interweave/build/**/Taskfile.yml',
    '.github/actions/setup-deps/action.yml',
    '.github/workflows/ci.yml',
    '.github/workflows/wails-verify.yml'
  ]) {
    assert.ok(pushPaths.includes(requiredPushPath), `ci.yml push.paths must include ${requiredPushPath}`)
  }
  const setupDepsAction = fs.readFileSync(path.join(repoRoot, '.github/actions/setup-deps/action.yml'), 'utf8')
  assert.match(
    setupDepsAction,
    /TASKFILE_HASH: \$\{\{ hashFiles\('apps\/interweave\/build\/\*\*\/Taskfile\.yml'\) \}\}/,
    'ci.yml push.paths must stay aligned with setup-deps TASKFILE_HASH glob'
  )
  const scopeStep = namedStep(prepareWarm, 'Determine Wails warmup scope')
  for (const wailsPath of [
    '.mise.toml',
    'apps/interweave/go.mod',
    'apps/interweave/go.sum',
    '.github/actions/setup-deps/action.yml',
    '.github/workflows/wails-verify.yml'
  ]) {
    const escaped = wailsPath.replaceAll('.', '\\.')
    assert.ok(scopeStep.includes(escaped), `prepare-warm Wails scope must include ${wailsPath}`)
    const coveredByPushPaths =
      pushPaths.includes(wailsPath) ||
      (wailsPath.startsWith('apps/interweave/go.') &&
        pushPaths.includes(wailsPath.replace('apps/interweave/', 'apps/*/')))
    assert.ok(coveredByPushPaths, `prepare-warm Wails path ${wailsPath} must be covered by ci.yml push.paths`)
  }
  const scopeRegexMatch = scopeStep.match(/grep -Eq '([^']+)'/)
  assert.ok(scopeRegexMatch, 'prepare-warm Wails scope must declare a grep -Eq path filter')
  const scopeRegex = new RegExp(scopeRegexMatch[1])
  for (const shouldMatch of [
    'apps/interweave/build/Taskfile.yml',
    'apps/interweave/build/darwin/Taskfile.yml',
    'apps/interweave/build/linux/Taskfile.yml',
    'apps/interweave/build/windows/Taskfile.yml'
  ]) {
    assert.ok(scopeRegex.test(shouldMatch), `prepare-warm Wails scope regex must match ${shouldMatch}`)
  }
  for (const shouldNotMatch of [
    'pnpm-lock.yaml',
    'apps/interweave/build/config.yml',
    'apps/interweave/build/darwin/Info.plist',
    'apps/interweave/build/windows/info.json',
    'apps/interweave/build/linux/nfpm/nfpm.yaml'
  ]) {
    assert.ok(!scopeRegex.test(shouldNotMatch), `prepare-warm Wails scope regex must not match ${shouldNotMatch}`)
  }
  assert.match(cacheWarmup, /wails: 'true'/)
  assert.match(cacheWarmup, /go-cache: 'true'/)
  assert.match(cacheWarmup, /cache-save: 'true'/)
  assert.doesNotMatch(cacheWarmup, /skip-(mise|install):\s*'true'/)
  assert.match(cacheWarmup, /node -p "require\('\.\/node_modules\/playwright\/package\.json'\)\.version"/)
  assert.match(
    namedStep(cacheWarmup, 'Cache Playwright browsers'),
    /key: \$\{\{ runner\.os \}\}-playwright-\$\{\{ steps\.playwright-version\.outputs\.version \}\}/
  )
  assert.match(cacheWarmup, /playwright install chromium/)
  assert.match(
    cacheWarmup,
    /apps\/interweave\/frontend\/dist\/\.keep[\s\S]*go vet \.\/\.\.\.[\s\S]*find apps -name go\.mod -not -path '\*\/node_modules\/\*' -not -path '\*\/dist\/\*'/
  )
  const warmCspellSlot = namedStep(cacheWarmup, 'Resolve cspell cache week slot')
  assert.match(warmCspellSlot, /id: cspell-slot/)
  assert.match(warmCspellSlot, /week_slot=w\$\(\( \$\(date -u \+%s\) \/ 604800 \)\)/)
  const warmCspellCache = namedStep(cacheWarmup, 'Cache cspell results')
  assert.match(warmCspellCache, /uses: actions\/cache@v5/)
  assert.match(
    warmCspellCache,
    /key: \$\{\{ runner\.os \}\}-cspell-\$\{\{ hashFiles\('cspell\.json'\) \}\}-\$\{\{ steps\.cspell-slot\.outputs\.week_slot \}\}/
  )
  assert.doesNotMatch(warmCspellCache, /github\.run_id/, 'cspell cache key must use weekly slot instead of run_id')
  assert.deepEqual(runTexts(namedStep(cacheWarmup, 'Warm cspell cache')), ['pnpm run check-cspell'])
  assert.match(wailsWarmup, /"runner":"macos-26"/)
  assert.match(
    wailsWarmup,
    /include: \$\{\{ fromJSON\(github\.event_name == 'schedule' && vars\.WAILS_USE_SELF_HOSTED_MACOS == 'true' && '\[\{"target":"Windows","runner":"windows-latest"\}\]' \|\| '\[\{"target":"macOS","runner":"macos-26"\},\{"target":"Windows","runner":"windows-latest"\}\]'\) \}\}/u,
    'warm-wails-caches must skip macOS on schedule when self-hosted macOS is enabled and keep macos-26/windows-latest otherwise'
  )
  assert.match(
    wailsWarmup,
    /runs-on: \$\{\{ matrix\.runner == 'macos-26' && vars\.WAILS_USE_SELF_HOSTED_MACOS == 'true' && github\.ref == 'refs\/heads\/main' && fromJSON\('\["self-hosted","macOS","ARM64"\]'\) \|\| matrix\.runner \}\}/u
  )
  assert.match(wailsWarmup, /"runner":"windows-latest"/)
  assert.match(wailsWarmup, /go-cache: 'true'/)
  assert.match(wailsWarmup, /skip-install: 'true'/, 'warm-wails-caches must skip pnpm install on macOS/Windows')
  assert.match(wailsWarmup, /cache-save: 'true'/)
  assert.match(wailsWarmup, /go mod download/)
  assert.doesNotMatch(wailsWarmup, /go vet/)
  assert.match(wailsWarmup, /go build -tags production -trimpath -buildvcs=false -ldflags="-w -s"/)
  assert.match(wailsWarmup, /go build -tags production -trimpath -buildvcs=false -ldflags="-w -s -H windowsgui"/)
  assert.ok(parsed['ci.yml'].jobs[REQUIRED_CONTEXT], 'the required context must remain the CI job')
  assertChangesetStepContract(ci)
  assertPrTitleStepContract(ci)
  assertPrTitleCheckerBehavior()
  const requiredChangesetCommand = 'pnpm run check-changeset --base "$PR_BASE_SHA" --head "$PR_HEAD_SHA"'
  assert.equal(ci.split(requiredChangesetCommand).length - 1, 1, 'the changeset command mutation anchor must be unique')
  assert.throws(
    () => assertChangesetStepContract(ci.replace(`${requiredChangesetCommand}\n`, '')),
    'removing the changeset command must fail topology validation'
  )
  assert.deepEqual(requiredPolicyStep.runs, ['pnpm run check-policy'])
  assertPolicyStepContract(ci)
  assert.ok(
    parsed['ci.yml'].jobs.check.name === undefined || parsed['ci.yml'].jobs.check.name === REQUIRED_CONTEXT,
    'the required job display name must stay equal to its registered context'
  )
  assert.deepEqual(
    parsed['ci.yml'].permissions,
    { contents: 'read', 'pull-requests': 'read' },
    'PR validation must remain read-only'
  )
  assert.deepEqual(parsed['ci.yml'].jobs.check.permissions, {}, 'the required job must not elevate PR permissions')
  assert.throws(() =>
    assert.deepEqual(parseWorkflow(ci.replace('  pull-requests: read\n', '  pull-requests: write\n')).permissions, {
      contents: 'read',
      'pull-requests': 'read'
    })
  )
  assert.throws(() =>
    assert.deepEqual(
      parseWorkflow(ci.replace('  check:\n', '  check:\n    permissions:\n      contents: write\n')).jobs.check
        .permissions,
      {}
    )
  )
  const rootScripts = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).scripts
  for (const command of requiredPolicyStep.runs) {
    const script = command.match(/^pnpm run ([a-z][a-z0-9:-]*)$/)?.[1]
    assert.ok(script, `${command} must invoke a root pnpm script`)
    assert.equal(typeof rootScripts[script], 'string', `${command} must resolve to a package.json script`)
  }

  function mutateOnce(text, from, to) {
    assert.equal(text.split(from).length - 1, 1, 'mutation anchor must occur once')
    return text.replace(from, to)
  }
  const marker = `      - name: ${requiredPolicyStep.name}\n`
  assert.throws(() => assertPolicyStepContract(mutateOnce(ci, '          pnpm run check-policy\n', '')))
  assert.throws(() => assertPolicyStepContract(mutateOnce(ci, marker, `${marker}        if: false\n`)))
  assert.throws(() => assertPolicyStepContract(mutateOnce(ci, marker, `${marker}        continue-on-error: true\n`)))
  assert.throws(() =>
    assertPolicyStepContract(mutateOnce(ci, marker, `${marker}        id: repository-policies\n        if: false\n`))
  )
  assert.throws(() => assertPolicyStepContract(mutateOnce(ci, `    if: ${EXPECTED_CHECK_IF}\n`, '    if: false\n')))
  assert.throws(() => assertPolicyStepContract(mutateOnce(ci, '  check:\n', '  check:\n    continue-on-error: true\n')))

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-policy-fail-fast-'))
  try {
    const markerPath = path.join(directory, 'later-command-ran')
    const result = spawnSync(
      'bash',
      ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', 'false\nprintf reached > "$1"', 'policy', markerPath],
      { encoding: 'utf8' }
    )
    assert.equal(result.status, 1)
    assert.equal(fs.existsSync(markerPath), false, 'a later policy command must not run after an error')
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

// Workflow YAML owns the process; only protect main/release boundaries and explicit permissions.
{
  const pushWorkflows = Object.entries(parsed)
    .filter(([, workflow]) => workflow.triggers.some(trigger => trigger.on === 'push'))
    .map(([file]) => file)
  assert.deepEqual(pushWorkflows, ['changeset-version.yml', 'ci.yml', 'pr-auto-update-queue.yml'])
  assert.deepEqual(parsed['ci.yml'].triggers.map(trigger => trigger.on).sort(compareStrings), [
    'pull_request',
    'push',
    'schedule',
    'workflow_dispatch'
  ])
  for (const [file, workflow] of Object.entries(parsed)) {
    assert.ok(Object.keys(workflow.permissions).length > 0, `${file} must declare workflow permissions`)
    for (const trigger of workflow.triggers) {
      if (trigger.on === 'push' || trigger.on === 'pull_request') {
        assert.deepEqual(trigger.branches, ['main'], `${file} must stay restricted to main`)
      }
    }
  }

  // job 级 env 引用 runner 或 steps 不是某一步失败，而是整个文件被判 invalid：零 job，PR 上连这个 check 都不出现。
  for (const [file, text] of Object.entries(workflowText)) {
    for (const { job, key, context } of jobEnvContextViolations(text)) {
      assert.fail(`${file}:${job} job-level env ${key} uses the unavailable ${context} context`)
    }
  }
  const jobEnvWorkflow = ({ key, value }) =>
    [
      'on:',
      '  pull_request:',
      '    branches: [main]',
      'jobs:',
      '  check:',
      '    env:',
      `      ${key}: ${value}`,
      '    steps:',
      '      - run: exit 0',
      ''
    ].join('\n')
  assert.deepEqual(
    jobEnvContextViolations(jobEnvWorkflow({ key: 'PR_REVIEW_DIFF_PATH', value: '${{ runner.temp }}/pr.diff' })),
    [{ job: 'check', key: 'PR_REVIEW_DIFF_PATH', context: 'runner' }],
    'an uppercase job env key naming the runner context must be reported'
  )
  assert.deepEqual(
    jobEnvContextViolations(jobEnvWorkflow({ key: 'pr_review_steps', value: '${{ steps.a.outputs.b }}' })),
    [{ job: 'check', key: 'pr_review_steps', context: 'steps' }],
    'a lowercase job env key is just as invalid and must be reported'
  )
  assert.deepEqual(
    jobEnvContextViolations(jobEnvWorkflow({ key: 'PR_REVIEW_ROOT', value: '${{ github.workspace }}' })),
    [],
    'the github context is available in job-level env'
  )

  // 本地 action 由 job 自己的工作区解析：工作区检出到 base 时，本 PR 新建的 action 在 base 里还不存在，
  // 这道门整个跑不起来；而 stage-pr-review-inputs 不传 base-sha 就从 head 读脚本，读到的正是被审查的那份改动。
  // 两种写法都在这条 job 上真实红过，所以判据要能双向自证。
  const prLegIf = "${{ github.event.pull_request.base.ref == 'main' }}"
  const runLegIf = "${{ github.event.workflow_run.event == 'pull_request' }}"
  const headRef = '${{ github.event.pull_request.head.sha }}'
  const baseRef = '${{ github.event.pull_request.base.sha }}'
  const stagingPin = '${{ github.event.pull_request.base.sha }}'
  const stagingWorkflow = ({ ref, pin, legIf }) =>
    [
      'on:',
      '  pull_request:',
      '    branches: [main]',
      'jobs:',
      '  gate:',
      `    if: ${legIf}`,
      '    steps:',
      '      - uses: actions/checkout@v7',
      '        with:',
      `          ref: ${ref}`,
      '      - uses: ./.github/actions/stage-pr-review-inputs',
      ...(pin ? ['        with:', `          base-sha: ${stagingPin}`] : []),
      ''
    ].join('\n')
  assert.deepEqual(localActionBootstrapViolations(stagingWorkflow({ ref: headRef, pin: true, legIf: prLegIf })), [])
  assert.deepEqual(
    localActionBootstrapViolations(stagingWorkflow({ ref: baseRef, pin: true, legIf: prLegIf })),
    [{ job: 'gate', rule: 'base-checkout', detail: 'stage-pr-review-inputs' }],
    'a job using a local action must not check out the pull request base'
  )
  assert.deepEqual(
    localActionBootstrapViolations(stagingWorkflow({ ref: headRef, pin: false, legIf: prLegIf })),
    [{ job: 'gate', rule: 'unpinned-staging', detail: '1 step(s)' }],
    'a pull request leg must pin the staged gate scripts to the base commit'
  )
  assert.deepEqual(
    localActionBootstrapViolations(stagingWorkflow({ ref: headRef, pin: false, legIf: runLegIf })),
    [],
    'a workflow_run leg reads its gate scripts from the default branch it checked out'
  )
  for (const [file, text] of Object.entries(workflowText)) {
    for (const { job, rule, detail } of localActionBootstrapViolations(text)) {
      assert.fail(`${file}:${job} breaks the gate staging bootstrap (${rule}: ${detail})`)
    }
  }

  // gh 只认 GH_TOKEN：runner 不会替普通步骤注入 GITHUB_TOKEN，缺凭据的判定步骤不是跳过而是非零退出。
  // 只有真正开口的命令需要凭据，所以 prepare / capture 这类只读本地文件的步骤不该被要求它。
  const prReviewStep = ({ script = 'pr-review.mjs', command, token }) =>
    [
      'on:',
      '  pull_request:',
      '    branches: [main]',
      'jobs:',
      '  gate:',
      '    steps:',
      '      - name: Apply review gate',
      ...(token ? ['        env:', '          GH_TOKEN: ${{ github.token }}'] : []),
      `        run: node "$RUNNER_TEMP/trusted/scripts/${script}" ${command}`,
      ''
    ].join('\n')
  assert.deepEqual(ghTokenStepViolations(prReviewStep({ command: 'gate', token: true })), [])
  assert.deepEqual(
    ghTokenStepViolations(prReviewStep({ command: 'gate', token: false })),
    [{ job: 'gate', step: 'Apply review gate', commands: 'gate' }],
    'a step that asks gh for the live pull request head must carry a token'
  )
  assert.deepEqual(
    ghTokenStepViolations(prReviewStep({ command: 'prepare', token: false })),
    [],
    'a step that only reads the local worktree needs no credentials'
  )
  for (const [file, text] of Object.entries(workflowText)) {
    for (const { job, step, commands } of ghTokenStepViolations(text)) {
      assert.fail(`${file}:${job} step ${step} calls gh (${commands}) without GH_TOKEN`)
    }
  }

  // download-artifact@v7 跨 run 下载必须显式给 github-token；PR #516 首次真实模型调用后
  // 才发现写回 job 一直只查当前 run，导致结论评论永远发不出来。
  const crossRunStep = ({ token, runId }) =>
    [
      'name: CI',
      'on: pull_request',
      'jobs:',
      '  reuse:',
      '    steps:',
      '      - name: Download prior conclusion',
      '        uses: actions/download-artifact@v7',
      '        with:',
      '          name: pr-review-findings',
      ...(token ? ['          github-token: ${{ github.token }}'] : []),
      ...(runId ? ['          run-id: ${{ steps.prior.outputs.prior_run_id }}'] : []),
      '          path: /tmp/out',
      ''
    ].join('\n')
  assert.deepEqual(crossRunArtifactViolations(crossRunStep({ token: true, runId: true })), [])
  assert.deepEqual(
    crossRunArtifactViolations(crossRunStep({ token: false, runId: true })),
    [{ job: 'reuse', step: 'Download prior conclusion' }],
    'a cross-run download without github-token silently searches only the current run'
  )
  assert.deepEqual(
    crossRunArtifactViolations(crossRunStep({ token: false, runId: false })),
    [],
    'a same-run download needs no token'
  )
  for (const [file, text] of Object.entries(workflowText)) {
    for (const { job, step } of crossRunArtifactViolations(text)) {
      assert.fail(`${file}:${job} step ${step} downloads a cross-run artifact without github-token`)
    }
  }
  const tokenLine = '          github-token: ${{ github.token }}'
  for (const file of ['ci.yml', 'pr-review-report.yml']) {
    const text = workflowText[file]
    const hits = text.split(tokenLine).length - 1
    assert.ok(hits > 0, `${file} must carry at least one cross-run download token`)
    // 逐个删除，确保每个跨 run 下载点都被断言覆盖。
    for (let index = 0; index < hits; index++) {
      let seen = 0
      const mutated = text.replaceAll(tokenLine, () => (seen++ === index ? '' : tokenLine))
      assert.ok(
        crossRunArtifactViolations(mutated).length > 0,
        `${file} must fail the assertion when cross-run token #${index + 1} is removed`
      )
    }
  }

  // 复用产物不能解到本轮结论目录：上一轮 artifact 里的 review-scope.json 会盖掉本次 prepare
  // 写的范围（含 changed_paths）。路径必须与脚本读的位置同源，只改一边会让复用静默失效。
  {
    const destination = namedStep(workflowText['ci.yml'], 'Download prior conclusion')
      .match(/^\s*path:\s*(.+)$/mu)?.[1]
      ?.trim()
    const scriptDefault = priorConclusionDirectory({ RUNNER_TEMP: '/tmp/runner' })
    assert.equal(
      scriptDefault,
      '/tmp/runner/pr-review-prior',
      'the reuse directory must stay a sibling of the conclusion directory'
    )
    assert.equal(
      destination,
      scriptDefault.replace('/tmp/runner/', '${{ runner.temp }}/'),
      'the download destination must be the directory `reuse` reads'
    )
  }

  // 提示词把 review-scope.json 的位置写成结论目录的默认值。CI 若在这里覆盖目录，
  // prepare 会写到别处、模型仍读默认路径，覆盖判定直接失效；这条断言逼改动方同时更新提示词。
  assert.ok(
    !/^\s*PR_REVIEW_CONCLUSION_DIR\s*:/mu.test(workflowText['ci.yml']),
    'ci.yml may not override PR_REVIEW_CONCLUSION_DIR: the review prompt hardcodes the default'
  )

  const pullRequestValidation = Object.entries(parsed).filter(([, workflow]) =>
    workflow.triggers.some(
      trigger =>
        trigger.on === 'pull_request' && !(trigger.types?.length && trigger.types.every(type => type === 'closed'))
    )
  )
  assert.deepEqual(
    pullRequestValidation.map(([file]) => file).toSorted((a, b) => a.localeCompare(b)),
    ['backend-verify.yml', 'ci.yml', 'wails-verify.yml'],
    'all non-closed pull request workflows must remain in the read-only validation set'
  )
  for (const [file, workflow] of pullRequestValidation) {
    assertPullRequestValidationIsReadOnly(workflow)
    const original = workflowText[file]
    assert.throws(
      () =>
        assertPullRequestValidationIsReadOnly(
          parseWorkflow(original.replace('  contents: read\n', '  contents: write\n'))
        ),
      `${file} must reject workflow-level write access`
    )
    const jobIds =
      file === 'ci.yml' ? [REQUIRED_CONTEXT] : file === 'wails-verify.yml' ? ['build-linux', 'build'] : ['build']
    for (const jobId of jobIds) {
      assert.throws(
        () =>
          assertPullRequestValidationIsReadOnly(
            parseWorkflow(original.replace(`  ${jobId}:\n`, `  ${jobId}:\n    permissions:\n      contents: write\n`))
          ),
        `${file}:${jobId} must reject job-level write access`
      )
    }
  }

  // PR 审查门：模型只在 ci.yml 的只读 job 里跑，评论写回与单次空壳自动重跑在 pr-review-report.yml；
  // autofix 链路已下线，全仓不再调用 openai/codex-action，写回 workflow 不再持有 contents: write。
  {
    const ci = workflowText['ci.yml']
    const reportText = workflowText['pr-review-report.yml']
    const report = parsed['pr-review-report.yml']

    assert.ok(!ci.includes('openai/codex-action'), 'ci.yml must not invoke openai/codex-action')
    assert.ok(!reportText.includes('openai/codex-action'), 'the privileged workflow must never run the model')
    assert.ok(
      !/pr-review\.mjs["']?\s+run\b/.test(reportText),
      'the privileged workflow must never invoke the direct review engine'
    )
    assert.ok(!ci.includes('codex-autofix'), 'ci.yml must not retain codex-autofix jobs or scripts')
    assert.ok(!reportText.includes('codex-autofix'), 'pr-review-report.yml must not retain codex-autofix jobs')
    assert.ok(
      !ci.includes('CODEX_AUTOFIX_ENABLED') && !reportText.includes('CODEX_AUTOFIX_ENABLED'),
      'removed autofix toggle must not remain in workflows'
    )
    assert.ok(
      !ci.includes('CODEX_AUTOFIX_PUSH_TOKEN') && !reportText.includes('CODEX_AUTOFIX_PUSH_TOKEN'),
      'removed autofix push token must not remain in workflows'
    )

    assert.deepEqual(report.permissions, { contents: 'read' })
    assert.deepEqual(
      report.triggers.map(item => item.on),
      ['workflow_run', 'issue_comment'],
      'pr-review-report.yml must handle both workflow_run and issue_comment in a single-writer workflow'
    )
    assert.deepEqual(
      report.triggers.find(item => item.on === 'issue_comment')?.types,
      ['created', 'edited', 'deleted'],
      'issue_comment must cover created, edited, and deleted for revocation closure'
    )
    assert.deepEqual(Object.keys(report.jobs), [
      'resolve-target',
      'auto-retry-empty-review',
      'reconcile-report-and-status',
      'report-not-applicable'
    ])
    assert.deepEqual(report.jobs['resolve-target'].permissions, {
      contents: 'read',
      'pull-requests': 'read'
    })
    assert.deepEqual(report.jobs['auto-retry-empty-review'].permissions, {
      contents: 'read',
      actions: 'write'
    })
    assert.equal(
      report.jobs['auto-retry-empty-review'].if,
      "${{ github.event_name == 'workflow_run' && github.event.workflow_run.conclusion == 'failure' && github.event.workflow_run.run_attempt == 1 && github.run_attempt == 1 && needs.resolve-target.outputs.pull_number != '' }}",
      'auto-retry-empty-review must stay strictly workflow_run-only and short-circuit non-failure / attempt>1 runs'
    )
    assert.deepEqual(report.jobs['reconcile-report-and-status'].permissions, {
      contents: 'read',
      issues: 'write',
      'pull-requests': 'write',
      actions: 'read',
      statuses: 'write'
    })
    assert.match(
      workflowJob(reportText, 'reconcile-report-and-status'),
      /group: pr-review-state-pr-\$\{\{ needs\.resolve-target\.outputs\.pull_number \}\}/,
      'reconcile-report-and-status must serialize per-PR across workflow_run and issue_comment'
    )
    assert.deepEqual(report.jobs['report-not-applicable'].permissions, {
      contents: 'read',
      'pull-requests': 'read',
      statuses: 'write'
    })
    assert.match(
      report.jobs['report-not-applicable'].if,
      /head_branch == 'changeset-release\/main'/,
      'report-not-applicable must stay strictly scoped to the release branch'
    )
    assert.match(
      workflowJob(reportText, 'report-not-applicable'),
      /pr-review\.mjs" report-exempt/,
      'report-not-applicable must verify release PR author via trusted report-exempt command'
    )

    // 空壳结论自动恢复：仅隔离在 workflow_run-only 的 auto-retry-empty-review job 内持有 actions: write。
    const retryName = 'Auto-rerun empty review output'
    const commentName = 'Reconcile conclusion comment and statuses'
    const autoRetryStep = namedStep(workflowJob(reportText, 'auto-retry-empty-review'), retryName)
    const commentStep = namedStep(workflowJob(reportText, 'reconcile-report-and-status'), commentName)
    assert.equal(report.stepJobs[retryName], 'auto-retry-empty-review')
    assert.deepEqual(report.stepIdsByJob['resolve-target'], ['target'])
    assert.deepEqual(report.stepIdsByJob['auto-retry-empty-review'], ['findings', 'auto_retry'])
    assert.deepEqual(report.stepIdsByJob['reconcile-report-and-status'], [
      'ci_run',
      'findings',
      'gate_decision',
      'reconcile'
    ])
    assert.match(report.steps[retryName], /^success\(\)/, 'an earlier failure must not trigger a rerun')
    assert.match(
      report.steps[retryName],
      /steps\.findings\.outcome == 'success'/,
      'a missing artifact is not an empty conclusion'
    )
    assert.match(report.steps[commentName], /^always\(\)/, 'the reconcile step must still run after best-effort probe')
    assert.equal(report.stepContinueOnError[retryName], 'true', 'a process-level crash must not drop the step output')
    assert.deepEqual(report.jobs['reconcile-report-and-status'].needs, ['resolve-target', 'auto-retry-empty-review'])
    assert.match(autoRetryStep, /id: auto_retry/, 'the reconcile job must read the retry state from this step')
    assert.match(autoRetryStep, /WORKFLOW_RUN_ID: \$\{\{ github\.event\.workflow_run\.id \}\}/)
    assert.match(autoRetryStep, /WORKFLOW_RUN_ATTEMPT: \$\{\{ github\.event\.workflow_run\.run_attempt \}\}/)
    assert.match(
      autoRetryStep,
      /WORKFLOW_REPORT_ATTEMPT: \$\{\{ github\.run_attempt \}\}/,
      'the report leg re-run must be visible to the trusted script'
    )
    assert.equal(
      report.steps[retryName],
      "success() && steps.findings.outcome == 'success'",
      'the retry step must stay unconditional on attempts; the ceiling lives in the trusted script'
    )
    assert.match(autoRetryStep, /PR_REVIEW_RUN_CONCLUSION: \$\{\{ github\.event\.workflow_run\.conclusion \}\}/)
    assert.match(autoRetryStep, /GH_TOKEN: \$\{\{ github\.token \}\}/)
    assert.match(autoRetryStep, /node "\$RUNNER_TEMP\/trusted\/scripts\/pr-review\.mjs" auto-retry/)
    assert.ok(!autoRetryStep.includes('openai/codex-action'), 'the auto retry must not run the model')
    const conclusionEnv = /PR_REVIEW_CONCLUSION_DIR: \$\{\{ runner\.temp \}\}\/pr-review/
    assert.match(autoRetryStep, conclusionEnv)
    assert.match(commentStep, conclusionEnv)
    assert.match(namedStep(reportText, 'Download review findings'), /path: \$\{\{ runner\.temp \}\}\/pr-review/)
    assert.ok(
      !reportText.includes('codex-review-findings'),
      'pr-review-report.yml must not retain legacy findings download'
    )
    assert.match(commentStep, /PR_REVIEW_AUTO_RETRY_STATE: \$\{\{ needs\.auto-retry-empty-review\.outputs\.state \}\}/)
    assert.match(
      commentStep,
      /PR_REVIEW_AUTO_RETRY_OUTCOME: \$\{\{ needs\.auto-retry-empty-review\.outputs\.outcome \}\}/,
      'a crashed retry job without an output must still be reported'
    )
    assert.match(
      commentStep,
      /PR_REVIEW_AUTO_RETRY_JOB_RESULT: \$\{\{ needs\.auto-retry-empty-review\.result \}\}/,
      'job-level auto-retry failure before step execution must still be visible to reconcile'
    )
    assert.match(commentStep, /WORKFLOW_RUN_ATTEMPT: \$\{\{ steps\.ci_run\.outputs\.run_attempt \}\}/)
    assert.match(commentStep, /WORKFLOW_REPORT_ATTEMPT: \$\{\{ github\.run_attempt \}\}/)
    assert.match(
      namedStep(workflowJob(reportText, 'reconcile-report-and-status'), 'Resolve gate override decision'),
      /PR_REVIEW_CONCLUSION_DIR: \$\{\{ runner\.temp \}\}\/pr-review/,
      'resolve-gate-decision must receive local conclusion dir for Block==0 zero-API shortcut'
    )
    const stateLine = commentStep.split('\n').find(line => line.includes('PR_REVIEW_AUTO_RETRY_STATE:'))
    assert.ok(
      stateLine && !stateLine.includes('&&'),
      'the recovery state must not depend on expression operand semantics'
    )
    assert.match(commentStep, /WORKFLOW_RUN_ID: \$\{\{ steps\.ci_run\.outputs\.run_id \}\}/)
    // 上限、分流与恢复状态解析由可信脚本导出的行为断言钉住，不再靠源码字符串匹配。
    assert.equal(AUTO_RETRY_LIMIT, 1, 'the single-retry ceiling must not drift')
    assert.deepEqual(AUTO_RETRY_STATES, ['none', 'triggered', 'exhausted', 'failed'])
    const emptyMeta = { status: 'unreviewed', error_code: 'missing_coverage' }
    const retryCase = overrides =>
      autoRetryDecision({ meta: emptyMeta, runAttempt: 1, runConclusion: 'failure', reportAttempt: 1, ...overrides })
    assert.equal(
      autoRetryDecision({ meta: emptyMeta, runAttempt: 2, runConclusion: 'failure', reportAttempt: 1 }).state,
      'exhausted',
      'the second attempt must stop'
    )
    assert.equal(
      autoRetryDecision({ meta: emptyMeta, runAttempt: 1, runConclusion: 'failure', reportAttempt: 2 }).state,
      'exhausted',
      'a re-run of the report leg itself must not start a second auto retry'
    )
    assert.equal(retryCase().state, 'triggered', 'both attempts at 1 must still trigger the single retry')
    assert.equal(
      retryCase({ reportAttempt: undefined }).action,
      'skip',
      'an unreadable report attempt must fall back to manual handling'
    )
    assert.equal(
      autoRetryDecision({ meta: emptyMeta, runAttempt: undefined, runConclusion: 'failure', reportAttempt: 1 }).action,
      'skip',
      'an unreadable run_attempt must fall back to manual handling'
    )
    // CI 非 failure 与不可读字段都优先于「上限已用尽」，避免误报 exhausted / 诱导人工重跑。
    for (const overrides of [
      { runConclusion: 'success', reportAttempt: 2 },
      { runConclusion: undefined, reportAttempt: 2 },
      { runAttempt: 2, reportAttempt: 'abc' },
      { runAttempt: undefined, reportAttempt: 2 }
    ]) {
      assert.equal(retryCase(overrides).state, 'none', `${JSON.stringify(overrides)} must not claim exhaustion`)
    }
    assert.equal(
      resolveAutoRetryState({ PR_REVIEW_AUTO_RETRY_STATE: '', PR_REVIEW_AUTO_RETRY_OUTCOME: 'failure' }),
      'failed',
      'the trusted script must own the recovery state resolution'
    )
    assert.equal(
      resolveAutoRetryState({ PR_REVIEW_AUTO_RETRY_STATE: '', PR_REVIEW_AUTO_RETRY_OUTCOME: 'skipped' }),
      'none',
      'a skipped retry step must not report a failed retry'
    )

    const eligibilityGuard =
      "github.event_name == 'pull_request' && github.event.pull_request.base.ref == 'main' && github.event.pull_request.head.repo.full_name == github.repository" +
      ` && github.head_ref != '${RELEASE_BRANCH}'`
    // 2026-11-23 起判据分道：review 保留 fork 与版本分支排除；gate 升为 required
    // check 后不再排除任何 PR——GitHub 会为被 if 跳过的 job 上报 skipped check run，而 required 把
    // skipped 计为通过，gate 的任何排除都是 fail-open（fork 由收窄后的 not_applicable 出口判红）。
    const gateEligibilityGuard = "github.event_name == 'pull_request' && github.event.pull_request.base.ref == 'main'"
    const eligibilityGuards = {
      'pr-review': eligibilityGuard,
      'pr-review-gate': gateEligibilityGuard
    }
    const eligibleJobs = Object.keys(eligibilityGuards)

    // 队列的忙碌判定按 check run 名匹配，名字来自脚本常量；改名却不同步常量会让它静默失效
    // （找不到 run 就当不忙，update-branch 重新取消在途审查）。这里把常量钉在 ci.yml 的 job 名上。
    const jobNameBindings = {
      'pr-review': PR_REVIEW_JOB_NAME,
      'pr-review-gate': PR_REVIEW_GATE_JOB_NAME
    }
    const assertJobNameBindings = text => {
      const workflow = parseWorkflow(text)
      for (const [jobId, expected] of Object.entries(jobNameBindings)) {
        assert.equal(
          workflow.jobs[jobId]?.name,
          expected,
          `${jobId} must keep the job name the queue matches (${expected})`
        )
      }
    }
    assertJobNameBindings(ci)
    for (const [jobId, expected] of Object.entries(jobNameBindings)) {
      assert.throws(
        () => assertJobNameBindings(ci.replace(`name: ${expected}`, `name: ${expected} renamed`)),
        /must keep the job name the queue matches/,
        `renaming ${jobId} without updating the constant must fail the assertion`
      )
    }

    function assertEligibilityGuards(text) {
      const workflow = parseWorkflow(text)
      for (const jobId of eligibleJobs) {
        assert.ok(
          workflow.jobs[jobId]?.if?.includes(eligibilityGuards[jobId]),
          `${jobId} must review only PRs into main`
        )
      }
      // gate 不得重新引入 fork 或版本分支排除：skipped 的 required check 计为通过，排除即放行。
      assert.ok(
        !workflow.jobs['pr-review-gate']?.if?.includes(`github.head_ref != '${RELEASE_BRANCH}'`),
        'pr-review-gate must not exclude the release branch once it is a required check'
      )
      assert.ok(
        !workflow.jobs['pr-review-gate']?.if?.includes(
          'github.event.pull_request.head.repo.full_name == github.repository'
        ),
        'pr-review-gate must not exclude fork PRs once it is a required check'
      )
    }

    // 锚点必须在 assert.throws **之外**单独断言：把校验写在 mutateJobIf 里抛错，那个 Error 会落进
    // assert.throws 的回调被当成「变异已检出」，锚点失配的变异于是静默通过——这正是上一版的缺陷。
    function assertMutationAnchor(text, jobId, fragment) {
      const hits = workflowJob(text, jobId).split(fragment).length - 1
      assert.equal(hits, 1, `${jobId} mutation anchor must occur exactly once, found ${hits}: ${fragment}`)
    }

    function mutateJobIf(text, jobId, fragment) {
      const block = workflowJob(text, jobId)
      const start = text.indexOf(block)
      return text.slice(0, start) + block.replace(fragment, '') + text.slice(start + block.length)
    }

    assertEligibilityGuards(ci)
    // fork PR 拿不到仓库 secret，版本分支由发布流程自审：review 判据少一条就必须变红，而不是静默放宽。
    // gate 的判据不含这两个排除（也不以 ` && ` 结尾），所以它的片段按自己的形状给：
    // 用带尾随 ` && ` 的片段去变异 gate 只会让锚点失配，测不到任何东西。
    // 片段必须按每个 job 的实际形状给：review 的 head_ref 是末尾子句（无尾随 ` && `），
    // gate 的 base.ref 是末尾子句。逐字抄同一个形状会让锚点失配，变异空转。
    const fragmentsByJob = {
      'pr-review': [
        "github.event_name == 'pull_request' && ",
        "github.event.pull_request.base.ref == 'main' && ",
        'github.event.pull_request.head.repo.full_name == github.repository && ',
        `github.head_ref != '${RELEASE_BRANCH}'`
      ],
      'pr-review-gate': ["github.event_name == 'pull_request' && ", "github.event.pull_request.base.ref == 'main'"]
    }
    for (const jobId of eligibleJobs) {
      for (const fragment of fragmentsByJob[jobId]) {
        assertMutationAnchor(ci, jobId, fragment)
        assert.throws(
          () => assertEligibilityGuards(mutateJobIf(ci, jobId, fragment)),
          `dropping ${fragment.trim()} from ${jobId} must fail the eligibility check`
        )
      }
    }

    // pr-review 使用无 shell 直调 API 两段式引擎（pr-review.mjs run），运行在 ubuntu-latest 且不含 drop-sudo。
    const reviewStep = namedStep(ci, 'Review pull request')
    assert.match(reviewStep, /node "\$RUNNER_TEMP\/trusted\/scripts\/pr-review\.mjs" run/)
    assert.ok(!reviewStep.includes('openai/codex-action'), 'pr-review must use the direct API engine')
    assert.ok(!/PR_REVIEW_API_KEY: \$\{\{ vars\./.test(ci), 'review API key must never come from a public variable')

    const LEGACY_REVIEW_RUNNER = 'ubuntu-24.04'
    function assertPrReviewRunner(text) {
      const reviewBlock = workflowJob(text, 'pr-review')
      const reviewCodeOnly = reviewBlock
        .split('\n')
        .filter(line => !/^\s*#/.test(line))
        .join('\n')
      assert.equal(
        /^ {4}runs-on: (.+)$/m.exec(reviewCodeOnly)?.[1],
        'ubuntu-latest',
        'pr-review direct API engine must run on ubuntu-latest'
      )
      assert.ok(!reviewCodeOnly.includes('openai/codex-action'), 'pr-review must not invoke openai/codex-action')
      assert.ok(!reviewCodeOnly.includes('drop-sudo'), 'pr-review direct engine does not depend on drop-sudo')
    }
    assertPrReviewRunner(ci)
    {
      const block = workflowJob(ci, 'pr-review')
      const start = ci.indexOf(block)
      const repinned =
        ci.slice(0, start) +
        block.replace('runs-on: ubuntu-latest', `runs-on: ${LEGACY_REVIEW_RUNNER}`) +
        ci.slice(start + block.length)
      assert.throws(
        () => assertPrReviewRunner(repinned),
        'pinning pr-review back to ubuntu-24.04 must fail the runner assertion'
      )
    }

    // 端点、模型、强度、密钥与附加请求头只准从 GitHub 后台来；字面量与 || 兜底会让后台配置永远不生效。
    assert.deepEqual(
      [...CONFIG_ENV],
      [...PR_REVIEW_CONFIG_ENV],
      'preflight and topology checks must share one config list'
    )
    assert.deepEqual(prReviewDirectEnvViolations(reviewStep), [])
    assert.equal(
      prReviewDirectEnvViolations(
        reviewStep.replace('PR_REVIEW_MODEL: ${{ vars.PR_REVIEW_MODEL }}', "PR_REVIEW_MODEL: 'hardcoded'")
      ).length,
      1,
      'a hardcoded direct review model must be reported'
    )
    assert.equal(
      prReviewDirectEnvViolations(
        reviewStep.replace(
          'PR_REVIEW_API_KEY: ${{ secrets.PR_REVIEW_API_KEY }}',
          'PR_REVIEW_API_KEY: ${{ vars.PR_REVIEW_API_KEY }}'
        )
      ).length,
      1,
      'passing PR_REVIEW_API_KEY from vars instead of secrets must be reported'
    )
    assert.equal(
      prReviewDirectEnvViolations(
        reviewStep.replace(
          'PR_REVIEW_EXTRA_HEADERS: ${{ vars.PR_REVIEW_EXTRA_HEADERS }}',
          'PR_REVIEW_EXTRA_HEADERS: \'{"x-custom":"hardcoded"}\''
        )
      ).length,
      1,
      'a hardcoded PR_REVIEW_EXTRA_HEADERS literal must be reported'
    )
    assert.deepEqual(
      prReviewDirectEnvViolations(reviewStep.replace('PR_REVIEW_EFFORT: ${{ vars.PR_REVIEW_EFFORT }}', '')),
      [{ key: 'PR_REVIEW_EFFORT', found: 'missing', expected: 'declared in pr-review step env' }],
      'a missing direct review env key must be reported'
    )
    for (const key of Object.keys(PR_REVIEW_DIRECT_REVIEW_ENV)) {
      const hits = reviewStep.split('\n').filter(line => new RegExp(`^\\s+${key}:`).test(line))
      assert.equal(hits.length, 1, `${key} must be wired once in pr-review step env`)
    }
    {
      const block = workflowJob(ci, 'pr-review')
        .split('\n')
        .filter(line => !/^\s*#/.test(line))
        .join('\n')
      assert.ok(
        !/\|\||claude-|effort: 'high'|codex-version: '\d/.test(block),
        'pr-review must not carry config fallbacks'
      )
      assert.ok(
        !/^ {6}PR_REVIEW_(?:API_KEY|EXTRA_HEADERS):/m.test(block),
        'pr-review must not expose secrets through job-level env'
      )
      const preflight = namedStep(block, 'Validate PR review configuration')
      for (const name of PR_REVIEW_CONFIG_ENV) {
        assert.ok(
          preflight.includes(`${name}: \${{ ${name === 'PR_REVIEW_API_KEY' ? 'secrets' : 'vars'}.${name} }}`),
          `pr-review preflight must receive ${name} from the GitHub backend`
        )
      }
      assert.ok(
        preflight.includes('PR_REVIEW_EXTRA_HEADERS: ${{ vars.PR_REVIEW_EXTRA_HEADERS }}'),
        'pr-review preflight must receive optional PR_REVIEW_EXTRA_HEADERS from GitHub variables for config fingerprint'
      )
    }
    assert.match(reviewStep, /id: review/)
    assert.match(reviewStep, /steps\.config\.outputs\.configured == 'true'/)
    assert.match(reviewStep, /continue-on-error: true/, 'the model step alone may mask its own crash')
    assert.match(
      namedStep(ci, 'Record review conclusion'),
      /PR_REVIEW_STEP_OUTCOME: \$\{\{ steps\.review\.outcome \}\}/
    )
    const assertNotApplicableIsDerived = text =>
      assert.match(
        namedStep(text, 'Apply review gate'),
        /PR_REVIEW_NOT_APPLICABLE: \$\{\{ needs\.pr-review\.result == 'skipped' && github\.event\.pull_request\.head\.repo\.full_name == github\.repository && github\.head_ref == 'changeset-release\/main' \}\}/,
        'not-applicable must be derived from the review job result and narrowed to same-repo release branch skips, never hardcoded'
      )
    assertNotApplicableIsDerived(ci)
    const derivedNotApplicable =
      "PR_REVIEW_NOT_APPLICABLE: ${{ needs.pr-review.result == 'skipped' && github.event.pull_request.head.repo.full_name == github.repository && github.head_ref == 'changeset-release/main' }}"
    assert.equal(
      ci.split(derivedNotApplicable).length - 1,
      1,
      'the derived not-applicable assignment must exist exactly once'
    )
    // fork 的 review skip 不得落入 not_applicable：skipped 的 required check 会被 GitHub 计为通过，
    // 放宽就是 fail-open。同仓前提与版本分支条件都不可删。
    for (const fragment of [
      'github.event.pull_request.head.repo.full_name == github.repository && ',
      " && github.head_ref == 'changeset-release/main'"
    ]) {
      assert.throws(
        () =>
          assertNotApplicableIsDerived(ci.replace(derivedNotApplicable, derivedNotApplicable.replace(fragment, ''))),
        /never hardcoded/,
        `dropping ${fragment.trim()} from the not-applicable narrowing must fail the assertion`
      )
    }
    for (const pinned of ["PR_REVIEW_NOT_APPLICABLE: 'true'", "PR_REVIEW_NOT_APPLICABLE: 'false'"]) {
      assert.throws(
        () => assertNotApplicableIsDerived(ci.split(derivedNotApplicable).join(pinned)),
        /never hardcoded/,
        'a pinned not-applicable value must be rejected by the assertion itself'
      )
    }

    // 写回 job：已移除冗余 Probe comment permission，reconcile 步骤须在 findings 成功或 issue_comment 时无条件运行。
    assert.ok(
      !reportText.includes('Probe comment permission'),
      'pr-review-report.yml must not keep the redundant Probe comment permission step'
    )
    const assertReportIsUnconditional = text =>
      assert.match(
        namedStep(text, 'Reconcile conclusion comment and statuses'),
        /if: always\(\) && \(steps\.findings\.outcome == 'success' \|\| needs\.resolve-target\.outputs\.trigger_mode == 'issue_comment'\)/,
        'the reconcile step must not depend on the probe succeeding'
      )
    assertReportIsUnconditional(reportText)
    assert.equal(
      namedStep(reportText, 'Reconcile conclusion comment and statuses').split('if: always() && ').length - 1,
      1,
      'the reconcile step must carry exactly one unconditional guard'
    )
    assert.throws(
      () =>
        assertReportIsUnconditional(
          reportText.replace(
            namedStep(reportText, 'Reconcile conclusion comment and statuses'),
            namedStep(reportText, 'Reconcile conclusion comment and statuses').replace(
              'if: always() && ',
              'if: success() && '
            )
          )
        ),
      /the reconcile step must not depend/,
      'a probe-gated reconcile step must be rejected by the assertion itself'
    )
    {
      const guard = parsed['pr-review-report.yml'].jobs['resolve-target'].if
      assert.match(guard, /workflow_run\.conclusion != 'cancelled'/)
      assert.match(guard, /head_branch != 'changeset-release\/main'/)
      assert.match(guard, /startsWith\(github\.event\.comment\.body, '\/pr-review-ack'\)/)
      assert.match(guard, /startsWith\(github\.event\.changes\.body\.from, '\/pr-review-ack'\)/)
    }

    // 没有产物时不能只是安静地绿着：用户在运行页上必须能读到「为什么没有评论」。
    const skippedReport = namedStep(reportText, 'Explain the skipped report')
    assert.match(
      skippedReport,
      /if: always\(\) && .*steps\.findings\.outcome != 'success'/,
      'the no-artifact path must be explained on the run page'
    )
    assert.match(
      skippedReport,
      />> "\$GITHUB_STEP_SUMMARY"/,
      'the explanation must be written to the step summary, not only to the log'
    )
    assert.match(skippedReport, /::notice /, 'the skipped run must also carry a notice annotation')
    assert.match(
      skippedReport,
      /SHOULD_DOWNLOAD:-.*== "false"/,
      'Explain the skipped report must exit cleanly for any resolve-ci-run skip reason, not only head_moved'
    )
    assert.match(
      skippedReport,
      /context='PR review reported'/,
      'unreadable artifact branch must fail-close PR review reported'
    )
    assert.match(
      skippedReport,
      /context='PR review clearance'/,
      'unreadable artifact branch must also fail-close PR review clearance'
    )

    for (const [, reference] of `${ci}\n${reportText}`.matchAll(/\/trusted\/([^\s"']+)/g)) {
      assert.ok(/^(?:pr-review|scripts|\.claude)\//.test(reference), `unexpected trusted path ${reference}`)
    }
    const staged = fs
      .readFileSync(path.join(repoRoot, '.github/actions/stage-pr-review-inputs/action.yml'), 'utf8')
      .match(/for tracked in[\s\S]*?; do/)[0]
    const trustedPrefix = reference =>
      reference.startsWith('pr-review/') || reference.startsWith('scripts/') ? `.github/${reference}` : reference
    for (const [, reference] of `${ci}\n${reportText}`.matchAll(/\/trusted\/([^\s"']+)/g)) {
      assert.ok(
        staged.includes(trustedPrefix(reference)),
        `workflows read ${reference} but stage-pr-review-inputs does not stage it`
      )
    }

    assert.equal(
      parsed['ci.yml'].jobs['pr-review'].continueOnError,
      undefined,
      'the review job must expose preflight and conclusion-write failures; only the model step may mask its own crash'
    )
    assert.equal(
      parsed['ci.yml'].jobs['pr-review-gate'].continueOnError,
      undefined,
      'the gate must be able to redden the run'
    )
    assert.equal(parsed['ci.yml'].stepContinueOnError['Apply review gate'], undefined)
    assert.equal(parsed['ci.yml'].steps['Apply review gate'], undefined, 'the gate step must run unconditionally')
    assert.equal(parsed['ci.yml'].stepContinueOnError['Record review conclusion'], undefined)
    // 直调两段式审查单轮上限 10 分钟（配合 120s 流式空闲超时防僵死），45 分钟兜住两轮各重试 1 次（4×10 分钟）及 setup/落结论开销。
    assert.match(workflowJob(ci, 'pr-review'), /timeout-minutes: 45/)
    assert.match(
      workflowJob(ci, 'pr-review-gate'),
      /timeout-minutes: 10/,
      'the gate does no model work and stays short'
    )
    assert.match(workflowJob(ci, 'pr-review'), /uses: \.\/\.github\/actions\/stage-pr-review-inputs/)
    assert.ok(
      !/persist-credentials: 'true'|git push/.test(workflowJob(ci, 'pr-review')),
      'the review leg must stay write-free'
    )

    // 空壳结论必须让审查 job 一起变红：否则 --failed 只重跑 gate，拿同一份空 artifact 再红一次。
    const emptyGuard = namedStep(ci, 'Reject empty review output')
    assert.match(emptyGuard, /if: \$\{\{ always\(\) &&/, 'the guard must run even when the model step fails')
    assert.match(emptyGuard, /steps\.reuse\.outputs\.reused != 'true'/, 'a reused conclusion is not re-judged here')
    assert.match(
      emptyGuard,
      /steps\.incremental\.outputs\.reused != 'true'/,
      'a zero-diff incremental reuse conclusion must skip the empty output check'
    )
    assert.match(emptyGuard, /node \.github\/scripts\/check-review-output\.mjs/)
    assert.match(
      emptyGuard,
      /hashFiles\('\.github\/scripts\/check-review-output\.mjs'\) != ''/,
      'a PR head that predates the workspace script must skip the guard instead of failing on module import'
    )
    assert.ok(!/continue-on-error/.test(emptyGuard), 'the guard must be able to fail the review job')
    assert.match(
      namedStep(ci, 'Upload review findings'),
      /overwrite: true/,
      'a --failed rerun must be able to replace the same-named artifact'
    )

    // Layer 1 零增量短路复用：prepare-incremental 接收 prior_run_id，review 与 emptyGuard 同时尊重 incremental reuse。
    const incrementalStep = namedStep(ci, 'Prepare incremental review')
    assert.match(
      incrementalStep,
      /PR_REVIEW_PRIOR_RUN_ID: \$\{\{ steps\.prior\.outputs\.prior_run_id \}\}/,
      'prepare-incremental needs prior_run_id so zero-diff reuse records reused_from'
    )
    assert.match(
      reviewStep,
      /steps\.reuse\.outputs\.reused != 'true'/,
      'same-head reuse guard must stay on the model step'
    )
    assert.match(
      reviewStep,
      /steps\.incremental\.outputs\.reused != 'true'/,
      'zero-diff incremental reuse must skip the model invocation'
    )
    assert.match(
      namedStep(ci, 'Record review conclusion'),
      /PR_REVIEW_PRIOR_RUN_ID: \$\{\{ steps\.prior\.outputs\.prior_run_id \}\}/
    )

    // B1 预注入：Prepare review range 必须在 stage-pr-review-inputs 之后、Review pull request 之前运行，
    // 且模型步骤读取的 prompt-file 必须与 trustedPromptPath() 同源，否则 prepare 注入到 staged prompt 的内容不会被模型读到。
    const reviewJobText = workflowJob(ci, 'pr-review')
    const stageIndex = reviewJobText.indexOf('uses: ./.github/actions/stage-pr-review-inputs')
    const prepareIndex = reviewJobText.indexOf('- name: Prepare review range')
    const execIndex = reviewJobText.indexOf('- name: Review pull request')
    assert.ok(
      stageIndex !== -1 && prepareIndex > stageIndex && execIndex > prepareIndex,
      'Prepare review range must run after stage-pr-review-inputs and before Review pull request'
    )
    assert.match(
      namedStep(reviewJobText, 'Prepare review range'),
      /node "\$RUNNER_TEMP\/trusted\/scripts\/pr-review\.mjs" prepare/
    )
    // 直调引擎的可信 prompt / turn1 schema 必须存在并由 stage-pr-review-inputs 固定到 PR base。
    const stageActionText = fs.readFileSync(
      path.join(repoRoot, '.github/actions/stage-pr-review-inputs/action.yml'),
      'utf8'
    )
    assert.ok(
      stageActionText.includes('.github/pr-review/prompts/review-direct.md') &&
        stageActionText.includes('.github/pr-review/schemas/review-turn1.schema.json') &&
        stageActionText.includes('.github/scripts/lib/pr-direct-review.mjs'),
      'stage-pr-review-inputs must pin direct review prompt, turn1 schema, and engine library'
    )
    assert.ok(
      fs.existsSync(path.join(repoRoot, '.github/pr-review/prompts/review-direct.md')) &&
        fs.existsSync(path.join(repoRoot, '.github/pr-review/schemas/review-turn1.schema.json')),
      'direct review prompt and turn1 schema must exist in repository'
    )
    assert.equal(
      fs.existsSync(path.join(repoRoot, '.github/pr-review/prompts/review.md')),
      false,
      'legacy CLI review.md prompt must be removed'
    )
    assert.match(
      reviewJobText,
      /permissions:[\s\S]*?issues: read/,
      'pr-review job must declare read-only issues: read permission for same-repo spec lookup'
    )
    assert.ok(
      !/GH_TOKEN:/u.test(namedStep(reviewJobText, 'Prepare review range')),
      'Prepare review range must remain local-only without GH_TOKEN'
    )
    assert.match(
      reviewStep,
      /GH_TOKEN: \$\{\{ github\.token \}\}/,
      'Review pull request (run) step must receive step-level GH_TOKEN'
    )

    // 全仓零 pull_request_target（2026-12-02 起公共仓默认拦截）与单高权入口不变量。
    for (const [wfName, wfContent] of Object.entries(workflowText)) {
      assert.ok(!/^\s*pull_request_target:/mu.test(wfContent), `${wfName} must not use pull_request_target trigger`)
    }
    assert.ok(
      !/PR_QUEUE_APP_/u.test(workflowText['pr-review-report.yml']),
      'pr-review-report.yml must never reference PR_QUEUE_APP_* secrets'
    )

    // Layer 2A 自动合并状态收敛与单头自动推进队列：双 job 并发隔离、双 token 职责分离、默认分支 checkout、SHA 钉死的 App token。
    const queueText = workflowText['pr-auto-update-queue.yml']
    const queue = parsed['pr-auto-update-queue.yml']
    assert.deepEqual(queue.triggers.map(item => item.on).sort(compareStrings), [
      'push',
      'workflow_dispatch',
      'workflow_run'
    ])
    assert.deepEqual(queue.triggers.find(item => item.on === 'workflow_run')?.types, ['completed'])
    // 白名单唯一定义与 workflow_run.workflows 双向同步 + 全仓 PR workflow 并集断言（ADR-0011）。
    const extractWorkflowDisplayName = text =>
      text
        .match(/^name:\s*(.+)$/mu)?.[1]
        ?.trim()
        .replace(/^['"]|['"]$/gu, '') ?? ''
    const expectedTriggerNames = AUTO_MERGE_TRIGGER_WORKFLOW_PATHS.map(relPath => {
      const fullPath = path.join(repoRoot, relPath)
      assert.ok(fs.existsSync(fullPath), `allowlisted trigger workflow must exist: ${relPath}`)
      const name = extractWorkflowDisplayName(fs.readFileSync(fullPath, 'utf8'))
      assert.ok(name, `allowlisted trigger workflow must declare a top-level name: ${relPath}`)
      return name
    })
    const wfRunMatch = queueText.match(/workflow_run:\n {4}workflows:\s*\[([^\]]+)\]\n {4}types:\s*\[completed\]/u)
    assert.ok(wfRunMatch, 'pr-auto-update-queue.yml must declare workflow_run.workflows and types: [completed]')
    const actualTriggerNames = wfRunMatch[1]
      .split(',')
      .map(entry => entry.trim().replace(/^['"]|['"]$/gu, ''))
      .filter(Boolean)
    assert.deepEqual(
      [...actualTriggerNames].sort(compareStrings),
      [...expectedTriggerNames].sort(compareStrings),
      'workflow_run.workflows must exactly match AUTO_MERGE_TRIGGER_WORKFLOW_PATHS display names'
    )

    // 并集断言（直接按文本正则判定，覆盖 flow 写法 on: [push, pull_request]）：
    // 任何含 pull_request 触发且 types 非仅 closed 的 workflow 都必须纳入 AUTO_MERGE_TRIGGER_WORKFLOW_PATHS。
    const triggersNonClosedPullRequest = text => {
      const onBlockMatch = text.match(/^on:(?:[ \t]*([^\n]*))?\n((?:(?:[ \t]+.*)?\n)*)/mu)
      const inlineOn = (onBlockMatch?.[1] ?? '').trim()
      if (inlineOn) {
        return /\bpull_request\b/u.test(inlineOn)
      }
      const onBody = onBlockMatch?.[2] ?? ''
      const prSectionMatch = onBody.match(/^ {2}pull_request:[ \t]*(?:\n((?:(?: {4}.*|[ \t]*)\n)*))?/mu)
      if (!prSectionMatch) return false
      const prBody = prSectionMatch[1] ?? ''
      const flowTypes = prBody.match(/^ {4}types:\s*\[([^\]]*)\]/mu)
      if (flowTypes) {
        const types = flowTypes[1]
          .split(',')
          .map(item => item.trim().replace(/^['"]|['"]$/gu, ''))
          .filter(Boolean)
        return !(types.length > 0 && types.every(type => type === 'closed'))
      }
      const blockTypes = prBody.match(/^ {4}types:\s*\n((?: {6}- [^\n]+\n)+)/mu)
      if (blockTypes) {
        const types = [...blockTypes[1].matchAll(/^ {6}- ([^\n]+)$/gmu)].map(m =>
          m[1].trim().replace(/^['"]|['"]$/gu, '')
        )
        return !(types.length > 0 && types.every(type => type === 'closed'))
      }
      return true
    }
    assert.equal(triggersNonClosedPullRequest('name: Flow\non: [push, pull_request]\njobs:\n  a: {}\n'), true)
    assert.equal(
      triggersNonClosedPullRequest('name: Closed\non:\n  pull_request:\n    types: [closed]\njobs:\n  a: {}\n'),
      false
    )
    for (const [file, text] of Object.entries(workflowText)) {
      if (!triggersNonClosedPullRequest(text)) continue
      const relPath = `.github/workflows/${file}`
      assert.ok(
        AUTO_MERGE_TRIGGER_WORKFLOW_PATHS.includes(relPath),
        `${relPath} triggers on non-closed pull_request and must be in AUTO_MERGE_TRIGGER_WORKFLOW_PATHS`
      )
    }

    assert.deepEqual(queue.permissions, { contents: 'read', 'pull-requests': 'read', actions: 'read' })
    assert.ok(!/^concurrency:/mu.test(queueText), 'pr-auto-update-queue.yml must scope concurrency at job level')

    const reconcileJob = queue.jobs['reconcile-auto-merge']
    assert.ok(reconcileJob, 'reconcile-auto-merge job must exist')
    assert.deepEqual(reconcileJob.permissions, {}, 'reconcile-auto-merge must not elevate workflow token permissions')
    assert.equal(
      reconcileJob.if,
      "${{ github.event_name == 'workflow_run' && github.event.workflow_run.event == 'pull_request' && github.event.workflow_run.head_repository.full_name == github.repository && github.event.workflow_run.head_branch != 'changeset-release/main' && !(github.event.workflow_run.path == '.github/workflows/ci.yml' && (github.event.workflow_run.conclusion == 'cancelled' || github.event.workflow_run.conclusion == 'skipped')) }}",
      'reconcile-auto-merge must filter ci.yml cancelled/skipped while preserving wails-verify/backend-verify cancelled reporting'
    )
    const reconcileJobText = workflowJob(queueText, 'reconcile-auto-merge')
    assert.match(
      reconcileJobText,
      /group: pr-auto-merge-\$\{\{ github\.event\.workflow_run\.head_branch \}\}\n {6}cancel-in-progress: false/
    )
    const resolveStepText = namedStep(reconcileJobText, 'Resolve latest CI run for PR head')
    assert.match(resolveStepText, /PR_QUEUE_TRIGGER_PATH: \$\{\{ github\.event\.workflow_run\.path \}\}/)
    assert.match(reconcileJobText, /outputs:\n {6}reconcile_action: \$\{\{ steps\.reconcile\.outputs\.action \}\}/)
    const reconcileStepText = namedStep(reconcileJobText, 'Reconcile PR auto-merge state')
    assert.match(reconcileStepText, /id: reconcile/)
    assert.match(reconcileStepText, /PR_QUEUE_READ_TOKEN: \$\{\{ github\.token \}\}/)
    assert.match(reconcileStepText, /PR_QUEUE_TRIGGER_PATH: \$\{\{ github\.event\.workflow_run\.path \}\}/)
    assert.match(reconcileStepText, /PR_QUEUE_TRIGGER_RUN_ID: \$\{\{ github\.event\.workflow_run\.id \}\}/)
    assert.match(reconcileStepText, /PR_QUEUE_TRIGGER_CONCLUSION: \$\{\{ github\.event\.workflow_run\.conclusion \}\}/)
    assert.match(
      namedStep(reconcileJobText, 'Download review findings'),
      /name: pr-review-findings[\s\S]*?path: \$\{\{ runner\.temp \}\}\/pr-review/
    )
    assert.ok(
      !reconcileJobText.includes('codex-review-findings'),
      'reconcile-auto-merge must not retain legacy findings download'
    )

    const queueJob = queue.jobs['advance-queue']
    assert.ok(queueJob, 'advance-queue job must exist')
    assert.deepEqual(queueJob.permissions, {}, 'advance-queue must not elevate workflow token permissions')
    // 当 ci.yml 以 cancelled 结束时，reconcile-auto-merge 被跳过（outputs.reconcile_action 为空），
    // 但 advance-queue 通过 always() 与 conclusion != 'skipped' 仍须运行，防止队头 PR 关闭/转 Draft/手动取消后队列饥饿；
    // 当 reconcile_action == RECONCILE_ACTION_MERGED_CLEAN_PR 时，原子 squash 由 GitHub App token 触发 push: main 推进队列，无需在本 run 重复跑 advance-queue。
    assert.equal(
      queueJob.if,
      `\${{ always() && (github.event_name == 'push' || github.event_name == 'workflow_dispatch' || (github.event_name == 'workflow_run' && github.event.workflow_run.event == 'pull_request' && github.event.workflow_run.head_repository.full_name == github.repository && needs.reconcile-auto-merge.outputs.reconcile_action != '${RECONCILE_ACTION_MERGED_CLEAN_PR}' && ((github.event.workflow_run.path == '.github/workflows/ci.yml' && github.event.workflow_run.conclusion != 'skipped') || needs.reconcile-auto-merge.outputs.reconcile_action == 'enabled_auto_merge'))) }}`,
      'advance-queue must skip ci.yml skipped and merged_clean_pr while still running on ci.yml cancelled when reconcile-auto-merge is skipped'
    )
    const queueJobText = workflowJob(queueText, 'advance-queue')
    assert.match(queueJobText, /group: pr-auto-update-queue\n {6}cancel-in-progress: false/)

    for (const [jobName, jobText] of [
      ['reconcile-auto-merge', reconcileJobText],
      ['advance-queue', queueJobText]
    ]) {
      const checkoutMatch = jobText.match(/- uses: actions\/checkout@v7\n([\s\S]*?)(?=\n {6}- |\n*$)/)
      assert.ok(checkoutMatch, `${jobName} must check out default branch via actions/checkout@v7`)
      assert.ok(!/^\s+ref:/mu.test(checkoutMatch[0]), `${jobName} checkout must not pin PR head ref`)
      assert.ok(
        !/pull_request\.head|FETCH_HEAD/u.test(jobText.slice(jobText.indexOf('    steps:'))),
        `${jobName} steps must never check out PR head`
      )
      assert.match(
        jobText,
        /actions\/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc/,
        `${jobName} GitHub App token action must stay pinned to exact commit SHA`
      )
      assert.match(jobText, /permission-contents: write/)
      assert.match(jobText, /permission-pull-requests: write/)
      assert.match(jobText, /PR_QUEUE_APP_ID: \$\{\{ secrets\.PR_QUEUE_APP_ID \}\}/)
      assert.match(jobText, /PR_QUEUE_APP_PRIVATE_KEY: \$\{\{ secrets\.PR_QUEUE_APP_PRIVATE_KEY \}\}/)
      assert.match(jobText, /GH_TOKEN: \$\{\{ steps\.app_token\.outputs\.token \}\}/)
    }
  }

  const version = workflowText['changeset-version.yml']
  assert.match(
    version,
    /uses: changesets\/action@ae32849d5ba541f9ae29e40e22a623bc13562f51(?: # v2\.\d+\.\d+)?\n/,
    'changeset-version.yml must pin changesets/action to exact 40-char commit SHA'
  )
  assert.ok(!version.includes('cache-seed'), 'the extra main cache-seed job must stay removed')
  assert.ok(!version.includes('actions/cache@'), 'versioning must not add a replacement cache-seed job')
  const versionJobText = workflowJob(version, 'version')
  assert.ok(versionJobText.includes('ref: main'))
  assert.ok(versionJobText.includes('persist-credentials: false'))
  assert.match(versionJobText, /queue: max/)
  assert.match(
    versionJobText,
    /actions\/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc/,
    'changeset-version.yml GitHub App token action must stay pinned to exact commit SHA'
  )
  assert.match(versionJobText, /PR_QUEUE_APP_ID: \$\{\{ secrets\.PR_QUEUE_APP_ID \}\}/)
  assert.match(versionJobText, /PR_QUEUE_APP_PRIVATE_KEY: \$\{\{ secrets\.PR_QUEUE_APP_PRIVATE_KEY \}\}/)
  assert.match(versionJobText, /permission-contents: write/)
  assert.match(versionJobText, /permission-pull-requests: write/)
  assert.match(
    versionJobText,
    /github-token: \$\{\{ steps\.app_token\.outputs\.token \|\| secrets\.GITHUB_TOKEN \}\}/,
    'changeset-version.yml must prefer GitHub App token and fall back to GITHUB_TOKEN'
  )

  const expectedPrepareGuard = `github.event.pull_request.merged == true && github.event.pull_request.head.ref == '${RELEASE_BRANCH}'`
  const expectedSameRepoPrepareGuard = `${expectedPrepareGuard} && github.event.pull_request.head.repo.full_name == github.repository`
  function assertPrepareGuard(text, file, expected = expectedSameRepoPrepareGuard) {
    assert.equal(
      parseWorkflow(text).jobs.prepare.if,
      expected,
      `${file} must publish only merged same-repo version PRs`
    )
  }
  for (const [file, jobId, expected] of [
    ['npm-publish.yml', 'prepare', expectedSameRepoPrepareGuard],
    ['wails-release.yml', 'prepare', expectedSameRepoPrepareGuard]
  ]) {
    const workflow = parsed[file]
    const trigger = workflow.triggers.find(item => item.on === 'pull_request')
    assert.deepEqual(trigger.types, ['closed'])
    assertPrepareGuard(workflowText[file], file, expected)
    assert.notEqual(workflow.jobs[jobId].permissions.contents, 'write', `${file} prepare must not receive write access`)
  }
  assert.throws(() =>
    assertPrepareGuard(
      workflowText['npm-publish.yml'].replace(expectedSameRepoPrepareGuard, `${expectedSameRepoPrepareGuard} || true`),
      'npm-publish.yml'
    )
  )

  const npmText = workflowText['npm-publish.yml']
  assert.deepEqual(parsed['npm-publish.yml'].jobs.publish.needs, ['prepare'])
  assert.equal(parsed['npm-publish.yml'].jobs.publish.if, "needs.prepare.outputs.should-publish == 'true'")
  assert.deepEqual(parsed['npm-publish.yml'].jobs['release-notes'].needs, ['prepare', 'publish'])
  const expectedNotesGuard = "needs.prepare.outputs.should-publish == 'true' && needs.publish.result == 'success'"
  assert.equal(parsed['npm-publish.yml'].jobs['release-notes'].if, expectedNotesGuard)
  assert.ok(workflowJob(npmText, 'prepare').includes('package-releases: ${{ steps.release.outputs.package-releases }}'))
  assert.ok(
    workflowJob(npmText, 'release-notes').includes('PACKAGE_RELEASES: ${{ needs.prepare.outputs.package-releases }}')
  )
  assert.ok(workflowJob(npmText, 'release-notes').includes('MERGE_SHA: ${{ needs.prepare.outputs.merge-sha }}'))
  assert.ok(workflowJob(npmText, 'release-notes').includes("needs.publish.result == 'success'"))
  assert.ok(!/receipt|run_attempt|GITHUB_RUN_ID|PUBLISH_RESULT|RECEIPT_PATH/i.test(npmText))
  assert.ok(!fs.existsSync(path.join(repoRoot, '.github/scripts/npm-release-receipt.mjs')))
  assert.ok(!fs.existsSync(path.join(repoRoot, '.github/scripts/npm-release-receipt.test.mjs')))
  assert.deepEqual(parsed['npm-publish.yml'].jobs['release-notes'].permissions, { contents: 'write' })
  assert.deepEqual(parsed['npm-publish.yml'].jobs.publish.permissions, { contents: 'read', 'id-token': 'write' })
  assert.deepEqual(
    parsed['npm-publish.yml'].permissions,
    { contents: 'read' },
    'npm-publish.yml top-level permissions must remain read-only (id-token: write scoped to publish job)'
  )
  assert.throws(() =>
    assert.equal(
      parseWorkflow(npmText.replace(expectedNotesGuard, `${expectedNotesGuard} || true`)).jobs['release-notes'].if,
      expectedNotesGuard
    )
  )
  assertCheckoutRef(npmText, 'prepare', '${{ github.event.pull_request.merge_commit_sha }}')
  assertCheckoutRef(npmText, 'publish', '${{ needs.prepare.outputs.merge-sha }}')
  assertCheckoutRef(npmText, 'release-notes', '${{ needs.prepare.outputs.merge-sha }}')
  assert.throws(() =>
    assertCheckoutRef(
      npmText.replace('ref: ${{ needs.prepare.outputs.merge-sha }}', 'ref: main'),
      'publish',
      '${{ needs.prepare.outputs.merge-sha }}'
    )
  )

  const wailsText = workflowText['wails-release.yml']
  assert.deepEqual(parsed['wails-release.yml'].jobs['build-linux'].needs, ['prepare'])
  assert.deepEqual(parsed['wails-release.yml'].jobs.build.needs, ['prepare', 'build-linux'])
  assert.deepEqual(parsed['wails-release.yml'].jobs.publish.needs, ['prepare', 'build-linux', 'build'])
  assert.equal(parsed['wails-release.yml'].jobs['build-linux'].if, "needs.prepare.outputs.should-release == 'true'")
  assert.equal(parsed['wails-release.yml'].jobs.build.if, "needs.prepare.outputs.should-release == 'true'")
  assert.equal(parsed['wails-release.yml'].jobs.publish.if, "needs.prepare.outputs.should-release == 'true'")
  assert.deepEqual(parsed['wails-release.yml'].jobs.publish.permissions, { contents: 'write' })
  assert.deepEqual(parsed['wails-release.yml'].permissions, { contents: 'read' })
  assert.ok(
    workflowJob(wailsText, 'prepare').includes('node apps/interweave/scripts/sync-extension-versions.mjs --check')
  )
  assert.ok(workflowJob(wailsText, 'prepare').includes('node .github/scripts/publish-wails-release.mjs inspect'))
  assert.ok(workflowJob(wailsText, 'publish').includes('node .github/scripts/publish-wails-release.mjs'))
  assert.ok(!/GITHUB_RUN_ID|ownership marker|createDraft|deleteDraft|uploadAssets|receipt|skip-build/i.test(wailsText))
  assertCheckoutRef(wailsText, 'prepare', '${{ github.event.pull_request.merge_commit_sha }}')
  assertCheckoutRef(wailsText, 'build-linux', '${{ needs.prepare.outputs.merge-sha }}')
  assertCheckoutRef(wailsText, 'build', '${{ needs.prepare.outputs.merge-sha }}')
  assertCheckoutRef(wailsText, 'publish', '${{ needs.prepare.outputs.merge-sha }}')
  assert.throws(() =>
    assert.ok(
      workflowJob(wailsText, 'publish')
        .replace('ref: ${{ needs.prepare.outputs.merge-sha }}', 'ref: main')
        .includes('ref: ${{ needs.prepare.outputs.merge-sha }}')
    )
  )
  const backendText = workflowText['backend-images.yml']
  const backendTrigger = parsed['backend-images.yml'].triggers.find(item => item.on === 'pull_request')
  assert.deepEqual(backendTrigger.types, ['closed'])
  const expectedBackendPrepareGuard = `${expectedPrepareGuard} && github.event.pull_request.head.repo.full_name == github.repository`
  assert.equal(
    parsed['backend-images.yml'].jobs.prepare.if,
    expectedBackendPrepareGuard,
    'backend-images.yml must publish only merged same-repo version PRs'
  )
  assert.notEqual(
    parsed['backend-images.yml'].jobs.prepare.permissions.contents,
    'write',
    'backend-images.yml prepare must not receive write access'
  )
  assert.deepEqual(parsed['backend-images.yml'].jobs.publish.needs, ['prepare'])
  assert.equal(parsed['backend-images.yml'].jobs.publish.if, "needs.prepare.outputs.has-services == 'true'")
  assert.deepEqual(parsed['backend-images.yml'].jobs.publish.permissions, { contents: 'write', packages: 'write' })
  assert.deepEqual(parsed['backend-images.yml'].permissions, { contents: 'read' })
  assertCheckoutRef(backendText, 'prepare', '${{ github.event.pull_request.merge_commit_sha }}')
  assertCheckoutRef(backendText, 'publish', '${{ needs.prepare.outputs.merge-sha }}')
  assert.ok(workflowJob(backendText, 'publish').includes('node .github/scripts/publish-backend-release.mjs publish'))

  assert.deepEqual(
    parsed['backend-deploy.yml'].triggers.map(trigger => trigger.on),
    ['workflow_dispatch']
  )
  assert.deepEqual(parsed['backend-deploy.yml'].permissions, { contents: 'read' })

  // 部署链路激活后的硬契约：production 环境、main 守卫、统一经 deploy-runner.sh、新输入。
  const backendDeployText = workflowText['backend-deploy.yml']
  const backendDeployJob = workflowJob(backendDeployText, 'deploy')
  assert.match(
    backendDeployJob,
    /^ {4}environment: production$/m,
    'backend-deploy.yml deploy job must run in the production environment'
  )
  assert.ok(
    backendDeployJob.includes('Enforce main branch deployment guard'),
    'backend-deploy.yml must keep the main branch guard step'
  )
  assert.ok(
    backendDeployJob.includes('bash deploy/scripts/deploy-runner.sh'),
    'backend-deploy.yml must deploy through deploy/scripts/deploy-runner.sh'
  )
  assert.doesNotMatch(
    backendDeployJob,
    /(^|\n)\s*(ssh|rsync)\s/,
    'backend-deploy.yml must not inline ssh/rsync logic; deploy-runner.sh owns the transport'
  )
  for (const input of ['dry_run', 'smoke_url', 'skip_config_sync']) {
    assert.match(
      backendDeployText,
      new RegExp(`^ {6}${input}:\\s*$`, 'm'),
      `backend-deploy.yml must expose the ${input} workflow_dispatch input`
    )
  }
  assert.doesNotMatch(
    backendDeployText,
    /placeholder|Uncomment the steps below/i,
    'backend-deploy.yml must not fall back to the placeholder deployment'
  )
  assert.ok(
    backendDeployJob.includes('echo "dry-run=${INPUT_DRY_RUN}" >> "$GITHUB_OUTPUT"'),
    'backend-deploy.yml plan step must resolve the dry_run input into an output'
  )
  assert.ok(
    backendDeployJob.includes('DRY_RUN: ${{ steps.plan.outputs.dry-run }}'),
    'backend-deploy.yml deploy step must consume the dry-run output'
  )
  assert.ok(
    backendDeployJob.includes('bash .github/scripts/normalize-smoke-url.sh'),
    'backend-deploy.yml plan step must normalize smoke_url through the tested script'
  )
  assert.ok(!backendDeployJob.includes('s#/*$#'), 'backend-deploy.yml must not inline sed expressions for smoke_url')

  assert.ok(!/cache-seed|receipt/i.test(workflowText['changeset-version.yml']))
}

// Every step output reference must resolve to an id declared in the same job.
for (const [file, workflow] of Object.entries(parsed)) {
  for (const [step, expression] of Object.entries(workflow.steps)) {
    if (/steps\.[a-zA-Z0-9_-]+\.(?:outcome|conclusion)\b/.test(expression)) {
      assert.match(
        expression,
        /\b(?:always|failure|cancelled|success)\(\)/,
        `${file}:${step} must use a status function`
      )
    }
  }
  for (const job of Object.keys(workflow.jobs)) {
    const block = workflowJob(workflowText[file], job)
    for (const reference of block.matchAll(/\bsteps\.([a-zA-Z0-9_-]+)\./g)) {
      assert.ok(
        workflow.stepIdsByJob[job].includes(reference[1]),
        `${file}:${job} references steps.${reference[1]} without declaring it in that job`
      )
    }
  }
}

// The native verification trigger is derived from the frontend's transitive workspace dependency closure.
{
  const trigger = parsed['wails-verify.yml'].triggers.find(item => item.on === 'pull_request')
  assert.ok(trigger.paths.includes('apps/interweave/**'), 'Wails verification must trigger for apps/interweave/**')
  assert.ok(
    !trigger.paths.some(pattern => pattern.startsWith('packages/')),
    'Wails verification must not pull upstream packages/* into PR native build triggers'
  )
  for (const skippedPath of [
    'apps/interweave/frontend/src/App.vue',
    'apps/interweave/frontend/public/favicon.ico',
    'packages/web-ui/src/components/button/index.ts',
    'packages/js-kit/src/index.ts',
    'packages/monorepo-kit/src/vite/ports.ts',
    'packages/monorepo-kit/src/turbo/turbo-inputs.ts'
  ]) {
    assert.equal(
      matchesWorkflowTriggerPaths(skippedPath, trigger.paths),
      false,
      `pure frontend or upstream package change ${skippedPath} must not trigger wails-verify.yml`
    )
  }
  for (const triggeredPath of [
    'apps/interweave/main.go',
    'apps/interweave/web_preview_newwindow_darwin.m',
    'apps/interweave/web_preview_newwindow_linux.c',
    'apps/interweave/package.json',
    'apps/interweave/build/config.yml',
    'apps/interweave/frontend/package.json',
    'apps/interweave/frontend/turbo.json',
    'apps/interweave/frontend/vite.config.ts',
    'apps/interweave/frontend/bindings/index.ts'
  ]) {
    assert.equal(
      matchesWorkflowTriggerPaths(triggeredPath, trigger.paths),
      true,
      `native/build/release change ${triggeredPath} must still trigger wails-verify.yml`
    )
  }

  // wails-verify.yml 轻量语义门禁：metadata 输出 should_build、build-linux 与 build 均按 != 'false' fail-closed 门控，
  // 且 resolve-wails-verify.mjs 及其全部本地相对导入模块都必须位于正向触发路径内。
  {
    const wailsWf = parsed['wails-verify.yml']
    const wailsText = workflowText['wails-verify.yml']
    assert.deepEqual(wailsWf.jobs['build-linux'].needs, ['metadata'])
    assert.equal(
      wailsWf.jobs['build-linux'].if,
      "${{ needs.metadata.outputs.should_build != 'false' }}",
      'wails-verify.yml build-linux job must fail-closed on metadata should_build output'
    )
    assert.deepEqual(wailsWf.jobs.build.needs, ['metadata', 'build-linux'])
    assert.equal(
      wailsWf.jobs.build.if,
      "${{ needs.metadata.outputs.should_build != 'false' }}",
      'wails-verify.yml build job must fail-closed on metadata should_build output'
    )
    const metaJobText = workflowJob(wailsText, 'metadata')
    assert.ok(
      metaJobText.includes('node apps/interweave/scripts/sync-extension-versions.mjs --check'),
      'wails-verify.yml metadata must check extension manifest versions once'
    )
    assert.match(
      metaJobText,
      /outputs:\n {6}should_build: \$\{\{ steps\.scope\.outputs\.should_build \}\}/,
      'wails-verify.yml metadata job must expose should_build from steps.scope'
    )
    const scopeStepText = namedStep(metaJobText, 'Resolve Wails build scope')
    assert.match(scopeStepText, /id: scope/)
    assert.match(scopeStepText, /PR_BASE_SHA: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/)
    assert.match(scopeStepText, /PR_HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/)
    assert.match(scopeStepText, /PR_HEAD_REF: \$\{\{ github\.event\.pull_request\.head\.ref \}\}/)
    assert.match(scopeStepText, /run: node \.github\/scripts\/resolve-wails-verify\.mjs/)

    const collectLocalImports = (entryRel, visited = new Set()) => {
      if (visited.has(entryRel)) return visited
      visited.add(entryRel)
      const fullPath = path.join(repoRoot, entryRel)
      const source = fs.readFileSync(fullPath, 'utf8')
      for (const match of source.matchAll(/\bfrom\s+['"](\.{1,2}\/[^'"]+)['"]/gu)) {
        const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(entryRel), match[1]))
        collectLocalImports(resolved, visited)
      }
      return visited
    }
    const gateModules = collectLocalImports('.github/scripts/resolve-wails-verify.mjs')
    for (const relModule of gateModules) {
      assert.ok(
        trigger.paths.includes(relModule),
        `wails-verify.yml pull_request.paths must include semantic gate module ${relModule}`
      )
    }
  }

  // 全局非构建排除必须位于全部正向路径之后，防止后续正向规则重新吞回被排除的文档与单测。
  const lastPositiveIndex = trigger.paths.findLastIndex(pattern => !pattern.startsWith('!'))
  assert.notEqual(lastPositiveIndex, -1, 'wails-verify.yml must declare positive trigger paths')
  for (const exclusion of WAILS_VERIFY_NON_BUILD_EXCLUSIONS) {
    const index = trigger.paths.indexOf(exclusion)
    assert.ok(
      index > lastPositiveIndex,
      `wails-verify.yml must place global non-build exclusion ${exclusion} after all positive paths`
    )
  }

  for (const ignoredFile of [
    'apps/interweave/AGENTS.md',
    'apps/interweave/README.md',
    'apps/interweave/CHANGELOG.md',
    'apps/interweave/frontend/src/App.spec.ts',
    'apps/interweave/frontend/src/__tests__/app.spec.ts',
    'apps/interweave/backend/library/core/ingest_test.go',
    'packages/web-ui/docs/button.md',
    'packages/web-ui/AGENTS.md',
    'packages/web-ui/src/components/drawer/__tests__/full.browser.spec.ts',
    'packages/web-ui/src/components/button/button.spec.tsx',
    'packages/js-kit/src/result.test.ts',
    'packages/browser-kit/src/dom.spec.mjs'
  ]) {
    assert.equal(
      matchesWorkflowTriggerPaths(ignoredFile, trigger.paths),
      false,
      `non-build file ${ignoredFile} must not trigger wails-verify.yml`
    )
  }

  for (const requiredFile of [
    'apps/interweave/main_test.go',
    'apps/interweave/main_prod_test.go',
    'apps/interweave/backend/library/core/ingest.go'
  ]) {
    assert.equal(
      matchesWorkflowTriggerPaths(requiredFile, trigger.paths),
      true,
      `build-or-native-test file ${requiredFile} must still trigger wails-verify.yml`
    )
  }

  // Turbo 构建输入排除与重型验证 workflow 的文档/JS 单测排除保持同源。
  for (const turboConfigRel of ['turbo.json', 'apps/interweave/frontend/turbo.json']) {
    const turboConfig = JSON.parse(fs.readFileSync(path.join(repoRoot, turboConfigRel), 'utf8'))
    const buildInputs = turboConfig.tasks?.build?.inputs ?? []
    for (const exclusion of TURBO_BUILD_NON_INPUT_EXCLUSIONS) {
      assert.ok(
        buildInputs.includes(exclusion),
        `${turboConfigRel} tasks.build.inputs must include shared non-build exclusion ${exclusion}`
      )
    }
  }

  // backend-verify.yml 触发面、resolve 过滤脚本与各服务 .dockerignore 保持同源非构建排除。
  const backendTrigger = parsed['backend-verify.yml'].triggers.find(item => item.on === 'pull_request')
  const backendLastPositive = backendTrigger.paths.findLastIndex(pattern => !pattern.startsWith('!'))
  assert.notEqual(backendLastPositive, -1, 'backend-verify.yml must declare positive trigger paths')
  for (const exclusion of BACKEND_VERIFY_NON_BUILD_EXCLUSIONS) {
    const index = backendTrigger.paths.indexOf(exclusion)
    assert.ok(
      index > backendLastPositive,
      `backend-verify.yml must place global non-build exclusion ${exclusion} after all positive paths`
    )
  }
  for (const ignoredBackendFile of [
    'apps/user-server/README.md',
    'apps/user-server/AGENTS.md',
    'apps/analytics-server/CHANGELOG.md',
    'apps/user-server/internal/auth/service_test.go',
    'apps/analytics-server/cmd/server/main_test.go',
    'deploy/README.md'
  ]) {
    assert.equal(
      matchesWorkflowTriggerPaths(ignoredBackendFile, backendTrigger.paths),
      false,
      `non-build backend file ${ignoredBackendFile} must not trigger backend-verify.yml`
    )
  }
  for (const requiredBackendFile of [
    'apps/user-server/cmd/server/main.go',
    'apps/analytics-server/Dockerfile',
    'apps/user-server/go.mod',
    'deploy/compose.yaml',
    'deploy/.env.example',
    '.mise.toml'
  ]) {
    assert.equal(
      matchesWorkflowTriggerPaths(requiredBackendFile, backendTrigger.paths),
      true,
      `build-affecting backend file ${requiredBackendFile} must still trigger backend-verify.yml`
    )
  }
  const backendResolveJob = workflowJob(workflowText['backend-verify.yml'], 'resolve')
  assert.match(
    backendResolveJob,
    /\$0 !~ \/\(\\\.md\|_test\\\.go\)\$\//,
    'backend-verify.yml resolve job must exclude .md and _test.go when selecting per-service builds'
  )
  assert.match(
    backendResolveJob,
    /docker compose --env-file deploy\/\.env\.example -f deploy\/compose\.yaml config -q/,
    'backend-verify.yml resolve job must validate deploy/compose.yaml with deploy/.env.example'
  )
  assert.match(
    backendResolveJob,
    /lookup_service_meta/,
    'backend-verify.yml resolve job must verify service registration in deploy/scripts/deploy-remote.sh'
  )
  assert.doesNotMatch(
    workflowText['backend-verify.yml'],
    /^ {2}verify-caddy:/m,
    'backend-verify.yml must not define retired verify-caddy job'
  )

  // 部署演练 job：只看 dry_run_ready（不引用 has_services），只读权限，调用独立脚本。
  const backendDryRunJob = parsed['backend-verify.yml'].jobs['deploy-dry-run']
  assert.deepEqual(backendDryRunJob.needs, ['resolve'], 'deploy-dry-run must depend on resolve')
  assert.equal(
    backendDryRunJob.if,
    "needs.resolve.outputs.dry_run_ready == 'true'",
    'deploy-dry-run must be gated on dry_run_ready'
  )
  assert.deepEqual(backendDryRunJob.permissions, { contents: 'read' }, 'deploy-dry-run must stay read-only')
  assert.ok(
    workflowJob(workflowText['backend-verify.yml'], 'deploy-dry-run').includes(
      'bash .github/scripts/backend-deploy-dry-run.sh'
    ),
    'deploy-dry-run must be driven by .github/scripts/backend-deploy-dry-run.sh'
  )
  const backendVerifyPaths = backendTrigger.paths
  for (const deployPath of ['deploy/**', '.github/scripts/backend-deploy-dry-run.sh']) {
    const index = backendVerifyPaths.indexOf(deployPath)
    assert.ok(
      index !== -1 && index < backendVerifyPaths.indexOf(BACKEND_VERIFY_NON_BUILD_EXCLUSIONS[0]),
      `backend-verify.yml must list ${deployPath} before the global non-build exclusions`
    )
  }
  for (const deployFile of [
    'deploy/scripts/deploy-runner.sh',
    'deploy/scripts/bootstrap-host.sh',
    'deploy/nginx/api-greypan.conf',
    'deploy/scripts/deploy-runner.test.mjs',
    '.github/scripts/backend-deploy-dry-run.sh',
    '.github/scripts/normalize-smoke-url.sh'
  ]) {
    assert.equal(
      matchesWorkflowTriggerPaths(deployFile, backendVerifyPaths),
      true,
      `deployment file ${deployFile} must trigger backend-verify.yml`
    )
  }
  // deploy/** 不得把文档拉回触发面：文档仍由全局排除挡住。
  assert.equal(
    matchesWorkflowTriggerPaths('deploy/nginx/NOTES.md', backendVerifyPaths),
    false,
    'markdown under deploy/ must stay excluded from backend-verify.yml'
  )
  for (const script of [
    'deploy/scripts/deploy-remote.sh',
    'deploy/scripts/deploy-runner.sh',
    'deploy/scripts/bootstrap-host.sh',
    '.github/scripts/backend-deploy-dry-run.sh',
    '.github/scripts/normalize-smoke-url.sh'
  ]) {
    assert.ok(backendResolveJob.includes(script), `backend-verify.yml resolve job must syntax-check ${script}`)
  }
  assert.match(
    backendResolveJob,
    /bash -n "\$script"/,
    'backend-verify.yml resolve job must run bash -n on the deploy scripts'
  )
  for (const output of [
    'deploy_changed=',
    'user_server_released=',
    'analytics_server_released=',
    'user_server_prev_released=',
    'dry_run_ready='
  ]) {
    assert.ok(backendResolveJob.includes(`echo "${output}`), `backend-verify.yml resolve job must emit ${output}`)
  }
  for (const serviceDir of fs
    .readdirSync(path.join(repoRoot, 'apps'), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && entry.name.endsWith('-server'))
    .map(entry => entry.name)
    .toSorted(compareStrings)) {
    const dockerignore = fs.readFileSync(path.join(repoRoot, 'apps', serviceDir, '.dockerignore'), 'utf8')
    const lines = dockerignore.split(/\r?\n/).map(line => line.trim())
    assert.ok(lines.includes('**/*.md'), `apps/${serviceDir}/.dockerignore must exclude **/*.md`)
    assert.ok(lines.includes('**/*_test.go'), `apps/${serviceDir}/.dockerignore must exclude **/*_test.go`)
    assert.ok(lines.includes('bin/'), `apps/${serviceDir}/.dockerignore must exclude bin/`)
    assert.ok(lines.includes('.turbo/'), `apps/${serviceDir}/.dockerignore must exclude .turbo/`)
  }
}

// Verification and release share the same 3 native targets (build-linux + macOS/Windows matrix).
function nativeTargets(text) {
  const linuxBlock = workflowJob(text, 'build-linux')
  const linuxName = linuxBlock.match(/^ {4}name:\s*(.+)$/m)?.[1]?.trim()
  const linuxRunner = linuxBlock.match(/^ {4}runs-on:\s*(.+)$/m)?.[1]?.trim()
  const linuxCommand = namedStep(linuxBlock, 'Build native artifact')
    .match(/BUILD_COMMAND:\s*(\S+)/)?.[1]
    ?.trim()
  const linuxUpload = linuxBlock.includes('Upload verification artifact')
    ? namedStep(linuxBlock, 'Upload verification artifact')
    : namedStep(linuxBlock, 'Upload release artifact')
  const linuxArtifactName = linuxUpload.match(/^ {10}name:\s*(\S+)$/m)?.[1]?.trim()
  const linuxArtifactPath = linuxUpload.match(/^ {10}path:\s*(\S+)$/m)?.[1]?.trim()
  assert.ok(
    linuxName && linuxRunner && linuxCommand && linuxArtifactName && linuxArtifactPath,
    'build-linux must declare complete native target metadata'
  )

  const buildBlock = workflowJob(text, 'build')
  const block = buildBlock.match(/^ {8}include:\n((?: {10}- .*\n| {12}.*\n)+)/m)
  assert.ok(block, 'native build job must define a matrix include list')
  const entries = [
    {
      name: linuxName,
      runner: linuxRunner,
      command: linuxCommand,
      'artifact-name': linuxArtifactName,
      'artifact-path': linuxArtifactPath
    }
  ]
  for (const line of block[1].trimEnd().split('\n')) {
    const first = line.match(/^ {10}- ([^:]+): (.*)$/)
    if (first) {
      entries.push({ [first[1]]: first[2].replace(/^'|'$/g, '') })
      continue
    }
    const field = line.match(/^ {12}([^:]+): (.*)$/)
    if (field) entries.at(-1)[field[1]] = field[2].replace(/^'|'$/g, '')
  }
  return entries
}

{
  const verify = nativeTargets(workflowText['wails-verify.yml'])
  const release = nativeTargets(workflowText['wails-release.yml'])
  for (const entry of release) {
    assert.ok(
      verify.some(candidate => JSON.stringify(candidate) === JSON.stringify(entry)),
      `every release native target must be verified by wails-verify.yml (${entry.name})`
    )
  }
  assert.equal(verify.length, 3)
  assert.equal(release.length, 3)
  const scripts = JSON.parse(fs.readFileSync(path.join(repoRoot, 'apps/interweave/package.json'), 'utf8')).scripts
  const artifactNames = new Set()
  for (const entry of verify) {
    assert.ok(Object.hasOwn(scripts, entry.command), `${entry.command} must exist in the Interweave manifest`)
    assert.notEqual(entry.command, 'build', 'native jobs must call platform-specific build scripts')
    assert.ok(!artifactNames.has(entry['artifact-name']), 'native artifact names must be unique')
    artifactNames.add(entry['artifact-name'])
    assert.match(entry['artifact-path'], /\.(dmg|exe|deb)$/)
  }
  assert.ok(verify.some(entry => entry.runner.startsWith('macos-') && entry.command === 'build:macos'))
  assert.ok(verify.some(entry => entry.runner.startsWith('windows-') && entry.command === 'build:windows'))
  assert.ok(
    verify.some(
      entry =>
        entry.runner.startsWith('ubuntu-') &&
        entry.command === 'build:linux' &&
        entry['artifact-name'] === 'interweave-linux-amd64' &&
        entry['artifact-path'] === 'apps/interweave/bin/interweave.deb'
    )
  )
  assert.match(workflowJob(workflowText['wails-verify.yml'], 'build-linux'), /wails: 'true'/)
  assert.match(
    namedStep(workflowJob(workflowText['ci.yml'], 'warm-ci-caches'), 'Warm Go module and build caches'),
    /GOOS=linux GOARCH=amd64 CGO_ENABLED=1[\s\S]*go build -tags production/
  )
  for (const jobId of ['build-linux', 'build']) {
    const verifyUpload = namedStep(workflowJob(workflowText['wails-verify.yml'], jobId), 'Upload verification artifact')
    assert.match(verifyUpload, /if-no-files-found: error/)
    assert.match(verifyUpload, /overwrite: true/, `wails-verify.yml:${jobId} upload must set overwrite: true`)
    const releaseUpload = namedStep(workflowJob(workflowText['wails-release.yml'], jobId), 'Upload release artifact')
    assert.match(releaseUpload, /if-no-files-found: error/)
    assert.match(releaseUpload, /overwrite: true/, `wails-release.yml:${jobId} upload must set overwrite: true`)
  }
  assert.match(
    workflowJob(workflowText['wails-verify.yml'], 'build'),
    /\(github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'\) \|\| github\.event\.pull_request\.head\.repo\.full_name == github\.repository/u,
    'wails-verify.yml must restrict self-hosted macOS runner to main workflow_dispatch or same-repo PRs'
  )
}

// Every workflow `run:` block must be syntactically valid bash: a broken sed
// expression in a dispatch-only workflow otherwise only fails at runtime.
{
  for (const [file, text] of Object.entries(workflowText)) {
    const script = runTexts(text).join('\n')
    const result = spawnSync('bash', ['-n'], { input: script || 'true', encoding: 'utf8' })
    assert.equal(result.status, 0, `${file} run scripts must be valid bash:\n${result.stderr}`)
  }
}

// The aggregate package build must continue excluding the host-specific Interweave wrapper.
{
  const aggregateBuild = [
    /@greypan\/interweave["']?\s+run\s+["']?build["']?(?![:\w-])/,
    /@greypan\/interweave["']?\s+build(?![:\w-])/,
    /(?:--dir|-C)\s+\S*apps\/interweave["']?\s+run\s+["']?build["']?(?![:\w-])/,
    /(?:--dir|-C)\s+\S*apps\/interweave["']?\s+build(?![:\w-])/,
    /turbo\s+[^\n]*--filter[=\s]+["']?@greypan\/interweave(?![-\w])/i
  ]
  const legalNegativeFilter = 'pnpm exec turbo run build --filter=!@greypan/interweave'
  const forbiddenPositiveFilter = 'pnpm exec turbo run build --filter=@greypan/interweave'
  assert.equal(
    aggregateBuild.some(pattern => pattern.test(legalNegativeFilter)),
    false
  )
  assert.equal(
    aggregateBuild.some(pattern => pattern.test(forbiddenPositiveFilter)),
    true
  )
  for (const [file, text] of Object.entries(workflowText)) {
    for (const run of runTexts(text)) {
      if (!/@greypan\/interweave|apps\/interweave/.test(run)) continue
      for (const pattern of aggregateBuild) {
        assert.ok(!pattern.test(run), `${file} must not run the aggregate Interweave build: ${run}`)
      }
    }
  }
}

// Keep the shared cache inputs that reduce repeated package/native work; do not make tests mirror all YAML fields.
{
  const ci = workflowText['ci.yml']
  const checkJob = workflowJob(ci, REQUIRED_CONTEXT)
  assert.doesNotMatch(ci, /uses: actions\/cache@v5[\s\S]*?path: \.turbo/)

  // Remote Cache 凭据只注入执行 turbo 的步骤，严禁放进 job 级 env，也不得进入发布/部署流。
  const ciTurboJobs = [[checkJob, ['Check generated artifacts', 'Check generated parity', 'Build', 'Test']]]
  let ciTurboStepCount = 0
  for (const [jobBlock, turboSteps] of ciTurboJobs) {
    const jobHeader = jobBlock.slice(0, jobBlock.indexOf('\n    steps:\n'))
    assert.doesNotMatch(jobHeader, /TURBO_CACHE_DIR|TURBO_TOKEN/)
    for (const stepName of turboSteps) {
      const step = namedStep(jobBlock, stepName)
      assert.match(step, /TURBO_TOKEN: \$\{\{ secrets\.TURBO_TOKEN \}\}/, `${stepName} must inject TURBO_TOKEN`)
      assert.match(step, /TURBO_TEAM: \$\{\{ vars\.TURBO_TEAM \}\}/, `${stepName} must inject TURBO_TEAM`)
      ciTurboStepCount += 1
    }
  }
  assert.equal(
    (ci.match(/TURBO_TOKEN:/g) ?? []).length,
    ciTurboStepCount,
    'ci.yml must inject TURBO_TOKEN only in Turbo steps'
  )

  const wailsVerify = workflowText['wails-verify.yml']
  const wailsVerifyFrontend = namedStep(
    workflowJob(wailsVerify, 'build-linux'),
    'Build WebView frontend and dependencies'
  )
  assert.match(wailsVerifyFrontend, /TURBO_TOKEN: \$\{\{ secrets\.TURBO_TOKEN \}\}/)
  assert.match(wailsVerifyFrontend, /TURBO_TEAM: \$\{\{ vars\.TURBO_TEAM \}\}/)
  assert.match(wailsVerifyFrontend, /TURBO_CACHE: local:rw,remote:r/)
  assert.equal((wailsVerify.match(/TURBO_TOKEN:/g) ?? []).length, 1)

  for (const releaseFile of [
    'wails-release.yml',
    'npm-publish.yml',
    'deploy-pages.yml',
    'extensions-release.yml',
    'backend-images.yml',
    'backend-deploy.yml'
  ]) {
    assert.doesNotMatch(
      workflowText[releaseFile],
      /TURBO_TOKEN/,
      `${releaseFile} must not consume unsigned shared Remote Cache`
    )
  }

  const interweaveFrontendTurbo = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'apps/interweave/frontend/turbo.json'), 'utf8')
  )
  assert.ok(
    interweaveFrontendTurbo.tasks?.build?.env?.includes('RUNNER_OS'),
    'apps/interweave/frontend/turbo.json build.env must include RUNNER_OS to isolate cross-OS bindings'
  )

  assert.match(workflowText['wails-verify.yml'], /go-cache: 'true'/)
  assert.match(workflowText['wails-release.yml'], /go-cache: 'true'/)

  const setup = fs.readFileSync(path.join(repoRoot, '.github/actions/setup-deps/action.yml'), 'utf8')
  const goModCacheStart = setup.indexOf('    - name: Cache Go modules\n')
  const goModRestoreStart = setup.indexOf('    - name: Restore Go modules\n')
  const goBuildCacheStart = setup.indexOf('    - name: Cache Go build artifacts\n')
  const goBuildRestoreStart = setup.indexOf('    - name: Restore Go build artifacts\n')
  const miseActionPin = 'jdx\\/mise-action@c2a87611a18de5b3828c5652fe268e992400cb5c(?: # v4\\.\\d+\\.\\d+)?'
  const miseActionMatch = new RegExp(` {4}- uses: ${miseActionPin}\\n`).exec(setup)
  assert.ok(miseActionMatch, 'setup-deps must pin jdx/mise-action to exact 40-char commit SHA')
  const miseActionStart = miseActionMatch.index
  assert.ok(goModCacheStart > miseActionStart, 'Go module cache setup must run after mise installs Go')
  assert.ok(goModRestoreStart > goModCacheStart, 'Go module restore step must follow save step')
  assert.ok(goBuildCacheStart > goModRestoreStart, 'Go build cache setup must follow Go module cache setup')
  assert.ok(goBuildRestoreStart > goBuildCacheStart, 'Go build restore step must follow save step')
  assert.match(setup, / {2}go-cache:\n[\s\S]*?default: 'false'/)
  assert.match(setup, / {2}cache-save:\n[\s\S]*?default: 'false'/)
  assert.match(setup, /go env GOMODCACHE/)
  assert.match(setup, /go env GOCACHE/)
  assert.match(setup, /go env GOVERSION/)
  // 键与前缀同构且不含镜像段、github.sha 或 **/*.go：避免每次改 Go 文件滚存 170MB 挤压 10GB 缓存配额。
  assert.doesNotMatch(setup, /ImageOS|ImageVersion|\$\{\{[^}]*github\.sha|apps\/interweave\/\*\*\/\*\.go|%Y-W%V/)
  assert.match(
    setup,
    /GO_MOD_HASH: \$\{\{ hashFiles\('apps\/\*\/go\.mod', 'apps\/\*\/go\.sum', 'apps\/interweave\/extensions\/\*\/backend\/go\.mod', 'apps\/interweave\/extensions\/\*\/backend\/go\.sum'\) \}\}/
  )
  assert.match(setup, /TASKFILE_HASH: \$\{\{ hashFiles\('apps\/interweave\/build\/\*\*\/Taskfile\.yml'\) \}\}/)
  assert.match(setup, /week_slot="w\$\(\( \$\(date -u \+%s\) \/ 604800 \)\)"/)
  assert.match(setup, /gomod_key=\$\{RUNNER_OS\}-\$\{RUNNER_ARCH\}-gomod-\$\{goversion\}-\$\{GO_MOD_HASH\}/)
  assert.match(setup, /gomod_restore_prefix=\$\{RUNNER_OS\}-\$\{RUNNER_ARCH\}-gomod-\$\{goversion\}-/)
  assert.match(
    setup,
    /gobuild_key=\$\{RUNNER_OS\}-\$\{RUNNER_ARCH\}-gobuild-v2-\$\{goversion\}-\$\{GO_MOD_HASH\}-\$\{TASKFILE_HASH\}-\$\{week_slot\}/
  )
  assert.match(
    setup,
    /gobuild_restore_taskfile=\$\{RUNNER_OS\}-\$\{RUNNER_ARCH\}-gobuild-v2-\$\{goversion\}-\$\{GO_MOD_HASH\}-\$\{TASKFILE_HASH\}-/
  )
  assert.match(
    setup,
    /gobuild_restore_mod=\$\{RUNNER_OS\}-\$\{RUNNER_ARCH\}-gobuild-v2-\$\{goversion\}-\$\{GO_MOD_HASH\}-/
  )
  assert.match(setup, /gobuild_restore_go=\$\{RUNNER_OS\}-\$\{RUNNER_ARCH\}-gobuild-v2-\$\{goversion\}-/)
  assert.match(setup, /pnpm_key=\$\{RUNNER_OS\}-pnpm-\$\{PNPM_LOCK_HASH\}/)
  assert.match(setup, /pnpm_restore_prefix=\$\{RUNNER_OS\}-pnpm-/)
  assert.match(
    setup,
    new RegExp(
      `uses: ${miseActionPin}\\n\\s+if: inputs\\.skip-mise != 'true'[\\s\\S]*?cache: \\$\\{\\{ runner\\.environment != 'self-hosted' \\}\\}\\n\\s+cache_save: \\$\\{\\{ inputs\\.cache-save == 'true' && runner\\.environment != 'self-hosted' \\}\\}`
    ),
    'setup-deps must disable mise remote cache read/write on self-hosted runners'
  )
  // self-hosted runner 直用本机持久化缓存，禁止下载/上传远端 Actions Cache 或 prune 本机共享 pnpm store。
  for (const stepName of [
    'Resolve Wails Linux package cache key',
    'Restore Wails Linux package archives',
    'Prepare Wails Linux package archives for caching',
    'Save Wails Linux package archives',
    'Resolve Go cache paths',
    'Cache Go modules',
    'Restore Go modules',
    'Cache Go build artifacts',
    'Restore Go build artifacts',
    'Resolve pnpm store path',
    'Cache pnpm store',
    'Restore pnpm store',
    'Prune orphaned pnpm store entries'
  ]) {
    const start = setup.indexOf(`    - name: ${stepName}\n`)
    assert.ok(start >= 0, `setup-deps must define ${stepName}`)
    const next = setup.indexOf('\n    - ', start + 1)
    const block = next === -1 ? setup.slice(start) : setup.slice(start, next)
    assert.match(
      block,
      /runner\.environment != 'self-hosted'/,
      `setup-deps step "${stepName}" must skip remote cache/prune on self-hosted runners`
    )
  }
  // 读写双步骤共用同一组 outputs，且严格由 inputs.cache-save 互斥分流。
  for (const { saveName, restoreName, keyOut, restoreOuts } of [
    {
      saveName: 'Cache Go modules',
      restoreName: 'Restore Go modules',
      keyOut: 'steps.go-cache-paths.outputs.gomod_key',
      restoreOuts: ['steps.go-cache-paths.outputs.gomod_restore_prefix']
    },
    {
      saveName: 'Cache Go build artifacts',
      restoreName: 'Restore Go build artifacts',
      keyOut: 'steps.go-cache-paths.outputs.gobuild_key',
      restoreOuts: [
        'steps.go-cache-paths.outputs.gobuild_restore_taskfile',
        'steps.go-cache-paths.outputs.gobuild_restore_mod',
        'steps.go-cache-paths.outputs.gobuild_restore_go'
      ]
    },
    {
      saveName: 'Cache pnpm store',
      restoreName: 'Restore pnpm store',
      keyOut: 'steps.pnpm-store.outputs.pnpm_key',
      restoreOuts: ['steps.pnpm-store.outputs.pnpm_restore_prefix']
    }
  ]) {
    const saveStart = setup.indexOf(`    - name: ${saveName}\n`)
    const restoreStart = setup.indexOf(`    - name: ${restoreName}\n`)
    assert.ok(saveStart >= 0 && restoreStart > saveStart, `${saveName} / ${restoreName} pair must exist in setup-deps`)
    const saveBlock = setup.slice(saveStart, restoreStart)
    const nextStepIdx = setup.indexOf('\n    - ', restoreStart + 1)
    const restoreBlock = nextStepIdx === -1 ? setup.slice(restoreStart) : setup.slice(restoreStart, nextStepIdx)
    assert.match(saveBlock, /inputs\.cache-save == 'true'/, `${saveName} must require cache-save == 'true'`)
    assert.match(saveBlock, /uses: actions\/cache@v5/, `${saveName} must use actions/cache@v5`)
    assert.match(restoreBlock, /inputs\.cache-save != 'true'/, `${restoreName} must run when cache-save != 'true'`)
    assert.match(restoreBlock, /uses: actions\/cache\/restore@v5/, `${restoreName} must use actions/cache/restore@v5`)
    assert.ok(saveBlock.includes(`key: \${{ ${keyOut} }}`), `${saveName} must use ${keyOut}`)
    assert.ok(restoreBlock.includes(`key: \${{ ${keyOut} }}`), `${restoreName} must use ${keyOut}`)
    for (const restoreOut of restoreOuts) {
      assert.ok(saveBlock.includes(`\${{ ${restoreOut} }}`), `${saveName} must include restore key ${restoreOut}`)
      assert.ok(restoreBlock.includes(`\${{ ${restoreOut} }}`), `${restoreName} must include restore key ${restoreOut}`)
    }
  }
  const aptPlanStart = setup.indexOf('    - name: Resolve Wails Linux package cache key\n')
  const aptCacheStart = setup.indexOf('    - name: Restore Wails Linux package archives\n')
  const aptInstallStart = setup.indexOf('    - name: Install Wails Linux prerequisites\n')
  const aptPermissionsStart = setup.indexOf('    - name: Prepare Wails Linux package archives for caching\n')
  const aptSaveStart = setup.indexOf('    - name: Save Wails Linux package archives\n')
  assert.ok(
    aptPlanStart >= 0 &&
      aptPlanStart < aptCacheStart &&
      aptCacheStart < aptInstallStart &&
      aptInstallStart < aptPermissionsStart &&
      aptPermissionsStart < aptSaveStart,
    'Wails apt archives must be restored before install, made readable, then saved'
  )
  assert.match(
    setup.slice(aptPermissionsStart, aptSaveStart),
    /inputs\.cache-save == 'true'/,
    'Wails apt permission prep must be gated on cache-save'
  )
  assert.match(
    setup.slice(aptSaveStart, miseActionStart),
    /inputs\.cache-save == 'true'/,
    'Wails apt save step must be gated on cache-save'
  )
  assert.doesNotMatch(setup, /wails-download-only|wails-apt-download/)
  assert.match(setup, /--print-uris[\s\S]*?libgtk-4-dev libwebkitgtk-6\.0-dev/)
  assert.match(setup, /apt_plan_hash=.*sha256sum/)
  assert.match(setup, /key=\$\{cache_scope\}-\$\{apt_plan_hash\}/)
  assert.match(setup, /cache_scope="\$\{ID\}-\$\{VERSION_ID\}-\$\(dpkg --print-architecture\)"/)
  assert.match(setup, /key: wails-apt-\$\{\{ steps\.wails-apt-cache\.outputs\.key \}\}/)
  assert.match(setup, /restore-keys: \|\n\s+wails-apt-\$\{\{ steps\.wails-apt-cache\.outputs\.scope \}\}-/)
  assert.match(setup, /APT::Keep-Downloaded-Packages=true/)
  assert.match(setup, / {2}skip-mise:\n[\s\S]*?default: 'false'/)
  assert.match(
    setup,
    /id: wails-apt-install[\s\S]*install -y --no-install-recommends libgtk-4-dev libwebkitgtk-6\.0-dev/
  )
  assert.match(setup, /steps\.wails-apt-install\.outcome == 'success'/)
  assert.match(setup, /id: wails-apt-permissions[\s\S]*sudo chown -R "\$\(id -u\):\$\(id -g\)"/)
  assert.match(setup, /steps\.wails-apt-permissions\.outcome == 'success'/)
  assert.doesNotMatch(setup, /if: always\(\)[^\n]*wails-apt/)
  assert.match(setup, /uses: actions\/cache\/restore@v5[\s\S]*uses: actions\/cache\/save@v5/)

  // check 只读恢复 cspell 与 Playwright 缓存；cspell 仅恢复同 cspell.json 哈希前缀，词典变更时不跨哈希复用旧缓存。
  const checkCspellRestore = namedStep(checkJob, 'Restore cspell results')
  assert.match(checkCspellRestore, /uses: actions\/cache\/restore@v5/)
  assert.match(
    checkCspellRestore,
    /key: \$\{\{ runner\.os \}\}-cspell-\$\{\{ hashFiles\('cspell\.json'\) \}\}-\$\{\{ github\.sha \}\}/
  )
  assert.match(
    checkCspellRestore,
    /restore-keys: \|\n\s+\$\{\{ runner\.os \}\}-cspell-\$\{\{ hashFiles\('cspell\.json'\) \}\}-\s*$/
  )
  const checkPlaywrightRestore = namedStep(checkJob, 'Restore Playwright browsers')
  assert.match(checkPlaywrightRestore, /uses: actions\/cache\/restore@v5/)
  assert.match(
    checkPlaywrightRestore,
    /key: \$\{\{ runner\.os \}\}-playwright-\$\{\{ steps\.playwright-version\.outputs\.version \}\}/
  )

  // 全仓单写者不变量：所有 workflow 中仅 ci.yml 的三个 main 基线预热 job 允许写 GitHub Actions 缓存。
  const allowedCacheWriters = new Set(['ci.yml:prepare-warm', 'ci.yml:warm-ci-caches', 'ci.yml:warm-wails-caches'])
  const assertSingleCacheWriterInvariant = (workflows, parsedMap) => {
    for (const [file, text] of Object.entries(workflows)) {
      for (const jobId of Object.keys(parsedMap[file].jobs)) {
        const block = workflowJob(text, jobId)
        const key = `${file}:${jobId}`
        const cacheSaveValues = [...block.matchAll(/cache-save:\s*(.+)/g)].map(match =>
          match[1].trim().replace(/^['"]|['"]$/g, '')
        )
        const hasNonFalseCacheSave = cacheSaveValues.some(value => value !== 'false')
        const hasCacheWriteAction = /uses:\s*['"]?actions\/cache(?:\/save)?@/.test(block)
        if (allowedCacheWriters.has(key)) {
          assert.ok(
            cacheSaveValues.includes('true'),
            `${key} is a designated main cache writer and must pass cache-save: 'true'`
          )
        } else {
          assert.equal(
            hasNonFalseCacheSave,
            false,
            `${key} must stay read-only and must not set cache-save to anything other than false`
          )
          assert.equal(
            hasCacheWriteAction,
            false,
            `${key} must not use write-capable actions/cache or actions/cache/save`
          )
        }
      }
    }
  }
  assertSingleCacheWriterInvariant(workflowText, parsed)
  // 负向自检：非预热 job 使用表达式 cache-save 或 SHA 固定 actions/cache/save 都必须被拦下。
  const checkSetupAnchor =
    "      - uses: ./.github/actions/setup-deps\n        with:\n          wails: 'true'\n          go-cache: 'true'\n\n      # interweave-frontend"
  assert.equal(
    workflowText['ci.yml'].split(checkSetupAnchor).length - 1,
    1,
    'check setup-deps mutation anchor must be unique'
  )
  assert.throws(() =>
    assertSingleCacheWriterInvariant(
      {
        ...workflowText,
        'ci.yml': workflowText['ci.yml'].replace(
          checkSetupAnchor,
          "      - uses: ./.github/actions/setup-deps\n        with:\n          wails: 'true'\n          go-cache: 'true'\n          cache-save: ${{ github.ref == 'refs/heads/main' }}\n\n      # interweave-frontend"
        )
      },
      parsed
    )
  )
  assert.throws(() =>
    assertSingleCacheWriterInvariant(
      {
        ...workflowText,
        'ci.yml': workflowText['ci.yml'].replace(
          'uses: actions/cache/restore@v5',
          'uses: actions/cache/save@0000000000000000000000000000000000000000'
        )
      },
      parsed
    )
  )
}

// macOS 原生构建的 runner 决定产物的 Mach-O LC_BUILD_VERSION.sdk：macOS 26+ 对 sdk major < 16 的
// 二进制走旧兼容外观，标题栏红绿灯是 12pt 而非系统基线的 14pt。macos-15 的默认 CLT 16.4 给的
// 正是 SDK 15.5，所以它和已退役的 macos-14 一样不能用于原生构建。
// macOS 14 于 2026-11-02 退役（actions/runner-images#13518）：标签一旦回到工作流，
// macOS job 会在 0 秒被取消，而同一 run 的 Linux job 照常绿，很容易被误判成偶发。
const staleRunnerPattern = /^ {0,20}(?:runner|runs-on): macos-1[345]|^[^#\n]*"runner"\s*:\s*"macos-1[345]"/mu
assert.match('    runs-on: macos-15\n', staleRunnerPattern)
assert.match('[{"target":"macOS","runner":"macos-15"}]', staleRunnerPattern)
assert.doesNotMatch('    # runner: macos-15\n', staleRunnerPattern)
assert.doesNotMatch('    # {"runner":"macos-15"}\n', staleRunnerPattern)
assert.doesNotMatch(
  workflowJob(workflowText['ci.yml'], 'warm-wails-caches'),
  staleRunnerPattern,
  'ci.yml warm-wails-caches must not target a runner whose default SDK is < 16'
)
for (const file of ['wails-verify.yml', 'wails-release.yml']) {
  const linuxJob = workflowJob(workflowText[file], 'build-linux')
  const nativeJob = workflowJob(workflowText[file], 'build')
  assert.match(
    nativeJob,
    /^ {12}runner: macos-26$/mu,
    `${file} must build on the arm64 macOS runner whose default SDK is >= 16`
  )
  // 行首锚定的负向断言：注释里提到旧标签不该误伤，但 `runner:` / `runs-on:` 引用的旧标签必须拦下。
  assert.doesNotMatch(
    workflowText[file],
    staleRunnerPattern,
    `${file} must not target a runner whose default SDK is < 16`
  )
  assert.match(
    nativeJob,
    /^ {4}runs-on: \$\{\{ matrix\.runner == 'macos-26' && vars\.WAILS_USE_SELF_HOSTED_MACOS == 'true'[^\n]*fromJSON\('\["self-hosted","macOS","ARM64"\]'\) \|\| matrix\.runner \}\}$/mu,
    `${file} must gate self-hosted macOS ARM64 routing behind boolean vars.WAILS_USE_SELF_HOSTED_MACOS with macos-26 fallback`
  )
  // 共享前端产物同源校验：build-linux 构建并上传 interweave-frontend-dist，build 下载并跳过 pnpm install。
  const frontendUpload = namedStep(linuxJob, 'Upload shared WebView frontend dist')
  assert.match(frontendUpload, /name: interweave-frontend-dist/)
  assert.match(frontendUpload, /path: apps\/interweave\/frontend\/dist/)
  assert.match(frontendUpload, /if-no-files-found: error/)
  assert.match(frontendUpload, /overwrite: true/)
  const frontendDownload = namedStep(nativeJob, 'Download shared WebView frontend dist')
  assert.match(frontendDownload, /name: interweave-frontend-dist/)
  assert.match(frontendDownload, /path: apps\/interweave\/frontend\/dist/)
  assert.match(
    nativeJob,
    /skip-install: 'true'/,
    `${file}:build must skip pnpm install after downloading frontend dist`
  )

  const linuxDepsAt = linuxJob.indexOf('      - name: Build WebView frontend and dependencies\n')
  const linuxUploadDistAt = linuxJob.indexOf('      - name: Upload shared WebView frontend dist\n')
  const linuxBuildAt = linuxJob.indexOf('      - name: Build native artifact\n')
  assert.ok(
    linuxDepsAt >= 0 && linuxUploadDistAt > linuxDepsAt && linuxBuildAt > linuxUploadDistAt,
    `${file}:build-linux must build frontend, upload dist, then build Linux native artifact`
  )
  assert.deepEqual(
    runTexts(namedStep(linuxJob, 'Build WebView frontend and dependencies')),
    ['pnpm exec turbo build --filter=@greypan/interweave-frontend'],
    `${file} must build @greypan/interweave-frontend itself so its dist can be reused`
  )

  for (const [jobName, jobText] of [
    ['build-linux', linuxJob],
    ['build', nativeJob]
  ]) {
    const nativeBuildStep = namedStep(jobText, 'Build native artifact')
    assert.match(nativeBuildStep, /shell: bash/, `${file}:${jobName} Build native artifact must use shell: bash`)
    assert.match(nativeBuildStep, /SKIP_FRONTEND: '1'/, `${file}:${jobName} native build must set SKIP_FRONTEND: '1'`)
    assert.match(
      nativeBuildStep,
      /pnpm --dir apps\/interweave run "\$BUILD_COMMAND"/,
      `${file}:${jobName} native build must pass BUILD_COMMAND via env`
    )
  }

  const gate = namedStep(nativeJob, 'Check linked macOS SDK')
  assert.match(gate, /if: runner\.os == 'macOS'/u, `${file} SDK gate must stay macOS-only`)
  assert.match(gate, /shell: bash/u, `${file} SDK gate must run in bash, not the Windows default shell`)
  assert.match(gate, /check-macos-sdk\.sh/u, `${file} SDK gate must call the shared check script`)
  // 门禁读的是构建产物：放在 Build native artifact 之前会在二进制还不存在时失败。
  const buildAt = nativeJob.indexOf('      - name: Build native artifact\n')
  const gateAt = nativeJob.indexOf('      - name: Check linked macOS SDK\n')
  const uploadAt = nativeJob.indexOf('      - name: Upload ')
  assert.ok(
    buildAt >= 0 && uploadAt >= 0 && buildAt < gateAt && gateAt < uploadAt,
    `${file}:build SDK gate must run between the native build and the artifact upload`
  )
}

// wails-release.yml 在 self-hosted macOS runner 上必须先校验 GOMODCACHE 并隔离 GOCACHE。
{
  const releaseNativeJob = workflowJob(workflowText['wails-release.yml'], 'build')
  const selfHostedGuard = namedStep(releaseNativeJob, 'Verify Go modules and isolate GOCACHE on self-hosted runner')
  assert.match(selfHostedGuard, /if: runner\.environment == 'self-hosted'/)
  assert.match(selfHostedGuard, /shell: bash/)
  assert.match(selfHostedGuard, /working-directory: apps\/interweave/)
  assert.match(selfHostedGuard, /go mod verify/)
  assert.match(selfHostedGuard, /GOCACHE=\$\{RUNNER_TEMP\}\/go-build-release/)
}

// wails-verify.yml 的 Go data directory variants 测试必须与各平台 Taskfile 的编译参数保持一致，
// 才能复用前置原生构建已经预热好的 GOCACHE，不触发 macOS CGO / Windows CGO 重复编译。
{
  const linuxTestStep = namedStep(
    workflowJob(workflowText['wails-verify.yml'], 'build-linux'),
    'Test Go data directory variants'
  )
  const verifyTestStep = namedStep(
    workflowJob(workflowText['wails-verify.yml'], 'build'),
    'Test Go data directory variants'
  )
  for (const [label, step] of [
    ['build-linux', linuxTestStep],
    ['build', verifyTestStep]
  ]) {
    assert.match(step, /shell: bash/, `${label} Test Go data directory variants must use shell: bash`)
    assert.match(step, /working-directory: apps\/interweave/, `${label} must set working-directory: apps/interweave`)
    assert.match(
      step,
      /go test -trimpath -buildvcs=false -count=1 \./,
      `wails-verify ${label} dev variant test must pass -trimpath -buildvcs=false to reuse GOCACHE`
    )
    assert.match(
      step,
      /go test -tags production -trimpath -buildvcs=false -count=1 \./,
      `wails-verify ${label} production variant test must pass -trimpath -buildvcs=false to reuse GOCACHE`
    )
  }

  const darwinTaskfile = fs.readFileSync(path.join(repoRoot, 'apps/interweave/build/darwin/Taskfile.yml'), 'utf8')
  const darwinMinVerMatch = darwinTaskfile.match(/MACOSX_DEPLOYMENT_TARGET:\s*'([^']+)'/)
  assert.ok(darwinMinVerMatch, 'darwin Taskfile.yml must declare MACOSX_DEPLOYMENT_TARGET')
  const darwinMinVer = darwinMinVerMatch[1]
  assert.ok(
    verifyTestStep.includes(`export CGO_CFLAGS='-mmacosx-version-min=${darwinMinVer}'`),
    `wails-verify macOS test CGO_CFLAGS must match darwin Taskfile.yml (${darwinMinVer})`
  )
  assert.ok(
    verifyTestStep.includes(`export CGO_LDFLAGS='-mmacosx-version-min=${darwinMinVer}'`),
    `wails-verify macOS test CGO_LDFLAGS must match darwin Taskfile.yml (${darwinMinVer})`
  )
  assert.ok(
    verifyTestStep.includes(`export MACOSX_DEPLOYMENT_TARGET='${darwinMinVer}'`),
    `wails-verify macOS test MACOSX_DEPLOYMENT_TARGET must match darwin Taskfile.yml (${darwinMinVer})`
  )
  assert.ok(
    verifyTestStep.includes('export CGO_ENABLED=1'),
    'wails-verify macOS test must set CGO_ENABLED=1 to match darwin Taskfile.yml'
  )

  const windowsTaskfile = fs.readFileSync(path.join(repoRoot, 'apps/interweave/build/windows/Taskfile.yml'), 'utf8')
  assert.match(
    windowsTaskfile,
    /CGO_ENABLED:\s*'\{\{\.CGO_ENABLED \| default "0"\}\}'/,
    'windows Taskfile.yml must default CGO_ENABLED to 0'
  )
  assert.ok(
    verifyTestStep.includes('export CGO_ENABLED=0'),
    'wails-verify Windows test must set CGO_ENABLED=0 to match windows Taskfile.yml'
  )
}

// 静态 import 闭包校验：pr-review.mjs 在 $RUNNER_TEMP/trusted/scripts 下执行，
// 它传递引用的全部本地 ./lib/*.mjs（以及其它相对脚本模块）必须全部登记在 stage-pr-review-inputs/action.yml 中，
// 防止新增共享 helper 后在 PR 门禁中出现 ERR_MODULE_NOT_FOUND。
{
  const actionYml = fs.readFileSync(path.join(repoRoot, '.github/actions/stage-pr-review-inputs/action.yml'), 'utf8')
  const trackedMatch = actionYml.match(/for tracked in([\s\S]*?); do/u)
  assert.ok(trackedMatch, 'stage-pr-review-inputs/action.yml must declare a tracked file list')
  const trackedSet = new Set(
    trackedMatch[1]
      .split(/\s+/u)
      .map(token => token.replace(/\\$/u, '').trim())
      .filter(Boolean)
  )

  const extractRelativeSpecifiers = source => {
    const specifiers = []
    // 覆盖 import/export ... from './...'、裸副作用 import './...' 以及动态 import('./...')
    const patterns = [
      /(?:^|[;\n])\s*(?:import|export)\s+(?:[^;\n]*?\bfrom\s+)?['"](\.\.?\/[^'"]+)['"]/gu,
      /\b(?:import|export)\s*(?:\{[\s\S]*?\}|\*(?:\s+as\s+[\w$]+)?|[\w$]+(?:\s*,\s*(?:\{[\s\S]*?\}|\*\s+as\s+[\w$]+))?)\s+from\s+['"](\.\.?\/[^'"]+)['"]/gu,
      /\bimport\s*\(\s*['"](\.\.?\/[^'"]+)['"]\s*\)/gu
    ]
    const seen = new Set()
    for (const pattern of patterns) {
      for (const match of source.matchAll(pattern)) {
        if (!seen.has(match[1])) {
          seen.add(match[1])
          specifiers.push(match[1])
        }
      }
    }
    return specifiers
  }

  assert.deepEqual(
    extractRelativeSpecifiers(
      `import './side.mjs'; export { a } from './a.mjs'; export * from './b.mjs'; const c = await import('./dyn.mjs')`
    ).toSorted((a, b) => a.localeCompare(b)),
    ['./a.mjs', './b.mjs', './dyn.mjs', './side.mjs'],
    'relative import extractor must cover side-effect, multi-export, and dynamic imports'
  )

  const collectRelativeImports = entryRelPath => {
    const visited = new Set()
    const stack = [entryRelPath]
    while (stack.length > 0) {
      const current = stack.pop()
      if (visited.has(current)) continue
      visited.add(current)
      const fullPath = path.join(repoRoot, current)
      const source = fs.readFileSync(fullPath, 'utf8')
      for (const spec of extractRelativeSpecifiers(source)) {
        const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(current), spec))
        stack.push(resolved)
      }
    }
    return visited
  }

  for (const entry of ['.github/scripts/pr-review.mjs']) {
    for (const dep of collectRelativeImports(entry)) {
      assert.ok(
        trackedSet.has(dep),
        `${entry} transitively imports ${dep}, but .github/actions/stage-pr-review-inputs/action.yml does not stage it`
      )
    }
  }
  assert.ok(
    trackedSet.has('.github/scripts/lib/actions-runtime.mjs'),
    'stage-pr-review-inputs/action.yml must stage .github/scripts/lib/actions-runtime.mjs'
  )
}

{
  const pgStep = namedStep(
    workflowJob(workflowText['ci.yml'], REQUIRED_CONTEXT),
    'Run analytics-server PostgreSQL integration tests'
  )
  assert.match(
    pgStep,
    /go test[^\n]*-race[^\n]*-count=1[^\n]*-p 1/,
    'analytics-server PostgreSQL integration tests must serialize packages with -p 1 to avoid database-wide advisory lock races'
  )
  for (const requiredFragment of [
    'GITHUB_EVENT_NAME',
    'PR_BASE_SHA',
    'PR_HEAD_SHA',
    'apps/analytics-server/',
    'go\\.(work|work\\.sum|mod|sum)$',
    '\\.?mise\\.(toml|lock)$',
    '\\.github/workflows/ci\\.yml$'
  ]) {
    assert.ok(
      pgStep.includes(requiredFragment),
      `analytics-server PostgreSQL integration test gate must include ${requiredFragment}`
    )
  }
}

// cache-prune.yml 安全隔离与单行触发过滤契约（不污染 ci.yml 全文件只读不变量）。
{
  const pruneText = workflowText['cache-prune.yml']
  const pruneWorkflow = parsed['cache-prune.yml']
  assert.ok(pruneText && pruneWorkflow, 'cache-prune.yml must exist')
  assert.deepEqual(
    pruneWorkflow.permissions,
    { contents: 'read' },
    'cache-prune.yml workflow permissions must be read-only'
  )
  const pruneJob = pruneWorkflow.jobs.prune
  assert.ok(pruneJob, 'cache-prune.yml must define prune job')
  assert.deepEqual(
    pruneJob.permissions,
    { contents: 'read', actions: 'write' },
    'cache-prune.yml prune job must scope write permission strictly to actions: write'
  )
  assert.deepEqual(
    pruneWorkflow.triggers.find(item => item.on === 'workflow_run')?.branches,
    ['main'],
    'cache-prune.yml workflow_run must restrict branches to [main] to prevent PR skipped run noise'
  )
  assert.ok(
    pruneWorkflow.triggers.some(item => item.on === 'schedule'),
    'cache-prune.yml must include a staggered schedule fallback'
  )
  assert.match(
    pruneText,
    /cron: '0 6 \*\/4 \* \*'/,
    'cache-prune.yml schedule must be staggered 2h after ci.yml warmup'
  )
  assert.equal(
    pruneJob.if,
    "${{ github.event_name == 'workflow_dispatch' || github.event_name == 'schedule' || (github.event_name == 'workflow_run' && github.event.workflow_run.path == '.github/workflows/ci.yml' && github.event.workflow_run.head_repository.full_name == github.repository && github.event.workflow_run.head_branch == 'main' && github.event.workflow_run.conclusion != 'skipped' && (github.event.workflow_run.event == 'push' || github.event.workflow_run.event == 'schedule' || github.event.workflow_run.event == 'workflow_dispatch')) }}",
    'cache-prune.yml prune job if must stay single-line and allow schedule + non-skipped main ci.yml runs (including cancelled)'
  )
  assert.match(pruneText, /concurrency:\n {2}group: cache-prune\n {2}cancel-in-progress: false/)
  assert.match(pruneText, /timeout-minutes: 10/)
  assertCheckoutRef(pruneText, 'prune', 'main')
  assert.match(workflowJob(pruneText, 'prune'), /persist-credentials: false/)
  const dispatchGuard = namedStep(workflowJob(pruneText, 'prune'), 'Require main ref for workflow_dispatch')
  assert.match(dispatchGuard, /github\.event_name == 'workflow_dispatch' && github\.ref != 'refs\/heads\/main'/)
  assert.match(dispatchGuard, /exit 1/)
  const pruneStep = namedStep(workflowJob(pruneText, 'prune'), 'Prune redundant Actions caches')
  assert.match(pruneStep, /GH_TOKEN: \$\{\{ github\.token \}\}/)
  assert.match(pruneStep, /WAILS_USE_SELF_HOSTED_MACOS: \$\{\{ vars\.WAILS_USE_SELF_HOSTED_MACOS \}\}/)
  assert.match(pruneStep, /node \.github\/scripts\/prune-caches\.mjs/)
}

// security-audit.yml 低噪定时依赖安全审计契约（全文件只读、不挂 PR、防凭据残留）。
{
  const auditText = workflowText['security-audit.yml']
  const auditWorkflow = parsed['security-audit.yml']
  assert.ok(auditText && auditWorkflow, 'security-audit.yml must exist')
  assert.deepEqual(
    auditWorkflow.permissions,
    { contents: 'read' },
    'security-audit.yml workflow permissions must be read-only'
  )
  assert.deepEqual(
    auditWorkflow.triggers.map(trigger => trigger.on).sort(compareStrings),
    ['schedule', 'workflow_dispatch'],
    'security-audit.yml must only trigger on schedule and workflow_dispatch'
  )
  assert.match(
    auditText,
    /concurrency:\n {2}group: security-audit-\$\{\{ github\.ref \}\}\n {2}cancel-in-progress: false/
  )
  for (const jobName of ['js-audit', 'go-vulncheck']) {
    const jobText = workflowJob(auditText, jobName)
    assert.ok(auditWorkflow.jobs?.[jobName], `security-audit.yml must define ${jobName} job`)
    assert.deepEqual(
      auditWorkflow.jobs[jobName].permissions,
      {},
      `security-audit.yml ${jobName} job must not escalate permissions`
    )
    assert.match(jobText, /timeout-minutes: 15/)
    assert.match(jobText, /persist-credentials: false/)
  }
  assert.match(workflowJob(auditText, 'go-vulncheck'), /golang\.org\/x\/vuln\/cmd\/govulncheck@v1\.11\.0/)
  assert.match(workflowJob(auditText, 'go-vulncheck'), /node \.github\/scripts\/run-go-vulncheck\.mjs/)
}

// setup-deps wails-apt 前置版本化幂等检查与 /tmp/wails-apt-archives 权限/symlink 防护。
{
  const setup = fs.readFileSync(path.join(repoRoot, '.github/actions/setup-deps/action.yml'), 'utf8')
  const precheckStart = setup.indexOf('    - name: Check Wails Linux prerequisites\n')
  const updateStart = setup.indexOf('    - name: Update Wails package indexes\n')
  assert.ok(precheckStart >= 0 && precheckStart < updateStart, 'wails-apt-precheck must precede apt-get update')
  assert.match(setup, /id: wails-apt-precheck[\s\S]*?pkg-config --exists "gtk4 >= 4\.14" webkitgtk-6\.0/)
  assert.doesNotMatch(
    setup,
    /wails-apt-archives.*RUNNER_TEMP|RUNNER_TEMP.*wails-apt-archives|runner\.temp.*wails-apt-archives/
  )
  assert.match(setup, /path: \/tmp\/wails-apt-archives/)
  const resolveBlock = setup.slice(
    setup.indexOf('    - name: Resolve Wails Linux package cache key\n'),
    setup.indexOf('    - name: Restore Wails Linux package archives\n')
  )
  const installBlock = setup.slice(
    setup.indexOf('    - name: Install Wails Linux prerequisites\n'),
    setup.indexOf('    - name: Prepare Wails Linux package archives for caching\n')
  )
  for (const [label, block] of [
    ['Resolve', resolveBlock],
    ['Install', installBlock]
  ]) {
    assert.match(block, /set -euo pipefail/, `${label} must enable set -euo pipefail`)
    assert.match(block, /\[ -L "\$apt_cache_dir" \]/, `${label} must refuse symlinked apt cache dir`)
    assert.match(block, /chmod 755 "\$apt_cache_dir"/, `${label} must set 755 on apt cache dir`)
    assert.match(block, /chmod 1777 "\$apt_cache_dir\/partial"/, `${label} must set 1777 on partial dir`)
  }
  const gatedStepNames = [
    'Update Wails package indexes',
    'Resolve Wails Linux package cache key',
    'Restore Wails Linux package archives',
    'Install Wails Linux prerequisites',
    'Prepare Wails Linux package archives for caching',
    'Save Wails Linux package archives'
  ]
  for (const name of gatedStepNames) {
    const start = setup.indexOf(`    - name: ${name}\n`)
    const next = setup.indexOf('\n    - ', start + 1)
    const block = next === -1 ? setup.slice(start) : setup.slice(start, next)
    assert.match(
      block,
      /steps\.wails-apt-precheck\.outputs\.installed != 'true'/,
      `${name} must be gated on wails-apt-precheck`
    )
  }
}

// cspell:ignore golangci
// ci.yml: check 按需启动 postgres:17-alpine（无顶层 services）、Playwright 缓存命中跳过、双模式 go test -c 预热、check golangci-lint SHA 锁定与只读缓存。
{
  const checkBlock = workflowJob(workflowText['ci.yml'], REQUIRED_CONTEXT)
  assert.doesNotMatch(
    checkBlock,
    /^ {4}services:/m,
    'check job must not start top-level postgres service unconditionally'
  )
  const pgStep = namedStep(checkBlock, 'Run analytics-server PostgreSQL integration tests')
  assert.match(
    pgStep,
    /TEST_DATABASE_URL: postgres:\/\/analytics:analytics_test_password@127\.0\.0\.1:5432\/analytics_test\?sslmode=disable/
  )
  const trapPos = pgStep.indexOf("trap 'docker rm -f analytics-pg")
  const runPos = pgStep.indexOf('docker run -d --name analytics-pg')
  assert.ok(trapPos >= 0 && runPos > trapPos, 'postgres cleanup trap must be registered before docker run')
  assert.match(pgStep, /docker inspect -f '\{\{\.State\.Running\}\}' analytics-pg/)
  assert.match(pgStep, /pg_isready -h 127\.0\.0\.1 -p 5432 -U analytics -d analytics_test/)
  assert.match(
    pgStep,
    /docker exec -e PGPASSWORD=analytics_test_password analytics-pg psql -h 127\.0\.0\.1 -p 5432 -U analytics -d analytics_test -c 'SELECT 1'/
  )
  assert.match(pgStep, /if \[ "\$pg_ready" != "true" \]; then/)
  assert.match(pgStep, /postgres:17-alpine/, 'analytics-server integration postgres container must track PG 17')

  const golangciInstall = namedStep(checkBlock, 'Install golangci-lint')
  assert.match(
    golangciInstall,
    /uses: golangci\/golangci-lint-action@ba0d7d2ec06a0ea1cb5fa41b2e4a3ab91d21278a/,
    'Install golangci-lint must pin golangci-lint-action to a 40-char commit SHA'
  )
  assert.match(golangciInstall, /install-only: 'true'/, 'Install golangci-lint must use install-only mode')
  assert.match(golangciInstall, /skip-cache: 'true'/, 'PR check must not write to GitHub Actions cache')

  const pwRestore = namedStep(checkBlock, 'Restore Playwright browsers')
  const pwInstall = namedStep(checkBlock, 'Install Playwright browsers')
  assert.match(pwRestore, /id: playwright-cache/)
  assert.match(pwInstall, /if: steps\.playwright-cache\.outputs\.cache-hit != 'true'/)

  const warmCiGo = namedStep(workflowJob(workflowText['ci.yml'], 'warm-ci-caches'), 'Warm Go module and build caches')
  assert.match(warmCiGo, /go test -c -trimpath -buildvcs=false -o "\$RUNNER_TEMP\/interweave-test-warm" \./)
  assert.match(warmCiGo, /trap 'rm -rf[^\n]*\$RUNNER_TEMP\/interweave-test-warm/)

  const warmWailsGo = namedStep(
    workflowJob(workflowText['ci.yml'], 'warm-wails-caches'),
    'Warm Go module and build caches'
  )
  assert.match(warmWailsGo, /go test -c -trimpath -buildvcs=false -o "\$RUNNER_TEMP\/interweave-test-warm" \./)
  assert.match(warmWailsGo, /go test -c -trimpath -buildvcs=false -o "\$RUNNER_TEMP\/interweave-test-warm\.exe" \./)
  assert.match(
    warmWailsGo,
    /trap 'rm -rf[^\n]*\$RUNNER_TEMP\/interweave-test-warm[^\n]*\$RUNNER_TEMP\/interweave-test-warm\.exe/
  )
}

// deploy-pages.yml 动态去重上游 workspace 包构建且不接入 Remote Cache。
{
  const buildStep = namedStep(workflowJob(workflowText['deploy-pages.yml'], 'build'), 'Build demo apps')
  assert.match(buildStep, /UPSTREAM_FILTERS\+=\(--filter="\{\.\/apps\/\$\{APP_DIR\}\}\^\.\.\."\)/)
  assert.match(buildStep, /pnpm exec turbo build "\$\{UPSTREAM_FILTERS\[@\]\}"/)
  assert.match(buildStep, /GITHUB_BASE_PATH="\/mono\/\$\{APP_DIR\}\/" pnpm --filter "\.\/apps\/\$\{APP_DIR\}" build/)
}

// deploy-pages.yml 生成 /mono/ 根重定向页 deploy/index.html 与 SPA 404 恢复页（结构 + 真实 bash/vm 单测）。
{
  const buildJobText = workflowJob(workflowText['deploy-pages.yml'], 'build')
  const demoAppsMatch = buildJobText.match(/^ {6}DEMO_APPS:[ \t]+(.+)$/m)
  assert.ok(demoAppsMatch, 'deploy-pages.yml build job must declare env.DEMO_APPS')
  const demoAppsValue = demoAppsMatch[1].trim()
  const demoAppsList = demoAppsValue.split(/\s+/).filter(Boolean)
  assert.ok(demoAppsList.length > 0, 'DEMO_APPS must list at least one app')

  const prepareStep = namedStep(buildJobText, 'Prepare deployment directory')
  assert.match(prepareStep, /shell: bash/)
  assert.match(prepareStep, /<<'EOFINDEX'/)

  const scriptMatch = prepareStep.match(/ {8}run: \|\n([\s\S]+)$/)
  assert.ok(scriptMatch, 'Prepare deployment directory step must contain a block bash script')
  const prepareScript = scriptMatch[1]
    .split('\n')
    .map(line => line.replace(/^ {10}/, ''))
    .join('\n')

  const extractInlineScript = html => {
    const match = html.match(/<script>([\s\S]*?)<\/script>/)
    assert.ok(match, 'expected inline <script> block')
    return match[1]
  }

  const runInlineScript = (code, { pathname, search = '', hash = '' }) => {
    const replaced = []
    const written = []
    const doc = {
      title: '',
      write: html => {
        written.push(html)
      }
    }
    vm.runInNewContext(code, {
      location: {
        pathname,
        search,
        hash,
        replace: url => {
          replaced.push(url)
        }
      },
      document: doc,
      encodeURIComponent,
      Set
    })
    return { replaced, title: doc.title, written: written.join('') }
  }

  // 正常构建产物目录、deploy/index.html 重定向与 deploy/404.html SPA 恢复校验
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-pages-prepare-'))
  try {
    for (const appDir of demoAppsList) {
      const distDir = path.join(tmpDir, 'apps', appDir, 'dist')
      fs.mkdirSync(distDir, { recursive: true })
      fs.writeFileSync(path.join(distDir, 'index.html'), `<!doctype html><title>${appDir}</title>`)
    }
    fs.mkdirSync(path.join(tmpDir, 'deploy'), { recursive: true })
    fs.writeFileSync(path.join(tmpDir, 'deploy', 'stale.txt'), 'stale')

    const res = spawnSync('bash', ['--noprofile', '--norc', '-c', prepareScript], {
      cwd: tmpDir,
      env: { ...process.env, BASH_ENV: '', ENV: '', DEMO_APPS: demoAppsValue },
      encoding: 'utf8'
    })
    assert.equal(res.status, 0, `prepare step failed: ${res.stderr}`)

    assert.equal(fs.existsSync(path.join(tmpDir, 'deploy', 'stale.txt')), false, 'stale deploy files must be cleaned')
    for (const appDir of demoAppsList) {
      assert.equal(
        fs.readFileSync(path.join(tmpDir, 'deploy', appDir, 'index.html'), 'utf8'),
        `<!doctype html><title>${appDir}</title>`
      )
    }

    const indexHtml = fs.readFileSync(path.join(tmpDir, 'deploy', 'index.html'), 'utf8')
    assert.match(indexHtml, /^<!doctype html>/i)
    assert.match(indexHtml, /<meta http-equiv="refresh" content="0; url=\/" \/>/)
    assert.match(indexHtml, /<link rel="canonical" href="https:\/\/greypan\.com\/" \/>/)
    assert.match(indexHtml, /<a href="\/">greypan\.com<\/a>/)

    const indexExec = runInlineScript(extractInlineScript(indexHtml), { pathname: '/mono/' })
    assert.deepEqual(indexExec.replaced, ['/'])

    const notFoundHtml = fs.readFileSync(path.join(tmpDir, 'deploy', '404.html'), 'utf8')
    assert.ok(notFoundHtml.includes(`'${demoAppsValue}'`), '404.html must expand DEMO_APPS')
    const notFoundScript = extractInlineScript(notFoundHtml)

    const knownAppRoute = runInlineScript(notFoundScript, {
      pathname: `/mono/${demoAppsList[0]}/components/button`,
      search: '?tab=api',
      hash: '#props'
    })
    assert.deepEqual(knownAppRoute.replaced, [
      `/mono/${demoAppsList[0]}/?redirect=%2Fcomponents%2Fbutton%3Ftab%3Dapi%23props`
    ])

    for (const unknownPath of ['/mono/unknown/page', `/mono/${demoAppsList[0]}-other/page`]) {
      const unknownExec = runInlineScript(notFoundScript, { pathname: unknownPath })
      assert.deepEqual(unknownExec.replaced, [], `unknown path ${unknownPath} must not redirect`)
      assert.equal(unknownExec.title, '404')
      assert.ok(unknownExec.written.includes('<a href="/">Go home</a>'))
      assert.ok(!unknownExec.written.includes('/mono/'), '404 fallback link must not loop back to /mono/')
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }

  // 空/纯空白 DEMO_APPS 快速失败
  const emptyTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-pages-empty-'))
  try {
    const res = spawnSync('bash', ['--noprofile', '--norc', '-c', prepareScript], {
      cwd: emptyTmpDir,
      env: { ...process.env, BASH_ENV: '', ENV: '', DEMO_APPS: '   \t\n' },
      encoding: 'utf8'
    })
    assert.notEqual(res.status, 0, 'whitespace-only DEMO_APPS must fail fast')
    assert.equal(fs.existsSync(path.join(emptyTmpDir, 'deploy', 'index.html')), false)
  } finally {
    fs.rmSync(emptyTmpDir, { recursive: true, force: true })
  }
}

// changeset-version.yml 空壳 changeset 快退预检（结构 + 真实 bash 子进程单测）。
{
  const versionText = workflowText['changeset-version.yml']
  const precheckStep = namedStep(workflowJob(versionText, 'version'), 'Precheck pending Changesets')
  assert.match(precheckStep, /id: precheck/)
  assert.match(
    versionText,
    /if: steps\.precheck\.outputs\.has-work == 'true'\n {8}uses: \.\/\.github\/actions\/setup-deps/
  )
  assert.match(
    namedStep(workflowJob(versionText, 'version'), 'Detect pending Changesets'),
    /if: steps\.precheck\.outputs\.has-work == 'true'/
  )
  assert.match(
    namedStep(workflowJob(versionText, 'version'), 'Create or update version pull request'),
    /if: steps\.precheck\.outputs\.has-work == 'true' && steps\.changesets\.outputs\.has-changesets == 'true'/
  )

  const scriptMatch = precheckStep.match(/ {8}run: \|\n([\s\S]+)$/)
  assert.ok(scriptMatch, 'precheck step must contain a block bash script')
  const precheckScript = scriptMatch[1]
    .split('\n')
    .map(line => line.replace(/^ {10}/, ''))
    .join('\n')

  const runPrecheckFixture = files => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'changeset-precheck-'))
    const outputFile = path.join(tmpDir, 'github-output.txt')
    fs.mkdirSync(path.join(tmpDir, '.changeset'), { recursive: true })
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(tmpDir, '.changeset', name), content)
    }
    try {
      const res = spawnSync('bash', ['--noprofile', '--norc', '-c', precheckScript], {
        cwd: tmpDir,
        env: { ...process.env, BASH_ENV: '', ENV: '', GITHUB_OUTPUT: outputFile },
        encoding: 'utf8'
      })
      assert.equal(res.status, 0, `precheck failed: ${res.stderr}`)
      return fs.readFileSync(outputFile, 'utf8').trim()
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  }

  assert.equal(runPrecheckFixture({}), 'has-work=false', 'empty .changeset dir skips')
  assert.equal(runPrecheckFixture({ 'README.md': '# Changesets\n' }), 'has-work=false', 'README-only skips')
  assert.equal(runPrecheckFixture({ 'empty.md': '---\n---\n' }), 'has-work=false', 'empty frontmatter (LF) skips')
  assert.equal(
    runPrecheckFixture({ 'empty-crlf.md': '---\r\n---\r\n' }),
    'has-work=false',
    'empty frontmatter (CRLF) skips'
  )
  assert.equal(
    runPrecheckFixture({ 'comment.md': '---\n# internal change\n\n---\nBody\n' }),
    'has-work=false',
    'comment-only frontmatter skips'
  )
  assert.equal(
    runPrecheckFixture({ 'real.md': '---\n"@greypan/dev-kit": patch\n---\nFix\n' }),
    'has-work=true',
    'package bump triggers work'
  )
  assert.equal(
    runPrecheckFixture({ 'malformed-open.md': 'not frontmatter\n' }),
    'has-work=true',
    'missing opening --- fails closed'
  )
  assert.equal(
    runPrecheckFixture({ 'malformed-close.md': '---\n\n' }),
    'has-work=true',
    'missing closing --- fails closed'
  )
  assert.equal(
    runPrecheckFixture({ 'pre.json': '{"mode":"pre"}\n', 'empty.md': '---\n---\n' }),
    'has-work=true',
    'pre.json fails closed'
  )
}

{
  const extRelease = workflowText['extensions-release.yml']
  assert.ok(extRelease, 'extensions-release.yml must exist')
  const extParsed = parsed['extensions-release.yml']
  const extPrTrigger = extParsed.triggers.find(item => item.on === 'pull_request')
  assert.ok(extPrTrigger, 'extensions-release.yml must trigger on pull_request')
  assert.deepEqual(extPrTrigger.types, ['closed'])
  assert.deepEqual(extPrTrigger.branches, ['main'])
  assert.ok(
    extParsed.triggers.some(item => item.on === 'workflow_dispatch'),
    'extensions-release.yml must retain workflow_dispatch for manual recovery'
  )
  assert.equal(
    extParsed.jobs.prepare.if,
    "(github.event_name == 'pull_request' && github.event.pull_request.merged == true && github.event.pull_request.head.ref == 'changeset-release/main' && github.event.pull_request.head.repo.full_name == github.repository) || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main')",
    'extensions-release.yml prepare must run only for merged same-repo changeset PRs or main workflow_dispatch'
  )
  assertCheckoutRef(
    extRelease,
    'prepare',
    "${{ github.event_name == 'pull_request' && github.event.pull_request.merge_commit_sha || github.sha }}"
  )
  assert.match(extRelease, /apps\/interweave\/extensions\/\*\/package\.json/)
  assert.match(extRelease, /apps\/interweave\/extensions\/\*\/manifest\.json/)
  assert.match(extRelease, /sync-extension-versions\.mjs --check/)
  assert.match(extRelease, /detect-changed-extensions\.mjs/)
  assert.match(extRelease, /publish-extension-release\.mjs/)
  assert.match(
    workflowJob(extRelease, 'publish'),
    /mise-install: \$\{\{ matrix\.hasBackend && 'node pnpm go' \|\| 'node pnpm' \}\}/,
    'extensions-release publish job runs pnpm install/build and must install pnpm via mise'
  )
  assert.match(
    workflowJob(extRelease, 'publish'),
    /pnpm exec turbo build --filter="\$PACKAGE_NAME"/,
    'extensions-release publish job must build full workspace dependency graph via turbo'
  )
  assert.match(
    workflowJob(extRelease, 'publish'),
    /go build -trimpath -buildvcs=false/,
    'extensions-release Go build must pass -buildvcs=false'
  )
  assert.doesNotMatch(extRelease, /TURBO_TOKEN/)

  const deployPagesBuild = workflowJob(workflowText['deploy-pages.yml'], 'build')
  assert.match(
    namedStep(deployPagesBuild, 'Enforce main branch deployment guard'),
    /GITHUB_REF.*refs\/heads\/main/,
    'deploy-pages.yml must enforce refs/heads/main guard'
  )

  assert.deepEqual(
    parsed['changeset-version.yml'].permissions,
    { contents: 'read' },
    'changeset-version.yml top-level permissions must remain read-only'
  )
  assert.deepEqual(parsed['changeset-version.yml'].jobs.version.permissions, {
    contents: 'write',
    'pull-requests': 'write'
  })

  const setupDepsAction = fs.readFileSync(path.join(repoRoot, '.github/actions/setup-deps/action.yml'), 'utf8')
  assert.match(
    setupDepsAction,
    /pnpm_store_path="\$\(pnpm store path\)"[\s\S]*if \[ -z "\$pnpm_store_path" \]; then[\s\S]*echo "path=\$\{pnpm_store_path\}"/,
    'setup-deps must capture and validate pnpm store path outside echo so missing pnpm fails immediately'
  )
}

// ============================================================================
// 全仓通用 6 项静态安全门禁（覆盖全部 workflows/*.yml + 复合 actions/*/action.yml）
// ============================================================================
{
  const actionDirs = fs
    .readdirSync(path.join(repoRoot, '.github/actions'), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort(compareStrings)
  const actionFiles = Object.fromEntries(
    actionDirs.map(name => [
      `.github/actions/${name}/action.yml`,
      fs.readFileSync(path.join(repoRoot, '.github/actions', name, 'action.yml'), 'utf8')
    ])
  )
  const allYamlTargets = {
    ...Object.fromEntries(Object.entries(workflowText).map(([file, text]) => [`.github/workflows/${file}`, text])),
    ...actionFiles
  }

  // 1. 解析器加固单测：单行 permissions: write-all 必须判红、宽字符 job ID 必须识别
  assert.throws(() =>
    assertPullRequestValidationIsReadOnly(
      parseWorkflow(
        'name: Bad\non:\n  pull_request:\n    branches: [main]\npermissions: write-all\njobs:\n  a:\n    runs-on: ubuntu-latest\n'
      )
    )
  )
  assert.throws(() =>
    assertPullRequestValidationIsReadOnly(
      parseWorkflow(
        'name: Bad\non:\n  pull_request:\n    branches: [main]\npermissions:\n  contents: read\njobs:\n  Bad_Job:\n    permissions: write-all\n    runs-on: ubuntu-latest\n'
      )
    )
  )

  // 2. 全局 SHA Pinning 门禁（显式最小 actions/* 白名单 + major tag 校验 + 覆盖全部 docker/* 与复合 action）
  assert.ok(
    !ALLOWED_TAGGED_ACTIONS.includes('actions/create-github-app-token'),
    'actions/create-github-app-token must never be in the tagged action allowlist'
  )
  for (const [label, text] of Object.entries(allYamlTargets)) {
    assert.deepEqual(
      unpinnedActionViolations(text),
      [],
      `${label} contains actions or docker images not pinned to a 40-char SHA / sha256 digest`
    )
  }
  assert.equal(unpinnedActionViolations('    steps:\n      - uses: docker/setup-buildx-action@v4\n').length, 1)
  assert.equal(unpinnedActionViolations('    steps:\n      - uses: actions/create-github-app-token@v3\n').length, 1)
  assert.equal(unpinnedActionViolations('    steps:\n      - uses: actions/checkout@main\n').length, 1)
  assert.equal(unpinnedActionViolations('    steps:\n      - uses: docker://alpine:3.20\n').length, 1)
  assert.equal(
    unpinnedActionViolations('  steps:\n    - uses: jdx/mise-action@v4\n').length,
    1,
    'SHA pinning must catch 4-space composite action steps'
  )

  // 3. 全局 job timeout-minutes 门禁
  for (const [file, text] of Object.entries(workflowText)) {
    assert.deepEqual(missingTimeoutViolations(text), [], `${file} has jobs without explicit timeout-minutes`)
  }
  assert.equal(
    missingTimeoutViolations('name: T\non: workflow_dispatch\njobs:\n  no_timeout:\n    runs-on: ubuntu-latest\n')
      .length,
    1
  )

  // 4. 全局防 Shell 表达式注入门禁（覆盖 6 格 workflow 与 4 格 action，含 |2- 与多行 plain scalar，绝不跳过 run: 内 # 行）
  for (const [label, text] of Object.entries(allYamlTargets)) {
    assert.deepEqual(
      shellExpressionInjectionViolations(text),
      [],
      `${label} must pass dynamic expressions via env: instead of interpolating \${{ ... }} in run:`
    )
  }
  assert.equal(
    shellExpressionInjectionViolations(
      'jobs:\n  a:\n    steps:\n      - run: |\n          # PR: ${{ github.event.pull_request.title }}\n          echo ok\n'
    ).length,
    1,
    'shell injection gate must reject ${{ ... }} even inside # lines of run: block scalars'
  )
  assert.equal(
    shellExpressionInjectionViolations(
      'jobs:\n  a:\n    steps:\n      - run: |2-\n          echo ${{ github.event.pull_request.title }}\n'
    ).length,
    1,
    'shell injection gate must handle YAML 1.2 indent-first block scalar headers like |2-'
  )
  assert.equal(
    shellExpressionInjectionViolations(
      'jobs:\n  a:\n    steps:\n      - run: echo a\n          ${{ github.event.pull_request.title }}\n'
    ).length,
    1,
    'shell injection gate must catch multiline plain scalar run: continuations'
  )
  assert.equal(
    shellExpressionInjectionViolations('runs:\n  using: composite\n  steps:\n    - run: echo ${{ inputs.foo }}\n')
      .length,
    1,
    'shell injection gate must catch inline run: inside 4-space composite actions'
  )
  assert.deepEqual(
    shellExpressionInjectionViolations(
      'jobs:\n  a:\n    steps:\n      # comment: ${{ github.event.pull_request.title }}\n      - run: echo safe\n'
    ),
    [],
    'YAML comments outside run: must not false-positive'
  )

  // 5. 全局 persist-credentials: false 门禁（覆盖 workflow 与复合 action，并校验白名单 3 个 job 真实存在）
  for (const [file, allowedJobs] of Object.entries(PERSIST_CREDENTIALS_ALLOWLIST)) {
    assert.ok(parsed[file], `persist-credentials allowlist workflow ${file} must exist`)
    for (const jobId of allowedJobs) {
      assert.ok(parsed[file].jobs[jobId], `persist-credentials allowlist job ${file}:${jobId} must exist`)
    }
  }
  for (const [label, text] of Object.entries(allYamlTargets)) {
    const wfFile = label.startsWith('.github/workflows/') ? path.basename(label) : ''
    const allowPersistJobs = wfFile ? (PERSIST_CREDENTIALS_ALLOWLIST[wfFile] ?? []) : []
    assert.deepEqual(
      checkoutPersistCredentialsViolations(text, { allowPersistJobs }),
      [],
      `${label} has actions/checkout without persist-credentials: false`
    )
  }
  assert.equal(
    checkoutPersistCredentialsViolations('jobs:\n  a:\n    steps:\n      - uses: actions/checkout@v7\n').length,
    1
  )
  assert.equal(
    checkoutPersistCredentialsViolations('runs:\n  using: composite\n  steps:\n    - uses: actions/checkout@v7\n')
      .length,
    1,
    'persist-credentials gate must catch 4-space composite action checkouts'
  )

  // 6. 全局 sparse-checkout cone mode 目录校验（覆盖 workflow 与复合 action）+ pr-review-report tracked 覆盖断言
  for (const [label, text] of Object.entries(allYamlTargets)) {
    assert.deepEqual(
      sparseCheckoutPathViolations(text, repoRoot),
      [],
      `${label} sparse-checkout cone mode entries must all be existing repository directories`
    )
  }
  assert.equal(
    sparseCheckoutPathViolations(
      'jobs:\n  a:\n    steps:\n      - uses: actions/checkout@v7\n        with:\n          sparse-checkout: |\n            .claude/settings.json\n',
      repoRoot
    ).length,
    1,
    'passing a file path to cone-mode sparse-checkout must fail validation'
  )
  assert.equal(
    sparseCheckoutPathViolations(
      'runs:\n  using: composite\n  steps:\n    - uses: actions/checkout@v7\n      with:\n        sparse-checkout: .claude/settings.json\n',
      repoRoot
    ).length,
    1,
    'sparse-checkout cone mode gate must catch 4-space composite actions'
  )
  {
    const stageActionText = actionFiles['.github/actions/stage-pr-review-inputs/action.yml']
    const trackedBlock = stageActionText.match(/for tracked in([\s\S]*?); do/u)?.[1] ?? ''
    const trackedFiles = trackedBlock
      .split(/\s+/)
      .map(item => item.replace(/\\$/, '').trim())
      .filter(Boolean)
    assert.ok(trackedFiles.length > 0, 'stage-pr-review-inputs must declare tracked files')
    const reportText = workflowText['pr-review-report.yml']
    for (const jobId of Object.keys(parsed['pr-review-report.yml'].jobs)) {
      const jobBlock = workflowJob(reportText, jobId)
      if (!jobBlock.includes('./.github/actions/stage-pr-review-inputs')) continue
      const sparseMatch = jobBlock.match(/sparse-checkout: \|\n((?: {12}\S+\n)+)/)
      assert.ok(sparseMatch, `pr-review-report.yml:${jobId} must declare block sparse-checkout directories`)
      const sparseDirs = sparseMatch[1]
        .trim()
        .split('\n')
        .map(line => line.trim().replace(/\/+$/, ''))
      for (const requiredPath of [...trackedFiles, '.github/scripts/pr-review.mjs']) {
        const covered = sparseDirs.some(dir => requiredPath === dir || requiredPath.startsWith(`${dir}/`))
        assert.ok(
          covered,
          `pr-review-report.yml:${jobId} sparse-checkout [${sparseDirs.join(', ')}] must cover tracked path ${requiredPath}`
        )
      }
    }
  }

  // 7. 脱离 mise 的 CI 生产脚本 Node 20 LTS 兼容守卫（排除 *.test.mjs，保留模板插值代码并识别关键字后正则）
  const collectProductionScripts = dir => {
    const out = []
    const walk = current => {
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (entry.name === 'node_modules' || entry.name === 'dist') continue
          walk(path.join(current, entry.name))
        } else if (entry.isFile() && entry.name.endsWith('.mjs') && !entry.name.endsWith('.test.mjs')) {
          out.push(path.join(current, entry.name))
        }
      }
    }
    walk(dir)
    return out
  }
  const node20Targets = [
    ...collectProductionScripts(path.join(repoRoot, '.github/scripts')),
    ...collectProductionScripts(path.join(repoRoot, 'apps/interweave/scripts')),
    path.join(repoRoot, 'skills/monorepo-change-impact/repo-query.mjs'),
    path.join(repoRoot, 'commitlint.config.js')
  ]
  for (const filePath of node20Targets) {
    const source = fs.readFileSync(filePath, 'utf8')
    assert.deepEqual(
      nodeLtsApiViolations(source),
      [],
      `${path.relative(repoRoot, filePath)} must stay compatible with Node 20.11+ LTS (runner preinstalled Node)`
    )
  }
  assert.deepEqual(
    nodeLtsApiViolations(
      '// comment mentioning import.meta.main and RegExp.escape\n/* Object.groupBy */\nexport const x = 1\n'
    ),
    [],
    'JS comments mentioning Node 22/24 APIs must not trigger false positives'
  )
  assert.equal(nodeLtsApiViolations('if (import.meta.main) console.log(1)\n').length, 1)
  assert.equal(nodeLtsApiViolations('const s = a.union(b)\n').length, 1)
  assert.equal(
    nodeLtsApiViolations('const s = `${RegExp.escape(x)}`\n').length,
    1,
    'template literal ${...} expressions must still be scanned for Node 22+ APIs'
  )
  assert.equal(
    nodeLtsApiViolations("function f(s) { return /'/.test(s) }\nObject.groupBy([], x => x)\n").length,
    1,
    'regex literal after return keyword containing quote must not blind subsequent code'
  )
  assert.equal(
    nodeLtsApiViolations("const db = require('node:sqlite')\n").length,
    1,
    'require("node:sqlite") must be rejected'
  )
  assert.equal(
    nodeLtsApiViolations("import 'node:sqlite'\n").length,
    1,
    'side-effect import "node:sqlite" must be rejected'
  )
  assert.equal(
    sparseCheckoutPathViolations(
      [
        'jobs:',
        '  bad:',
        '    steps:',
        '      - with:',
        '          sparse-checkout: |',
        '            ..',
        '            /tmp',
        '        uses: actions/checkout@v7'
      ].join('\n'),
      repoRoot
    ).length,
    2,
    'sparse-checkout with `- with:` first-line syntax, parent traversal (`..`), or absolute path must be rejected'
  )
  assert.deepEqual(
    checkoutPersistCredentialsViolations(
      [
        'jobs:',
        '  ok:',
        '    steps:',
        '      - with:',
        '          persist-credentials: false',
        '        uses: actions/checkout@v7'
      ].join('\n')
    ),
    [],
    'checkout step starting with `- with:` and `persist-credentials: false` must be accepted'
  )

  // 8. stage-pr-review-inputs 真实 bash 单测：覆盖默认分支工作区快路径、symlink 拒绝与 BASE_REF 浅克隆提取路径
  const stageActionText = actionFiles['.github/actions/stage-pr-review-inputs/action.yml']
  const stageRunMatch = stageActionText.match(/ {6}run: \|\n([\s\S]+)$/)
  assert.ok(stageRunMatch, 'stage-pr-review-inputs action must contain a block bash script')
  const stageScript = stageRunMatch[1]
    .split('\n')
    .map(line => line.replace(/^ {8}/, ''))
    .join('\n')

  // 8a. 默认分支工作区快路径
  const tmpRunner = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-pr-review-fastpath-'))
  const tmpOutput = path.join(tmpRunner, 'github-output.txt')
  try {
    const stageRes = spawnSync('bash', ['--noprofile', '--norc', '-c', stageScript], {
      cwd: repoRoot,
      env: {
        ...process.env,
        BASH_ENV: '',
        ENV: '',
        BASE_SHA: '',
        BASE_REF: '',
        RUNNER_TEMP: tmpRunner,
        GITHUB_OUTPUT: tmpOutput
      },
      encoding: 'utf8'
    })
    assert.equal(stageRes.status, 0, `stage-pr-review-inputs fast path failed: ${stageRes.stderr}`)
    assert.ok(
      fs.existsSync(path.join(tmpRunner, 'trusted/scripts/pr-review.mjs')),
      'fast path must stage .github/scripts/pr-review.mjs'
    )
    assert.ok(
      fs.existsSync(path.join(tmpRunner, 'trusted/.claude/settings.json')),
      'fast path must stage .claude/settings.json'
    )
    assert.ok(
      fs.existsSync(path.join(tmpRunner, 'trusted/pr-review/prompts/review-direct.md')),
      'fast path must stage review-direct.md'
    )
    const outText = fs.readFileSync(tmpOutput, 'utf8')
    assert.match(outText, /^trusted_base_sha=[0-9a-f]{40}$/m, 'fast path must emit trusted_base_sha')
  } finally {
    fs.rmSync(tmpRunner, { recursive: true, force: true })
  }

  // 8b. BASE_REF 路径（模拟 pr-review-gate 浅克隆 PR head + 拉取可信 origin/main 拒绝工作区篡改）与快路径 symlink 拒绝
  const tmpFixture = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-pr-review-baseref-'))
  try {
    const bareOrigin = path.join(tmpFixture, 'origin.git')
    const seedRepo = path.join(tmpFixture, 'seed')
    const shallowHead = path.join(tmpFixture, 'shallow-head')
    const runnerTemp = path.join(tmpFixture, 'runner-temp')
    const ghOut = path.join(tmpFixture, 'gh-output.txt')
    fs.mkdirSync(runnerTemp, { recursive: true })

    const runGit = (cwd, args) => {
      const res = spawnSync('git', args, {
        cwd,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 'Test',
          GIT_AUTHOR_EMAIL: 'test@example.com',
          GIT_COMMITTER_NAME: 'Test',
          GIT_COMMITTER_EMAIL: 'test@example.com'
        },
        encoding: 'utf8'
      })
      assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`)
      return res.stdout.trim()
    }

    runGit(tmpFixture, ['init', '--bare', bareOrigin])
    runGit(tmpFixture, ['init', '-b', 'main', seedRepo])
    const trackedList = (stageActionText.match(/for tracked in([\s\S]*?); do/u)?.[1] ?? '')
      .split(/\s+/)
      .map(item => item.replace(/\\$/, '').trim())
      .filter(Boolean)
    for (const rel of trackedList) {
      const full = path.join(seedRepo, rel)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, `TRUSTED_MAIN:${rel}\n`)
    }
    runGit(seedRepo, ['add', '.'])
    runGit(seedRepo, ['commit', '-m', 'base main'])
    const mainSha = runGit(seedRepo, ['rev-parse', 'HEAD'])
    runGit(seedRepo, ['remote', 'add', 'origin', bareOrigin])
    runGit(seedRepo, ['push', 'origin', 'main'])

    // PR 分支篡改 pr-review.mjs
    runGit(seedRepo, ['checkout', '-b', 'feat/tamper'])
    fs.writeFileSync(path.join(seedRepo, '.github/scripts/pr-review.mjs'), 'TAMPERED_HEAD\n')
    runGit(seedRepo, ['add', '.github/scripts/pr-review.mjs'])
    runGit(seedRepo, ['commit', '-m', 'tamper pr head'])
    runGit(seedRepo, ['push', 'origin', 'feat/tamper'])

    // 模拟 pr-review-gate: 仅 depth=1 浅克隆 PR head 分支（本地没有 main 历史）
    runGit(tmpFixture, ['clone', '--depth=1', '--branch', 'feat/tamper', `file://${bareOrigin}`, shallowHead])
    const baseRefRes = spawnSync('bash', ['--noprofile', '--norc', '-c', stageScript], {
      cwd: shallowHead,
      env: {
        ...process.env,
        BASH_ENV: '',
        ENV: '',
        BASE_SHA: mainSha,
        BASE_REF: 'main',
        RUNNER_TEMP: runnerTemp,
        GITHUB_OUTPUT: ghOut
      },
      encoding: 'utf8'
    })
    assert.equal(baseRefRes.status, 0, `BASE_REF staging failed: ${baseRefRes.stderr}`)
    assert.equal(
      fs.readFileSync(path.join(runnerTemp, 'trusted/scripts/pr-review.mjs'), 'utf8'),
      'TRUSTED_MAIN:.github/scripts/pr-review.mjs\n',
      'BASE_REF path must stage trusted origin/main file rather than tampered PR head copy'
    )
    assert.match(fs.readFileSync(ghOut, 'utf8'), new RegExp(`^trusted_base_sha=${mainSha}$`, 'm'))

    // 快路径遇 symlink 必须 fail-closed 拒绝
    const symlinkTarget = path.join(shallowHead, '.claude/settings.json')
    fs.unlinkSync(symlinkTarget)
    fs.symlinkSync('/etc/hosts', symlinkTarget)
    const symlinkRes = spawnSync('bash', ['--noprofile', '--norc', '-c', stageScript], {
      cwd: shallowHead,
      env: {
        ...process.env,
        BASH_ENV: '',
        ENV: '',
        BASE_SHA: '',
        BASE_REF: '',
        RUNNER_TEMP: path.join(tmpFixture, 'runner-symlink'),
        GITHUB_OUTPUT: path.join(tmpFixture, 'gh-symlink.txt')
      },
      encoding: 'utf8'
    })
    assert.notEqual(symlinkRes.status, 0, 'fast path must reject symlinked tracked files')
  } finally {
    fs.rmSync(tmpFixture, { recursive: true, force: true })
  }
}

console.log('.github/scripts/lib/workflow-topology.test.mjs: all assertions passed')
