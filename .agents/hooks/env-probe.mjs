import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

function cleanGitEnv() {
  const env = { ...process.env }
  delete env.GIT_DIR
  delete env.GIT_WORK_TREE
  delete env.GIT_COMMON_DIR
  return env
}

export function runGit(args, cwd, { strict = false } = {}) {
  const result = spawnSync('git', args, { cwd, env: cleanGitEnv(), encoding: 'utf8' })
  if (result.error) {
    if (strict) throw new Error(`git ${args.join(' ')} failed: ${result.error.message}`)
    return null
  }
  if (result.status !== 0) {
    if (strict) {
      throw new Error(`git ${args.join(' ')} exited ${result.status}: ${result.stderr.trim()}`)
    }
    return null
  }
  return result.stdout.trim()
}

export function resolveRealPath(targetPath) {
  const resolved = path.resolve(targetPath)
  try {
    return fs.realpathSync(resolved)
  } catch {
    const parent = path.dirname(resolved)
    if (parent === resolved) return resolved
    return path.join(resolveRealPath(parent), path.basename(resolved))
  }
}

export function inspectGitWorktree(cwd) {
  const raw = runGit(['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-dir', '--git-common-dir'], cwd)
  if (!raw) return null
  const lines = raw.split(/\r?\n/).filter(Boolean)
  if (lines.length < 3) return null
  const [toplevel, gitDir, gitCommonDir] = lines.map(resolveRealPath)
  return {
    toplevel,
    gitDir,
    gitCommonDir,
    isMainWorktree: gitDir === gitCommonDir
  }
}

export function isSparseCheckout(cwd, { strict = false } = {}) {
  const cfg = spawnSync('git', ['config', '--bool', '--get', 'core.sparseCheckout'], {
    cwd,
    encoding: 'utf8'
  })
  if (cfg.error) {
    if (strict) throw new Error(`git config core.sparseCheckout failed: ${cfg.error.message}`)
    return false
  }
  if (cfg.status === 0 && cfg.stdout.trim() === 'true') return true
  if (cfg.status !== 0 && cfg.status !== 1 && strict) {
    throw new Error(`git config core.sparseCheckout exited ${cfg.status}: ${cfg.stderr.trim()}`)
  }

  const raw = runGit(['ls-files', '-v'], cwd, { strict })
  if (!raw) return false
  return raw.split(/\r?\n/).some(line => line.startsWith('S '))
}

export function inspectGitHookDispatchers(repoRoot, requiredNames = null) {
  const viteHooksDir = path.join(repoRoot, '.vite-hooks')
  if (!fs.existsSync(viteHooksDir)) {
    return { ok: true, hooksDir: null, missing: [] }
  }

  let expectedHooks = requiredNames
  if (!expectedHooks) {
    expectedHooks = fs
      .readdirSync(viteHooksDir, { withFileTypes: true })
      .filter(entry => entry.isFile() && !entry.name.startsWith('.'))
      .map(entry => entry.name)
      .sort((a, b) => a.localeCompare(b))
  }

  const rawHooksPath = runGit(['rev-parse', '--git-path', 'hooks'], repoRoot)
  if (!rawHooksPath) return { ok: false, hooksDir: null, missing: expectedHooks }
  const hooksDir = path.isAbsolute(rawHooksPath) ? rawHooksPath : path.resolve(repoRoot, rawHooksPath)

  if (hooksDir === '/dev/null') {
    return { ok: false, hooksDir, missing: expectedHooks }
  }

  const missing = []
  for (const hookName of expectedHooks) {
    const dispatcherPath = path.join(hooksDir, hookName)
    try {
      const stat = fs.statSync(dispatcherPath)
      if (!stat.isFile()) {
        missing.push(hookName)
        continue
      }
      if (process.platform !== 'win32') {
        fs.accessSync(dispatcherPath, fs.constants.X_OK)
      }
    } catch {
      missing.push(hookName)
    }
  }

  return { ok: missing.length === 0, hooksDir, missing }
}

export function inspectCoreArtifacts(repoRoot) {
  const checks = [
    { path: 'node_modules', type: 'dir' },
    { path: 'packages/js-kit/dist/index.js', type: 'file' },
    { path: 'packages/monorepo-kit/dist/index.js', type: 'file' },
    { path: 'packages/web-ui/dist/components/index.js', type: 'file' }
  ]

  const missing = []
  for (const item of checks) {
    const fullPath = path.join(repoRoot, item.path)
    try {
      const stat = fs.statSync(fullPath)
      if (item.type === 'dir' && !stat.isDirectory()) missing.push(item.path)
      if (item.type === 'file' && (!stat.isFile() || stat.size === 0)) missing.push(item.path)
    } catch {
      missing.push(item.path)
    }
  }
  return { ok: missing.length === 0, missing }
}

export function canRunInterweaveNative() {
  if (process.platform !== 'linux') return true
  // Align with apps/interweave/build/linux/Taskfile.yml (Wails v3.1.0 CGO requires GTK >= 4.14)
  // cspell:ignore webkitgtk
  const result = spawnSync('pkg-config', ['--exists', 'gtk4 >= 4.14', 'webkitgtk-6.0', 'libsoup-3.0'], {
    stdio: 'ignore'
  })
  return !result.error && result.status === 0
}

export function isMainModule(metaUrl) {
  if (!process.argv[1]) return false
  try {
    return (
      pathToFileURL(resolveRealPath(process.argv[1])).href ===
      pathToFileURL(resolveRealPath(fileURLToPath(metaUrl))).href
    )
  } catch {
    return false
  }
}

export function isContextDocPath(file) {
  return (
    file.endsWith('.md') ||
    file.startsWith('docs/') ||
    file.startsWith('.agents/') ||
    file === 'AGENTS.md' ||
    file === 'skills-lock.json' ||
    file.startsWith('skills/') ||
    file.startsWith('.claude/') ||
    file === 'commitlint.config.js'
  )
}

export function findNearestExistingDir(targetPath) {
  let current = path.resolve(targetPath)
  while (true) {
    try {
      if (fs.statSync(current).isDirectory()) return current
    } catch {
      // walk up until an existing ancestor directory is found
    }
    const parent = path.dirname(current)
    if (parent === current) return current
    current = parent
  }
}
