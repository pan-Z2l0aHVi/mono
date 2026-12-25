import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, it } from 'vite-plus/test'

import { defineCatalogUsage } from '../catalog-usage'

const tempDirs: string[] = []

function makeFixture(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-usage-'))
  tempDirs.push(dir)
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(dir, relPath)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, content)
  }
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('defineCatalogUsage', () => {
  it('passes when every catalog entry is referenced and non-peer deps use catalog:/workspace:', async () => {
    const root = makeFixture({
      'pnpm-workspace.yaml': [
        'packages:',
        '  - packages/*',
        '',
        'catalog:',
        '  # 注释行应被跳过',
        "  '@scope/pkg-a': ^1.0.0",
        '  "pkg-b": ^2.0.0 # inline comment',
        '  pkg-c: ^3.0.0',
        '  pkg-d: ^4.0.0',
        '',
        'overrides:',
        "  'parent>@scope/pkg-a@^1.0.0': 'catalog:' # override comment",
        "  'pkg-d@^4.0.0': 'catalog:default'"
      ].join('\n'),
      'package.json': JSON.stringify({
        name: 'root',
        devDependencies: { 'pkg-b': 'catalog:' }
      }),
      'packages/a/package.json': JSON.stringify({
        name: '@test/a',
        dependencies: { 'pkg-c': 'catalog:default', '@test/b': 'workspace:*' },
        peerDependencies: { vue: '>=3.5.0' }
      })
    })

    const result = await defineCatalogUsage().make({ root, env: {} }).run()
    assert.deepEqual(result, { ok: true, value: undefined })
  })

  it('fails with deps: prefix when any catalog entry is unreferenced', async () => {
    const root = makeFixture({
      'pnpm-workspace.yaml': [
        'packages:',
        '  - packages/*',
        '',
        'catalog:',
        "  '@iconify-json/si': ^1.2.17",
        '  browserslist: ^4.29.6',
        '  used-pkg: ^1.0.0'
      ].join('\n'),
      'package.json': JSON.stringify({
        name: 'root',
        devDependencies: { 'used-pkg': 'catalog:' }
      }),
      'packages/a/package.json': JSON.stringify({ name: '@test/a' })
    })

    const result = await defineCatalogUsage().make({ root, env: {} }).run()
    assert.equal(result.ok, false)
    if (!result.ok) {
      assert.match(result.error, /^deps: unused pnpm-workspace\.yaml catalog entries: @iconify-json\/si, browserslist$/)
    }
  })

  it('fails closed when catalog contains duplicate keys', async () => {
    const root = makeFixture({
      'pnpm-workspace.yaml': ['packages:', '  - packages/*', '', 'catalog:', '  vite: ^8.0.0', "  'vite': ^8.1.0"].join(
        '\n'
      ),
      'package.json': JSON.stringify({ name: 'root', devDependencies: { vite: 'catalog:' } }),
      'packages/a/package.json': JSON.stringify({ name: '@test/a' })
    })

    const result = await defineCatalogUsage().make({ root, env: {} }).run()
    assert.equal(result.ok, false)
    if (!result.ok) {
      assert.match(result.error, /^deps: pnpm-workspace\.yaml:6 duplicate catalog entry "vite"$/)
    }
  })

  it('fails when dependencies, devDependencies, or optionalDependencies bypass catalog:/workspace:', async () => {
    const root = makeFixture({
      'pnpm-workspace.yaml': ['packages:', '  - packages/*', '', 'catalog:', '  used-pkg: ^1.0.0'].join('\n'),
      'package.json': JSON.stringify({
        name: 'root',
        devDependencies: { 'used-pkg': 'catalog:', rogue: '^1.2.3' }
      }),
      'packages/a/package.json': JSON.stringify({
        name: '@test/a',
        dependencies: { direct: '2.0.0' },
        optionalDependencies: { opt: '^0.5.0' },
        peerDependencies: { react: '>=19.0.0' }
      })
    })

    const result = await defineCatalogUsage().make({ root, env: {} }).run()
    assert.equal(result.ok, false)
    if (!result.ok) {
      assert.match(result.error, /package\.json devDependencies\.rogue must use catalog: or workspace: protocol/)
      assert.match(
        result.error,
        /packages\/a\/package\.json dependencies\.direct must use catalog: or workspace: protocol/
      )
      assert.match(
        result.error,
        /packages\/a\/package\.json optionalDependencies\.opt must use catalog: or workspace: protocol/
      )
      assert.doesNotMatch(result.error, /peerDependencies\.react/)
    }
  })

  it('fails closed when catalog contains a malformed indented line', async () => {
    const root = makeFixture({
      'pnpm-workspace.yaml': ['packages:', '  - packages/*', '', 'catalog:', '  not-a-mapping-line'].join('\n'),
      'package.json': JSON.stringify({ name: 'root' }),
      'packages/a/package.json': JSON.stringify({ name: '@test/a' })
    })

    const result = await defineCatalogUsage().make({ root, env: {} }).run()
    assert.equal(result.ok, false)
    if (!result.ok) {
      assert.match(result.error, /^deps: pnpm-workspace\.yaml:5 invalid catalog entry$/)
    }
  })

  it('fails closed when overrides contains a malformed or valueless indented line', async () => {
    const root = makeFixture({
      'pnpm-workspace.yaml': [
        'packages:',
        '  - packages/*',
        '',
        'catalog:',
        '  vite: ^8.0.0',
        '',
        'overrides:',
        '  not-a-mapping-line',
        '  vite:'
      ].join('\n'),
      'package.json': JSON.stringify({ name: 'root' }),
      'packages/a/package.json': JSON.stringify({ name: '@test/a', devDependencies: { vite: 'catalog:' } })
    })

    const result = await defineCatalogUsage().make({ root, env: {} }).run()
    assert.equal(result.ok, false)
    if (!result.ok) {
      assert.match(
        result.error,
        /^deps: pnpm-workspace\.yaml:8 invalid overrides entry\ndeps: pnpm-workspace\.yaml:9 invalid overrides entry$/
      )
    }
  })

  it('passes when pnpm-workspace.yaml has no catalog section', async () => {
    const root = makeFixture({
      'pnpm-workspace.yaml': ['packages:', '  - packages/*'].join('\n'),
      'package.json': JSON.stringify({ name: 'root' }),
      'packages/a/package.json': JSON.stringify({ name: '@test/a' })
    })

    const result = await defineCatalogUsage().make({ root, env: {} }).run()
    assert.deepEqual(result, { ok: true, value: undefined })
  })
})
