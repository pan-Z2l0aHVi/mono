// Contract tests for .github/scripts/normalize-smoke-url.sh (the Deploy Backend
// plan step's smoke_url handling). Exercises the script directly, so a broken
// shell expression fails here instead of at workflow_dispatch time.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const RELATIVE = '.github/scripts/normalize-smoke-url.test.mjs'
const script = path.join(import.meta.dirname, 'normalize-smoke-url.sh')

function normalize(input) {
  const result = spawnSync('bash', [script], {
    env: { ...process.env, INPUT_SMOKE_URL: input },
    encoding: 'utf8'
  })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

let passed = 0
function test(name, fn) {
  try {
    fn()
    passed += 1
  } catch (error) {
    error.stack = `[case ${passed + 1}: ${name}] ${error.stack}`
    throw error
  }
}

test('empty and whitespace-only inputs normalize to an empty origin', () => {
  for (const input of ['', '   ', '\t']) {
    const result = normalize(input)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, '\n')
  }
})

test('valid HTTPS origins are trimmed and stripped of every trailing slash', () => {
  const cases = [
    ['https://api.greypan.com', 'https://api.greypan.com\n'],
    ['  https://api.greypan.com/  ', 'https://api.greypan.com\n'],
    ['https://api.greypan.com///', 'https://api.greypan.com\n'],
    ['https://api.greypan.com:8443/', 'https://api.greypan.com:8443\n']
  ]
  for (const [input, expected] of cases) {
    const result = normalize(input)
    assert.equal(result.status, 0, `${input}: ${result.stderr}`)
    assert.equal(result.stdout, expected, input)
  }
})

test('non-origin inputs are rejected with a workflow error and no stdout', () => {
  const invalid = [
    'http://api.greypan.com',
    'https://api.greypan.com/v1',
    'https://api.greypan.com?x=1',
    'https://*.greypan.com',
    'https://bad host',
    'api.greypan.com'
  ]
  for (const input of invalid) {
    const result = normalize(input)
    assert.equal(result.status, 1, `${input}: expected rejection, stdout=${JSON.stringify(result.stdout)}`)
    assert.equal(result.stdout, '', input)
    assert.match(result.stderr, /::error::smoke_url must be an HTTPS origin/, input)
  }
})

process.stdout.write(`${RELATIVE}: ${passed} cases\n${RELATIVE}: all assertions passed\n`)
