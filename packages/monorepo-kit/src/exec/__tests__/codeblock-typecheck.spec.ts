import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterAll, describe, it } from 'vite-plus/test'

import { defineCodeblockTypecheck } from '../codeblock-typecheck'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'greypan-codeblock-typecheck-'))
const tscLog = path.join(root, 'tsc-calls.log')

interface TscCall {
  argv: string[]
  cwd: string
}

function writeRelative(relative: string, content: string): void {
  const file = path.join(root, relative)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

function writeApp(app: string, files: readonly string[]): string {
  writeRelative(path.join(app, 'package.json'), '{}\n')
  writeRelative(
    path.join(app, 'node_modules/typescript/package.json'),
    `${JSON.stringify({ name: 'typescript', version: '0.0.0' })}\n`
  )
  writeRelative(
    path.join(app, 'node_modules/typescript/bin/tsc'),
    [
      "const fs = require('node:fs')",
      'fs.appendFileSync(',
      '  process.env.TSC_LOG,',
      '  `${JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() })}\\n`',
      ')',
      'if (process.env.TSC_FAIL) {',
      '  console.error("stub tsc exploded")',
      '  process.exit(1)',
      '}'
    ].join('\n')
  )
  for (const file of files) writeRelative(path.join(app, file), 'export {}\n')
  return path.join(root, app)
}

function check(apps: readonly string[], env: NodeJS.ProcessEnv = {}) {
  return defineCodeblockTypecheck({ apps, excludePrefixes: ['readme/'] })
    .make({ root, env: { ...process.env, TSC_LOG: tscLog, ...env } })
    .run()
}

function readCalls(): TscCall[] {
  return fs
    .readFileSync(tscLog, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line) as TscCall)
}

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('defineCodeblockTypecheck', () => {
  it('compiles only generated codeblock .ts files and skips README excerpts', async () => {
    writeRelative('tsc-calls.log', '')
    const app = writeApp('apps/a', [
      'src/generated/js-kit/codeblock/aaa.ts',
      'src/generated/deps-reload/codeblock/bbb.ts',
      'src/generated/readme/js-kit/codeblock/ignored.ts',
      'src/generated/js-kit/codeblock/ignored.tsx',
      'src/generated/js-kit/codeblock/ignored.js',
      'src/generated/js-kit/codeblock/nested/ignored.ts',
      'src/generated/js-kit/index.ts'
    ])

    const result = await check(['apps/a'])
    assert.ok(result.ok)

    const calls = readCalls()
    assert.equal(calls.length, 1)
    assert.equal(fs.realpathSync(calls[0]!.cwd), fs.realpathSync(app))
    assert.deepEqual(
      calls[0]!.argv.filter(arg => arg.endsWith('.ts')),
      ['src/generated/deps-reload/codeblock/bbb.ts', 'src/generated/js-kit/codeblock/aaa.ts']
    )
    const argv = calls[0]!.argv
    assert.ok(argv.includes('--ignoreConfig'))
    assert.equal(argv[argv.indexOf('--moduleDetection') + 1], 'force')
    assert.equal(argv[argv.indexOf('--types') + 1], 'node')
  })

  it('fails closed when an app has no generated snippets', async () => {
    writeApp('apps/empty', [])

    const result = await check(['apps/empty'])
    assert.equal(result.ok, false)
    assert.match(result.error, /ts: no generated codeblock \.ts files under apps\/empty\/src\/generated/)
  })

  it('surfaces tsc output when a snippet does not compile', async () => {
    writeApp('apps/broken', ['src/generated/js-kit/codeblock/broken.ts'])

    const result = await check(['apps/broken'], { TSC_FAIL: '1' })
    assert.equal(result.ok, false)
    assert.match(result.error, /ts: generated codeblocks do not compile in apps\/broken/)
    assert.match(result.error, /stub tsc exploded/)
  })

  it('reports a missing typescript resolution instead of skipping', async () => {
    writeRelative('apps/no-ts/package.json', '{}\n')
    writeRelative('apps/no-ts/src/generated/js-kit/codeblock/a.ts', 'export {}\n')

    const result = await check(['apps/no-ts'])
    assert.equal(result.ok, false)
    assert.equal(result.error, 'ts: cannot resolve typescript for apps/no-ts')
  })
})
