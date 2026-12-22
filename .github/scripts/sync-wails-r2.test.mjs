import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  buildR2ReleaseManifest,
  createAwsR2Uploader,
  normalizePublicBaseUrl,
  syncWailsReleaseToR2
} from './sync-wails-r2.mjs'

await test('buildR2ReleaseManifest normalizes trailing slash and builds direct R2 URLs', () => {
  const sizes = new Map([
    ['interweave-0.1.9-macos-arm64.dmg', 10_115_649],
    ['interweave-0.1.9-windows-x64.exe', 29_071_360],
    ['interweave-0.1.9-linux-x64.deb', 10_768_192],
    ['checksums.txt', 295]
  ])

  const manifest = buildR2ReleaseManifest({
    repository: 'pan-Z2l0aHVi/mono',
    version: '0.1.9',
    publicBaseUrl: 'https://pub-fe49512858e84a0c900227d3a9c9404a.r2.dev/',
    sizes,
    publishedAt: '2026-12-22T00:00:00.000Z'
  })

  assert.deepEqual(manifest, {
    version: 'v0.1.9',
    tagName: 'interweave/v0.1.9',
    releaseUrl: 'https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.1.9',
    publishedAt: '2026-12-22T00:00:00.000Z',
    macosAsset: {
      name: 'interweave-0.1.9-macos-arm64.dmg',
      downloadUrl:
        'https://pub-fe49512858e84a0c900227d3a9c9404a.r2.dev/interweave/v0.1.9/interweave-0.1.9-macos-arm64.dmg',
      sizeBytes: 10_115_649
    },
    windowsAsset: {
      name: 'interweave-0.1.9-windows-x64.exe',
      downloadUrl:
        'https://pub-fe49512858e84a0c900227d3a9c9404a.r2.dev/interweave/v0.1.9/interweave-0.1.9-windows-x64.exe',
      sizeBytes: 29_071_360
    },
    linuxAsset: {
      name: 'interweave-0.1.9-linux-x64.deb',
      downloadUrl:
        'https://pub-fe49512858e84a0c900227d3a9c9404a.r2.dev/interweave/v0.1.9/interweave-0.1.9-linux-x64.deb',
      sizeBytes: 10_768_192
    },
    checksumsAsset: {
      name: 'checksums.txt',
      downloadUrl: 'https://pub-fe49512858e84a0c900227d3a9c9404a.r2.dev/interweave/v0.1.9/checksums.txt',
      sizeBytes: 295
    }
  })
})

await test('syncWailsReleaseToR2 uploads binaries with attachment disposition before latest.json', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wails-r2-test-'))
  try {
    await writeFile(path.join(dir, 'interweave-0.1.9-macos-arm64.dmg'), 'dmg-bytes')
    await writeFile(path.join(dir, 'interweave-0.1.9-windows-x64.exe'), 'exe-bytes')
    await writeFile(path.join(dir, 'interweave-0.1.9-linux-x64.deb'), 'deb-bytes')
    await writeFile(path.join(dir, 'checksums.txt'), 'abc  interweave-0.1.9-macos-arm64.dmg\n')

    const uploads = []
    let latestJsonBody = ''
    const uploader = {
      async uploadFile(entry) {
        uploads.push(entry)
        if (entry.objectKey === 'interweave/latest.json') {
          latestJsonBody = await readFile(entry.localPath, 'utf8')
        }
      }
    }

    const manifest = await syncWailsReleaseToR2({
      repository: 'pan-Z2l0aHVi/mono',
      version: '0.1.9',
      assetsDirectory: dir,
      publicBaseUrl: 'https://pub-fe49512858e84a0c900227d3a9c9404a.r2.dev',
      uploader,
      publishedAt: '2026-12-22T00:00:00.000Z'
    })

    assert.equal(uploads.length, 5)
    assert.deepEqual(
      uploads.map(item => item.objectKey),
      [
        'interweave/v0.1.9/interweave-0.1.9-macos-arm64.dmg',
        'interweave/v0.1.9/interweave-0.1.9-windows-x64.exe',
        'interweave/v0.1.9/interweave-0.1.9-linux-x64.deb',
        'interweave/v0.1.9/checksums.txt',
        'interweave/latest.json'
      ]
    )
    assert.equal(uploads[0].contentDisposition, 'attachment; filename="interweave-0.1.9-macos-arm64.dmg"')
    assert.equal(uploads[1].contentDisposition, 'attachment; filename="interweave-0.1.9-windows-x64.exe"')
    assert.equal(uploads[2].contentDisposition, 'attachment; filename="interweave-0.1.9-linux-x64.deb"')
    assert.equal(uploads[3].contentDisposition, undefined)
    assert.equal(uploads[4].cacheControl, 'public, max-age=300')
    assert.deepEqual(JSON.parse(latestJsonBody), manifest)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

await test('createAwsR2Uploader passes endpoint-url and S3 credentials to aws cli', () => {
  const calls = []
  const uploader = createAwsR2Uploader({
    endpoint: 'https://account.r2.cloudflarestorage.com',
    bucket: 'interweave-downloads',
    accessKeyId: 'test-key',
    secretAccessKey: 'test-secret',
    spawn(cmd, args, options) {
      calls.push({ cmd, args, env: options.env })
      return { status: 0, stdout: '', stderr: '' }
    }
  })

  uploader.uploadFile({
    localPath: '/tmp/interweave.dmg',
    objectKey: 'interweave/v0.1.9/interweave.dmg',
    contentType: 'application/octet-stream',
    cacheControl: 'public, max-age=31536000, immutable',
    contentDisposition: 'attachment; filename="interweave.dmg"'
  })

  assert.equal(calls.length, 1)
  assert.equal(calls[0].cmd, 'aws')
  assert.deepEqual(calls[0].args, [
    's3',
    'cp',
    '/tmp/interweave.dmg',
    's3://interweave-downloads/interweave/v0.1.9/interweave.dmg',
    '--endpoint-url',
    'https://account.r2.cloudflarestorage.com',
    '--content-type',
    'application/octet-stream',
    '--cache-control',
    'public, max-age=31536000, immutable',
    '--only-show-errors',
    '--content-disposition',
    'attachment; filename="interweave.dmg"'
  ])
  assert.equal(calls[0].env.AWS_ACCESS_KEY_ID, 'test-key')
  assert.equal(calls[0].env.AWS_SECRET_ACCESS_KEY, 'test-secret')
  assert.equal(calls[0].env.AWS_DEFAULT_REGION, 'auto')
})

await test('rejects invalid R2 URLs and bucket names', () => {
  assert.throws(() => normalizePublicBaseUrl('http://insecure.example.com'), /https:\/\//)
  assert.throws(
    () =>
      createAwsR2Uploader({
        endpoint: 'http://insecure.r2.cloudflarestorage.com',
        bucket: 'valid-bucket',
        accessKeyId: 'k',
        secretAccessKey: 's'
      }),
    /R2_ENDPOINT/
  )
  assert.throws(
    () =>
      createAwsR2Uploader({
        endpoint: 'https://account.r2.cloudflarestorage.com',
        bucket: 'INVALID_BUCKET',
        accessKeyId: 'k',
        secretAccessKey: 's'
      }),
    /R2_BUCKET/
  )
})

await test('CLI skips cleanly with exit code 0 when R2 env vars are missing', () => {
  const scriptPath = path.resolve(import.meta.dirname, 'sync-wails-r2.mjs')
  const result = spawnSync(process.execPath, [scriptPath], {
    cwd: path.resolve(import.meta.dirname, '../..'),
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH ?? '',
      GITHUB_REPOSITORY: 'pan-Z2l0aHVi/mono',
      VERSION: '0.1.9',
      R2_PUBLIC_BASE_URL: 'https://pub-fe49512858e84a0c900227d3a9c9404a.r2.dev'
    }
  })

  assert.equal(result.status, 0)
  assert.match(
    result.stdout,
    /Skipping Cloudflare R2 sync: missing R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY/
  )
})

console.log('.github/scripts/sync-wails-r2.test.mjs: all assertions passed')
