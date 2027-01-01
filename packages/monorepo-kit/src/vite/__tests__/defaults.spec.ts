import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { describe, it } from 'vite-plus/test'

import {
  BROWSER_LIST,
  BROWSER_TARGET,
  baseTestConfig,
  resolveAppLogLevel,
  resolveBuildEnv,
  resolveDevCertDir
} from '../index'

describe('monorepo-kit/vite defaults', () => {
  it('resolveBuildEnv normalizes empty, 0, and false CI and MONO_VERBOSE_LOGS values', () => {
    assert.deepEqual(resolveBuildEnv({}), { isCI: false, isVerbose: false })
    assert.deepEqual(resolveBuildEnv({ CI: '' }), { isCI: false, isVerbose: false })
    assert.deepEqual(resolveBuildEnv({ CI: '0' }), { isCI: false, isVerbose: false })
    assert.deepEqual(resolveBuildEnv({ CI: 'false' }), { isCI: false, isVerbose: false })
    assert.deepEqual(resolveBuildEnv({ CI: 'true' }), { isCI: true, isVerbose: true })
    assert.deepEqual(resolveBuildEnv({ CI: '1' }), { isCI: true, isVerbose: true })
    assert.deepEqual(resolveBuildEnv({ MONO_VERBOSE_LOGS: '' }), { isCI: false, isVerbose: false })
    assert.deepEqual(resolveBuildEnv({ MONO_VERBOSE_LOGS: '0' }), { isCI: false, isVerbose: false })
    assert.deepEqual(resolveBuildEnv({ MONO_VERBOSE_LOGS: 'false' }), { isCI: false, isVerbose: false })
    assert.deepEqual(resolveBuildEnv({ CI: 'false', MONO_VERBOSE_LOGS: '1' }), {
      isCI: false,
      isVerbose: true
    })
    assert.deepEqual(resolveBuildEnv({ CI: 'false', MONO_VERBOSE_LOGS: 'true' }), {
      isCI: false,
      isVerbose: true
    })
  })

  it('resolveAppLogLevel returns info for local serve (non-test) and verbose/CI', () => {
    assert.equal(resolveAppLogLevel('serve', 'development', {}), 'info')
    assert.equal(resolveAppLogLevel('serve', 'test', {}), 'warn')
    assert.equal(resolveAppLogLevel('build', 'production', {}), 'warn')
    assert.equal(resolveAppLogLevel('build', 'production', { CI: 'true' }), 'info')
    assert.equal(resolveAppLogLevel('serve', 'test', { MONO_VERBOSE_LOGS: '1' }), 'info')
    assert.equal(resolveAppLogLevel('serve', 'test', { MONO_VERBOSE_LOGS: '0' }), 'warn')
  })

  it('baseTestConfig stays compact by default (including CI) and expands only on MONO_VERBOSE_LOGS', () => {
    assert.deepEqual(baseTestConfig({}), {
      reporters: ['agent'],
      silent: 'passed-only',
      env: { CI: '' },
      attachmentsDir: '.vitest-attachments'
    })
    assert.deepEqual(baseTestConfig({ CI: 'true' }), {
      reporters: ['agent'],
      silent: 'passed-only',
      env: { CI: 'true' },
      attachmentsDir: '.vitest-attachments'
    })
    assert.deepEqual(baseTestConfig({ CI: 'true', TURBO_HASH: '' }), {
      reporters: ['agent'],
      silent: 'passed-only',
      env: { CI: 'true' },
      attachmentsDir: '.vitest-attachments'
    })
    assert.deepEqual(baseTestConfig({ CI: 'true', TURBO_HASH: '   ' }), {
      reporters: ['agent'],
      silent: 'passed-only',
      env: { CI: 'true' },
      attachmentsDir: '.vitest-attachments'
    })
    assert.deepEqual(baseTestConfig({ CI: 'true', MONO_VERBOSE_LOGS: '0' }), {
      reporters: ['agent'],
      silent: 'passed-only',
      env: { CI: 'true' },
      attachmentsDir: '.vitest-attachments'
    })
    assert.deepEqual(baseTestConfig({ CI: 'true', MONO_VERBOSE_LOGS: 'false' }), {
      reporters: ['agent'],
      silent: 'passed-only',
      env: { CI: 'true' },
      attachmentsDir: '.vitest-attachments'
    })
    assert.deepEqual(baseTestConfig({ CI: '0', MONO_VERBOSE_LOGS: '1' }), {
      reporters: ['default'],
      silent: false,
      env: { CI: '' },
      attachmentsDir: '.vitest-attachments'
    })
    assert.deepEqual(baseTestConfig({ TURBO_HASH: 'abc123' }), {
      reporters: ['agent'],
      silent: 'passed-only',
      env: { CI: '' },
      attachmentsDir: '.vitest-attachments',
      maxWorkers: 2
    })
    assert.deepEqual(baseTestConfig({ CI: 'true', TURBO_HASH: 'abc123' }), {
      reporters: ['agent'],
      silent: 'passed-only',
      env: { CI: 'true' },
      attachmentsDir: '.vitest-attachments',
      maxWorkers: 2
    })
    assert.deepEqual(baseTestConfig({ CI: 'true', MONO_VERBOSE_LOGS: 'true', TURBO_HASH: 'abc123' }), {
      reporters: ['default'],
      silent: false,
      env: { CI: 'true' },
      attachmentsDir: '.vitest-attachments',
      maxWorkers: 2
    })
  })

  it('resolveDevCertDir prefers non-empty GREYPAN_DEV_CERT_DIR and falls back to ~/.config/greypan/dev-certs', () => {
    const fallback = path.join(os.homedir(), '.config', 'greypan', 'dev-certs')
    assert.equal(resolveDevCertDir({ GREYPAN_DEV_CERT_DIR: '/custom/certs' }), '/custom/certs')
    assert.equal(resolveDevCertDir({ GREYPAN_DEV_CERT_DIR: '' }), fallback)
    assert.equal(resolveDevCertDir({ GREYPAN_DEV_CERT_DIR: '   ' }), fallback)
    assert.equal(resolveDevCertDir({}), fallback)
  })

  it('BROWSER_TARGET and BROWSER_LIST stay aligned in browser order', () => {
    assert.deepEqual(BROWSER_TARGET, ['chrome111', 'edge111', 'safari16.4', 'ios16.4', 'firefox128'])
    assert.deepEqual(BROWSER_LIST, [
      'Chrome >=111',
      'Edge >=111',
      'Safari >=16.4',
      'iOS >=16.4',
      'Firefox >=128',
      'not dead'
    ])
  })

  it('dist/vite declaration files never import vite-plus or vitest types', () => {
    const distViteDir = path.resolve(import.meta.dirname, '../../../dist/vite')
    assert.ok(fs.existsSync(distViteDir), `dist/vite must exist at ${distViteDir} (run build before test)`)

    const dtsFiles = fs
      .readdirSync(distViteDir)
      .filter(name => name.endsWith('.d.ts'))
      .map(name => path.join(distViteDir, name))

    assert.ok(dtsFiles.length > 0, 'dist/vite must contain generated .d.ts files')

    const forbiddenTypeRef =
      /(?:^\s*(?:import|export)\b[^;]*?\bfrom\s*['"](?:vite-plus|vitest)(?:\/[^'"]*)?['"]|\bimport\s*\(\s*['"](?:vite-plus|vitest)(?:\/[^'"]*)?['"]\s*\)|\/\/\/\s*<reference\b[^>\n]*['"](?:vite-plus|vitest)(?:\/[^'"]*)?['"])/m

    for (const file of dtsFiles) {
      const content = fs.readFileSync(file, 'utf8')
      assert.doesNotMatch(
        content,
        forbiddenTypeRef,
        `${path.basename(file)} must not reference vite-plus or vitest types`
      )
    }
  })
})
