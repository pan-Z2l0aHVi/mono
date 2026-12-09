import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import {
  canRunInterweaveNative,
  isContextDocPath,
  isMainModule,
  isSparseCheckout,
  runGit
} from '../../.agents/hooks/env-probe.mjs'

const ZERO_SHA = '0000000000000000000000000000000000000000'
const WAILS_BINDINGS_TEST = 'apps/interweave/scripts/generate-bindings.test.mjs'

const SCRIPT_TEST_PREFIXES = ['scripts/', '.github/', '.vite-hooks/', '.agents/hooks/', 'skills/']

const ROOT_FULL_MODE_FILES = new Set(['vite.config.ts', 'turbo.json', 'pnpm-workspace.yaml', 'cspell.json'])

function runCmd(cmd, args, options = {}) {
  return spawnSync(cmd, args, {
    cwd: options.cwd,
    env: options.env ?? process.env,
    encoding: 'utf8',
    stdio: options.inherit ? 'inherit' : 'pipe'
  })
}

function discoverPublicNpmPackages(repoRoot) {
  const packagesDir = path.join(repoRoot, 'packages')
  const names = new Set()
  if (!fs.existsSync(packagesDir)) return names
  for (const entry of fs.readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const pkgFile = path.join(packagesDir, entry.name, 'package.json')
    if (!fs.existsSync(pkgFile)) continue
    const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'))
    if (!pkg.private && typeof pkg.name === 'string') {
      names.add(pkg.name)
    }
  }
  return names
}

const TURBO_TEST_CONCURRENCY = '50%'

export function buildTurboTestArgs({ affected = false, nativeInterweave = true } = {}) {
  const args = ['exec', 'turbo', 'run', 'test', `--concurrency=${TURBO_TEST_CONCURRENCY}`]
  if (affected) args.push('--affected')
  if (!nativeInterweave) args.push('--filter=!@greypan/interweave')
  return args
}

export function parsePrePushLines(stdinText) {
  const refs = []
  for (const rawLine of stdinText.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const parts = line.split(/\s+/)
    if (parts.length < 4) continue
    const [localRef, localSha, remoteRef, remoteSha] = parts
    if (localSha === ZERO_SHA) continue
    if (localRef.startsWith('refs/tags/') || remoteRef.startsWith('refs/tags/')) continue
    refs.push({ localRef, localSha, remoteRef, remoteSha })
  }
  return refs
}

export function resolveDefaultBase(cwd, remoteName = 'origin') {
  const symbolic = runGit(['symbolic-ref', '--quiet', `refs/remotes/${remoteName}/HEAD`], cwd)
  if (symbolic) {
    const resolved = runGit(['rev-parse', '--verify', '--quiet', symbolic], cwd)
    if (resolved) return symbolic
  }
  for (const candidate of [`${remoteName}/main`, 'origin/main', 'main']) {
    const resolved = runGit(['rev-parse', '--verify', '--quiet', candidate], cwd)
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
  const mb = runGit(['merge-base', localSha, defaultBase], cwd)
  return mb ?? defaultBase
}

export function rootPackageJsonNeedsFullMode(cwd, base, head) {
  const oldRaw = runGit(['show', `${base}:package.json`], cwd)
  const newRaw = runGit(['show', `${head}:package.json`], cwd)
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
  const touchesDocs = changedFiles.some(isContextDocPath)
  const isDocsOnly = changedFiles.length > 0 && changedFiles.every(file => file.endsWith('.md'))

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
      file === 'packages/doc-demo-kit/src/web-ui-catalog/index.ts' ||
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

  const goFiles = changedFiles.filter(
    file => file.endsWith('.go') || file.endsWith('go.mod') || file.endsWith('go.sum')
  )

  return {
    touchesDocs,
    isDocsOnly,
    touchesScripts,
    touchesGeneratedSources,
    touchesRootFullConfig,
    goFiles
  }
}

const CODEBLOCK_APP_PACKAGES = ['@greypan/dev-kit-demo', '@greypan/react-web-ui-demo', '@greypan/vue-web-ui-demo']

/**
 * `check-codeblocks` 消费三个文档 demo 的构建产物，只有它们进入 affected 集合（源码、依赖包
 * 或生成物变了）时才保证 dist 已就绪。全量模式与 dry-run 失败都保守执行；docs-only 跳过。
 */
export function shouldCheckCodeblocks({ routing, affectedPackages }) {
  if (routing.isDocsOnly) return false
  if (routing.touchesRootFullConfig || affectedPackages === null) return true
  return CODEBLOCK_APP_PACKAGES.some(pkg => affectedPackages.has(pkg))
}

function mustRun(cmd, args, options = {}) {
  const res = runCmd(cmd, args, { ...options, inherit: true })
  if (res.error) throw res.error
  if (res.status !== 0) {
    process.exit(res.status ?? 1)
  }
}

function runScriptTests(repoRoot, nativeInterweave) {
  if (nativeInterweave) {
    mustRun('pnpm', ['run', 'test-scripts'], { cwd: repoRoot })
    return
  }
  const trackedRaw = runGit(['ls-files', '*.test.mjs'], repoRoot, { strict: true })
  const allTests = trackedRaw
    .split(/\r?\n/)
    .map(f => f.trim())
    .filter(Boolean)
  for (const testFile of allTests) {
    if (testFile === WAILS_BINDINGS_TEST) {
      process.stderr.write(
        `pre-push: skipping ${WAILS_BINDINGS_TEST} due to missing WebKitGTK in Linux sandbox (covered by CI).\n`
      )
      continue
    }
    mustRun(process.execPath, [path.join(repoRoot, testFile)], { cwd: repoRoot })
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
  const repoRoot = path.resolve(import.meta.dirname, '../..')
  const cliArgs = process.argv.slice(2).filter(arg => arg !== '--')
  const remoteName = cliArgs[0] || 'origin'

  if (process.stdin.isTTY) {
    process.stderr.write(
      'pre-push: this script must be invoked by git pre-push with ref lines on stdin (do not run interactively without piped refs).\n'
    )
    process.exit(1)
  }

  const stdinText = fs.readFileSync(0, 'utf8')
  const nonEmptyLines = stdinText
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
  if (nonEmptyLines.length === 0) {
    process.stderr.write(
      'pre-push: empty stdin; expected git pre-push ref lines (fail-closed to prevent silent skip).\n'
    )
    process.exit(1)
  }

  const hasValidProtocolLine = nonEmptyLines.some(line => line.split(/\s+/).length >= 4)
  if (!hasValidProtocolLine) {
    process.stderr.write('pre-push: invalid stdin format; expected `<localRef> <localSha> <remoteRef> <remoteSha>`.\n')
    process.exit(1)
  }

  const refs = parsePrePushLines(stdinText)
  if (refs.length === 0) return

  if (isSparseCheckout(repoRoot, { strict: true })) {
    process.stderr.write(
      'pre-push: sparse checkout detected. Run `mise exec -- node .agents/skills/apps-sparse-checkout/sparse-checkout.mjs --restore` before pushing.\n'
    )
    process.exit(1)
  }

  const headSha = runGit(['rev-parse', 'HEAD'], repoRoot, { strict: true })
  if (refs.length > 1 || refs[0].localSha !== headSha) {
    process.stderr.write(
      'pre-push: please check out and push one branch matching HEAD at a time so local checks match the pushed tree.\n'
    )
    process.exit(1)
  }

  const porcelain = runGit(['status', '--porcelain'], repoRoot, { strict: true })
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
  const diffRaw = runGit(['diff', '--name-only', `${incBase}..${localSha}`], repoRoot, {
    strict: true
  })
  const changedFiles = diffRaw
    .split(/\r?\n/)
    .map(f => f.trim())
    .filter(Boolean)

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
    mustRun('pnpm', ['run', 'check-changeset', '--base', defaultBase, '--head', localSha], {
      cwd: repoRoot
    })
  }
  mustRun('pnpm', ['run', 'check-policy'], { cwd: repoRoot })

  // Step 2: check-generated + check-generated-parity BEFORE build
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
  const affectedPackages = routing.touchesRootFullConfig
    ? null
    : getAffectedPackages(repoRoot, incBase, localSha, nativeInterweave)
  if (routing.touchesRootFullConfig) {
    const fullBuildArgs = ['exec', 'turbo', 'run', 'build']
    if (!nativeInterweave) fullBuildArgs.push('--filter=!@greypan/interweave')
    mustRun('pnpm', fullBuildArgs, { cwd: repoRoot })
  } else if (!routing.isDocsOnly) {
    const buildArgs = ['exec', 'turbo', 'run', 'build', '--affected']
    if (!nativeInterweave) buildArgs.push('--filter=!@greypan/interweave')
    mustRun('pnpm', buildArgs, { cwd: repoRoot, env: turboEnv })
  }

  // 生成物片段类型检查消费 workspace 包的 dist，必须排在 build 之后。
  if (shouldCheckCodeblocks({ routing, affectedPackages })) {
    mustRun('pnpm', ['run', 'check-codeblocks'], { cwd: repoRoot })
  }

  // Step 4: root shared config full upgrade (includes turbo test; replaces redundant incremental steps)
  if (routing.touchesRootFullConfig) {
    mustRun('pnpm', ['run', 'check-cspell'], { cwd: repoRoot })
    mustRun('pnpm', ['exec', 'vp', 'check'], { cwd: repoRoot })
    mustRun('pnpm', ['run', 'check-stylelint'], { cwd: repoRoot })
    if (nativeInterweave) {
      // check-go discovers all go.mod directories (interweave, user-server, analytics-server)
      mustRun('pnpm', ['run', 'check-go'], { cwd: repoRoot })
    } else {
      // non-native hosts skip apps/interweave; vet pure-Go services explicitly
      mustRun('go', ['vet', './...'], { cwd: path.join(repoRoot, 'apps/user-server') })
      mustRun('go', ['vet', './...'], { cwd: path.join(repoRoot, 'apps/analytics-server') })
    }
    mustRun('pnpm', ['run', 'check-pack'], { cwd: repoRoot })
    mustRun('pnpm', buildTurboTestArgs({ affected: false, nativeInterweave }), { cwd: repoRoot })
    runScriptTests(repoRoot, nativeInterweave)
    mustRun('pnpm', ['run', 'check-context'], { cwd: repoRoot })
    return
  }

  // Step 5: incremental path
  const publicNpmPackages = discoverPublicNpmPackages(repoRoot)
  const affectsPublicPackage =
    affectedPackages === null || [...affectedPackages].some(pkg => publicNpmPackages.has(pkg))
  if (!routing.isDocsOnly && affectsPublicPackage) {
    mustRun('pnpm', ['run', 'check-pack'], { cwd: repoRoot })
  }

  if (!routing.isDocsOnly) {
    mustRun('pnpm', buildTurboTestArgs({ affected: true, nativeInterweave }), { cwd: repoRoot, env: turboEnv })

    if (routing.goFiles.length > 0) {
      if (routing.goFiles.some(f => f.startsWith('apps/user-server/'))) {
        mustRun('go', ['vet', './...'], { cwd: path.join(repoRoot, 'apps/user-server') })
      }
      if (routing.goFiles.some(f => f.startsWith('apps/analytics-server/'))) {
        mustRun('go', ['vet', './...'], { cwd: path.join(repoRoot, 'apps/analytics-server') })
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

  if (routing.touchesDocs) {
    mustRun('pnpm', ['run', 'check-context'], { cwd: repoRoot })
  }

  if (routing.touchesScripts) {
    runScriptTests(repoRoot, nativeInterweave)
  }
}

if (isMainModule(import.meta.url)) {
  main()
}
