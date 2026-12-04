import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { buildReadinessWarnings } from './session-ready-check.mjs'

// Session ready check is non-blocking (always exit 0) even outside a git repo
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-session-ready-test-'))
  try {
    assert.deepEqual(buildReadinessWarnings(tmpDir), [])
    const result = spawnSync(process.execPath, [path.join(import.meta.dirname, 'session-ready-check.mjs')], {
      cwd: tmpDir,
      encoding: 'utf8'
    })
    assert.equal(result.status, 0)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

console.log('.agents/hooks/session-ready-check.test.mjs: all assertions passed')
