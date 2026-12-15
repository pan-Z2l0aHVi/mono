import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { isContextDocPath } from './env-probe.mjs'
import { buildReadinessWarnings, formatAntigravitySessionStartOutput } from './session-ready-check.mjs'

// 1. Session ready check is non-blocking (always exit 0) even outside a git repo
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-session-ready-test-'))
  try {
    assert.deepEqual(buildReadinessWarnings(tmpDir), [])
    const result = spawnSync(process.execPath, [path.join(import.meta.dirname, 'session-ready-check.mjs')], {
      cwd: tmpDir,
      encoding: 'utf8'
    })
    assert.equal(result.status, 0)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

// 2. All three readiness warning branches report missing items and remediation commands
{
  const warnings = buildReadinessWarnings('/fake/mono', {
    inspectGitWorktree: () => ({
      toplevel: '/fake/mono',
      gitDir: '/fake/mono/.git',
      gitCommonDir: '/fake/mono/.git',
      isMainWorktree: true
    }),
    inspectGitHookDispatchers: () => ({
      ok: false,
      hooksDir: '/fake/mono/.vite-hooks/_',
      missing: ['pre-commit', 'pre-push']
    }),
    inspectCoreArtifacts: () => ({
      ok: false,
      missing: ['node_modules', 'packages/design-tokens/dist']
    })
  })

  assert.equal(warnings.length, 3)
  assert.match(warnings[0], /主工作区/)
  assert.match(warnings[1], /pre-commit, pre-push/)
  assert.match(warnings[2], /node_modules, packages\/design-tokens\/dist/)
  assert.match(warnings[2], /pnpm install --frozen-lockfile/)
}

// 3. Missing dist only (node_modules present) recommends build without reinstall; healthy worktree yields []
{
  const buildOnlyWarnings = buildReadinessWarnings('/fake/wt-feat', {
    inspectGitWorktree: () => ({
      toplevel: '/fake/wt-feat',
      gitDir: '/fake/mono/.git/worktrees/wt-feat',
      gitCommonDir: '/fake/mono/.git',
      isMainWorktree: false
    }),
    inspectGitHookDispatchers: () => ({ ok: true, hooksDir: '/fake/wt-feat/.vite-hooks/_', missing: [] }),
    inspectCoreArtifacts: () => ({ ok: false, missing: ['packages/design-tokens/dist'] })
  })
  assert.equal(buildOnlyWarnings.length, 1)
  assert.match(buildOnlyWarnings[0], /packages\/design-tokens\/dist/)
  assert.match(buildOnlyWarnings[0], /pnpm run build/)
  assert.doesNotMatch(buildOnlyWarnings[0], /pnpm install/)

  const healthyWarnings = buildReadinessWarnings('/fake/wt-feat', {
    inspectGitWorktree: () => ({
      toplevel: '/fake/wt-feat',
      gitDir: '/fake/mono/.git/worktrees/wt-feat',
      gitCommonDir: '/fake/mono/.git',
      isMainWorktree: false
    }),
    inspectGitHookDispatchers: () => ({ ok: true, hooksDir: '/fake/wt-feat/.vite-hooks/_', missing: [] }),
    inspectCoreArtifacts: () => ({ ok: true, missing: [] })
  })
  assert.deepEqual(healthyWarnings, [])
}

// 4. Antigravity SessionStart JSON output format
{
  assert.deepEqual(formatAntigravitySessionStartOutput([]), { injectSteps: [] })
  const out = formatAntigravitySessionStartOutput(['warn-a'])
  assert.equal(out.injectSteps.length, 1)
  assert.match(out.injectSteps[0].systemMessage.systemMessage, /\[mono-ready-check\]/)
  assert.match(out.injectSteps[0].systemMessage.systemMessage, /warn-a/)
}

// 5. isContextDocPath covers context-corpus inputs without pulling in unrelated paths
{
  for (const covered of [
    'AGENTS.md',
    'docs/agents/workflow.md',
    '.agents/rules/docs-style.md',
    'skills-lock.json',
    'skills/monorepo-change-impact/repo-query.mjs',
    '.claude/settings.json',
    'commitlint.config.js'
  ]) {
    assert.equal(isContextDocPath(covered), true, `expected context doc path: ${covered}`)
  }
  for (const uncovered of ['.codex/config.toml', 'packages/js-kit/src/index.ts', 'package.json']) {
    assert.equal(isContextDocPath(uncovered), false, `expected non-context path: ${uncovered}`)
  }
}

console.log('.agents/hooks/session-ready-check.test.mjs: all assertions passed')
