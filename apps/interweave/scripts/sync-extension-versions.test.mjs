import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { syncExtensionVersions } from './sync-extension-versions.mjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'interweave-sync-ext-ver-'))

try {
  const extA = path.join(tmp, 'text-editor')
  fs.mkdirSync(extA, { recursive: true })
  fs.writeFileSync(
    path.join(extA, 'package.json'),
    JSON.stringify({ name: '@greypan/interweave-ext-text-editor', version: '0.3.0' }, null, 2) + '\n'
  )
  fs.writeFileSync(
    path.join(extA, 'manifest.json'),
    JSON.stringify({ id: 'builtin.text-editor', version: '0.2.0' }, null, 2) + '\n'
  )

  // --check detects drift
  const check1 = syncExtensionVersions({ extensionsDir: tmp, check: true })
  assert.equal(check1.checked, 1)
  assert.equal(check1.drifted.length, 1)
  assert.equal(check1.drifted[0].packageVersion, '0.3.0')
  assert.equal(check1.drifted[0].manifestVersion, '0.2.0')

  // sync updates manifest.json
  const synced = syncExtensionVersions({ extensionsDir: tmp, check: false })
  assert.equal(synced.updated.length, 1)
  assert.equal(synced.updated[0].version, '0.3.0')
  const updatedManifest = JSON.parse(fs.readFileSync(path.join(extA, 'manifest.json'), 'utf8'))
  assert.equal(updatedManifest.version, '0.3.0')

  // --check now passes cleanly
  const check2 = syncExtensionVersions({ extensionsDir: tmp, check: true })
  assert.equal(check2.checked, 1)
  assert.equal(check2.drifted.length, 0)

  // Preserves single-line arrays, ignores nested/value "version" and escaped backslash strings
  const extB = path.join(tmp, 'preserve-format')
  fs.mkdirSync(extB, { recursive: true })
  fs.writeFileSync(
    path.join(extB, 'package.json'),
    JSON.stringify({ name: '@greypan/interweave-ext-preserve', version: '1.2.3' }, null, 2) + '\n'
  )
  const rawManifestB = [
    '{',
    '  "id": "builtin.preserve",',
    '  "alias": "version",',
    '  "sep": "\\\\",',
    '  "tags": ["version", "editor"],',
    '  "meta": { "version": "9.9.9" },',
    '  "version": "0.1.0",',
    '  "frontend": {',
    '    "preview": {',
    '      "fileExtensions": [".txt", ".log", ".md"]',
    '    }',
    '  }',
    '}',
    ''
  ].join('\n')
  fs.writeFileSync(path.join(extB, 'manifest.json'), rawManifestB)

  const syncedB = syncExtensionVersions({ extensionsDir: tmp, check: false })
  assert.deepEqual(syncedB.updated, [{ dir: 'preserve-format', version: '1.2.3' }])
  const nextRawB = fs.readFileSync(path.join(extB, 'manifest.json'), 'utf8')
  assert.equal(nextRawB, rawManifestB.replace('"version": "0.1.0"', '"version": "1.2.3"'))
  assert.equal(JSON.parse(nextRawB).meta.version, '9.9.9')

  // Fallback when top-level "version" is absent
  const extC = path.join(tmp, 'missing-version')
  fs.mkdirSync(extC, { recursive: true })
  fs.writeFileSync(
    path.join(extC, 'package.json'),
    JSON.stringify({ name: '@greypan/interweave-ext-missing', version: '0.4.0' }, null, 2) + '\n'
  )
  fs.writeFileSync(path.join(extC, 'manifest.json'), '{\n  "id": "builtin.missing"\n}\n')
  const syncedC = syncExtensionVersions({ extensionsDir: tmp, check: false })
  assert.deepEqual(syncedC.updated, [{ dir: 'missing-version', version: '0.4.0' }])
  assert.equal(JSON.parse(fs.readFileSync(path.join(extC, 'manifest.json'), 'utf8')).version, '0.4.0')
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log('apps/interweave/scripts/sync-extension-versions.test.mjs: all assertions passed')
