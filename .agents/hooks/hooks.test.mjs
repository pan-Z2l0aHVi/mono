import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  classifyProtectedPath,
  evaluateHookPayload,
  evaluateShellCommand,
  extractApplyPatchPaths,
  loadPolicy,
  tokenizeShellCommands
} from './pre-tool-guard.mjs'
import { buildReadinessWarnings } from './session-ready-check.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const policy = loadPolicy()

// 1. Single source of truth consistency: policy.json generatedArtifacts must match .claude/settings.json Edit deny list
{
  const settings = JSON.parse(fs.readFileSync(path.join(repoRoot, '.claude/settings.json'), 'utf8'))
  const claudeEditDenies = settings.permissions.deny
    .filter(entry => entry.startsWith('Edit(./') && entry.endsWith(')'))
    .map(entry => entry.slice('Edit(./'.length, -1))
  assert.deepEqual(
    [...policy.generatedArtifacts].sort((a, b) => a.localeCompare(b)),
    [...claudeEditDenies].sort((a, b) => a.localeCompare(b)),
    'policy.json generatedArtifacts must stay in sync with .claude/settings.json permissions.deny'
  )
}

// 2. Protected path classification (generated, sensitive, exceptions, guardSelf, traversal)
{
  const fakeWorktree = {
    toplevel: repoRoot,
    gitDir: path.join(repoRoot, '.git/worktrees/wt-test'),
    gitCommonDir: path.join(repoRoot, '.git'),
    isMainWorktree: false
  }

  assert.equal(
    classifyProtectedPath('apps/react-web-ui-demo/src/generated/button.meta.js', repoRoot, fakeWorktree, policy)
      .blocked,
    true
  )
  assert.equal(
    classifyProtectedPath('packages/web-ui/src/icons/index.ts', repoRoot, fakeWorktree, policy).blocked,
    true
  )
  assert.equal(
    classifyProtectedPath('apps/interweave/frontend/bindings/models.ts', repoRoot, fakeWorktree, policy).blocked,
    true
  )
  assert.equal(classifyProtectedPath('apps/interweave/../../.env.local', repoRoot, fakeWorktree, policy).blocked, true)
  assert.equal(
    classifyProtectedPath('.env.example', repoRoot, fakeWorktree, policy).blocked,
    false,
    '.env.example must be allowed'
  )
  assert.equal(classifyProtectedPath('.npmrc', repoRoot, fakeWorktree, policy).blocked, true)
  assert.equal(classifyProtectedPath('.mise.toml', repoRoot, fakeWorktree, policy).blocked, true)
  assert.equal(
    classifyProtectedPath('.agents/hooks/pre-tool-guard.mjs', repoRoot, fakeWorktree, policy, {}).blocked,
    true
  )
  assert.equal(
    classifyProtectedPath('.agents/hooks/pre-tool-guard.mjs', repoRoot, fakeWorktree, policy, {
      MONO_ALLOW_GUARD_EDIT: '1'
    }).blocked,
    false
  )
  assert.equal(classifyProtectedPath('packages/js-kit/src/index.ts', repoRoot, fakeWorktree, policy).blocked, false)
}

// 3. Codex apply_patch header extraction & fail-closed on empty paths
{
  const patch = [
    '*** Begin Patch',
    '*** Update File: packages/js-kit/src/index.ts',
    '@@ -1 +1 @@',
    '-a',
    '+b',
    '*** Move to: packages/web-ui/src/icons/foo.ts',
    '*** Add File: .env',
    '*** End Patch'
  ].join('\n')

  assert.deepEqual(extractApplyPatchPaths(patch), [
    'packages/js-kit/src/index.ts',
    'packages/web-ui/src/icons/foo.ts',
    '.env'
  ])

  const blockedCodex = evaluateHookPayload({ tool_name: 'apply_patch', tool_input: { input: patch } }, repoRoot, {
    policy
  })
  assert.equal(blockedCodex.blocked, true)

  const failClosedEmpty = evaluateHookPayload({ tool_name: 'Edit', tool_input: {} }, repoRoot, { policy })
  assert.equal(failClosedEmpty.blocked, true)

  const claudeMultiEdit = evaluateHookPayload(
    {
      tool_name: 'MultiEdit',
      tool_input: {
        edits: [
          { file_path: 'packages/js-kit/src/index.ts' },
          { file_path: 'apps/vue-web-ui-demo/src/generated/foo.js' }
        ]
      }
    },
    repoRoot,
    { policy }
  )
  assert.equal(claudeMultiEdit.blocked, true)
}

// 4. Shell tokenizer (quotes, heredoc, newlines, wrappers) & Shell guard rules
{
  const heredocCmd = `gh pr create --body "$(cat <<'EOF'\nDo not use git commit --no-verify or git push --force\nEOF\n)"`
  const tokens = tokenizeShellCommands(heredocCmd)
  assert.equal(tokens.length, 1)

  const fakeMain = {
    toplevel: '/fake/mono',
    gitDir: '/fake/mono/.git',
    gitCommonDir: '/fake/mono/.git',
    isMainWorktree: true
  }
  const fakeWt = {
    toplevel: '/fake/wt-feat',
    gitDir: '/fake/mono/.git/worktrees/wt-feat',
    gitCommonDir: '/fake/mono/.git',
    isMainWorktree: false
  }
  const mockDeps = {
    inspectGitWorktree: dir => (dir.startsWith('/fake/wt-feat') ? fakeWt : fakeMain),
    inspectGitHookDispatchers: () => ({ ok: true, hooksDir: '/fake/wt-feat/.vite-hooks/_', missing: [] })
  }

  // Fast-path & quoted false positives must pass
  assert.equal(evaluateShellCommand('rg "--no-verify" docs/', '/fake/wt-feat', mockDeps).blocked, false)
  assert.equal(evaluateShellCommand(heredocCmd, '/fake/wt-feat', mockDeps).blocked, false)
  assert.equal(evaluateShellCommand('git log --grep="git reset --hard"', '/fake/mono', mockDeps).blocked, false)

  // Bypass blocks (including wrappers, newlines, short flags, commit.sh with --no-verify)
  assert.equal(evaluateShellCommand('mise exec -- git commit -m "hi"', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(
    evaluateShellCommand('HUSKY=0 bash scripts/workflow/commit.sh feat root "x"', '/fake/wt-feat', mockDeps).blocked,
    true
  )
  assert.equal(
    evaluateShellCommand('./scripts/workflow/commit.sh --no-verify feat root "x"', '/fake/wt-feat', mockDeps).blocked,
    true
  )
  assert.equal(evaluateShellCommand('VP_GIT_HOOKS=0 git push origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('git -c "core.hooksPath=/dev/null" push', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('git push -n origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('vp hooks disable', '/fake/wt-feat', mockDeps).blocked, true)

  // Force push vs force-with-lease
  assert.equal(evaluateShellCommand('git push --force origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('git push -f origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(
    evaluateShellCommand('git push --force-with-lease origin feat', '/fake/wt-feat', mockDeps).blocked,
    false
  )

  // Commit script allowed without bypass flags
  assert.equal(
    evaluateShellCommand('mise exec -- bash scripts/workflow/commit.sh docs root "update"', '/fake/wt-feat', mockDeps)
      .blocked,
    false
  )

  // Main worktree isolation: cd, -C, stash list
  assert.equal(evaluateShellCommand('git checkout main', '/fake/mono', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('git stash list', '/fake/mono', mockDeps).blocked, false)
  assert.equal(evaluateShellCommand('git -C /fake/wt-feat checkout -b test', '/fake/mono', mockDeps).blocked, false)
  assert.equal(evaluateShellCommand('cd /fake/mono\ngit reset --hard', '/fake/wt-feat', mockDeps).blocked, true)

  // Missing git hook dispatchers blocks git push
  const missingHookDeps = {
    ...mockDeps,
    inspectGitHookDispatchers: () => ({ ok: false, hooksDir: '/fake/wt-feat/.vite-hooks/_', missing: ['pre-commit'] })
  }
  assert.equal(evaluateShellCommand('git push origin feat', '/fake/wt-feat', missingHookDeps).blocked, true)
}

// 5. CLI exit code contract: pre-tool-guard exits 2 on invalid JSON (fail-closed)
{
  const result = spawnSync(
    process.execPath,
    [path.join(path.dirname(fileURLToPath(import.meta.url)), 'pre-tool-guard.mjs')],
    {
      input: '{invalid-json',
      encoding: 'utf8'
    }
  )
  assert.equal(result.status, 2)
  assert.match(result.stderr, /fail-closed/)
}

// 6. Session ready check is non-blocking (always exit 0) even outside a git repo
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-hook-test-'))
  try {
    assert.deepEqual(buildReadinessWarnings(tmpDir), [])
    const result = spawnSync(
      process.execPath,
      [path.join(path.dirname(fileURLToPath(import.meta.url)), 'session-ready-check.mjs')],
      {
        cwd: tmpDir,
        encoding: 'utf8'
      }
    )
    assert.equal(result.status, 0)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

console.log('hooks.test.mjs: all assertions passed')
