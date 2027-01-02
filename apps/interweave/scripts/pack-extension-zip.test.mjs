import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { packExtensionZip } from './pack-extension-zip.mjs'

function listZipEntryNames(buf) {
  const names = []
  let offset = 0
  while (offset + 30 <= buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
    const method = buf.readUInt16LE(offset + 8)
    const compSize = buf.readUInt32LE(offset + 18)
    const nameLen = buf.readUInt16LE(offset + 26)
    const extraLen = buf.readUInt16LE(offset + 28)
    const name = buf.subarray(offset + 30, offset + 30 + nameLen).toString('utf8')
    names.push({ name, method })
    offset += 30 + nameLen + extraLen + compSize
  }
  return names
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'interweave-pack-zip-test-'))
try {
  // 1. Frontend extension with preview slot and dist/
  {
    const extDir = path.join(tmp, 'styled-ext')
    const outDir = path.join(tmp, 'out')
    fs.mkdirSync(path.join(extDir, 'dist'), { recursive: true })
    fs.writeFileSync(
      path.join(extDir, 'package.json'),
      JSON.stringify({ name: '@greypan/interweave-ext-styled', version: '0.1.0' }),
      'utf8'
    )
    fs.writeFileSync(
      path.join(extDir, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        id: 'builtin.styled-ext',
        version: '0.1.0',
        locales: { en: { name: 'Styled Ext', description: 'Styled demo extension' } },
        connectivity: 'offline',
        frontend: { preview: { entry: 'dist/index.mjs', fileExtensions: ['.txt'] } }
      }),
      'utf8'
    )
    fs.writeFileSync(path.join(extDir, 'dist', 'index.mjs'), 'export function mount() {}\n', 'utf8')
    fs.writeFileSync(path.join(extDir, 'dist', 'style.css'), '.demo { color: red; }\n', 'utf8')
    fs.writeFileSync(path.join(extDir, 'dist', 'index.mjs.map'), '{}', 'utf8')

    const res = packExtensionZip({ extensionDir: extDir, outDir })
    assert.equal(res.zipName, 'builtin.styled-ext-v0.1.0.zip')

    const zipBuf = fs.readFileSync(res.zipPath)
    const names = listZipEntryNames(zipBuf).map(item => item.name)
    assert.ok(names.includes('manifest.json'), 'zip should include manifest.json')
    assert.ok(names.includes('dist/index.mjs'), 'zip should include dist/index.mjs')
    assert.ok(names.includes('dist/style.css'), 'zip should include dist/style.css')
    assert.ok(names.includes('checksums.txt'), 'zip should include checksums.txt')
    assert.ok(!names.includes('dist/index.mjs.map'), 'zip should exclude sourcemap files')
  }

  // 2. Frontend slot without dist/ fails
  {
    const extDir = path.join(tmp, 'missing-dist')
    fs.mkdirSync(extDir, { recursive: true })
    fs.writeFileSync(
      path.join(extDir, 'package.json'),
      JSON.stringify({ name: '@greypan/interweave-ext-missing', version: '0.1.0' }),
      'utf8'
    )
    fs.writeFileSync(
      path.join(extDir, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        id: 'builtin.missing-dist',
        version: '0.1.0',
        locales: { en: { name: 'Missing Dist', description: 'Needs dist/' } },
        frontend: { settings: { entry: 'dist/settings.mjs', section: 'library' } }
      }),
      'utf8'
    )
    assert.throws(
      () => packExtensionZip({ extensionDir: extDir, outDir: path.join(tmp, 'out-missing') }),
      /Missing dist\//
    )
  }

  // 3. Pure backend extension without dist/ succeeds
  {
    const extDir = path.join(tmp, 'backend-only')
    const outDir = path.join(tmp, 'out-backend')
    fs.mkdirSync(path.join(extDir, 'bin', 'darwin-arm64'), { recursive: true })
    fs.writeFileSync(
      path.join(extDir, 'package.json'),
      JSON.stringify({ name: '@greypan/interweave-ext-backend', version: '0.1.0' }),
      'utf8'
    )
    fs.writeFileSync(
      path.join(extDir, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        id: 'builtin.backend-only',
        version: '0.1.0',
        locales: { en: { name: 'Backend Only', description: 'No frontend slot' } },
        backend: { entry: 'backend-helper' }
      }),
      'utf8'
    )
    fs.writeFileSync(path.join(extDir, 'bin', 'darwin-arm64', 'backend-helper'), '#!/bin/sh\n', 'utf8')

    const res = packExtensionZip({ extensionDir: extDir, outDir, platform: 'darwin-arm64' })
    assert.equal(res.zipName, 'builtin.backend-only-v0.1.0-darwin-arm64.zip')
    const names = listZipEntryNames(fs.readFileSync(res.zipPath)).map(item => item.name)
    assert.ok(names.includes('manifest.json'))
    assert.ok(names.includes('bin/darwin-arm64/backend-helper'))
    assert.ok(names.includes('checksums.txt'))
  }

  // 4. Rejects uppercase backend.entry
  {
    const extDir = path.join(tmp, 'upper-backend')
    fs.mkdirSync(path.join(extDir, 'bin', 'darwin-arm64'), { recursive: true })
    fs.writeFileSync(
      path.join(extDir, 'package.json'),
      JSON.stringify({ name: '@greypan/interweave-ext-upper', version: '0.1.0' }),
      'utf8'
    )
    fs.writeFileSync(
      path.join(extDir, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        id: 'builtin.upper-backend',
        version: '0.1.0',
        locales: { en: { name: 'Upper Backend', description: 'Bad entry' } },
        backend: { entry: 'BadHelper' }
      }),
      'utf8'
    )
    fs.writeFileSync(path.join(extDir, 'bin', 'darwin-arm64', 'BadHelper'), '#!/bin/sh\n', 'utf8')
    assert.throws(
      () => packExtensionZip({ extensionDir: extDir, outDir: path.join(tmp, 'out-upper'), platform: 'darwin-arm64' }),
      /Invalid manifest\.backend\.entry/
    )
  }

  // 5. Logo validation: rejects http://, bad data MIME, oversized data URL; allows svg+xml data URL and https://
  {
    const makeLogoExt = (name, logo) => {
      const extDir = path.join(tmp, name)
      fs.mkdirSync(path.join(extDir, 'dist'), { recursive: true })
      fs.writeFileSync(
        path.join(extDir, 'package.json'),
        JSON.stringify({ name: `@greypan/interweave-ext-${name}`, version: '0.1.0' }),
        'utf8'
      )
      fs.writeFileSync(
        path.join(extDir, 'manifest.json'),
        JSON.stringify({
          schemaVersion: 1,
          id: `builtin.${name}`,
          version: '0.1.0',
          locales: { en: { name, description: 'Logo test' } },
          logo,
          frontend: { preview: { entry: 'dist/index.mjs', fileExtensions: ['.txt'] } }
        }),
        'utf8'
      )
      fs.writeFileSync(path.join(extDir, 'dist', 'index.mjs'), 'export function mount() {}\n', 'utf8')
      return extDir
    }

    assert.throws(
      () =>
        packExtensionZip({
          extensionDir: makeLogoExt('logo-http', 'http://example.com/a.png'),
          outDir: path.join(tmp, 'out-logo')
        }),
      /Insecure http:\/\//
    )
    assert.throws(
      () =>
        packExtensionZip({
          extensionDir: makeLogoExt('logo-gif', 'data:image/gif;base64,R0lGODlh'),
          outDir: path.join(tmp, 'out-logo')
        }),
      /Invalid data: manifest\.logo MIME type/
    )
    assert.throws(
      () =>
        packExtensionZip({
          extensionDir: makeLogoExt('logo-big', `data:image/png;base64,${'A'.repeat(65536)}`),
          outDir: path.join(tmp, 'out-logo')
        }),
      /exceeds 64 KiB limit/
    )

    const okSvg = packExtensionZip({
      extensionDir: makeLogoExt('logo-svg', 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"/>'),
      outDir: path.join(tmp, 'out-logo')
    })
    assert.ok(fs.existsSync(okSvg.zipPath))

    const okHttps = packExtensionZip({
      extensionDir: makeLogoExt('logo-https', 'https://example.com/logo.png'),
      outDir: path.join(tmp, 'out-logo')
    })
    assert.ok(fs.existsSync(okHttps.zipPath))
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log('apps/interweave/scripts/pack-extension-zip.test.mjs: all assertions passed')
