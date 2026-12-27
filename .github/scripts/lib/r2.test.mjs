import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  DEFAULT_R2_PUBLIC_BASE_URL,
  IMMUTABLE_CACHE_CONTROL,
  compareSemver,
  createAwsR2Client,
  isR2NotFoundError,
  isR2PreconditionFailedError,
  isStableSemver,
  normalizePublicBaseUrl,
  resolveR2Config,
  retryOnPreconditionFailed,
  truncateUtf8Bytes
} from './r2.mjs'

const TEST_ENDPOINT = 'https://r2.example.com'

await test('resolveR2Config skips cleanly when all 4 S3 vars are missing and fails on partial config', () => {
  const skipped = resolveR2Config({ R2_PUBLIC_BASE_URL: DEFAULT_R2_PUBLIC_BASE_URL })
  assert.equal(skipped.configured, false)
  assert.deepEqual(skipped.missing, ['R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'])

  assert.throws(
    () =>
      resolveR2Config({
        R2_ENDPOINT: TEST_ENDPOINT,
        R2_BUCKET: 'my-bucket'
      }),
    /Partial Cloudflare R2 configuration: missing R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY/
  )

  const configured = resolveR2Config({
    R2_ENDPOINT: TEST_ENDPOINT,
    R2_BUCKET: 'my-bucket',
    R2_ACCESS_KEY_ID: 'key',
    R2_SECRET_ACCESS_KEY: 'secret'
  })
  assert.equal(configured.configured, true)
  assert.equal(configured.publicBaseUrl, DEFAULT_R2_PUBLIC_BASE_URL)
})

await test('compareSemver and isStableSemver handle stable and prerelease versions accurately', () => {
  assert.equal(isStableSemver('0.2.0'), true)
  assert.equal(isStableSemver('v0.2.0'), true)
  assert.equal(isStableSemver('0.2.0-beta.1'), false)
  assert.equal(isStableSemver('not-a-ver'), false)

  assert.ok(compareSemver('0.2.0', '0.1.9') > 0)
  assert.ok(compareSemver('0.1.9', '0.2.0') < 0)
  assert.equal(compareSemver('v0.2.0', '0.2.0'), 0)
  assert.ok(compareSemver('0.2.0', '0.2.0-rc.1') > 0)
  assert.ok(compareSemver('0.2.0-beta.10', '0.2.0-beta.2') > 0)
})

await test('truncateUtf8Bytes truncates strictly on UTF-8 character boundaries', () => {
  const chinese = '更新日志🎉测试'
  const truncated = truncateUtf8Bytes(chinese, 10)
  assert.equal(truncated, '更新日')
  assert.ok(Buffer.byteLength(truncated, 'utf8') <= 10)

  const withEmoji = truncateUtf8Bytes('ab🎉cd', 5)
  assert.equal(withEmoji, 'ab')
  assert.equal(truncateUtf8Bytes('ab🎉cd', 6), 'ab🎉')
})

await test('uploadImmutableAsset enforces If-None-Match *, verifies post-upload head, and handles 412 recheck', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'r2-lib-test-'))
  try {
    const filePath = path.join(dir, 'asset.bin')
    const content = Buffer.from('immutable-payload-v1')
    await writeFile(filePath, content)
    const sha256 = createHash('sha256').update(content).digest('hex')

    let headCount = 0
    const calls = []
    const client = createAwsR2Client({
      endpoint: TEST_ENDPOINT,
      bucket: 'interweave-downloads',
      accessKeyId: 'k',
      secretAccessKey: 's',
      spawn(_cmd, args) {
        calls.push(args)
        const op = args[1]
        if (op === 'head-object') {
          headCount += 1
          if (headCount === 1) {
            return {
              status: 254,
              stdout: '',
              stderr: 'An error occurred (404) when calling the HeadObject operation: Not Found'
            }
          }
          return {
            status: 0,
            stdout: JSON.stringify({ ContentLength: content.length, ETag: '"e1"', Metadata: { sha256 } }),
            stderr: ''
          }
        }
        if (op === 'put-object') {
          assert.ok(args.includes('--if-none-match'))
          assert.equal(args[args.indexOf('--if-none-match') + 1], '*')
          assert.equal(args[args.indexOf('--cache-control') + 1], IMMUTABLE_CACHE_CONTROL)
          assert.equal(args[args.indexOf('--metadata') + 1], `sha256=${sha256}`)
          return { status: 0, stdout: JSON.stringify({ ETag: '"e1"' }), stderr: '' }
        }
        throw new Error(`unexpected op: ${op}`)
      }
    })

    const res = await client.uploadImmutableAsset({
      localPath: filePath,
      objectKey: 'interweave/v0.1.9/asset.bin',
      contentType: 'application/octet-stream'
    })
    assert.deepEqual(res, { skipped: false, sha256, sizeBytes: content.length })
    assert.equal(calls.length, 3)

    const missingMetaClient = createAwsR2Client({
      endpoint: TEST_ENDPOINT,
      bucket: 'interweave-downloads',
      accessKeyId: 'k',
      secretAccessKey: 's',
      spawn() {
        return {
          status: 0,
          stdout: JSON.stringify({ ContentLength: content.length, ETag: '"e1"', Metadata: {} }),
          stderr: ''
        }
      }
    })
    await assert.rejects(
      () =>
        missingMetaClient.uploadImmutableAsset({
          localPath: filePath,
          objectKey: 'interweave/v0.1.9/asset.bin',
          contentType: 'application/octet-stream'
        }),
      /missing valid x-amz-meta-sha256/
    )

    let raceHeads = 0
    const raceClient = createAwsR2Client({
      endpoint: TEST_ENDPOINT,
      bucket: 'interweave-downloads',
      accessKeyId: 'k',
      secretAccessKey: 's',
      spawn(_cmd, args) {
        if (args[1] === 'head-object') {
          raceHeads += 1
          if (raceHeads === 1) {
            return { status: 254, stdout: '', stderr: '404 NotFound' }
          }
          return {
            status: 0,
            stdout: JSON.stringify({ ContentLength: content.length, ETag: '"e2"', Metadata: { sha256 } }),
            stderr: ''
          }
        }
        if (args[1] === 'put-object') {
          return {
            status: 254,
            stdout: '',
            stderr: 'An error occurred (PreconditionFailed) when calling PutObject: 412'
          }
        }
        throw new Error(`unexpected: ${args.join(' ')}`)
      }
    })
    const raceRes = await raceClient.uploadImmutableAsset({
      localPath: filePath,
      objectKey: 'interweave/v0.1.9/asset.bin',
      contentType: 'application/octet-stream'
    })
    assert.equal(raceRes.skipped, true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

await test('retryOnPreconditionFailed retries 412 up to maxRetries and stops immediately on other errors', async () => {
  let attempts = 0
  const result = await retryOnPreconditionFailed(
    () => {
      attempts += 1
      if (attempts < 3) {
        const err = new Error('PreconditionFailed (412)')
        err.diagnostic = 'PreconditionFailed'
        throw err
      }
      return 'ok'
    },
    { maxRetries: 3, baseDelayMs: 0 }
  )
  assert.equal(result, 'ok')
  assert.equal(attempts, 3)

  let nonRetryAttempts = 0
  await assert.rejects(
    () =>
      retryOnPreconditionFailed(
        () => {
          nonRetryAttempts += 1
          throw new Error('AccessDenied (403)')
        },
        { maxRetries: 3, baseDelayMs: 0 }
      ),
    /AccessDenied/
  )
  assert.equal(nonRetryAttempts, 1)
})

await test('normalizePublicBaseUrl rejects http and userinfo URLs', () => {
  assert.equal(normalizePublicBaseUrl(`${DEFAULT_R2_PUBLIC_BASE_URL}///`), DEFAULT_R2_PUBLIC_BASE_URL)
  assert.throws(() => normalizePublicBaseUrl('http://cdn.example.com'), /https:\/\//)
  const credUrl = new URL(DEFAULT_R2_PUBLIC_BASE_URL)
  credUrl.username = 'user'
  credUrl.password = 'pass'
  assert.throws(() => normalizePublicBaseUrl(credUrl.toString()), /without credentials/)
})

await test('isR2NotFoundError and isR2PreconditionFailedError ignore stray digits in RequestIds and 403 errors', async () => {
  const accessDeniedWithStrayDigits = new Error(
    'An error occurred (AccessDenied) when calling HeadObject: 403 Forbidden RequestId=req-404-412'
  )
  assert.equal(isR2NotFoundError(accessDeniedWithStrayDigits), false)
  assert.equal(isR2PreconditionFailedError(accessDeniedWithStrayDigits), false)
  assert.equal(isR2NotFoundError(new Error('An error occurred (404) when calling HeadObject: Not Found')), true)
  assert.equal(isR2PreconditionFailedError(new Error('An error occurred (PreconditionFailed): (412)')), true)

  const deniedClient = createAwsR2Client({
    endpoint: TEST_ENDPOINT,
    bucket: 'interweave-downloads',
    accessKeyId: 'k',
    secretAccessKey: 's',
    spawn() {
      return {
        status: 254,
        stdout: '',
        stderr: 'An error occurred (AccessDenied) when calling HeadObject: RequestId 404'
      }
    }
  })
  await assert.rejects(() => deniedClient.headObject('interweave/latest.json'), /AccessDenied/)
})

console.log('.github/scripts/lib/r2.test.mjs: all assertions passed')
