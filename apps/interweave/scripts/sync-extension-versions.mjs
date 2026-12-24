#!/usr/bin/env node
/**
 * 将 `apps/interweave/extensions/<name>/package.json` 中的 `version` 同步到同目录 `manifest.json`。
 *
 * 用法：
 *   node apps/interweave/scripts/sync-extension-versions.mjs           # 写入同步
 *   node apps/interweave/scripts/sync-extension-versions.mjs --check   # 校验无漂移（漂移则退出码 1）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_EXTENSIONS_DIR = path.resolve(import.meta.dirname, '..', 'extensions')

export function syncExtensionVersions({ extensionsDir = DEFAULT_EXTENSIONS_DIR, check = false } = {}) {
  if (!fs.existsSync(extensionsDir)) {
    return { checked: 0, updated: [], drifted: [] }
  }

  const dirs = fs
    .readdirSync(extensionsDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort()

  const updated = []
  const drifted = []
  let checked = 0

  for (const dirName of dirs) {
    const extDir = path.join(extensionsDir, dirName)
    const pkgPath = path.join(extDir, 'package.json')
    const manifestPath = path.join(extDir, 'manifest.json')
    if (!fs.existsSync(pkgPath) || !fs.existsSync(manifestPath)) continue

    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
    const manifestRaw = fs.readFileSync(manifestPath, 'utf8')
    const manifest = JSON.parse(manifestRaw)

    const pkgVersion = typeof pkg.version === 'string' ? pkg.version.trim() : ''
    if (!pkgVersion) {
      throw new Error(`apps/interweave/extensions/${dirName}/package.json is missing a valid "version"`)
    }
    checked += 1

    if (manifest.version !== pkgVersion) {
      if (check) {
        drifted.push({
          dir: dirName,
          packageVersion: pkgVersion,
          manifestVersion: String(manifest.version ?? '')
        })
      } else {
        const nextManifest = { ...manifest, version: pkgVersion }
        fs.writeFileSync(manifestPath, `${JSON.stringify(nextManifest, null, 2)}\n`, 'utf8')
        updated.push({ dir: dirName, version: pkgVersion })
      }
    }
  }

  return { checked, updated, drifted }
}

function main() {
  const args = new Set(process.argv.slice(2))
  const check = args.has('--check')
  const result = syncExtensionVersions({ check })

  if (check) {
    if (result.drifted.length > 0) {
      for (const item of result.drifted) {
        console.error(
          `[sync-extension-versions] drift in ${item.dir}: package.json=${item.packageVersion}, manifest.json=${item.manifestVersion}`
        )
      }
      process.exitCode = 1
      return
    }
    console.log(`[sync-extension-versions] ok (${result.checked} extension(s) in sync)`)
    return
  }

  if (result.updated.length === 0) {
    console.log(`[sync-extension-versions] all ${result.checked} extension(s) already in sync`)
  } else {
    for (const item of result.updated) {
      console.log(`[sync-extension-versions] updated ${item.dir}/manifest.json -> ${item.version}`)
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
