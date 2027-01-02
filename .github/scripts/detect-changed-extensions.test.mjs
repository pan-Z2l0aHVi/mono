import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { detectChangedExtensions } from './detect-changed-extensions.mjs'

function makeExt(root, dirName, { name, version, manifestId, manifestVersion = version, backendEntry = '' }) {
  const dir = path.join(root, 'apps/interweave/extensions', dirName)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version }), 'utf8')
  const manifest = { id: manifestId, version: manifestVersion }
  if (backendEntry) manifest.backend = { entry: backendEntry }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest), 'utf8')
}

// 1. Selects only extensions with bumped or newly added versions
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'detect-ext-'))
  try {
    makeExt(root, 'text-editor', {
      name: '@greypan/interweave-ext-text-editor',
      version: '0.3.0',
      manifestId: 'builtin.text-editor'
    })
    makeExt(root, 'pdf-viewer', {
      name: '@greypan/interweave-ext-pdf-viewer',
      version: '0.1.0',
      manifestId: 'builtin.pdf-viewer',
      backendEntry: 'pdf-helper'
    })

    const fakeSpawn = (_cmd, args) => {
      const spec = args[1]
      if (spec.endsWith('text-editor/package.json')) {
        return { status: 0, stdout: JSON.stringify({ version: '0.2.0' }) }
      }
      if (spec.endsWith('pdf-viewer/package.json')) {
        return { status: 0, stdout: JSON.stringify({ version: '0.1.0' }) }
      }
      return { status: 128, stdout: '' }
    }

    const result = detectChangedExtensions({ repoRoot: root, baseSha: 'abc123', spawn: fakeSpawn })
    assert.deepEqual(result, [
      {
        dirName: 'text-editor',
        packageName: '@greypan/interweave-ext-text-editor',
        manifestId: 'builtin.text-editor',
        version: '0.3.0',
        hasBackend: false,
        backendEntry: ''
      }
    ])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

// 2. Supports explicit targetExtension override and reports backend info
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'detect-ext-target-'))
  try {
    makeExt(root, 'pdf-viewer', {
      name: '@greypan/interweave-ext-pdf-viewer',
      version: '0.1.0',
      manifestId: 'builtin.pdf-viewer',
      backendEntry: 'pdf-helper'
    })

    const result = detectChangedExtensions({ repoRoot: root, targetExtension: 'pdf-viewer' })
    assert.deepEqual(result, [
      {
        dirName: 'pdf-viewer',
        packageName: '@greypan/interweave-ext-pdf-viewer',
        manifestId: 'builtin.pdf-viewer',
        version: '0.1.0',
        hasBackend: true,
        backendEntry: 'pdf-helper'
      }
    ])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

// 3. Throws on version drift between package.json and manifest.json
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'detect-ext-drift-'))
  try {
    makeExt(root, 'text-editor', {
      name: '@greypan/interweave-ext-text-editor',
      version: '0.3.0',
      manifestId: 'builtin.text-editor',
      manifestVersion: '0.2.0'
    })

    assert.throws(
      () => detectChangedExtensions({ repoRoot: root, targetExtension: 'text-editor' }),
      /Version drift in text-editor/
    )
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

// 3b. Throws on uppercase manifest.backend.entry
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'detect-ext-backend-case-'))
  try {
    makeExt(root, 'pdf-viewer', {
      name: '@greypan/interweave-ext-pdf-viewer',
      version: '0.1.0',
      manifestId: 'builtin.pdf-viewer',
      backendEntry: 'PdfHelper'
    })

    assert.throws(
      () => detectChangedExtensions({ repoRoot: root, targetExtension: 'pdf-viewer' }),
      /Invalid manifest\.backend\.entry in pdf-viewer: PdfHelper/
    )
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

// 4. CLI writes extensions and has-extensions to GITHUB_OUTPUT via runtime.writeOutputs
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'detect-ext-cli-'))
  try {
    makeExt(root, 'text-editor', {
      name: '@greypan/interweave-ext-text-editor',
      version: '0.2.0',
      manifestId: 'builtin.text-editor'
    })
    const outputFile = path.join(root, 'github_output.txt')
    fs.writeFileSync(outputFile, '', 'utf8')

    const scriptPath = path.resolve(import.meta.dirname, 'detect-changed-extensions.mjs')
    const proc = spawnSync(process.execPath, [scriptPath, '--extension', 'text-editor'], {
      cwd: root,
      env: { ...process.env, GITHUB_OUTPUT: outputFile },
      encoding: 'utf8'
    })
    assert.equal(proc.status, 0, proc.stderr || proc.stdout)

    const output = fs.readFileSync(outputFile, 'utf8')
    assert.match(output, /^has-extensions=true$/m)
    const match = /^extensions=(.+)$/m.exec(output)
    assert.ok(match, `expected extensions= line in GITHUB_OUTPUT, got:\n${output}`)
    const parsed = JSON.parse(match[1])
    assert.equal(parsed.length, 1)
    assert.equal(parsed[0].manifestId, 'builtin.text-editor')
    assert.equal(parsed[0].version, '0.2.0')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

console.log('.github/scripts/detect-changed-extensions.test.mjs: all assertions passed')
