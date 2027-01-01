// cspell:ignore gomaxprocs mmacosx mmacos
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  buildGoTestInvocation,
  DEFAULT_MACOS_DEPLOYMENT_TARGET,
  isMainModule,
  MAX_TURBO_GO_PARALLEL
} from './run-go-test.mjs'

const scriptPath = fileURLToPath(new URL('./run-go-test.mjs', import.meta.url))

await test('buildGoTestInvocation passes args and env through unchanged outside Turbo', () => {
  for (const turboHash of [undefined, '', '   ']) {
    const baseEnv = {
      PATH: '/usr/bin',
      GOMAXPROCS: '8',
      ...(turboHash === undefined ? {} : { TURBO_HASH: turboHash })
    }
    const result = buildGoTestInvocation(['-race', '-count=1', './...'], baseEnv)
    assert.deepEqual(result.args, ['-race', '-count=1', './...'])
    assert.equal(result.env.GOMAXPROCS, '8')
  }
})

await test('buildGoTestInvocation caps -p and GOMAXPROCS under TURBO_HASH', () => {
  const result = buildGoTestInvocation(['-race', '-count=1', './...'], { TURBO_HASH: 'abc123' })
  assert.deepEqual(result.args, ['-p', String(MAX_TURBO_GO_PARALLEL), '-race', '-count=1', './...'])
  assert.equal(result.env.GOMAXPROCS, String(MAX_TURBO_GO_PARALLEL))
})

await test('buildGoTestInvocation respects explicit -p flags before -- and injects -p when only after --', () => {
  for (const explicit of [
    ['-p', '1', './...'],
    ['-p=4', './...'],
    ['--p', '3', './...'],
    ['--p=1', './...']
  ]) {
    const result = buildGoTestInvocation(explicit, { TURBO_HASH: 'hash' })
    assert.deepEqual(result.args, explicit)
  }

  const afterSeparator = buildGoTestInvocation(['./...', '--', '-p', '4'], { TURBO_HASH: 'hash' })
  assert.deepEqual(afterSeparator.args, ['-p', '2', './...', '--', '-p', '4'])
})

await test('buildGoTestInvocation clamps GOMAXPROCS under TURBO_HASH using strict positive integers', () => {
  assert.equal(buildGoTestInvocation(['./...'], { TURBO_HASH: 'h', GOMAXPROCS: '1' }).env.GOMAXPROCS, '1')
  assert.equal(buildGoTestInvocation(['./...'], { TURBO_HASH: 'h', GOMAXPROCS: '2' }).env.GOMAXPROCS, '2')

  for (const raw of ['8', '0', '-1', '2foo', '', '  ', '1.5']) {
    assert.equal(buildGoTestInvocation(['./...'], { TURBO_HASH: 'h', GOMAXPROCS: raw }).env.GOMAXPROCS, '2')
  }
})

await test('buildGoTestInvocation injects aligned macOS deployment target only on darwin', () => {
  const linux = buildGoTestInvocation(['./...'], { PATH: '/usr/bin' }, 'linux')
  assert.equal(linux.env.MACOSX_DEPLOYMENT_TARGET, undefined)
  assert.equal(linux.env.CGO_CFLAGS, undefined)
  assert.equal(linux.env.CGO_LDFLAGS, undefined)

  const crossFromDarwin = buildGoTestInvocation(['./...'], { GOOS: 'linux' }, 'darwin')
  assert.equal(crossFromDarwin.env.MACOSX_DEPLOYMENT_TARGET, undefined)
  assert.equal(crossFromDarwin.env.CGO_CFLAGS, undefined)
  assert.equal(crossFromDarwin.env.CGO_LDFLAGS, undefined)

  const darwinDefault = buildGoTestInvocation(['./...'], {}, 'darwin')
  assert.equal(darwinDefault.env.MACOSX_DEPLOYMENT_TARGET, DEFAULT_MACOS_DEPLOYMENT_TARGET)
  assert.equal(darwinDefault.env.CGO_CFLAGS, `-mmacosx-version-min=${DEFAULT_MACOS_DEPLOYMENT_TARGET}`)
  assert.equal(darwinDefault.env.CGO_LDFLAGS, `-mmacosx-version-min=${DEFAULT_MACOS_DEPLOYMENT_TARGET}`)

  const darwinCustomTarget = buildGoTestInvocation(
    ['./...'],
    { MACOSX_DEPLOYMENT_TARGET: '14.0', CGO_CFLAGS: '  ', CGO_LDFLAGS: '-O2' },
    'darwin'
  )
  assert.equal(darwinCustomTarget.env.MACOSX_DEPLOYMENT_TARGET, '14.0')
  assert.equal(darwinCustomTarget.env.CGO_CFLAGS, '-mmacosx-version-min=14.0')
  assert.equal(darwinCustomTarget.env.CGO_LDFLAGS, '-O2 -mmacosx-version-min=14.0')

  const darwinExplicitFlags = buildGoTestInvocation(
    ['./...'],
    { CGO_CFLAGS: '-mmacos-version-min=13.0 -Wall', CGO_LDFLAGS: '-mmacosx-version-min=13.0' },
    'darwin'
  )
  assert.equal(darwinExplicitFlags.env.CGO_CFLAGS, '-mmacos-version-min=13.0 -Wall')
  assert.equal(darwinExplicitFlags.env.CGO_LDFLAGS, '-mmacosx-version-min=13.0')
})

await test('isMainModule handles missing argv1, matching paths, and non-matching paths', () => {
  const metaUrl = pathToFileURL(scriptPath).href
  assert.equal(isMainModule(metaUrl, undefined), false)
  assert.equal(isMainModule(metaUrl, ''), false)
  assert.equal(isMainModule(metaUrl, scriptPath), true)
  assert.equal(isMainModule(metaUrl, path.join(path.dirname(scriptPath), 'other.mjs')), false)
})

await test('CLI smoke test enters main guard and reports spawn error when go is not on PATH', () => {
  const emptyBin = fs.mkdtempSync(path.join(os.tmpdir(), 'run-go-test-empty-bin-'))
  try {
    const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^path$/i.test(key)))
    const result = spawnSync(process.execPath, [scriptPath, './...'], {
      cwd: emptyBin,
      env: { ...baseEnv, PATH: emptyBin, TURBO_HASH: 'smoke' },
      encoding: 'utf8'
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /run-go-test: failed to spawn go:/)
  } finally {
    fs.rmSync(emptyBin, { recursive: true, force: true })
  }
})

console.log('scripts/lib/run-go-test.test.mjs: all assertions passed')
