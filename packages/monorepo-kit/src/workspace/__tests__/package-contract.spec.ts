// cspell:ignore ustar
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, it } from 'vite-plus/test'

import { definePackageContract, parseTarBuffer } from '../package-contract'

const packageContract = definePackageContract()
const createdDirs: string[] = []

// 链里会 spawn `pnpm pack`，env 显式给出一份不依赖开发者 shell 的副本。
function run(root: string, envOverrides: Record<string, string | undefined> = {}) {
  const nextEnv: NodeJS.ProcessEnv = { ...process.env }
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) delete nextEnv[key]
    else nextEnv[key] = value
  }
  return packageContract.make({ root, env: nextEnv }).run()
}

async function failure(root: string, envOverrides: Record<string, string | undefined> = {}): Promise<string> {
  const result = await run(root, envOverrides)
  if (result.ok) assert.fail('expected package-contract to fail')
  return result.error
}

function createWorkspaceFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'greypan-contract-'))
  createdDirs.push(root)

  fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*'\n")
  fs.writeFileSync(path.join(root, 'LICENSE'), 'MIT License\n')

  const basePackageRoot = path.join(root, 'packages', 'base')
  fs.mkdirSync(path.join(basePackageRoot, 'dist'), { recursive: true })
  fs.writeFileSync(path.join(basePackageRoot, 'README.md'), '# base\n')
  fs.writeFileSync(path.join(basePackageRoot, 'dist', 'index.js'), 'export const base = 1\n')
  fs.writeFileSync(path.join(basePackageRoot, 'dist', 'index.d.ts'), 'export declare const base: number\n')
  const baseManifest = {
    name: '@greypan/base',
    version: '1.0.0',
    license: 'MIT',
    files: ['dist'],
    exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } }
  }
  fs.writeFileSync(path.join(basePackageRoot, 'package.json'), JSON.stringify(baseManifest))

  const fixturePackageRoot = path.join(root, 'packages', 'fixture')
  fs.mkdirSync(path.join(fixturePackageRoot, 'dist'), { recursive: true })
  fs.mkdirSync(path.join(fixturePackageRoot, 'src'), { recursive: true })
  fs.mkdirSync(path.join(fixturePackageRoot, 'node_modules', '@greypan'), { recursive: true })
  fs.symlinkSync(basePackageRoot, path.join(fixturePackageRoot, 'node_modules', '@greypan', 'base'), 'junction')
  fs.writeFileSync(path.join(fixturePackageRoot, 'README.md'), '# fixture\n')
  fs.writeFileSync(path.join(fixturePackageRoot, 'src', 'only-source.css'), '.a {}\n')
  fs.writeFileSync(path.join(fixturePackageRoot, 'dist', 'index.js'), 'export {}\n')
  fs.writeFileSync(path.join(fixturePackageRoot, 'dist', 'index.d.ts'), 'export {}\n')
  fs.writeFileSync(path.join(fixturePackageRoot, 'dist', 'style.css'), '.a {}\n')

  const validManifest = {
    name: '@greypan/fixture',
    version: '0.0.0',
    license: 'MIT',
    files: ['dist'],
    sideEffects: ['./dist/style.css'],
    dependencies: { '@greypan/base': 'workspace:^' },
    exports: {
      '.': { '@custom/cond': './dist/index.js', types: './dist/index.d.ts', import: './dist/index.js' },
      './package.json': './package.json'
    }
  }
  fs.writeFileSync(path.join(fixturePackageRoot, 'package.json'), JSON.stringify(validManifest))

  return { root, basePackageRoot, baseManifest, fixturePackageRoot, validManifest }
}

function createTarEntry(
  name: string,
  content: Buffer | string,
  { typeFlag = '0', prefix = '' }: { typeFlag?: string; prefix?: string } = {}
): Buffer {
  const payload = typeof content === 'string' ? Buffer.from(content, 'utf8') : content
  const header = Buffer.alloc(512)
  header.write(name, 0, Math.min(Buffer.byteLength(name), 100), 'utf8')
  header.write('0000644\0', 100, 8, 'ascii')
  header.write('0000000\0', 108, 8, 'ascii')
  header.write('0000000\0', 116, 8, 'ascii')
  header.write(`${payload.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii')
  header.write('00000000000\0', 136, 12, 'ascii')
  header.fill(0x20, 148, 156)
  header.write(typeFlag, 156, 1, 'ascii')
  header.write('ustar\0', 257, 6, 'ascii')
  header.write('00', 263, 2, 'ascii')
  if (prefix) header.write(prefix, 345, Math.min(Buffer.byteLength(prefix), 155), 'utf8')

  let checksum = 0
  for (let i = 0; i < 512; i += 1) checksum += header[i]
  header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii')

  const paddedLength = Math.ceil(payload.length / 512) * 512
  const dataBlock = Buffer.alloc(paddedLength)
  payload.copy(dataBlock)
  return Buffer.concat([header, dataBlock])
}

function createPaxRecord(key: string, value: string): string {
  const body = `${key}=${value}\n`
  let length = Buffer.byteLength(` ${body}`) + 1
  while (Buffer.byteLength(`${length} ${body}`) !== length) {
    length = Buffer.byteLength(`${length} ${body}`)
  }
  return `${length} ${body}`
}

afterEach(() => {
  for (const dir of createdDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})

describe('package-contract', () => {
  it('passes for valid public workspace packages and ignores private packages', async () => {
    const { root } = createWorkspaceFixture()
    assert.ok((await run(root)).ok)

    const privatePackageRoot = path.join(root, 'packages', 'private-fixture')
    fs.mkdirSync(privatePackageRoot, { recursive: true })
    fs.writeFileSync(
      path.join(privatePackageRoot, 'package.json'),
      JSON.stringify({ name: '@greypan/private-fixture', version: '9.9.9', private: true })
    )
    assert.ok((await run(root)).ok)
  })

  it('rejects export target missing from packed artifact', async () => {
    const { root, fixturePackageRoot, validManifest } = createWorkspaceFixture()
    fs.writeFileSync(
      path.join(fixturePackageRoot, 'package.json'),
      JSON.stringify({ ...validManifest, files: ['README.md'] })
    )
    assert.match(await failure(root), /^pack:[\s\S]*packed artifact/)
  })

  it('rejects sideEffects matching only unpacked source files', async () => {
    const { root, fixturePackageRoot, validManifest } = createWorkspaceFixture()
    fs.writeFileSync(
      path.join(fixturePackageRoot, 'package.json'),
      JSON.stringify({ ...validManifest, sideEffects: ['./src/only-source.css'] })
    )
    assert.match(await failure(root), /^pack:[\s\S]*sideEffects pattern has no matching/)
  })

  it('rejects exports placing types after runtime condition (including array branches)', async () => {
    const { root, fixturePackageRoot, validManifest } = createWorkspaceFixture()
    fs.writeFileSync(
      path.join(fixturePackageRoot, 'package.json'),
      JSON.stringify({
        ...validManifest,
        exports: {
          '.': [{ import: './dist/index.js', types: './dist/index.d.ts' }]
        }
      })
    )
    assert.match(await failure(root), /^pack:[\s\S]*must place "types" before runtime condition "import"/)
  })

  it('rejects internal public dependency not using workspace:^', async () => {
    const { root, fixturePackageRoot, validManifest } = createWorkspaceFixture()
    fs.writeFileSync(
      path.join(fixturePackageRoot, 'package.json'),
      JSON.stringify({ ...validManifest, dependencies: { '@greypan/base': 'workspace:*' } })
    )
    assert.match(await failure(root), /^pack:[\s\S]*must use "workspace:\^"/)
  })

  it('rejects packed peerDependencies leaking disallowed protocol', async () => {
    const { root, fixturePackageRoot, validManifest } = createWorkspaceFixture()
    fs.writeFileSync(
      path.join(fixturePackageRoot, 'package.json'),
      JSON.stringify({ ...validManifest, peerDependencies: { lit: 'npm:lit@^3.0.0' } })
    )
    assert.match(await failure(root), /^pack:[\s\S]*disallowed protocol/)
  })

  it('rejects missing license field', async () => {
    const { root, fixturePackageRoot, validManifest } = createWorkspaceFixture()
    const { license: _omitted, ...withoutLicense } = validManifest
    fs.writeFileSync(path.join(fixturePackageRoot, 'package.json'), JSON.stringify(withoutLicense))
    assert.match(await failure(root), /^pack:[\s\S]*non-empty license field/)
  })

  it('rejects missing LICENSE file unless license is UNLICENSED', async () => {
    const { root, basePackageRoot, baseManifest, fixturePackageRoot, validManifest } = createWorkspaceFixture()
    fs.rmSync(path.join(root, 'LICENSE'))
    assert.match(await failure(root), /^pack:[\s\S]*missing a LICENSE file/)

    fs.writeFileSync(
      path.join(fixturePackageRoot, 'package.json'),
      JSON.stringify({ ...validManifest, license: 'UNLICENSED' })
    )
    fs.writeFileSync(
      path.join(basePackageRoot, 'package.json'),
      JSON.stringify({ ...baseManifest, license: 'UNLICENSED' })
    )
    assert.ok((await run(root)).ok)
  })

  it('rejects missing dist file referenced by exports', async () => {
    const { root, fixturePackageRoot } = createWorkspaceFixture()
    fs.rmSync(path.join(fixturePackageRoot, 'dist', 'index.js'))
    assert.match(await failure(root), /^pack:[\s\S]*missing from the packed artifact/)
  })

  it('rejects missing files allowlist', async () => {
    const { root, fixturePackageRoot } = createWorkspaceFixture()
    fs.writeFileSync(
      path.join(fixturePackageRoot, 'package.json'),
      JSON.stringify({ name: '@greypan/fixture', license: 'MIT', exports: { '.': { import: './dist/index.js' } } })
    )
    assert.match(await failure(root), /^pack:[\s\S]*non-empty files allowlist/)
  })

  it('rejects packed node_modules paths', async () => {
    const { root, fixturePackageRoot } = createWorkspaceFixture()
    fs.writeFileSync(path.join(fixturePackageRoot, 'dist', 'index.js'), 'export const value = 1\n')
    fs.mkdirSync(path.join(fixturePackageRoot, 'dist', 'node_modules', 'vite'), { recursive: true })
    fs.writeFileSync(path.join(fixturePackageRoot, 'dist', 'node_modules', 'vite', 'index.d.ts'), 'export {}\n')
    assert.match(await failure(root, { CI: undefined }), /^pack:[\s\S]*contains node_modules paths/)
  })

  it('rejects packed sourcemap files when CI is truthy', async () => {
    const { root, fixturePackageRoot } = createWorkspaceFixture()
    fs.writeFileSync(path.join(fixturePackageRoot, 'dist', 'index.js.map'), '{"version":3}\n')
    assert.match(await failure(root, { CI: 'true' }), /^pack:[\s\S]*must not contain sourcemap files/)
  })

  it.each([undefined, '', '0', 'false'])('allows packed sourcemap files when CI is %j', async ciValue => {
    const { root, fixturePackageRoot } = createWorkspaceFixture()
    fs.writeFileSync(path.join(fixturePackageRoot, 'dist', 'index.js.map'), '{"version":3}\n')
    assert.ok((await run(root, { CI: ciValue })).ok)
  })

  it('skips pack validation when a public package turns private', async () => {
    const { root, fixturePackageRoot } = createWorkspaceFixture()
    fs.writeFileSync(
      path.join(fixturePackageRoot, 'package.json'),
      JSON.stringify({
        name: '@greypan/fixture',
        version: '0.1.0',
        private: true,
        files: ['missing'],
        exports: { '.': { import: './missing.js' } }
      })
    )
    assert.ok((await run(root)).ok)
  })
})

it('parseTarBuffer handles PAX extended headers, ustar prefix, and rejects truncated archives', () => {
  const paxPayload =
    createPaxRecord('comment', '多字节说明') +
    createPaxRecord('mtime', '1700000000.123') +
    createPaxRecord('path', 'package/dist/pax-中文-entry.js')
  const pkgJson = JSON.stringify({ name: '@greypan/tar-test', version: '1.0.0', license: 'MIT' })

  const tarBuffer = Buffer.concat([
    createTarEntry('PaxHeader/pax-entry.js', paxPayload, { typeFlag: 'x' }),
    createTarEntry('package/dist/short.js', 'export const ok = true\n'),
    createTarEntry('index.d.ts', 'export declare const ok: boolean\n', { prefix: 'package/dist/nested' }),
    createTarEntry('package/package.json', pkgJson),
    Buffer.alloc(1024)
  ])

  const parsed = parseTarBuffer(tarBuffer)
  assert.deepEqual(parsed.files, ['./dist/pax-中文-entry.js', './dist/nested/index.d.ts', './package.json'])
  assert.equal(parsed.packageJsonRaw, pkgJson)

  assert.throws(() => parseTarBuffer(tarBuffer.subarray(0, 300)), /truncated tar header/)
})
