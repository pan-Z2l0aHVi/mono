import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const script = path.join(import.meta.dirname, 'publish-new-pack.sh')
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'greypan-publish-new-pack-'))
const repo = path.join(fixture, 'repo')
const shim = path.join(fixture, 'shim')
const callsFile = path.join(fixture, 'calls.log')

fs.mkdirSync(repo, { recursive: true })
fs.mkdirSync(shim, { recursive: true })

function writeShim(name, body) {
  const file = path.join(shim, name)
  fs.writeFileSync(file, body)
  fs.chmodSync(file, 0o755)
}

// cspell:ignore esac
writeShim(
  'mise',
  ['#!/bin/sh', 'if [ "$1" = "x" ] && [ "$2" = "--" ]; then', '  shift 2', 'fi', 'exec "$@"'].join('\n') + '\n'
)

writeShim(
  'pnpm',
  [
    '#!/bin/sh',
    'if [ "$1" = "--dir" ] && [ "$3" = "pkg" ] && [ "$4" = "get" ]; then',
    '  case "$5" in',
    '    name) printf "%s\\n" "${MOCK_PKG_NAME:-}" ;;',
    '    version) printf "%s\\n" "${MOCK_PKG_VERSION:-}" ;;',
    '    private) printf "%s\\n" "${MOCK_PKG_PRIVATE:-}" ;;',
    '    publishConfig.access) printf "%s\\n" "${MOCK_PKG_ACCESS:-}" ;;',
    '  esac',
    '  exit 0',
    'fi',
    'printf "CI=%s pnpm %s\\n" "${CI:-}" "$*" >> "$CALLS_FILE"',
    'exit 0'
  ].join('\n') + '\n'
)

execFileSync('git', ['-C', repo, 'init', '--quiet'], { encoding: 'utf8' })

const pkgDir = path.join(repo, 'packages', 'my-new-kit')
fs.mkdirSync(pkgDir, { recursive: true })
fs.writeFileSync(path.join(pkgDir, 'package.json'), '{"name":"@greypan/my-new-kit","version":"1.0.0"}\n')

const nestedCwd = path.join(repo, 'apps', 'nested')
fs.mkdirSync(nestedCwd, { recursive: true })

function run(args, { cwd = repo, env = {} } = {}) {
  return execFileSync('bash', [script, ...args], {
    cwd,
    env: {
      ...process.env,
      CI: '',
      PATH: `${shim}${path.delimiter}${process.env.PATH ?? ''}`,
      CALLS_FILE: callsFile,
      MOCK_PKG_NAME: '@greypan/my-new-kit',
      MOCK_PKG_VERSION: '1.0.0',
      MOCK_PKG_PRIVATE: '',
      MOCK_PKG_ACCESS: 'public',
      ...env
    },
    encoding: 'utf8',
    stdio: 'pipe'
  })
}

function expectFailure(args, expectedStderr, options = {}) {
  try {
    run(args, options)
  } catch (error) {
    assert.notEqual(error.status, 0)
    assert.match(String(error.stderr), expectedStderr)
    return
  }
  assert.fail(`expected publish-new-pack.sh ${args.join(' ')} to fail`)
}

try {
  // 1. Missing or extra arguments
  expectFailure([], /用法:/)
  expectFailure(['my-new-kit', 'extra'], /用法:/)

  // 2. Invalid package directory names
  for (const invalid of ['', '.', '../escape', 'a/b', 'a\\b', '@greypan/kit', '-flag', 'has space']) {
    expectFailure([invalid], /非法包目录名/)
  }

  // 3. Missing package directory
  expectFailure(['does-not-exist'], /包目录不存在/)

  // 4. Rejects private: true
  expectFailure(['my-new-kit'], /私有包/, { env: { MOCK_PKG_PRIVATE: 'true' } })

  // 5. Rejects missing or non-public publishConfig.access
  expectFailure(['my-new-kit'], /publishConfig\.access=public/, { env: { MOCK_PKG_ACCESS: '' } })
  expectFailure(['my-new-kit'], /publishConfig\.access=public/, { env: { MOCK_PKG_ACCESS: 'restricted' } })

  // 6. Rejects version !== 1.0.0
  expectFailure(['my-new-kit'], /版本号必须是 1\.0\.0/, { env: { MOCK_PKG_VERSION: '0.1.0' } })

  // 7. Succeeds from a nested cwd and invokes turbo build -> check-pack -> pnpm publish
  const stdout = run(['my-new-kit'], { cwd: nestedCwd })
  assert.match(stdout, /@greypan\/my-new-kit@1\.0\.0/)
  assert.match(stdout, /Trusted Publisher/)

  const recordedCalls = fs.readFileSync(callsFile, 'utf8').trim().split('\n')
  assert.deepEqual(recordedCalls, [
    'CI=true pnpm exec turbo build --filter=./packages/*',
    'CI=true pnpm run check-pack',
    'CI= pnpm --dir packages/my-new-kit publish --registry https://registry.npmjs.org/ --access public --no-git-checks'
  ])
} finally {
  fs.rmSync(fixture, { recursive: true, force: true })
}

console.log('scripts/workflow/publish-new-pack.test.mjs: all assertions passed')
