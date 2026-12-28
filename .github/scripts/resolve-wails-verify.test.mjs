import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createMemoryActionsRuntime } from './lib/actions-runtime.mjs'
import { RELEASE_BRANCH } from './lib/workflow-topology.mjs'
import {
  ALLOWED_SEMANTIC_FILES,
  PACKAGE_JSON_LIFECYCLE_SCRIPTS,
  PACKAGE_JSON_PURE_METADATA_KEYS,
  TURBO_JSON_ALLOWED_NON_BUILD_TASKS,
  TURBO_JSON_ALLOWED_TOP_KEYS,
  evaluateRootPackageJsonDiff,
  evaluateRootTurboJsonDiff,
  parseCommitParents,
  resolveWailsVerify,
  runResolveWailsVerify
} from './resolve-wails-verify.mjs'

function git(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test Author',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test Committer',
      GIT_COMMITTER_EMAIL: 'test@example.com'
    }
  }).trim()
}

function writeFile(root, relPath, content) {
  const fullPath = path.join(root, relPath)
  fs.mkdirSync(path.dirname(fullPath), { recursive: true })
  fs.writeFileSync(fullPath, content, 'utf8')
}

const MINIMAL_WAILS_WORKFLOW = `name: Verify Wails Desktop

on:
  pull_request:
    branches: [main]
    paths:
      - '.github/workflows/wails-verify.yml'
      - '.github/scripts/resolve-wails-verify.mjs'
      - '.github/scripts/lib/actions-runtime.mjs'
      - '.github/scripts/lib/workflow-topology.mjs'
      - 'package.json'
      - 'pnpm-lock.yaml'
      - 'pnpm-workspace.yaml'
      - 'turbo.json'
      - 'apps/interweave/**'
      - '!**/*.md'
  workflow_dispatch:

jobs:
  metadata:
    runs-on: ubuntu-latest
`

const BASE_PACKAGE_JSON = {
  name: 'mono',
  private: true,
  license: 'MIT',
  type: 'module',
  scripts: {
    prepare: 'vp config',
    build: 'turbo build',
    'test-scripts': 'node scripts/checks/test-scripts.mjs'
  },
  devDependencies: {
    turbo: 'catalog:'
  },
  engines: {
    node: '>=24.18.0'
  },
  packageManager: 'pnpm@12.31.0'
}

const BASE_TURBO_JSON = {
  $schema: 'https://turbo.build/schema.json',
  ui: 'tui',
  globalDependencies: ['.mise.toml'],
  tasks: {
    build: {
      dependsOn: ['^build'],
      outputs: ['dist/**']
    },
    test: {
      dependsOn: ['^build'],
      outputs: []
    },
    dev: {
      dependsOn: ['^build'],
      cache: false,
      persistent: true
    },
    'check-generated': {
      dependsOn: ['^build'],
      cache: false
    },
    'generate:proto': {
      cache: false
    },
    '//#check-generated-parity': {
      cache: true,
      outputs: []
    }
  }
}

// 1. parseCommitParents: parses commit header parents and ignores body lines
{
  const sha1 = '1'.repeat(40)
  const sha2 = '2'.repeat(40)
  const fakeBodySha = '3'.repeat(40)
  const raw = [
    `tree ${'a'.repeat(40)}`,
    `parent ${sha1}`,
    `parent ${sha2}`,
    'author Test <test@example.com> 1700000000 +0000',
    'committer Test <test@example.com> 1700000000 +0000',
    '',
    'Merge pull request #1',
    `parent ${fakeBodySha}`
  ].join('\n')
  assert.deepEqual(
    parseCommitParents(raw),
    [sha1, sha2],
    'parseCommitParents must only read commit header parent lines before the blank line'
  )
}

// 2. evaluateRootPackageJsonDiff: strict allowlist
{
  assert.equal(
    evaluateRootPackageJsonDiff(BASE_PACKAGE_JSON, {
      ...BASE_PACKAGE_JSON,
      description: 'Monorepo',
      keywords: ['wails', 'vue'],
      scripts: {
        ...BASE_PACKAGE_JSON.scripts,
        'test-scripts': 'node scripts/checks/test-scripts.mjs --verbose',
        'check-extra': 'node scripts/checks/extra.mjs'
      }
    }).skippable,
    true,
    'pure metadata and non-lifecycle scripts changes must be skippable'
  )

  for (const lifecycle of ['prepare', 'postinstall', 'preinstall', 'pnpm:devPreinstall', 'prepublishOnly']) {
    assert.equal(
      evaluateRootPackageJsonDiff(BASE_PACKAGE_JSON, {
        ...BASE_PACKAGE_JSON,
        scripts: { ...BASE_PACKAGE_JSON.scripts, [lifecycle]: 'echo hi' }
      }).skippable,
      false,
      `lifecycle script ${lifecycle} must not be skippable`
    )
  }

  for (const { label, mutated } of [
    { label: 'dependencies', mutated: { ...BASE_PACKAGE_JSON, dependencies: { foo: '1.0.0' } } },
    { label: 'devDependencies', mutated: { ...BASE_PACKAGE_JSON, devDependencies: { turbo: '2.0.0' } } },
    { label: 'engines', mutated: { ...BASE_PACKAGE_JSON, engines: { node: '>=25.0.0' } } },
    { label: 'packageManager', mutated: { ...BASE_PACKAGE_JSON, packageManager: 'pnpm@12.32.0' } },
    { label: 'type', mutated: { ...BASE_PACKAGE_JSON, type: 'commonjs' } },
    { label: 'pnpm', mutated: { ...BASE_PACKAGE_JSON, pnpm: { overrides: {} } } },
    { label: 'unknown key', mutated: { ...BASE_PACKAGE_JSON, customField: true } }
  ]) {
    assert.equal(
      evaluateRootPackageJsonDiff(BASE_PACKAGE_JSON, mutated).skippable,
      false,
      `package.json change to ${label} must fail-closed to build`
    )
  }
}

// 3. evaluateRootTurboJsonDiff: strict allowlist + build dependsOn guard
{
  assert.equal(
    evaluateRootTurboJsonDiff(BASE_TURBO_JSON, {
      ...BASE_TURBO_JSON,
      ui: 'stream',
      tasks: {
        ...BASE_TURBO_JSON.tasks,
        test: { ...BASE_TURBO_JSON.tasks.test, outputLogs: 'errors-only' },
        '//#check-generated-parity': { cache: false, outputs: [] }
      }
    }).skippable,
    true,
    'ui and allowlisted non-build tasks must be skippable when not in build dependsOn'
  )

  for (const { label, mutated } of [
    { label: 'globalDependencies', mutated: { ...BASE_TURBO_JSON, globalDependencies: ['.mise.toml', '.env'] } },
    {
      label: 'tasks.build',
      mutated: { ...BASE_TURBO_JSON, tasks: { ...BASE_TURBO_JSON.tasks, build: { outputs: ['dist/**'] } } }
    },
    {
      label: 'scoped *#build task',
      mutated: {
        ...BASE_TURBO_JSON,
        tasks: { ...BASE_TURBO_JSON.tasks, '@greypan/web-ui#build': { outputs: ['dist/**'] } }
      }
    },
    {
      label: 'unknown task',
      mutated: { ...BASE_TURBO_JSON, tasks: { ...BASE_TURBO_JSON.tasks, lint: { cache: true } } }
    }
  ]) {
    assert.equal(
      evaluateRootTurboJsonDiff(BASE_TURBO_JSON, mutated).skippable,
      false,
      `turbo.json change to ${label} must fail-closed to build`
    )
  }

  // Known non-build task referenced in root build.dependsOn -> must build
  const rootBuildDependsOnTest = {
    ...BASE_TURBO_JSON,
    tasks: {
      ...BASE_TURBO_JSON.tasks,
      build: { ...BASE_TURBO_JSON.tasks.build, dependsOn: ['^build', 'generate:proto'] }
    }
  }
  assert.equal(
    evaluateRootTurboJsonDiff(rootBuildDependsOnTest, {
      ...rootBuildDependsOnTest,
      tasks: { ...rootBuildDependsOnTest.tasks, 'generate:proto': { cache: true } }
    }).skippable,
    false,
    'non-build task referenced by root tasks.build.dependsOn must not be skippable'
  )

  // Known non-build task referenced in subpackage turbo.json build.dependsOn -> must build
  assert.equal(
    evaluateRootTurboJsonDiff(
      BASE_TURBO_JSON,
      {
        ...BASE_TURBO_JSON,
        tasks: { ...BASE_TURBO_JSON.tasks, 'check-generated': { cache: true } }
      },
      {
        subpackageTurboConfigs: [
          {
            extends: ['//'],
            tasks: {
              build: { dependsOn: ['^check-generated'] }
            }
          }
        ]
      }
    ).skippable,
    false,
    'non-build task referenced by subpackage tasks.build.dependsOn must not be skippable'
  )
}

// 4. Real `git clone --depth=1` shallow-clone regression tests
function withShallowPrMergeRepo(mutatePrFiles, callback) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wails-verify-shallow-'))
  try {
    const originDir = path.join(tmpRoot, 'origin')
    const cloneDir = path.join(tmpRoot, 'clone')
    fs.mkdirSync(originDir, { recursive: true })

    git(['init', '-b', 'main'], originDir)
    writeFile(originDir, '.github/workflows/wails-verify.yml', MINIMAL_WAILS_WORKFLOW)
    writeFile(originDir, 'package.json', `${JSON.stringify(BASE_PACKAGE_JSON, null, 2)}\n`)
    writeFile(originDir, 'turbo.json', `${JSON.stringify(BASE_TURBO_JSON, null, 2)}\n`)
    writeFile(originDir, 'pnpm-lock.yaml', 'lockfileVersion: 9.0\n')
    writeFile(originDir, 'apps/interweave/main.go', 'package main\nfunc main() {}\n')
    writeFile(
      originDir,
      'apps/interweave/turbo.json',
      `${JSON.stringify({ extends: ['//'], tasks: { build: { outputs: ['bin/**'] } } }, null, 2)}\n`
    )
    git(['add', '.'], originDir)
    git(['commit', '-m', 'chore: base'], originDir)
    const baseSha = git(['rev-parse', 'HEAD'], originDir)

    // Create PR branch commit
    git(['checkout', '-b', 'pr-branch'], originDir)
    mutatePrFiles(originDir)
    git(['add', '.'], originDir)
    git(['commit', '-m', 'chore: pr change'], originDir)
    const headSha = git(['rev-parse', 'HEAD'], originDir)

    // Create synthetic GitHub PR merge commit with parents (baseSha, headSha)
    git(['checkout', 'main'], originDir)
    git(['merge', '--no-ff', 'pr-branch', '-m', 'Merge PR #1 into main'], originDir)
    const mergeSha = git(['rev-parse', 'HEAD'], originDir)
    git(['update-ref', 'refs/heads/pr-merge', mergeSha], originDir)
    git(['reset', '--hard', baseSha], originDir)

    // Shallow clone (--depth=1) of the merge commit, replicating actions/checkout@v7 default behavior
    git(['clone', '--no-local', '--depth=1', '--branch', 'pr-merge', `file://${originDir}`, cloneDir], tmpRoot)

    // Verify `.git/shallow` really grafted HEAD so `git rev-list --parents -n 1 HEAD` has 0 parents
    const revListTokens = git(['rev-list', '--parents', '-n', '1', 'HEAD'], cloneDir).split(/\s+/u).filter(Boolean)
    assert.equal(
      revListTokens.length,
      1,
      'shallow clone regression fixture must have 0 visible parents in git rev-list --parents'
    )

    callback({ cloneDir, baseSha, headSha })
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
}

// 4a. Non-lifecycle root package.json script + README.md in real --depth=1 shallow clone -> skip build
withShallowPrMergeRepo(
  originDir => {
    writeFile(
      originDir,
      'package.json',
      `${JSON.stringify(
        {
          ...BASE_PACKAGE_JSON,
          scripts: { ...BASE_PACKAGE_JSON.scripts, 'test-scripts': 'node scripts/checks/test-scripts.mjs --fast' }
        },
        null,
        2
      )}\n`
    )
    writeFile(originDir, 'README.md', '# Updated docs\n')
  },
  ({ cloneDir, baseSha, headSha }) => {
    const runtime = createMemoryActionsRuntime({
      cwd: cloneDir,
      env: {
        GITHUB_EVENT_NAME: 'pull_request',
        PR_BASE_SHA: baseSha,
        PR_HEAD_SHA: headSha
      }
    })
    const decision = runResolveWailsVerify({ runtime })
    assert.equal(decision.shouldBuild, false, 'non-lifecycle script change in --depth=1 shallow clone must skip build')
    assert.equal(runtime.outputs.should_build, 'false')
    assert.ok(runtime.outputs.skip_reason.length > 0)
    assert.ok(runtime.summaries.some(line => line.includes('should_build=false')))
  }
)

// 4b. Non-build root turbo.json task change in real --depth=1 shallow clone -> skip build
withShallowPrMergeRepo(
  originDir => {
    writeFile(
      originDir,
      'turbo.json',
      `${JSON.stringify(
        {
          ...BASE_TURBO_JSON,
          tasks: {
            ...BASE_TURBO_JSON.tasks,
            test: { ...BASE_TURBO_JSON.tasks.test, outputLogs: 'errors-only' }
          }
        },
        null,
        2
      )}\n`
    )
  },
  ({ cloneDir, baseSha, headSha }) => {
    const decision = resolveWailsVerify({
      repoRoot: cloneDir,
      env: {
        GITHUB_EVENT_NAME: 'pull_request',
        PR_BASE_SHA: baseSha,
        PR_HEAD_SHA: headSha
      }
    })
    assert.equal(decision.shouldBuild, false, 'non-build turbo.json task change in --depth=1 clone must skip build')
  }
)

// 4c. pnpm-lock.yaml change alongside package.json in real --depth=1 shallow clone -> fail-closed build
withShallowPrMergeRepo(
  originDir => {
    writeFile(
      originDir,
      'package.json',
      `${JSON.stringify({ ...BASE_PACKAGE_JSON, description: 'changed' }, null, 2)}\n`
    )
    writeFile(originDir, 'pnpm-lock.yaml', 'lockfileVersion: 9.1\n')
  },
  ({ cloneDir, baseSha, headSha }) => {
    const decision = resolveWailsVerify({
      repoRoot: cloneDir,
      env: {
        GITHUB_EVENT_NAME: 'pull_request',
        PR_BASE_SHA: baseSha,
        PR_HEAD_SHA: headSha
      }
    })
    assert.equal(decision.shouldBuild, true, 'pnpm-lock.yaml change must always fail-closed to full build')
  }
)

// 4d. apps/interweave/** change in real --depth=1 shallow clone -> build
withShallowPrMergeRepo(
  originDir => {
    writeFile(originDir, 'apps/interweave/main.go', 'package main\nfunc main() { println("hi") }\n')
  },
  ({ cloneDir, baseSha, headSha }) => {
    const decision = resolveWailsVerify({
      repoRoot: cloneDir,
      env: {
        GITHUB_EVENT_NAME: 'pull_request',
        PR_BASE_SHA: baseSha,
        PR_HEAD_SHA: headSha
      }
    })
    assert.equal(decision.shouldBuild, true, 'interweave source change must run full build')
  }
)

// 4e. Mismatched PR_BASE_SHA or workflow_dispatch -> fail-closed build
withShallowPrMergeRepo(
  originDir => {
    writeFile(
      originDir,
      'package.json',
      `${JSON.stringify({ ...BASE_PACKAGE_JSON, description: 'changed' }, null, 2)}\n`
    )
  },
  ({ cloneDir, baseSha, headSha }) => {
    const wrongBase = resolveWailsVerify({
      repoRoot: cloneDir,
      env: {
        GITHUB_EVENT_NAME: 'pull_request',
        PR_BASE_SHA: 'f'.repeat(40),
        PR_HEAD_SHA: headSha
      }
    })
    assert.equal(wrongBase.shouldBuild, true, 'mismatched PR_BASE_SHA must fail-closed to build')

    const dispatch = resolveWailsVerify({
      repoRoot: cloneDir,
      env: {
        GITHUB_EVENT_NAME: 'workflow_dispatch',
        PR_BASE_SHA: baseSha,
        PR_HEAD_SHA: headSha
      }
    })
    assert.equal(dispatch.shouldBuild, true, 'workflow_dispatch must always run full build')
  }
)

// 5. Exported allowlists are genuinely immutable frozen arrays
for (const list of [
  ALLOWED_SEMANTIC_FILES,
  PACKAGE_JSON_PURE_METADATA_KEYS,
  PACKAGE_JSON_LIFECYCLE_SCRIPTS,
  TURBO_JSON_ALLOWED_TOP_KEYS,
  TURBO_JSON_ALLOWED_NON_BUILD_TASKS
]) {
  assert.equal(Array.isArray(list), true, 'exported allowlist must be an array')
  assert.equal(Object.isFrozen(list), true, 'exported allowlist must be frozen')
  assert.throws(
    () => {
      list.push('injected')
    },
    TypeError,
    'mutating frozen allowlist must throw TypeError'
  )
}

// 6. Filesystem error during subpackage turbo.json discovery & unexpected runtime error -> fail-closed
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wails-gate-fs-err-'))
  try {
    // Create a file at `packages` where a directory is expected so readdirSync throws ENOTDIR
    fs.writeFileSync(path.join(tmpDir, 'packages'), 'not-a-directory', 'utf8')
    const verdict = evaluateRootTurboJsonDiff(
      BASE_TURBO_JSON,
      { ...BASE_TURBO_JSON, ui: 'stream' },
      { repoRoot: tmpDir }
    )
    assert.equal(verdict.skippable, false, 'readdirSync failure must fail-closed to non-skippable')
    assert.match(verdict.reason, /failed to scan subpackage turbo\.json files/u)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

{
  const runtime = createMemoryActionsRuntime({
    cwd: '/nonexistent',
    env: {
      GITHUB_EVENT_NAME: 'pull_request',
      PR_BASE_SHA: 'a'.repeat(40),
      PR_HEAD_SHA: 'b'.repeat(40)
    }
  })
  const decision = runResolveWailsVerify({
    runtime,
    spawn: () => {
      throw new Error('simulated spawn crash')
    }
  })
  assert.equal(decision.shouldBuild, true, 'unexpected error in runResolveWailsVerify must fail-closed')
  assert.equal(runtime.outputs.should_build, 'true')
  assert.match(decision.detail, /simulated spawn crash/u)
}

// 7. Release branch PR_HEAD_REF=RELEASE_BRANCH always forces full Wails build (even when SHAs or diffs would otherwise skip)
{
  const decision = resolveWailsVerify({
    env: {
      GITHUB_EVENT_NAME: 'pull_request',
      PR_HEAD_REF: RELEASE_BRANCH,
      PR_BASE_SHA: 'a'.repeat(40),
      PR_HEAD_SHA: 'b'.repeat(40)
    }
  })
  assert.equal(decision.shouldBuild, true, 'RELEASE_BRANCH must always force full Wails build')
  assert.match(decision.detail, new RegExp(RELEASE_BRANCH, 'u'))
}

console.log('.github/scripts/resolve-wails-verify.test.mjs: all assertions passed')
