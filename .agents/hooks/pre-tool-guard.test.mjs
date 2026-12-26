import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import {
  classifyProtectedPath,
  evaluateHookPayload,
  evaluateShellCommand,
  extractApplyPatchPaths,
  formatAntigravityPreToolOutput,
  isAntigravityPayload,
  loadPolicy
} from './pre-tool-guard.mjs'
import { tokenizeShellCommands } from './shell-parser.mjs'

const repoRoot = path.resolve(import.meta.dirname, '../..')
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
  // Claude Code hooks must resolve repo root dynamically and set explicit timeout
  for (const event of ['SessionStart', 'PreToolUse']) {
    const hookEntry = settings.hooks[event]?.[0]?.hooks?.[0]
    assert.ok(hookEntry, `.claude/settings.json must define hooks.${event}`)
    assert.match(
      hookEntry.command,
      /git rev-parse --show-toplevel/,
      `.claude/settings.json hooks.${event} must resolve repo root via git rev-parse --show-toplevel`
    )
    assert.equal(hookEntry.timeout, 10, `.claude/settings.json hooks.${event} must set timeout: 10`)
  }
}

// 2. Protected path classification (generated, sensitive, exceptions, guardSelf, traversal, escaped dot)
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
    classifyProtectedPath('apps/vue-web-ui-demo/typed-router.d.ts', repoRoot, fakeWorktree, policy).blocked,
    true
  )
  assert.equal(classifyProtectedPath('packages/icons/src/index.ts', repoRoot, fakeWorktree, policy).blocked, false)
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
  // Escaped dot regression: literal '.' must NOT act as regex wildcard
  assert.equal(
    classifyProtectedPath('src/my-env', repoRoot, fakeWorktree, policy).blocked,
    false,
    'my-env must not match **/.env'
  )
  assert.equal(
    classifyProtectedPath('a-npmrc', repoRoot, fakeWorktree, policy).blocked,
    false,
    'a-npmrc must not match .npmrc'
  )
  assert.equal(
    classifyProtectedPath('src/auto-importsXdXts', repoRoot, fakeWorktree, policy).blocked,
    false,
    'auto-importsXdXts must not match **/auto-imports.d.ts'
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
  assert.equal(classifyProtectedPath('.git/hooks/pre-push', repoRoot, fakeWorktree, policy, {}).blocked, true)
  assert.equal(
    classifyProtectedPath(path.join(repoRoot, '.git/hooks/pre-push'), repoRoot, fakeWorktree, policy, {}).blocked,
    true
  )
  assert.equal(
    classifyProtectedPath('.git/hooks/pre-push', repoRoot, fakeWorktree, policy, {
      MONO_ALLOW_GUARD_EDIT: '1'
    }).blocked,
    false
  )
  assert.equal(classifyProtectedPath('.codex/config.toml', repoRoot, fakeWorktree, policy, {}).blocked, true)
  assert.equal(
    classifyProtectedPath('.codex/config.toml', repoRoot, fakeWorktree, policy, {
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
    '*** Move to: apps/vue-web-ui-demo/src/generated/foo.ts',
    '*** Add File: .env',
    '*** End Patch'
  ].join('\n')

  assert.deepEqual(extractApplyPatchPaths(patch), [
    'packages/js-kit/src/index.ts',
    'apps/vue-web-ui-demo/src/generated/foo.ts',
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

// 4. Shell tokenizer & guard rules
{
  const heredocCmd = `gh pr create --body "$(cat <<'EOF'\nDo not use git commit --no-verify or git push --force\nEOF\n)"`
  assert.equal(tokenizeShellCommands(heredocCmd).length, 1)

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

  assert.equal(evaluateShellCommand('rg "--no-verify" docs/', '/fake/wt-feat', mockDeps).blocked, false)
  assert.equal(evaluateShellCommand(heredocCmd, '/fake/wt-feat', mockDeps).blocked, false)
  assert.equal(evaluateShellCommand('git log --grep="git reset --hard"', '/fake/mono', mockDeps).blocked, false)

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
  // Quoted RHS env-var assignments must still unwrap and trigger downstream guards
  assert.equal(evaluateShellCommand('FOO="1" git push --force origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('FOO="" git push --force origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('HUSKY="0" git commit -m x', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand("VP_GIT_HOOKS='0' git push origin feat", '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(
    evaluateShellCommand('env FOO="1" git push --force origin feat', '/fake/wt-feat', mockDeps).blocked,
    true
  )
  assert.equal(evaluateShellCommand('FOO="a=b" git push --force origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  // Quoted var name is not a POSIX env assignment
  assert.equal(tokenizeShellCommands('"FOO=1" git status')[0][0].envAssignment, false)
  assert.equal(tokenizeShellCommands('FOO="1" git status')[0][0].envAssignment, true)
  // Standalone trailing backslash on a previous line must not leak escape/quote state to next command
  assert.equal(evaluateShellCommand('\\\nFOO=1 git push --force origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('\\\nHUSKY=0 git commit -m x', '/fake/wt-feat', mockDeps).blocked, true)

  // PRE_PUSH_ALLOW_STALE_BASE=1 & export env bypass guards
  assert.equal(
    evaluateShellCommand('PRE_PUSH_ALLOW_STALE_BASE=1 git push origin feat', '/fake/wt-feat', mockDeps).blocked,
    true
  )
  assert.equal(
    evaluateShellCommand('PRE_PUSH_ALLOW_STALE_BASE="1" git push origin feat', '/fake/wt-feat', mockDeps).blocked,
    true
  )
  assert.equal(
    evaluateShellCommand('env PRE_PUSH_ALLOW_STALE_BASE=1 git push origin feat', '/fake/wt-feat', mockDeps).blocked,
    true
  )
  assert.equal(
    evaluateShellCommand('PRE_PUSH_ALLOW_STALE_BASE=0 git push origin feat', '/fake/wt-feat', mockDeps).blocked,
    false
  )
  for (const blockedExport of [
    'export HUSKY=0',
    'export HUSKY="0"',
    "export VP_GIT_HOOKS='0'",
    'export VITE_GIT_HOOKS=0',
    'export PRE_PUSH_ALLOW_STALE_BASE=1',
    'export FOO=1 HUSKY=0',
    'export -- PRE_PUSH_ALLOW_STALE_BASE=1',
    'export HUSKY=0 && git push origin feat'
  ]) {
    assert.equal(
      evaluateShellCommand(blockedExport, '/fake/wt-feat', mockDeps).blocked,
      true,
      `expected blocked: ${blockedExport}`
    )
  }
  for (const allowedExport of ['echo "export HUSKY=0"', 'export FOO=bar', 'export -p', 'export HUSKY=1']) {
    assert.equal(
      evaluateShellCommand(allowedExport, '/fake/wt-feat', mockDeps).blocked,
      false,
      `expected allowed: ${allowedExport}`
    )
  }

  // pnpm publish guard (allow --dry-run)
  for (const blockedPublish of [
    'pnpm publish',
    'pnpm publish --access public',
    'pnpm -F @greypan/js-kit publish',
    'pnpm --filter @greypan/js-kit publish --no-git-checks',
    'pnpm -C packages/js-kit publish',
    'pnpm --dir packages/js-kit publish',
    'mise exec -- pnpm publish',
    'pnpm publish --dry-run=false',
    'npm publish',
    'npm --prefix packages/js-kit publish',
    'npm -w packages/js-kit publish --access public',
    'pnpm exec npm publish',
    'pnpm -C packages/js-kit exec -- npm publish',
    'npx pnpm publish',
    'npx -y npm publish',
    'pnpm dlx pnpm publish'
  ]) {
    assert.equal(
      evaluateShellCommand(blockedPublish, '/fake/wt-feat', mockDeps).blocked,
      true,
      `expected blocked: ${blockedPublish}`
    )
  }
  for (const allowedPublish of [
    'pnpm publish --dry-run',
    'pnpm -F @greypan/js-kit publish --dry-run',
    'pnpm --filter @greypan/js-kit publish --access public --dry-run',
    'pnpm -C packages/js-kit publish --dry-run',
    'pnpm --dry-run publish',
    'pnpm publish --dry-run=true',
    'npm publish --dry-run',
    'npm --prefix packages/js-kit publish --dry-run',
    'pnpm exec npm publish --dry-run',
    'npx pnpm publish --dry-run'
  ]) {
    assert.equal(
      evaluateShellCommand(allowedPublish, '/fake/wt-feat', mockDeps).blocked,
      false,
      `expected allowed: ${allowedPublish}`
    )
  }

  assert.equal(evaluateShellCommand('git -c "core.hooksPath=/dev/null" push', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('git push -n origin feat', '/fake/wt-feat', mockDeps).blocked, false)
  assert.equal(evaluateShellCommand('git push --no-verify origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(
    evaluateShellCommand('git push --force-with-lease --force origin feat', '/fake/wt-feat', mockDeps).blocked,
    true
  )
  assert.equal(evaluateShellCommand('cd $WT && git push origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('vp hooks disable', '/fake/wt-feat', mockDeps).blocked, true)

  assert.equal(evaluateShellCommand('git push --force origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('git push -f origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('git push -fu origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('git push -nf origin feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('git push origin +feat', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('git push origin +main:main', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('git push --mirror origin', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(
    evaluateShellCommand('git push --force-with-lease origin feat', '/fake/wt-feat', mockDeps).blocked,
    false
  )
  assert.equal(
    evaluateShellCommand('mise exec -- bash scripts/workflow/commit.sh docs root "update"', '/fake/wt-feat', mockDeps)
      .blocked,
    false
  )

  assert.equal(evaluateShellCommand('git checkout main', '/fake/mono', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('git stash list', '/fake/mono', mockDeps).blocked, false)
  assert.equal(evaluateShellCommand('git -C /fake/wt-feat checkout -b test', '/fake/mono', mockDeps).blocked, false)
  assert.equal(evaluateShellCommand('cd /fake/mono\ngit reset --hard', '/fake/wt-feat', mockDeps).blocked, true)

  const missingHookDeps = {
    ...mockDeps,
    inspectGitHookDispatchers: () => ({
      ok: false,
      hooksDir: '/fake/wt-feat/.vite-hooks/_',
      missing: ['pre-commit']
    })
  }
  assert.equal(evaluateShellCommand('git push origin feat', '/fake/wt-feat', missingHookDeps).blocked, true)

  // External repo -C push: allow normal push, still block dangerous flags regardless of target dir
  const externalRepoDeps = {
    ...mockDeps,
    inspectGitWorktree: dir => (dir.startsWith('/fake/') ? (dir.startsWith('/fake/wt-feat') ? fakeWt : fakeMain) : null)
  }
  assert.equal(
    evaluateShellCommand('git -C /tmp/other push origin main', '/fake/wt-feat', externalRepoDeps).blocked,
    false
  )
  assert.equal(evaluateShellCommand('git -C /tmp/other push --force', '/fake/wt-feat', externalRepoDeps).blocked, true)
  assert.equal(
    evaluateShellCommand('git -C /tmp/other push --no-verify', '/fake/wt-feat', externalRepoDeps).blocked,
    true
  )

  // POSIX shell -c inline script unwrapping (up to 2 levels, including -o <opt> and -c --)
  assert.equal(evaluateShellCommand('bash -c "git push --force"', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('sh -c "git commit -m x"', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('zsh -lc "git reset --hard"', '/fake/mono', mockDeps).blocked, true)
  assert.equal(
    evaluateShellCommand('bash -euo pipefail -c "git push --force"', '/fake/wt-feat', mockDeps).blocked,
    true
  )
  assert.equal(evaluateShellCommand('bash -o pipefail -c "git commit -m x"', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('bash -c -- "git push --force"', '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(
    evaluateShellCommand('cd $WT && bash -c "git push origin feat"', '/fake/wt-feat', mockDeps).blocked,
    true
  )
  assert.equal(evaluateShellCommand(`bash -c 'sh -c "git push -f"'`, '/fake/wt-feat', mockDeps).blocked, true)
  assert.equal(evaluateShellCommand('bash -c "git status"', '/fake/wt-feat', mockDeps).blocked, false)

  // Shell redirection & tee write targets against policy.json
  const policyDeps = { ...mockDeps, policy, env: {} }
  assert.equal(evaluateShellCommand('echo SECRET=1 > apps/x/.env', '/fake/wt-feat', policyDeps).blocked, true)
  assert.equal(evaluateShellCommand('echo SECRET=1>.env', '/fake/wt-feat', policyDeps).blocked, true)
  assert.equal(evaluateShellCommand('echo SECRET=1>>.npmrc', '/fake/wt-feat', policyDeps).blocked, true)
  assert.equal(evaluateShellCommand('echo SECRET=1 >".env"', '/fake/wt-feat', policyDeps).blocked, true)
  assert.equal(evaluateShellCommand('echo SECRET=1 &> .env', '/fake/wt-feat', policyDeps).blocked, true)
  assert.equal(evaluateShellCommand('echo SECRET=1 &>>.env', '/fake/wt-feat', policyDeps).blocked, true)
  assert.equal(evaluateShellCommand('echo SECRET=1 >& .env', '/fake/wt-feat', policyDeps).blocked, true)
  assert.equal(evaluateShellCommand('echo SECRET=1 >| .env', '/fake/wt-feat', policyDeps).blocked, true)
  assert.equal(evaluateShellCommand('echo SECRET=1 >|.env', '/fake/wt-feat', policyDeps).blocked, true)
  assert.equal(
    evaluateShellCommand('cd $WT && echo x > .agents/hooks/policy.json', '/tmp/outside', {
      ...policyDeps,
      inspectGitWorktree: () => null
    }).blocked,
    true
  )
  assert.equal(evaluateShellCommand('echo ok >&2', '/fake/wt-feat', policyDeps).blocked, false)
  assert.equal(evaluateShellCommand('echo ok 2>&1', '/fake/wt-feat', policyDeps).blocked, false)
  assert.equal(
    evaluateShellCommand('echo x | tee apps/vue-web-ui-demo/src/generated/a.ts', '/fake/wt-feat', policyDeps).blocked,
    true
  )
  assert.equal(
    evaluateShellCommand('echo x | tee -a /fake/mono/.git/hooks/pre-push', '/fake/wt-feat', policyDeps).blocked,
    true
  )
  assert.equal(evaluateShellCommand('bash -c "echo SECRET=1 > .env"', '/fake/wt-feat', policyDeps).blocked, true)
  assert.equal(evaluateShellCommand('echo ok > .env.example', '/fake/wt-feat', policyDeps).blocked, false)
  assert.equal(evaluateShellCommand('echo ok > /tmp/out.txt', '/fake/wt-feat', policyDeps).blocked, false)
  assert.equal(evaluateShellCommand('echo "a > .env"', '/fake/wt-feat', policyDeps).blocked, false)
  assert.equal(evaluateShellCommand('echo ok > /dev/null 2>&1', '/fake/wt-feat', policyDeps).blocked, false)
  assert.equal(evaluateShellCommand('echo ok 1>&2', '/fake/wt-feat', policyDeps).blocked, false)
}

// 5. CLI exit code contract: pre-tool-guard exits 2 on invalid JSON (fail-closed)
{
  const result = spawnSync(process.execPath, [path.join(import.meta.dirname, 'pre-tool-guard.mjs')], {
    input: '{invalid-json',
    encoding: 'utf8'
  })
  assert.equal(result.status, 2)
  assert.match(result.stderr, /fail-closed/)
}

// 6. Google Antigravity (App / agy CLI / IDE) hooks.json & PreToolUse payload protocol
{
  const fakeWorktree = { toplevel: '/fake/wt-feat', gitCommonDir: '/fake/mono/.git', isMainWorktree: false }
  const agyHooks = JSON.parse(fs.readFileSync(path.join(repoRoot, '.agents/hooks.json'), 'utf8'))
  assert.ok(
    Array.isArray(agyHooks['mono-session-ready-check']?.SessionStart),
    '.agents/hooks.json must define SessionStart'
  )
  assert.ok(Array.isArray(agyHooks['mono-pre-tool-guard']?.PreToolUse), '.agents/hooks.json must define PreToolUse')
  const agyMatcher = new RegExp(`^(?:${agyHooks['mono-pre-tool-guard'].PreToolUse[0].matcher})$`)
  for (const tool of ['write_file', 'edit_file', 'run_command']) {
    assert.ok(agyMatcher.test(tool), `.agents/hooks.json PreToolUse matcher must match ${tool}`)
  }

  const agyWritePayload = {
    hookEventName: 'PreToolUse',
    cwd: '/fake/wt-feat',
    toolCall: {
      id: 'tc_1',
      name: 'write_file',
      args: { Path: '.agents/hooks.json', Content: '{}' }
    }
  }
  assert.equal(isAntigravityPayload(agyWritePayload, []), true)
  const writeVerdict = evaluateHookPayload(agyWritePayload, '/fake/wt-feat', {
    policy,
    env: {},
    inspectGitWorktree: () => fakeWorktree
  })
  assert.equal(writeVerdict.blocked, true)
  const writeOut = formatAntigravityPreToolOutput(writeVerdict)
  assert.equal(writeOut.decision, 'deny')
  assert.match(writeOut.reason, /pre-tool-guard/)

  const agyRunBlocked = {
    hookEventName: 'PreToolUse',
    cwd: '/fake/mono',
    toolCall: {
      id: 'tc_2',
      name: 'run_command',
      args: { CommandLine: 'git commit --no-verify -m "x"' }
    }
  }
  const runVerdict = evaluateHookPayload(agyRunBlocked, '/fake/mono', {
    policy,
    inspectGitWorktree: () => ({ toplevel: '/fake/mono', gitCommonDir: '/fake/mono/.git', isMainWorktree: true })
  })
  assert.equal(runVerdict.blocked, true)
  assert.equal(formatAntigravityPreToolOutput(runVerdict).decision, 'deny')

  const agyEditAllowed = {
    hookEventName: 'PreToolUse',
    cwd: '/fake/wt-feat',
    toolCall: {
      id: 'tc_3',
      name: 'edit_file',
      args: { Path: 'apps/interweave/backend/library/core/tag_service.go', Target: 'a', Replacement: 'b' }
    }
  }
  const allowVerdict = evaluateHookPayload(agyEditAllowed, '/fake/wt-feat', {
    policy,
    env: {},
    inspectGitWorktree: () => fakeWorktree
  })
  assert.equal(allowVerdict.blocked, false)
  assert.deepEqual(formatAntigravityPreToolOutput(allowVerdict), { decision: 'allow' })
}

// 7. OpenAI Codex hooks.json & apply_patch tool_input.command protocol
{
  const fakeWorktree = { toplevel: '/fake/wt-feat', gitCommonDir: '/fake/mono/.git', isMainWorktree: false }
  const codexHooks = JSON.parse(fs.readFileSync(path.join(repoRoot, '.codex/hooks.json'), 'utf8'))
  assert.ok(Array.isArray(codexHooks.hooks?.SessionStart), '.codex/hooks.json must define hooks.SessionStart')
  assert.ok(Array.isArray(codexHooks.hooks?.PreToolUse), '.codex/hooks.json must define hooks.PreToolUse')
  const codexMatcher = new RegExp(`^(?:${codexHooks.hooks.PreToolUse[0].matcher})$`)
  for (const tool of ['Bash', 'exec_command', 'apply_patch']) {
    assert.ok(codexMatcher.test(tool), `.codex/hooks.json PreToolUse matcher must match ${tool}`)
  }

  const codexPatchAllowed = {
    hook_event_name: 'PreToolUse',
    cwd: '/fake/wt-feat',
    tool_name: 'apply_patch',
    tool_input: {
      command: '*** Begin Patch\n*** Update File: apps/interweave/backend/library/core/tag_service.go\n*** End Patch'
    }
  }
  assert.equal(
    evaluateHookPayload(codexPatchAllowed, '/fake/wt-feat', {
      policy,
      env: {},
      inspectGitWorktree: () => fakeWorktree
    }).blocked,
    false
  )

  const codexPatchBlocked = {
    hook_event_name: 'PreToolUse',
    cwd: '/fake/wt-feat',
    tool_name: 'apply_patch',
    tool_input: {
      command: '*** Begin Patch\n*** Update File: .codex/hooks.json\n*** End Patch'
    }
  }
  assert.equal(
    evaluateHookPayload(codexPatchBlocked, '/fake/wt-feat', {
      policy,
      env: {},
      inspectGitWorktree: () => fakeWorktree
    }).blocked,
    true
  )
}

// 8. 拦截根 pnpm run test / pnpm test 透传路径参数，放行裸调用与包级定向调用
{
  const fakeWorktree = { toplevel: '/fake/wt-feat', gitCommonDir: '/fake/mono/.git', isMainWorktree: false }
  const deps = { policy, env: {}, inspectGitWorktree: () => fakeWorktree }

  for (const blockedCmd of [
    'pnpm run test -- packages/web-ui/src/components/button/__tests__/button.spec.ts',
    'pnpm test -- packages/js-kit/src/index.spec.ts',
    'pnpm run test packages/js-kit/src/index.spec.ts',
    'pnpm test packages/js-kit/src/index.spec.ts',
    'pnpm -r test packages/web-ui/src/foo.spec.ts',
    'pnpm --recursive run test -- packages/web-ui/src/foo.spec.ts',
    'pnpm -w test packages/js-kit/src/index.spec.ts',
    'pnpm --workspace-root run test -- packages/js-kit/src/index.spec.ts',
    'pnpm --silent test packages/js-kit/src/index.spec.ts',
    'pnpm test --reporter=verbose packages/js-kit/src/index.spec.ts',
    'mise exec -- pnpm run test -- packages/web-ui/src/foo.spec.ts'
  ]) {
    const verdict = evaluateShellCommand(blockedCmd, '/fake/wt-feat', deps)
    assert.equal(verdict.blocked, true, `expected blocked: ${blockedCmd}`)
    assert.match(verdict.reason, /pnpm exec vp test run/)
  }

  for (const allowedCmd of [
    'pnpm run test',
    'pnpm test',
    'pnpm -r test',
    'pnpm --recursive run test',
    'pnpm test --silent',
    'mise exec -- pnpm run test',
    'pnpm --filter @greypan/web-ui test src/foo.spec.ts',
    'pnpm -F @greypan/web-ui run test -- src/foo.spec.ts',
    'pnpm -C packages/web-ui test src/foo.spec.ts',
    'pnpm --dir packages/web-ui test src/foo.spec.ts',
    'cd packages/web-ui && pnpm test src/foo.spec.ts',
    'pnpm exec vp test run packages/web-ui/src/foo.spec.ts',
    'pnpm exec turbo test --filter=@greypan/web-ui'
  ]) {
    const verdict = evaluateShellCommand(allowedCmd, '/fake/wt-feat', deps)
    assert.equal(verdict.blocked, false, `expected allowed: ${allowedCmd}`)
  }

  // 子包目录直接执行 pnpm test <file> 应放行；切回仓根后仍拦截
  assert.equal(evaluateShellCommand('pnpm test src/foo.spec.ts', '/fake/wt-feat/packages/web-ui', deps).blocked, false)
  assert.equal(
    evaluateShellCommand(
      'cd packages/web-ui && cd ../.. && pnpm test packages/web-ui/src/foo.spec.ts',
      '/fake/wt-feat',
      deps
    ).blocked,
    true
  )
}

console.log('.agents/hooks/pre-tool-guard.test.mjs: all assertions passed')
