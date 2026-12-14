import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  buildTurboTestArgs,
  checkBaseFreshness,
  classifyChangedFiles,
  evaluateBaseFreshness,
  extractDefaultBranchName,
  parsePrePushLines,
  shouldCheckCodeblocks
} from './check-pre-push.mjs'

const repoRoot = path.resolve(import.meta.dirname, '../..')
const scriptPath = path.join(import.meta.dirname, 'check-pre-push.mjs')
const ZERO_SHA = '0000000000000000000000000000000000000000'

{
  const stdin = [
    'refs/heads/feat/demo aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa refs/heads/feat/demo 0000000000000000000000000000000000000000',
    '(delete) 0000000000000000000000000000000000000000 refs/heads/old-branch bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    'refs/tags/v1.0.0 cccccccccccccccccccccccccccccccccccccccc refs/tags/v1.0.0 0000000000000000000000000000000000000000'
  ].join('\n')
  const parsed = parsePrePushLines(stdin)
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0].localRef, 'refs/heads/feat/demo')
}

// CLI fail-closed on empty/malformed stdin, while allowing valid remote branch deletion
{
  const emptyRes = spawnSync(process.execPath, [scriptPath, 'origin'], {
    cwd: repoRoot,
    input: '',
    encoding: 'utf8'
  })
  assert.equal(emptyRes.status, 1)
  assert.match(emptyRes.stderr, /empty stdin/)

  const invalidRes = spawnSync(process.execPath, [scriptPath, 'origin'], {
    cwd: repoRoot,
    input: 'not-a-valid-ref-line\n',
    encoding: 'utf8'
  })
  assert.equal(invalidRes.status, 1)
  assert.match(invalidRes.stderr, /invalid stdin format/)

  const deleteOnlyRes = spawnSync(process.execPath, [scriptPath, 'origin'], {
    cwd: repoRoot,
    input:
      '(delete) 0000000000000000000000000000000000000000 refs/heads/old-branch bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n',
    encoding: 'utf8'
  })
  assert.equal(deleteOnlyRes.status, 0)
}

{
  const docsOnly = classifyChangedFiles(['AGENTS.md', 'docs/agents/workflow.md'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(docsOnly.isDocsOnly, true)
  assert.equal(docsOnly.touchesDocs, true)
  assert.equal(docsOnly.touchesRootFullConfig, false)

  const scriptChange = classifyChangedFiles(['packages/web-ui/scripts/generate-icons.mjs'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(scriptChange.touchesScripts, true)
  assert.equal(scriptChange.isDocsOnly, false)

  const generatedSource = classifyChangedFiles(['packages/web-ui/docs/button.md'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(generatedSource.touchesGeneratedSources, true)

  const navSource = classifyChangedFiles(
    ['packages/doc-demo-kit/src/web-ui-catalog/index.ts'],
    repoRoot,
    'HEAD',
    'HEAD'
  )
  assert.equal(navSource.touchesGeneratedSources, true)

  const rootConfig = classifyChangedFiles(['vite.config.ts'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(rootConfig.touchesRootFullConfig, true)

  const cspellConfig = classifyChangedFiles(['cspell.json'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(cspellConfig.touchesRootFullConfig, true)

  const stylelintConfig = classifyChangedFiles(['.stylelintrc.json'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(stylelintConfig.touchesRootFullConfig, true)

  const stylelintIgnore = classifyChangedFiles(['.stylelintignore'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(stylelintIgnore.touchesRootFullConfig, true)

  const lockfileOnly = classifyChangedFiles(['pnpm-lock.yaml'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(lockfileOnly.touchesRootFullConfig, false)

  const hookScriptChange = classifyChangedFiles(['.agents/hooks/pre-tool-guard.mjs'], repoRoot, 'HEAD', 'HEAD')
  assert.equal(hookScriptChange.isDocsOnly, false)
  assert.equal(hookScriptChange.touchesScripts, true)
}

{
  assert.deepEqual(buildTurboTestArgs({ affected: false, nativeInterweave: true }), [
    'exec',
    'turbo',
    'run',
    'test',
    '--concurrency=50%'
  ])
  assert.deepEqual(buildTurboTestArgs({ affected: false, nativeInterweave: false }), [
    'exec',
    'turbo',
    'run',
    'test',
    '--concurrency=50%',
    '--filter=!@greypan/interweave'
  ])
  assert.deepEqual(buildTurboTestArgs({ affected: true, nativeInterweave: true }), [
    'exec',
    'turbo',
    'run',
    'test',
    '--concurrency=50%',
    '--affected'
  ])
  assert.deepEqual(buildTurboTestArgs({ affected: true, nativeInterweave: false }), [
    'exec',
    'turbo',
    'run',
    'test',
    '--concurrency=50%',
    '--affected',
    '--filter=!@greypan/interweave'
  ])
}

{
  const incremental = { isDocsOnly: false, touchesRootFullConfig: false }

  // 只有三个文档 demo 进入 affected 集合时，affected build 才保证它们的 dist 已就绪。
  assert.equal(
    shouldCheckCodeblocks({ routing: incremental, affectedPackages: new Set(['@greypan/dev-kit-demo']) }),
    true
  )
  assert.equal(
    shouldCheckCodeblocks({
      routing: incremental,
      affectedPackages: new Set(['@greypan/react-web-ui-demo', '@greypan/vue-web-ui-demo'])
    }),
    true
  )
  assert.equal(
    shouldCheckCodeblocks({ routing: incremental, affectedPackages: new Set(['@greypan/js-kit', '//']) }),
    false
  )
  assert.equal(
    shouldCheckCodeblocks({ routing: incremental, affectedPackages: new Set(['//']) }),
    false,
    'scripts-only 变更不应因缺失 demo dist 而假红'
  )

  // 全量模式与 dry-run 失败都保守执行；docs-only 始终跳过。
  assert.equal(
    shouldCheckCodeblocks({
      routing: { isDocsOnly: false, touchesRootFullConfig: true },
      affectedPackages: null
    }),
    true
  )
  assert.equal(shouldCheckCodeblocks({ routing: incremental, affectedPackages: null }), true)
  assert.equal(
    shouldCheckCodeblocks({
      routing: { isDocsOnly: true, touchesRootFullConfig: false },
      affectedPackages: new Set()
    }),
    false
  )
}

// Unit tests: extractDefaultBranchName
{
  assert.equal(extractDefaultBranchName('refs/remotes/origin/main', 'origin'), 'main')
  assert.equal(extractDefaultBranchName('origin/main', 'origin'), 'main')
  assert.equal(extractDefaultBranchName('main', 'origin'), 'main')
  assert.equal(extractDefaultBranchName('upstream/develop', 'upstream'), 'develop')
  assert.equal(extractDefaultBranchName('refs/remotes/origin/release/v2', 'origin'), 'release/v2')
  assert.equal(extractDefaultBranchName('origin/main', 'upstream'), 'main')
  assert.equal(extractDefaultBranchName('origin/origin/main', 'origin'), 'origin/main')
  assert.equal(extractDefaultBranchName('origin/main', ''), 'main')
  assert.equal(extractDefaultBranchName('', 'origin'), 'main')
}

// Unit tests: evaluateBaseFreshness
{
  const sha = '1234567890abcdef1234567890abcdef12345678'
  const baseInput = {
    remoteName: 'origin',
    defaultBase: 'origin/main',
    defaultBranch: 'main',
    remoteRef: 'refs/heads/feat/demo',
    remoteSha: ZERO_SHA,
    targetBaseSha: sha,
    targetSource: 'remote',
    ancestorStatus: 'behind'
  }

  const firstPushRemoteNamed = evaluateBaseFreshness(baseInput)
  assert.equal(firstPushRemoteNamed.action, 'block')
  assert.match(firstPushRemoteNamed.message, /git fetch origin main && git rebase origin\/main/)
  assert.match(firstPushRemoteNamed.message, /PRE_PUSH_ALLOW_STALE_BASE=1/)

  const firstPushRemoteUrl = evaluateBaseFreshness({
    ...baseInput,
    remoteName: 'https://github.com/pan-Z2l0aHVi/mono.git'
  })
  assert.equal(firstPushRemoteUrl.action, 'block')
  assert.match(firstPushRemoteUrl.message, /git rebase FETCH_HEAD/)

  const firstPushLocalFallback = evaluateBaseFreshness({
    ...baseInput,
    targetSource: 'local'
  })
  assert.equal(firstPushLocalFallback.action, 'block')
  assert.match(firstPushLocalFallback.message, /local fallback/)
  assert.match(firstPushLocalFallback.message, /git rebase origin\/main/)

  const upToDate = evaluateBaseFreshness({
    ...baseInput,
    ancestorStatus: 'up-to-date'
  })
  assert.equal(upToDate.action, 'pass')
  assert.equal(upToDate.warnings.length, 0)

  const ancestorErr = evaluateBaseFreshness({
    ...baseInput,
    ancestorStatus: 'error',
    ancestorError: 'corrupt object'
  })
  assert.equal(ancestorErr.action, 'pass')
  assert.equal(ancestorErr.warnings.length, 1)
  assert.match(ancestorErr.warnings[0], /corrupt object/)

  const bypassed = evaluateBaseFreshness({
    ...baseInput,
    allowStaleBase: true
  })
  assert.equal(bypassed.action, 'skip')
  assert.equal(bypassed.warnings.length, 1)
  assert.match(bypassed.warnings[0], /PRE_PUSH_ALLOW_STALE_BASE=1/)

  const incrementalBehind = evaluateBaseFreshness({
    ...baseInput,
    remoteSha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    targetSource: 'local'
  })
  assert.equal(incrementalBehind.action, 'notice')
  assert.match(incrementalBehind.message, /no action needed/)

  const pushMain = evaluateBaseFreshness({
    ...baseInput,
    remoteRef: 'refs/heads/main'
  })
  assert.equal(pushMain.action, 'skip')

  const pushCiRelease = evaluateBaseFreshness({
    ...baseInput,
    remoteRef: 'refs/heads/changeset-release/main',
    isCiReleaseBranch: true
  })
  assert.equal(pushCiRelease.action, 'skip')
}

// Integration tests: checkBaseFreshness against real temporary Git repos
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pre-push-freshness-'))
  const gitMust = (cwd, args) => {
    const res = spawnSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
      { cwd, encoding: 'utf8' }
    )
    assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`)
    return (res.stdout || '').trim()
  }

  try {
    const bareDir = path.join(tmpDir, 'remote.git')
    const cloneA = path.join(tmpDir, 'clone-a')
    const cloneB = path.join(tmpDir, 'clone-b')
    fs.mkdirSync(bareDir)
    gitMust(bareDir, ['init', '--bare', '-b', 'main'])

    gitMust(tmpDir, ['clone', bareDir, cloneA])
    fs.writeFileSync(path.join(cloneA, 'README.md'), 'init\n')
    gitMust(cloneA, ['add', 'README.md'])
    gitMust(cloneA, ['commit', '-m', 'init'])
    gitMust(cloneA, ['push', '-u', 'origin', 'main'])

    gitMust(tmpDir, ['clone', bareDir, cloneB])

    // cloneA creates a feature branch from initial main
    gitMust(cloneA, ['checkout', '-b', 'feat/demo'])
    fs.writeFileSync(path.join(cloneA, 'feat.txt'), 'feat1\n')
    gitMust(cloneA, ['add', 'feat.txt'])
    gitMust(cloneA, ['commit', '-m', 'feat: add feature'])
    const featSha1 = gitMust(cloneA, ['rev-parse', 'HEAD'])

    // cloneB advances origin/main (cloneA has NOT fetched yet)
    fs.writeFileSync(path.join(cloneB, 'main-update.txt'), 'upstream\n')
    gitMust(cloneB, ['add', 'main-update.txt'])
    gitMust(cloneB, ['commit', '-m', 'chore: upstream main commit'])
    gitMust(cloneB, ['push', 'origin', 'main'])

    // 1. First push behind remote main (even before local fetch) -> block
    const blockedRes = checkBaseFreshness({
      cwd: cloneA,
      remoteName: 'origin',
      defaultBase: 'origin/main',
      localSha: featSha1,
      remoteRef: 'refs/heads/feat/demo',
      remoteSha: ZERO_SHA,
      env: { ...process.env }
    })
    assert.equal(blockedRes.action, 'block')
    assert.match(blockedRes.message, /behind origin\/main/)
    assert.match(blockedRes.message, /git fetch origin main && git rebase origin\/main/)

    // 2. Narrow escape hatch PRE_PUSH_ALLOW_STALE_BASE=1 -> skip with audit warning
    const exemptRes = checkBaseFreshness({
      cwd: cloneA,
      remoteName: 'origin',
      defaultBase: 'origin/main',
      localSha: featSha1,
      remoteRef: 'refs/heads/feat/demo',
      remoteSha: ZERO_SHA,
      env: { ...process.env, PRE_PUSH_ALLOW_STALE_BASE: '1' }
    })
    assert.equal(exemptRes.action, 'skip')
    assert.equal(exemptRes.warnings.length, 1)
    assert.match(exemptRes.warnings[0], /PRE_PUSH_ALLOW_STALE_BASE=1/)

    // 3. Incremental push when local origin/main is NOT fetched yet -> zero-network local pass
    const incPassRes = checkBaseFreshness({
      cwd: cloneA,
      remoteName: 'origin',
      defaultBase: 'origin/main',
      localSha: featSha1,
      remoteRef: 'refs/heads/feat/demo',
      remoteSha: featSha1,
      env: { ...process.env }
    })
    assert.equal(incPassRes.action, 'pass')
    assert.equal(incPassRes.warnings.length, 0)

    // 4. Fetch origin/main in cloneA (still not rebased):
    //    - Incremental push -> notice (pure local, non-blocking)
    //    - Unreachable remote on first push -> falls back to local origin/main -> block with local fallback
    gitMust(cloneA, ['fetch', 'origin', 'main'])

    const incNoticeRes = checkBaseFreshness({
      cwd: cloneA,
      remoteName: 'origin',
      defaultBase: 'origin/main',
      localSha: featSha1,
      remoteRef: 'refs/heads/feat/demo',
      remoteSha: featSha1,
      env: { ...process.env }
    })
    assert.equal(incNoticeRes.action, 'notice')
    assert.match(incNoticeRes.message, /no action needed/)

    const missingRemotePath = path.join(tmpDir, 'does-not-exist.git')
    gitMust(cloneA, ['remote', 'add', 'broken', missingRemotePath])
    const fallbackRes = checkBaseFreshness({
      cwd: cloneA,
      remoteName: 'broken',
      defaultBase: 'origin/main',
      localSha: featSha1,
      remoteRef: 'refs/heads/feat/demo',
      remoteSha: ZERO_SHA,
      env: { ...process.env }
    })
    assert.equal(fallbackRes.action, 'block')
    assert.equal(fallbackRes.warnings.length, 1)
    assert.match(fallbackRes.warnings[0], /falling back to local/)
    assert.match(fallbackRes.message, /local fallback/)

    // 5. After rebasing onto origin/main -> first push passes
    gitMust(cloneA, ['rebase', 'origin/main'])
    const rebasedSha = gitMust(cloneA, ['rev-parse', 'HEAD'])
    const passAfterRebase = checkBaseFreshness({
      cwd: cloneA,
      remoteName: 'origin',
      defaultBase: 'origin/main',
      localSha: rebasedSha,
      remoteRef: 'refs/heads/feat/demo',
      remoteSha: ZERO_SHA,
      env: { ...process.env }
    })
    assert.equal(passAfterRebase.action, 'pass')
    assert.equal(passAfterRebase.warnings.length, 0)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

console.log('scripts/checks/check-pre-push.test.mjs: all assertions passed')
