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
    JSON.stringify({ id: 'builtin.styled-ext', version: '0.1.0' }),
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
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log('apps/interweave/scripts/pack-extension-zip.test.mjs: all assertions passed')
