#!/usr/bin/env node
/**
 * 将独立扩展包打包为统一规范的发布 ZIP（归档根目录平铺，无额外外层目录）：
 * - 纯前端：`<manifest.id>-v<version>.zip`（含 `manifest.json`、`dist/*.{js,mjs,css}`、`checksums.txt`）
 * - 含 Go 后端：`<manifest.id>-v<version>-<os>-<arch>.zip`（额外包含 `bin/<os>-<arch>/<entry>[.exe]`）
 *
 * 用法：
 *   node apps/interweave/scripts/pack-extension-zip.mjs <extension-dir> [--out <out-dir>] [--platform <os>-<arch>]
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

function collectFiles(rootDir, relBase = '') {
  const out = []
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    const full = path.join(rootDir, entry.name)
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      out.push(...collectFiles(full, rel))
    } else if (entry.isFile()) {
      out.push({ full, rel })
    }
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel))
}

function buildZipBuffer(entries) {
  const localParts = []
  const centralParts = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.rel.replaceAll('\\', '/'), 'utf8')
    const data = entry.data
    const crc = zlib.crc32(data) >>> 0
    const compressed = zlib.deflateRawSync(data)
    const useDeflate = compressed.length < data.length
    const method = useDeflate ? 8 : 0
    const body = useDeflate ? compressed : data
    const unixMode = (entry.executable ? 0o100755 : 0o100644) << 16

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0x0800, 6) // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8)
    localHeader.writeUInt16LE(0, 10)
    localHeader.writeUInt16LE(0x0021, 12) // 1980-01-01 deterministic DOS date
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(body.length, 18)
    localHeader.writeUInt32LE(data.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)

    localParts.push(localHeader, nameBuf, body)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE((3 << 8) | 20, 4) // Unix creator + version 2.0
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0x0800, 8)
    centralHeader.writeUInt16LE(method, 10)
    centralHeader.writeUInt16LE(0, 12)
    centralHeader.writeUInt16LE(0x0021, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(body.length, 20)
    centralHeader.writeUInt32LE(data.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(unixMode >>> 0, 38)
    centralHeader.writeUInt32LE(offset, 42)

    centralParts.push(centralHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + body.length
  }

  const centralDir = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralDir.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, centralDir, eocd])
}

const MAX_DATA_LOGO_BYTES = 64 * 1024
const DATA_LOGO_RE = /^data:image\/(?:png|jpeg|webp|svg\+xml)(?:;|,)/i
const BACKEND_ENTRY_RE = /^[a-z0-9][a-z0-9._-]*$/

function hasFrontendSlot(manifest) {
  const frontend = manifest?.frontend
  if (!frontend || typeof frontend !== 'object' || Array.isArray(frontend)) return false
  return Boolean(frontend.preview || frontend.settings)
}

export function packExtensionZip({ extensionDir, outDir, platform = '' }) {
  const absExtDir = path.resolve(extensionDir)
  const manifestPath = path.join(absExtDir, 'manifest.json')
  const pkgPath = path.join(absExtDir, 'package.json')
  const distDir = path.join(absExtDir, 'dist')

  if (!fs.existsSync(manifestPath)) throw new Error(`Missing manifest.json in ${absExtDir}`)
  if (!fs.existsSync(pkgPath)) throw new Error(`Missing package.json in ${absExtDir}`)

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))

  if (manifest.version !== pkg.version) {
    throw new Error(`Version drift: package.json=${pkg.version}, manifest.json=${manifest.version}`)
  }
  if (!manifest.id || !/^[a-z0-9][a-z0-9._-]*$/.test(manifest.id)) {
    throw new Error(`Invalid manifest.id: ${manifest.id}`)
  }

  const needsDist = hasFrontendSlot(manifest)
  let publishableDistFiles = []
  if (fs.existsSync(distDir)) {
    const distFiles = collectFiles(distDir)
    for (const item of distFiles) {
      if (path.basename(item.rel) === 'package.json') {
        throw new Error(`Forbidden package.json inside dist/: ${item.rel}`)
      }
    }
    const jsDistFiles = distFiles.filter(item => {
      const ext = path.extname(item.rel).toLowerCase()
      return ext === '.js' || ext === '.mjs'
    })
    if (needsDist && jsDistFiles.length === 0) {
      throw new Error(`No .js/.mjs outputs found in ${distDir}`)
    }
    publishableDistFiles = distFiles.filter(item => {
      const ext = path.extname(item.rel).toLowerCase()
      return ext === '.js' || ext === '.mjs' || ext === '.css'
    })
  } else if (needsDist) {
    throw new Error(`Missing dist/ in ${absExtDir}; run build first`)
  }

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'interweave-ext-zip-'))
  try {
    fs.copyFileSync(manifestPath, path.join(stageDir, 'manifest.json'))
    for (const item of publishableDistFiles) {
      const target = path.join(stageDir, 'dist', item.rel)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.copyFileSync(item.full, target)
    }

    if (typeof manifest.logo === 'string') {
      const rawLogo = manifest.logo.trim()
      if (rawLogo) {
        if (/^http:/i.test(rawLogo)) {
          throw new Error(`Insecure http:// manifest.logo is not allowed: ${manifest.logo}`)
        } else if (/^data:/i.test(rawLogo)) {
          if (!DATA_LOGO_RE.test(rawLogo)) {
            throw new Error(`Invalid data: manifest.logo MIME type (allowed: png, jpeg, webp, svg+xml)`)
          }
          const logoByteLen = Buffer.byteLength(rawLogo, 'utf8')
          if (logoByteLen > MAX_DATA_LOGO_BYTES) {
            throw new Error(`data: manifest.logo exceeds 64 KiB limit (${logoByteLen} bytes)`)
          }
        } else if (/^https:\/\//i.test(rawLogo)) {
          // remote https logo is kept as-is in manifest.json
        } else {
          const cleanLogo = rawLogo.replace(/^\.\/+/, '')
          if (
            !cleanLogo ||
            cleanLogo.startsWith('/') ||
            cleanLogo.includes('\\') ||
            cleanLogo.split('/').some(seg => !seg || seg === '.' || seg === '..')
          ) {
            throw new Error(`Invalid manifest.logo path: ${manifest.logo}`)
          }
          const srcLogo = path.join(absExtDir, cleanLogo)
          if (!fs.existsSync(srcLogo)) {
            throw new Error(`Missing manifest.logo file: ${srcLogo}`)
          }
          const dstLogo = path.join(stageDir, cleanLogo)
          fs.mkdirSync(path.dirname(dstLogo), { recursive: true })
          fs.copyFileSync(srcLogo, dstLogo)
        }
      }
    }

    const hasBackend = Boolean(
      manifest.backend && typeof manifest.backend.entry === 'string' && manifest.backend.entry.trim()
    )
    let binRelPath = ''
    if (hasBackend) {
      if (!platform) {
        throw new Error('Backend-capable extension requires --platform <os>-<arch>')
      }
      if (!BACKEND_ENTRY_RE.test(manifest.backend.entry)) {
        throw new Error(`Invalid manifest.backend.entry: ${manifest.backend.entry}`)
      }
      const isWindows = platform.startsWith('windows-')
      const binName = isWindows ? `${manifest.backend.entry}.exe` : manifest.backend.entry
      const srcBin = path.join(absExtDir, 'bin', platform, binName)
      if (!fs.existsSync(srcBin)) {
        throw new Error(`Missing backend binary: ${srcBin}`)
      }
      binRelPath = `bin/${platform}/${binName}`
      const dstBin = path.join(stageDir, binRelPath)
      fs.mkdirSync(path.dirname(dstBin), { recursive: true })
      fs.copyFileSync(srcBin, dstBin)
      if (!isWindows) fs.chmodSync(dstBin, 0o755)
    }

    const stagedFiles = collectFiles(stageDir)
    const checksumLines = stagedFiles.map(item => `${sha256File(item.full)}  ${item.rel}`)
    fs.writeFileSync(path.join(stageDir, 'checksums.txt'), `${checksumLines.join('\n')}\n`, 'utf8')

    const allFiles = collectFiles(stageDir)
    const zipEntries = allFiles.map(item => ({
      rel: item.rel,
      data: fs.readFileSync(item.full),
      executable: Boolean(binRelPath && item.rel === binRelPath && !platform.startsWith('windows-'))
    }))

    const resolvedOutDir = path.resolve(outDir ?? path.join(absExtDir, 'release'))
    fs.mkdirSync(resolvedOutDir, { recursive: true })
    const zipName = hasBackend
      ? `${manifest.id}-v${manifest.version}-${platform}.zip`
      : `${manifest.id}-v${manifest.version}.zip`
    const zipPath = path.join(resolvedOutDir, zipName)
    fs.writeFileSync(zipPath, buildZipBuffer(zipEntries))
    return { zipPath, zipName, manifestId: manifest.id, version: manifest.version }
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true })
  }
}

function main() {
  const args = process.argv.slice(2)
  const extensionDir = args[0]
  if (!extensionDir) {
    console.error('Usage: pack-extension-zip.mjs <extension-dir> [--out <out-dir>] [--platform <os>-<arch>]')
    process.exit(2)
  }
  let outDir
  let platform = ''
  for (let i = 1; i < args.length; i += 1) {
    if (args[i] === '--out' && args[i + 1]) {
      outDir = args[i + 1]
      i += 1
    } else if (args[i] === '--platform' && args[i + 1]) {
      platform = args[i + 1]
      i += 1
    }
  }
  const result = packExtensionZip({ extensionDir, outDir, platform })
  console.log(`[pack-extension-zip] created ${result.zipPath}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
