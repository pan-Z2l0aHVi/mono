import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { canRunInterweaveNative, isSparseCheckout } from '../../.agents/hooks/lib/env-probe.mjs'

const ZERO_SHA = '0000000000000000000000000000000000000000'
const PUBLIC_NPM_PACKAGES = new Set([
  '@greypan/web-ui',
  '@greypan/js-kit',
  '@greypan/browser-kit',
  '@greypan/deps-reload',
  '@greypan/unplugin-web-components'
])

const SCRIPT_TEST_PREFIXES = ['scripts/', '.github/', '.vite-hooks/', '.agents/hooks/', 'skills/']

const ROOT_FULL_MODE_FILES = new Set(['vite.config.ts', 'turbo.json', 'pnpm-workspace.yaml', 'cspell.json'])

function runCmd(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, {
    cwd: options.cwd,
    env: options.env ?? process.env,
    encoding: 'utf8',
    stdio: options.inherit ? 'inherit' : 'pipe'
  })
  return result
}

function gitText(args, cwd) {
  const res = runCmd('git', args, { cwd })
  if (res.error || res.status !== 0) return null
  return res.stdout.trim()
}

export function parsePrePushLines(stdinText) {
  const refs = []
  for (const rawLine of stdinText.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const parts = line.split(/\s+/)
    if (parts.length < 4) continue
    const [localRef, localSha, remoteRef, remoteSha] = parts
    if (localSha === ZERO_SHA) continue // branch deletion
    if (localRef.startsWith('refs/tags/') || remoteRef.startsWith('refs/tags/')) continue // tag push
    refs.push({ localRef, localSha, remoteRef, remoteSha })
  }
  return refs
}

export function resolveDefaultBase(cwd, remoteName = 'origin') {
  const symbolic = gitText(['symbolic-ref', '--quiet', `refs/remotes/${remoteName}/HEAD`], cwd)
  if (symbolic) {
    const resolved = gitText(['rev-parse', '--verify', '--quiet', symbolic], cwd)
    if (resolved) return symbolic
  }
  for (const candidate of [`${remoteName}/main`, 'origin/main', 'main']) {
    const resolved = gitText(['rev-parse', '--verify', '--quiet', candidate], cwd)
    if (resolved) return candidate
  }
  return null
}

export function resolveIncrementalBase(cwd, localSha, remoteSha, defaultBase) {
  if (remoteSha && remoteSha !== ZERO_SHA) {
    const exists = runCmd('git', ['cat-file', '-e', `${remoteSha}^{commit}`], { cwd }).status === 0
    const isAncestor =
      exists && runCmd('git', ['merge-base', '--is-ancestor', remoteSha, localSha], { cwd }).status === 0
    if (isAncestor) return remoteSha
  }
  const mb = gitText(['merge-base', localSha, defaultBase], cwd)
  return mb ?? defaultBase
}

export function rootPackageJsonNeedsFullMode(cwd, base, head) {
  const oldRaw = gitText(['show', `${base}:package.json`], cwd)
  const newRaw = gitText(['show', `${head}:package.json`], cwd)
  if (!oldRaw || !newRaw) return true
  try {
    const oldPkg = JSON.parse(oldRaw)
    const newPkg = JSON.parse(newRaw)
    const sensitiveKeys = [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies',
      'overrides',
      'pnpm',
      'workspaces',
      'engines',
      'packageManager'
    ]
    return sensitiveKeys.some(key => JSON.stringify(oldPkg[key]) !== JSON.stringify(newPkg[key]))
  } catch {
    return true
  }
}

export function classifyChangedFiles(changedFiles, cwd, base, head) {
  const isDocsFile = file =>
    file.endsWith('.md') || file.startsWith('docs/') || file.startsWith('.agents/') || file === 'AGENTS.md'

  const touchesDocs = changedFiles.some(isDocsFile)
  const isDocsOnly = changedFiles.length > 0 && changedFiles.every(isDocsFile)

  const touchesScripts = changedFiles.some(
    file =>
      SCRIPT_TEST_PREFIXES.some(prefix => file.startsWith(prefix)) ||
      /^apps\/[^/]+\/scripts\//.test(file) ||
      /^packages\/[^/]+\/scripts\//.test(file) ||
      file.endsWith('.test.mjs')
  )

  const touchesGeneratedSources = changedFiles.some(
    file =>
      /^apps\/[^/]+-demo\//.test(file) ||
      file.startsWith('packages/md-to-meta/') ||
      /^packages\/[^/]+\/docs\//.test(file) ||
      file === 'packages/doc-demo-kit/src/nav.ts' ||
      /^packages\/[^/]+\/(?:README(?:\.[A-Z]+)?\.md|CHANGELOG\.md)$/.test(file)
  )

  const touchesRootFullConfig = changedFiles.some(file => {
    if (ROOT_FULL_MODE_FILES.has(file)) return true
    if (/^tsconfig(?:\.[^/]+)?\.json$/.test(file)) return true
    if (file.startsWith('packages/tsconfig/')) return true
    if (file.startsWith('stylelint.config.')) return true
    if (file === 'package.json') return rootPackageJsonNeedsFullMode(cwd, base, head)
    return false
  })

  const styleFiles = changedFiles.filter(file => /\.(?:css|scss|less|html|vue)$/.test(file))
  const goFiles = changedFiles.filter(
    file => file.endsWith('.go') || file.endsWith('go.mod') || file.endsWith('go.sum')
  )

  return {
    touchesDocs,
    isDocsOnly,
    touchesScripts,
    touchesGeneratedSources,
    touchesRootFullConfig,
    styleFiles,
    goFiles
  }
}

function mustRun(cmd, args, options = {}) {
  const res = runCmd(cmd, args, { ...options, inherit: true })
  if (res.error) throw res.error
  if (res.status !== 0) {
    process.exit(res.status ?? 1)
  }
}

function getAffectedPackages(cwd, incBase, localSha, nativeInterweave) {
  const args = ['exec', 'turbo', 'run', 'build', '--affected', '--dry=json']
  if (!nativeInterweave) args.push('--filter=!@greypan/interweave')
  const res = runCmd('pnpm', args, {
    cwd,
    env: {
      ...process.env,
      TURBO_SCM_BASE: incBase,
      TURBO_SCM_HEAD: localSha
    }
  })
  if (res.error || res.status !== 0) return null
  try {
    const parsed = JSON.parse(res.stdout)
    return new Set(Array.isArray(parsed.packages) ? parsed.packages : [])
  } catch {
    return null
  }
}

function main() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url))
  const repoRoot = path.resolve(scriptDir, '../..')
  const cliArgs = process.argv.slice(2).filter(arg => arg !== '--')
  const remoteName = cliArgs[0] || 'origin'

  const stdinText = fs.readFileSync(0, 'utf8')
  const refs = parsePrePushLines(stdinText)
  if (refs.length === 0) {
    return
  }

  // Stage 0: sparse checkout & clean worktree consistency guard
  if (isSparseCheckout(repoRoot)) {
    process.stderr.write(
      'pre-push: sparse checkout detected. Run `node .agents/skills/apps-sparse-checkout/scripts/sparse-checkout.mjs --restore` before pushing.\n'
    )
    process.exit(1)
  }

  const headSha = gitText(['rev-parse', 'HEAD'], repoRoot)
  if (refs.length > 1 || refs[0].localSha !== headSha) {
    process.stderr.write(
      'pre-push: please check out and push one branch matching HEAD at a time so local checks match the pushed tree.\n'
    )
    process.exit(1)
  }

  const porcelain = gitText(['status', '--porcelain'], repoRoot)
  if (porcelain) {
    process.stderr.write(
      'pre-push: working tree has uncommitted or untracked files. Commit, stash, or clean them so local checks match the pushed commit.\n'
    )
    process.exit(1)
  }

  const { localSha, remoteRef, remoteSha } = refs[0]
  const defaultBase = resolveDefaultBase(repoRoot, remoteName)
  if (!defaultBase) {
    process.stderr.write(
      `pre-push: cannot resolve default base branch (${remoteName}/HEAD, origin/main, or main). Run \`git fetch ${remoteName} main\` first.\n`
    )
    process.exit(1)
  }

  const incBase = resolveIncrementalBase(repoRoot, localSha, remoteSha, defaultBase)
  const diffRaw = gitText(['diff', '--name-only', `${incBase}..${localSha}`], repoRoot) ?? ''
  const changedFiles = diffRaw
    .split(/\r?\n/)
    .map(f => f.trim())
    .filter(Boolean)
  const existingChangedFiles = changedFiles.filter(file => fs.existsSync(path.join(repoRoot, file)))

  const nativeInterweave = canRunInterweaveNative()
  if (!nativeInterweave) {
    process.stderr.write(
      'pre-push: Linux GTK4/WebKitGTK native libraries absent; skipping @greypan/interweave CGO build/test/vet (covered by CI).\n'
    )
  }

  const routing = classifyChangedFiles(changedFiles, repoRoot, incBase, localSha)
  const isCiReleaseBranch = process.env.CI === 'true' && remoteRef === 'refs/heads/changeset-release/main'

  // Step 1: check-changeset (always fixed against defaultBase) + check-policy
  if (!isCiReleaseBranch) {
    mustRun('pnpm', ['run', 'check-changeset', '--base', defaultBase, '--head', localSha], { cwd: repoRoot })
  }
  mustRun('pnpm', ['run', 'check-policy'], { cwd: repoRoot })

  // Step 2: check-generated + check-generated-parity BEFORE build (prevents healing masking drift)
  if (routing.touchesGeneratedSources || routing.touchesRootFullConfig) {
    mustRun(
      'pnpm',
      [
        'exec',
        'turbo',
        'run',
        'check-generated',
        '--filter=@greypan/react-web-ui-demo',
        '--filter=@greypan/vue-web-ui-demo',
        '--filter=@greypan/dev-kit-demo'
      ],
      { cwd: repoRoot }
    )
    mustRun('pnpm', ['exec', 'turbo', 'run', 'check-generated-parity'], { cwd: repoRoot })
  }

  // Step 3: single turbo --affected --dry=json + affected build
  const turboEnv = {
    ...process.env,
    TURBO_SCM_BASE: incBase,
    TURBO_SCM_HEAD: localSha
  }
  const affectedPackages = getAffectedPackages(repoRoot, incBase, localSha, nativeInterweave)
  if (!routing.isDocsOnly || routing.touchesRootFullConfig) {
    const buildArgs = ['exec', 'turbo', 'run', 'build', '--affected']
    if (!nativeInterweave) buildArgs.push('--filter=!@greypan/interweave')
    mustRun('pnpm', buildArgs, { cwd: repoRoot, env: turboEnv })
  }

  // Step 4: root shared config full upgrade (replaces redundant incremental steps below)
  if (routing.touchesRootFullConfig) {
    mustRun('pnpm', ['run', 'check-cspell'], { cwd: repoRoot })
    mustRun('pnpm', ['exec', 'vp', 'check'], { cwd: repoRoot })
    mustRun('pnpm', ['run', 'check-stylelint'], { cwd: repoRoot })
    if (nativeInterweave) {
      mustRun('pnpm', ['run', 'check-go'], { cwd: repoRoot })
    } else {
      mustRun('go', ['vet', './...'], { cwd: path.join(repoRoot, 'apps/user-server') })
    }
    mustRun('pnpm', ['run', 'check-pack'], { cwd: repoRoot })
    if (nativeInterweave) {
      mustRun('pnpm', ['run', 'test-scripts'], { cwd: repoRoot })
    } else {
      process.stderr.write(
        'pre-push: skipping full test-scripts in headless Linux sandbox without WebKitGTK (covered by CI).\n'
      )
    }
    if (routing.touchesDocs) {
      mustRun('pnpm', ['run', 'check-context'], { cwd: repoRoot })
    }
    return
  }

  // Step 5: incremental path
  const affectsPublicPackage =
    affectedPackages === null || [...affectedPackages].some(pkg => PUBLIC_NPM_PACKAGES.has(pkg))
  if (!routing.isDocsOnly && affectsPublicPackage) {
    mustRun('pnpm', ['run', 'check-pack'], { cwd: repoRoot })
  }

  if (!routing.isDocsOnly) {
    const testArgs = ['exec', 'turbo', 'run', 'test', '--affected']
    if (!nativeInterweave) testArgs.push('--filter=!@greypan/interweave')
    mustRun('pnpm', testArgs, { cwd: repoRoot, env: turboEnv })

    if (existingChangedFiles.length > 0) {
      mustRun('pnpm', ['exec', 'vp', 'check', '--no-error-on-unmatched-pattern', ...existingChangedFiles], {
        cwd: repoRoot
      })
    }

    const existingStyleFiles = routing.styleFiles.filter(file => fs.existsSync(path.join(repoRoot, file)))
    if (existingStyleFiles.length > 0) {
      mustRun('pnpm', ['exec', 'stylelint', '--allow-empty-input', ...existingStyleFiles], {
        cwd: repoRoot
      })
    }

    if (routing.goFiles.length > 0) {
      if (routing.goFiles.some(f => f.startsWith('apps/user-server/'))) {
        mustRun('go', ['vet', './...'], { cwd: path.join(repoRoot, 'apps/user-server') })
      }
      if (routing.goFiles.some(f => f.startsWith('apps/interweave/'))) {
        const distExists = fs.existsSync(path.join(repoRoot, 'apps/interweave/frontend/dist'))
        if (nativeInterweave && distExists) {
          mustRun('go', ['vet', './...'], { cwd: path.join(repoRoot, 'apps/interweave') })
        } else {
          process.stderr.write(
            'pre-push: skipping apps/interweave go vet (missing GTK4/WebKitGTK or frontend/dist; covered by CI).\n'
          )
        }
      }
    }
  }

  // Incremental cspell runs for ALL changes including pure docs
  if (existingChangedFiles.length > 0) {
    mustRun(
      'pnpm',
      [
        'exec',
        'cspell',
        '--cache',
        '--cache-strategy',
        'content',
        '--no-progress',
        '--no-must-find-files',
        ...existingChangedFiles
      ],
      { cwd: repoRoot }
    )
  }

  if (routing.touchesDocs) {
    mustRun('pnpm', ['run', 'check-context'], { cwd: repoRoot })
  }

  if (routing.touchesScripts) {
    if (nativeInterweave) {
      mustRun('pnpm', ['run', 'test-scripts'], { cwd: repoRoot })
    } else {
      // Run touched script tests directly when headless Linux lacks WebKitGTK for generate-bindings.test.mjs
      const hookTest = path.join(repoRoot, '.agents/hooks/hooks.test.mjs')
      if (fs.existsSync(hookTest)) {
        mustRun(process.execPath, [hookTest], { cwd: repoRoot })
      }
      const prePushTest = path.join(repoRoot, 'scripts/checks/check-pre-push.test.mjs')
      if (fs.existsSync(prePushTest)) {
        mustRun(process.execPath, [prePushTest], { cwd: repoRoot })
      }
      process.stderr.write(
        'pre-push: skipped full test-scripts due to missing WebKitGTK in Linux sandbox (ran local unit tests; CI runs full test-scripts).\n'
      )
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
}
