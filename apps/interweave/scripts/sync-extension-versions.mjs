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

function readJsonStringEnd(raw, startIndex) {
  let escaped = false
  for (let i = startIndex + 1; i < raw.length; i += 1) {
    const ch = raw[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (ch === '\\') {
      escaped = true
      continue
    }
    if (ch === '"') return i + 1
  }
  return -1
}

function skipJsonWhitespace(raw, startIndex) {
  let i = startIndex
  while (i < raw.length && (raw[i] === ' ' || raw[i] === '\t' || raw[i] === '\r' || raw[i] === '\n')) {
    i += 1
  }
  return i
}

/**
 * 定位顶层 `"version"` 属性对应的字符串值起止偏移（遵循 JSON Last-Write-Wins 语义）。
 * 若不存在顶层 `"version"` 或最后一次出现的值非字符串，返回 null。
 */
function findTopLevelVersionValueSpan(raw) {
  let objectDepth = 0
  let arrayDepth = 0
  let lastSpan = null

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (ch === '"') {
      const end = readJsonStringEnd(raw, i)
      if (end === -1) return null
      if (objectDepth === 1 && arrayDepth === 0) {
        const afterKey = skipJsonWhitespace(raw, end)
        if (raw[afterKey] === ':' && JSON.parse(raw.slice(i, end)) === 'version') {
          const valStart = skipJsonWhitespace(raw, afterKey + 1)
          if (raw[valStart] === '"') {
            const valEnd = readJsonStringEnd(raw, valStart)
            if (valEnd === -1) return null
            lastSpan = { start: valStart, end: valEnd }
            i = valEnd - 1
            continue
          }
          lastSpan = null
        }
      }
      i = end - 1
      continue
    }
    if (ch === '{') objectDepth += 1
    else if (ch === '}') objectDepth -= 1
    else if (ch === '[') arrayDepth += 1
    else if (ch === ']') arrayDepth -= 1
  }

  return lastSpan
}

/**
 * 原地替换顶层 `"version"` 字符串值以保留原文件单行数组与缩进排版；
 * 缺失或非字符串时安全回退为标准缩进序列化，并在写入前强校验 JSON 往返一致。
 */
function replaceTopLevelVersion(manifestRaw, manifest, pkgVersion) {
  const span = findTopLevelVersionValueSpan(manifestRaw)
  const nextRaw =
    span !== null
      ? `${manifestRaw.slice(0, span.start)}${JSON.stringify(pkgVersion)}${manifestRaw.slice(span.end)}`
      : `${JSON.stringify({ ...manifest, version: pkgVersion }, null, 2)}\n`

  const verified = JSON.parse(nextRaw)
  if (verified?.version !== pkgVersion) {
    throw new Error(
      `Failed to verify updated manifest version: expected ${pkgVersion}, got ${String(verified?.version)}`
    )
  }
  return nextRaw
}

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
        const nextRaw = replaceTopLevelVersion(manifestRaw, manifest, pkgVersion)
        fs.writeFileSync(manifestPath, nextRaw, 'utf8')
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
