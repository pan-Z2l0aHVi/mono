import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  DEFAULT_R2_PUBLIC_BASE_URL,
  buildR2ReleaseManifest,
  createAwsR2Client,
  normalizePublicBaseUrl,
  syncWailsReleaseToR2
} from './sync-wails-r2.mjs'

const TEST_ENDPOINT = 'https://r2.example.com'
const VALID_SIG_B64 = `${Buffer.alloc(64, 0x5a).toString('base64')}\n`

function sha256Hex(text) {
  return createHash('sha256').update(text).digest('hex')
}

async function writeReleaseFixtures(dir, version) {
  const files = {
    [`interweave-${version}-macos-arm64.dmg`]: `dmg-bytes-${version}`,
    [`interweave-${version}-windows-x64.exe`]: `exe-bytes-${version}`,
    [`interweave-${version}-linux-x64.deb`]: `deb-bytes-${version}`
  }
  const checksumLines = []
  const digests = new Map()
  for (const [name, content] of Object.entries(files)) {
    await writeFile(path.join(dir, name), content)
    const digest = sha256Hex(content)
    digests.set(name, digest)
    checksumLines.push(`${digest}  ${name}`)
  }
  const checksumsContent = `${checksumLines.join('\n')}\n`
  await writeFile(path.join(dir, 'checksums.txt'), checksumsContent)
  digests.set('checksums.txt', sha256Hex(checksumsContent))
  await writeFile(path.join(dir, 'checksums.txt.sig'), VALID_SIG_B64)
  digests.set('checksums.txt.sig', sha256Hex(VALID_SIG_B64))
  return digests
}

await test('buildR2ReleaseManifest normalizes trailing slash and embeds sha256 + releaseNotes', () => {
  const sizes = new Map([
    ['interweave-0.1.9-macos-arm64.dmg', 10_115_649],
    ['interweave-0.1.9-windows-x64.exe', 29_071_360],
    ['interweave-0.1.9-linux-x64.deb', 10_768_192],
    ['checksums.txt', 295],
    ['checksums.txt.sig', 89]
  ])
  const digests = new Map([
    ['interweave-0.1.9-macos-arm64.dmg', 'a'.repeat(64)],
    ['interweave-0.1.9-windows-x64.exe', 'b'.repeat(64)],
    ['interweave-0.1.9-linux-x64.deb', 'c'.repeat(64)]
  ])

  const manifest = buildR2ReleaseManifest({
    repository: 'pan-Z2l0aHVi/mono',
    version: '0.1.9',
    publicBaseUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/`,
    sizes,
    digests,
    releaseNotes: '## What changed\n- Faster updates',
    publishedAt: '2026-12-22T00:00:00.000Z'
  })

  assert.deepEqual(manifest, {
    version: 'v0.1.9',
    tagName: 'interweave/v0.1.9',
    releaseUrl: 'https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.1.9',
    publishedAt: '2026-12-22T00:00:00.000Z',
    releaseNotes: '## What changed\n- Faster updates',
    macosAsset: {
      name: 'interweave-0.1.9-macos-arm64.dmg',
      downloadUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/interweave/v0.1.9/interweave-0.1.9-macos-arm64.dmg`,
      sizeBytes: 10_115_649,
      sha256: 'a'.repeat(64)
    },
    windowsAsset: {
      name: 'interweave-0.1.9-windows-x64.exe',
      downloadUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/interweave/v0.1.9/interweave-0.1.9-windows-x64.exe`,
      sizeBytes: 29_071_360,
      sha256: 'b'.repeat(64)
    },
    linuxAsset: {
      name: 'interweave-0.1.9-linux-x64.deb',
      downloadUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/interweave/v0.1.9/interweave-0.1.9-linux-x64.deb`,
      sizeBytes: 10_768_192,
      sha256: 'c'.repeat(64)
    },
    checksumsAsset: {
      name: 'checksums.txt',
      downloadUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/interweave/v0.1.9/checksums.txt`,
      sizeBytes: 295
    },
    checksumsSignatureAsset: {
      name: 'checksums.txt.sig',
      downloadUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/interweave/v0.1.9/checksums.txt.sig`,
      sizeBytes: 89
    }
  })
})

await test('syncWailsReleaseToR2 uploads immutable assets before conditional latest.json write', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wails-r2-test-'))
  try {
    await writeReleaseFixtures(dir, '0.1.9')

    const immutableUploads = []
    const pointerPuts = []
    let latestJsonBody = ''
    const client = {
      async uploadImmutableAsset(entry) {
        immutableUploads.push(entry)
        return { skipped: false, sha256: entry.expectedSha256, sizeBytes: entry.expectedSizeBytes }
      },
      async getObject(key) {
        assert.equal(key, 'interweave/latest.json')
        return null
      },
      async putObject(entry) {
        pointerPuts.push(entry)
        latestJsonBody = await readFile(entry.localPath, 'utf8')
        return { etag: '"etag-1"' }
      }
    }

    const result = await syncWailsReleaseToR2({
      repository: 'pan-Z2l0aHVi/mono',
      version: '0.1.9',
      assetsDirectory: dir,
      publicBaseUrl: DEFAULT_R2_PUBLIC_BASE_URL,
      client,
      releaseNotes: 'Release notes',
      publishedAt: '2026-12-22T00:00:00.000Z',
      retryOptions: { baseDelayMs: 0 }
    })

    assert.equal(result.updatedLatest, true)
    assert.deepEqual(
      immutableUploads.map(item => item.objectKey),
      [
        'interweave/v0.1.9/interweave-0.1.9-macos-arm64.dmg',
        'interweave/v0.1.9/interweave-0.1.9-windows-x64.exe',
        'interweave/v0.1.9/interweave-0.1.9-linux-x64.deb',
        'interweave/v0.1.9/checksums.txt',
        'interweave/v0.1.9/checksums.txt.sig'
      ]
    )
    assert.equal(pointerPuts.length, 1)
    assert.equal(pointerPuts[0].ifNoneMatch, '*')
    assert.equal(pointerPuts[0].cacheControl, 'public, max-age=300')
    assert.deepEqual(JSON.parse(latestJsonBody), result.manifest)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

await test('syncWailsReleaseToR2 retries on 412 and does not downgrade latest.json when newer version exists', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wails-r2-guard-'))
  try {
    await writeReleaseFixtures(dir, '0.1.8')

    let getCount = 0
    let putCount = 0
    const client = {
      async uploadImmutableAsset() {
        return { skipped: false }
      },
      async getObject() {
        getCount += 1
        if (getCount === 1) {
          return { body: JSON.stringify({ version: 'v0.1.7' }), etag: '"etag-old"' }
        }
        return { body: JSON.stringify({ version: 'v0.1.9' }), etag: '"etag-newer"' }
      },
      async putObject(entry) {
        putCount += 1
        assert.equal(entry.ifMatch, '"etag-old"')
        const err = new Error('PreconditionFailed (412)')
        err.diagnostic = 'PreconditionFailed'
        throw err
      }
    }

    const result = await syncWailsReleaseToR2({
      repository: 'pan-Z2l0aHVi/mono',
      version: '0.1.8',
      assetsDirectory: dir,
      publicBaseUrl: DEFAULT_R2_PUBLIC_BASE_URL,
      client,
      retryOptions: { baseDelayMs: 0 }
    })

    assert.equal(result.updatedLatest, false)
    assert.equal(result.reason, 'older-than-latest')
    assert.equal(getCount, 2)
    assert.equal(putCount, 1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

await test('syncWailsReleaseToR2 rejects checksums.txt mismatch before uploading anything', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wails-r2-badsum-'))
  try {
    await writeReleaseFixtures(dir, '0.1.9')
    await writeFile(path.join(dir, 'interweave-0.1.9-macos-arm64.dmg'), 'tampered-bytes')

    let uploaded = false
    const client = {
      async uploadImmutableAsset() {
        uploaded = true
      }
    }

    await assert.rejects(
      () =>
        syncWailsReleaseToR2({
          repository: 'pan-Z2l0aHVi/mono',
          version: '0.1.9',
          assetsDirectory: dir,
          publicBaseUrl: DEFAULT_R2_PUBLIC_BASE_URL,
          client
        }),
      /checksum mismatch/
    )
    assert.equal(uploaded, false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

await test('rejects invalid R2 URLs and bucket names', () => {
  assert.throws(() => normalizePublicBaseUrl('http://insecure.example.com'), /https:\/\//)
  assert.throws(
    () =>
      createAwsR2Client({
        endpoint: 'http://insecure.example.com',
        bucket: 'valid-bucket',
        accessKeyId: 'k',
        secretAccessKey: 's'
      }),
    /R2_ENDPOINT/
  )
  assert.throws(
    () =>
      createAwsR2Client({
        endpoint: TEST_ENDPOINT,
        bucket: 'INVALID_BUCKET',
        accessKeyId: 'k',
        secretAccessKey: 's'
      }),
    /R2_BUCKET/
  )
})

await test('CLI skips cleanly with exit code 0 when all 4 S3 env vars are missing, fails on partial config', () => {
  const scriptPath = path.resolve(import.meta.dirname, 'sync-wails-r2.mjs')
  const skipped = spawnSync(process.execPath, [scriptPath], {
    cwd: path.resolve(import.meta.dirname, '../..'),
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH ?? '',
      GITHUB_REPOSITORY: 'pan-Z2l0aHVi/mono',
      VERSION: '0.1.9',
      R2_PUBLIC_BASE_URL: DEFAULT_R2_PUBLIC_BASE_URL
    }
  })

  assert.equal(skipped.status, 0)
  assert.match(
    skipped.stdout,
    /Skipping Cloudflare R2 sync: missing R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY/
  )

  const partial = spawnSync(process.execPath, [scriptPath], {
    cwd: path.resolve(import.meta.dirname, '../..'),
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH ?? '',
      GITHUB_REPOSITORY: 'pan-Z2l0aHVi/mono',
      VERSION: '0.1.9',
      R2_ENDPOINT: TEST_ENDPOINT,
      R2_PUBLIC_BASE_URL: DEFAULT_R2_PUBLIC_BASE_URL
    }
  })
  assert.equal(partial.status, 1)
  assert.match(partial.stderr, /Partial Cloudflare R2 configuration/)
})

await test('syncWailsReleaseToR2 skips latest.json update for prerelease versions', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wails-r2-pre-'))
  try {
    await writeReleaseFixtures(dir, '0.2.0-beta.1')
    const uploadedKeys = []
    let pointerTouched = false
    const client = {
      async uploadImmutableAsset(entry) {
        uploadedKeys.push(entry.objectKey)
        return { skipped: false }
      },
      async getObject() {
        pointerTouched = true
        return null
      },
      async putObject() {
        pointerTouched = true
        return { etag: '"e1"' }
      }
    }

    const result = await syncWailsReleaseToR2({
      repository: 'pan-Z2l0aHVi/mono',
      version: '0.2.0-beta.1',
      assetsDirectory: dir,
      publicBaseUrl: DEFAULT_R2_PUBLIC_BASE_URL,
      client
    })
    assert.equal(result.updatedLatest, false)
    assert.equal(result.reason, 'prerelease')
    assert.equal(pointerTouched, false)
    assert.equal(uploadedKeys.length, 5)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

await test('syncWailsReleaseToR2 rejects invalid checksums.txt.sig before uploading anything', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wails-r2-badsig-'))
  try {
    await writeReleaseFixtures(dir, '0.1.9')
    await writeFile(path.join(dir, 'checksums.txt.sig'), 'invalid-signature\n')

    let uploaded = false
    const client = {
      async uploadImmutableAsset() {
        uploaded = true
      }
    }

    await assert.rejects(
      () =>
        syncWailsReleaseToR2({
          repository: 'pan-Z2l0aHVi/mono',
          version: '0.1.9',
          assetsDirectory: dir,
          publicBaseUrl: DEFAULT_R2_PUBLIC_BASE_URL,
          client
        }),
      /canonical Base64 Ed25519 signature/
    )
    assert.equal(uploaded, false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

console.log('.github/scripts/sync-wails-r2.test.mjs: all assertions passed')
