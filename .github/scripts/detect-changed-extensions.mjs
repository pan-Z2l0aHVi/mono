import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createActionsRuntime } from './lib/actions-runtime.mjs'

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/
const MANIFEST_ID_RE = /^[a-z0-9][a-z0-9._-]*$/
const PACKAGE_NAME_RE = /^@greypan\/interweave-ext-[a-z0-9][a-z0-9._-]*$/

function readJsonAtRef(ref, relPath, { spawn, cwd }) {
  const result = spawn('git', ['show', `${ref}:${relPath}`], { cwd, encoding: 'utf8' })
  if (result.status !== 0) return null
  try {
    return JSON.parse(result.stdout)
  } catch {
    return null
  }
}

export function detectChangedExtensions({
  repoRoot = process.cwd(),
  baseSha = '',
  targetExtension = '',
  spawn = spawnSync
} = {}) {
  const extensionsRoot = path.join(repoRoot, 'apps/interweave/extensions')
  if (!fs.existsSync(extensionsRoot)) return []

  const entries = fs
    .readdirSync(extensionsRoot, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort()

  const candidates = targetExtension ? entries.filter(name => name === targetExtension) : entries
  if (targetExtension && candidates.length === 0) {
    throw new Error(`Unknown extension directory: ${targetExtension}`)
  }

  const selected = []
  for (const dirName of candidates) {
    const extDir = path.join(extensionsRoot, dirName)
    const pkgPath = path.join(extDir, 'package.json')
    const manifestPath = path.join(extDir, 'manifest.json')
    if (!fs.existsSync(pkgPath) || !fs.existsSync(manifestPath)) continue

    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))

    if (!SEMVER_RE.test(pkg.version ?? '')) {
      throw new Error(`Invalid package.json version in ${dirName}: ${pkg.version}`)
    }
    if (manifest.version !== pkg.version) {
      throw new Error(`Version drift in ${dirName}: package.json=${pkg.version}, manifest.json=${manifest.version}`)
    }
    if (typeof pkg.name !== 'string' || !PACKAGE_NAME_RE.test(pkg.name)) {
      throw new Error(`Invalid package.json name in ${dirName}: ${pkg.name}`)
    }
    if (!MANIFEST_ID_RE.test(manifest.id ?? '')) {
      throw new Error(`Invalid manifest.id in ${dirName}: ${manifest.id}`)
    }

    let shouldRelease = Boolean(targetExtension)
    if (!shouldRelease) {
      const relPkgPath = `apps/interweave/extensions/${dirName}/package.json`
      const oldPkg = baseSha ? readJsonAtRef(baseSha, relPkgPath, { spawn, cwd: repoRoot }) : null
      if (!oldPkg || oldPkg.version !== pkg.version) {
        shouldRelease = true
      }
    }

    if (shouldRelease) {
      const backendEntry =
        manifest.backend && typeof manifest.backend.entry === 'string' && manifest.backend.entry.trim()
          ? manifest.backend.entry.trim()
          : ''
      if (backendEntry && !/^[a-z0-9][a-z0-9._-]*$/i.test(backendEntry)) {
        throw new Error(`Invalid manifest.backend.entry in ${dirName}: ${backendEntry}`)
      }
      selected.push({
        dirName,
        packageName: pkg.name,
        manifestId: manifest.id,
        version: pkg.version,
        hasBackend: Boolean(backendEntry),
        backendEntry
      })
    }
  }

  return selected
}

function main() {
  const args = process.argv.slice(2)
  let baseSha = process.env.BASE_SHA ?? ''
  let targetExtension = process.env.TARGET_EXTENSION ?? ''

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--base' && args[i + 1]) {
      baseSha = args[i + 1]
      i += 1
    } else if (args[i] === '--extension' && args[i + 1]) {
      targetExtension = args[i + 1]
      i += 1
    }
  }

  const extensions = detectChangedExtensions({
    repoRoot: process.cwd(),
    baseSha,
    targetExtension: targetExtension.trim()
  })

  if (process.env.GITHUB_OUTPUT) {
    const runtime = createActionsRuntime()
    runtime.writeOutputs({
      extensions: JSON.stringify(extensions),
      'has-extensions': extensions.length > 0 ? 'true' : 'false'
    })
  }

  process.stdout.write(`${JSON.stringify(extensions)}\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
