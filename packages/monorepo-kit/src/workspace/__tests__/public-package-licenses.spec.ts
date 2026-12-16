import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { definePublicPackageLicenses, isSpdxExpressionAllowed } from '../public-package-licenses'

const DEFAULT_ALLOWED = ['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0']

const tempDirs: string[] = []

function makeTempWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'monorepo-kit-licenses-'))
  tempDirs.push(dir)
  fs.writeFileSync(path.join(dir, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n')
  return dir
}

function writeJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`)
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('isSpdxExpressionAllowed', () => {
  const allowed = new Set(DEFAULT_ALLOWED)

  it('accepts simple, compound, and parenthesized allowed SPDX expressions', () => {
    expect(isSpdxExpressionAllowed('MIT', allowed)).toBe(true)
    expect(isSpdxExpressionAllowed('(MIT OR GPL-3.0-only)', allowed)).toBe(true)
    expect(isSpdxExpressionAllowed('(MIT AND BSD-3-Clause)', allowed)).toBe(true)
    expect(isSpdxExpressionAllowed('Apache-2.0 WITH LLVM-exception', allowed, new Set(['LLVM-exception']))).toBe(true)
    expect(isSpdxExpressionAllowed('Apache-2.0 WITH LLVM-exception', allowed)).toBe(false)
    expect(isSpdxExpressionAllowed('Apache-2.0 WITH Unknown-Exception', allowed, new Set(['LLVM-exception']))).toBe(
      false
    )
    expect(isSpdxExpressionAllowed('(GPL-3.0-only AND MIT) OR (ISC AND BSD-2-Clause)', allowed)).toBe(true)
  })

  it('fails closed on disallowed, malformed, missing, or UNLICENSED values', () => {
    expect(isSpdxExpressionAllowed('MPL-2.0', allowed)).toBe(false)
    expect(isSpdxExpressionAllowed('MIT AND MPL-2.0', allowed)).toBe(false)
    expect(isSpdxExpressionAllowed('GPL-3.0-only OR MPL-2.0', allowed)).toBe(false)
    expect(isSpdxExpressionAllowed('UNLICENSED', allowed)).toBe(false)
    expect(isSpdxExpressionAllowed('SEE LICENSE IN LICENSE.md', allowed)).toBe(false)
    expect(isSpdxExpressionAllowed('mit or MIT', allowed)).toBe(false)
    expect(isSpdxExpressionAllowed('(MIT', allowed)).toBe(false)
    expect(isSpdxExpressionAllowed('MIT)', allowed)).toBe(false)
    expect(isSpdxExpressionAllowed('MIT WITH', allowed)).toBe(false)
    expect(isSpdxExpressionAllowed('', allowed)).toBe(false)
    expect(isSpdxExpressionAllowed(undefined, allowed)).toBe(false)
    expect(isSpdxExpressionAllowed({ type: 'MIT' }, allowed)).toBe(false)
  })
})

describe('definePublicPackageLicenses', () => {
  it('passes when public packages and runtime dependencies use allowed licenses (ignoring devDeps and peerDeps)', async () => {
    const root = makeTempWorkspace()
    writeJson(path.join(root, 'packages/pub-a/package.json'), {
      name: '@demo/pub-a',
      version: '1.0.0',
      license: 'MIT',
      dependencies: { 'dep-ok': '1.0.0' },
      optionalDependencies: { 'opt-missing': '1.0.0', 'opt-ok': '1.0.0' },
      devDependencies: { 'dev-gpl': '1.0.0' },
      peerDependencies: { 'peer-mpl': '1.0.0' }
    })
    writeJson(path.join(root, 'packages/priv-b/package.json'), {
      name: '@demo/priv-b',
      version: '1.0.0',
      private: true,
      license: 'UNLICENSED',
      dependencies: { 'dep-mpl': '1.0.0' }
    })
    writeJson(path.join(root, 'packages/pub-a/node_modules/dep-ok/package.json'), {
      name: 'dep-ok',
      version: '1.0.0',
      license: 'BSD-3-Clause',
      exports: { '.': './index.js' } // intentionally omits ./package.json to exercise fallback resolver
    })
    writeJson(path.join(root, 'packages/pub-a/node_modules/opt-ok/package.json'), {
      name: 'opt-ok',
      version: '1.0.0',
      license: '(MIT OR GPL-3.0-only)'
    })
    writeJson(path.join(root, 'packages/pub-a/node_modules/dev-gpl/package.json'), {
      name: 'dev-gpl',
      version: '1.0.0',
      license: 'GPL-3.0-only'
    })
    writeJson(path.join(root, 'packages/pub-a/node_modules/peer-mpl/package.json'), {
      name: 'peer-mpl',
      version: '1.0.0',
      license: 'MPL-2.0'
    })

    const result = await definePublicPackageLicenses({
      scopePrefix: '@demo/',
      allowedLicenses: DEFAULT_ALLOWED
    })
      .make({ root, env: {} })
      .run()

    expect(result.ok).toBe(true)
  })

  it('handles dependency cycles via realpath visited set and checks bundledDependencies', async () => {
    const root = makeTempWorkspace()
    writeJson(path.join(root, 'packages/pub-a/package.json'), {
      name: '@demo/pub-a',
      version: '1.0.0',
      license: 'MIT',
      dependencies: { 'cycle-a': '1.0.0' },
      bundledDependencies: ['bundled-bad']
    })
    writeJson(path.join(root, 'node_modules/cycle-a/package.json'), {
      name: 'cycle-a',
      version: '1.0.0',
      license: 'MIT',
      dependencies: { 'cycle-b': '1.0.0' }
    })
    writeJson(path.join(root, 'node_modules/cycle-b/package.json'), {
      name: 'cycle-b',
      version: '1.0.0',
      license: 'MIT',
      dependencies: { 'cycle-a': '1.0.0' }
    })
    writeJson(path.join(root, 'node_modules/bundled-bad/package.json'), {
      name: 'bundled-bad',
      version: '2.0.0',
      license: 'MPL-2.0'
    })

    const result = await definePublicPackageLicenses({
      scopePrefix: '@demo/',
      allowedLicenses: DEFAULT_ALLOWED
    })
      .make({ root, env: {} })
      .run()

    expect(result.ok).toBe(false)
    const errorMessage = result.ok ? '' : result.error
    expect(errorMessage).toContain('bundled-bad@2.0.0')
    expect(errorMessage).toContain('MPL-2.0')
  })

  it('honors version-pinned package exceptions and rejects mismatched versions', async () => {
    const root = makeTempWorkspace()
    writeJson(path.join(root, 'packages/pub-a/package.json'), {
      name: '@demo/pub-a',
      version: '1.0.0',
      license: 'MIT',
      dependencies: { 'special-pkg': '1.2.3' }
    })
    writeJson(path.join(root, 'node_modules/special-pkg/package.json'), {
      name: 'special-pkg',
      version: '1.2.3',
      license: 'MPL-2.0'
    })

    const allowedResult = await definePublicPackageLicenses({
      scopePrefix: '@demo/',
      allowedLicenses: DEFAULT_ALLOWED,
      allowedPackageExceptions: { 'special-pkg@1.2.3': 'reviewed' }
    })
      .make({ root, env: {} })
      .run()
    expect(allowedResult.ok).toBe(true)

    const mismatchResult = await definePublicPackageLicenses({
      scopePrefix: '@demo/',
      allowedLicenses: DEFAULT_ALLOWED,
      allowedPackageExceptions: { 'special-pkg@1.2.2': 'old version' }
    })
      .make({ root, env: {} })
      .run()
    expect(mismatchResult.ok).toBe(false)
  })

  it('fails closed on missing required deps, disallowed root license, zero-match scope, and resolves scoped fallback deps', async () => {
    const root = makeTempWorkspace()
    writeJson(path.join(root, 'packages/pub-a/package.json'), {
      name: '@demo/pub-a',
      version: '1.0.0',
      license: 'MPL-2.0',
      dependencies: {
        'missing-required': '1.0.0',
        '@scoped/ok-dep': '1.0.0'
      }
    })
    writeJson(path.join(root, 'node_modules/@scoped/ok-dep/package.json'), {
      name: '@scoped/ok-dep',
      version: '1.0.0',
      license: 'MIT',
      exports: { '.': './index.js' }
    })

    const result = await definePublicPackageLicenses({
      scopePrefix: '@demo/',
      allowedLicenses: DEFAULT_ALLOWED
    })
      .make({ root, env: {} })
      .run()
    expect(result.ok).toBe(false)
    const errorMessage = result.ok ? '' : result.error
    expect(errorMessage).toContain('@demo/pub-a: disallowed or missing license "MPL-2.0"')
    expect(errorMessage).toContain('missing-required: unable to resolve runtime dependency')
    expect(errorMessage).not.toContain('@scoped/ok-dep')

    const zeroMatch = await definePublicPackageLicenses({
      scopePrefix: '@nonexistent/',
      allowedLicenses: DEFAULT_ALLOWED
    })
      .make({ root, env: {} })
      .run()
    expect(zeroMatch.ok).toBe(false)
    const zeroMatchError = zeroMatch.ok ? '' : zeroMatch.error
    expect(zeroMatchError).toContain('no public workspace packages')
  })
})
