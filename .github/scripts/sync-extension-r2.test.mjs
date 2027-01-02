import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { DEFAULT_R2_PUBLIC_BASE_URL } from './lib/r2.mjs'
import {
  BACKEND_PLATFORMS,
  EXTENSION_INDEX_KEY,
  updateExtensionIndexInR2,
  uploadExtensionReleaseAssets,
  validateReleaseDescriptor
} from './sync-extension-r2.mjs'

const GH_RELEASE_TAG_BASE = 'https://github.com/pan-Z2l0aHVi/mono/releases/tag'

function sha256Hex(content) {
  return createHash('sha256').update(content).digest('hex')
}

await test('uploadExtensionReleaseAssets uploads universal zip + checksums.txt and writes descriptor', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ext-r2-uni-'))
  try {
    const extDir = path.join(dir, 'text-editor')
    const releaseDir = path.join(extDir, 'release')
    const metaOut = path.join(dir, 'meta', 'text-editor.json')
    await mkdir(releaseDir, { recursive: true })

    await writeFile(
      path.join(extDir, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        id: 'builtin.text-editor',
        version: '0.2.0',
        locales: {
          'zh-CN': { name: '纯文本编辑', description: '纯文本编辑器' },
          en: { name: 'Text Editor', description: 'Plain text editor' }
        },
        connectivity: 'offline',
        frontend: { preview: { entry: 'dist/index.mjs', fileExtensions: ['.txt'] } }
      })
    )
    const zipBytes = Buffer.from('fake-zip-content')
    await writeFile(path.join(releaseDir, 'builtin.text-editor-v0.2.0.zip'), zipBytes)

    const uploads = []
    const client = {
      async uploadImmutableAsset(entry) {
        uploads.push(entry)
        return { skipped: false, sha256: entry.expectedSha256, sizeBytes: entry.expectedSizeBytes }
      }
    }

    const descriptor = await uploadExtensionReleaseAssets({
      repository: 'pan-Z2l0aHVi/mono',
      extDir,
      releaseDir,
      publicBaseUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/`,
      metadataOutPath: metaOut,
      client,
      publishedAt: '2026-12-26T00:00:00.000Z'
    })

    assert.equal(uploads.length, 2)
    assert.deepEqual(
      uploads.map(u => u.objectKey),
      [
        'extensions/builtin.text-editor/v0.2.0/builtin.text-editor-v0.2.0.zip',
        'extensions/builtin.text-editor/v0.2.0/checksums.txt'
      ]
    )
    assert.deepEqual(Object.keys(descriptor.assets), ['universal'])
    assert.equal(descriptor.name, 'Text Editor')
    assert.equal(descriptor.description, 'Plain text editor')
    assert.equal(descriptor.assets.universal.sha256, sha256Hex(zipBytes))
    assert.equal(descriptor.assets.universal.sizeBytes, zipBytes.length)
    assert.deepEqual(JSON.parse(await readFile(metaOut, 'utf8')), descriptor)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

await test('uploadExtensionReleaseAssets uploads all 5 frozen platforms for backend extensions', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ext-r2-backend-'))
  try {
    const extDir = path.join(dir, 'native-ext')
    const releaseDir = path.join(extDir, 'release')
    await mkdir(releaseDir, { recursive: true })
    await writeFile(
      path.join(extDir, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        id: 'builtin.native-tool',
        version: '1.0.0',
        locales: {
          'zh-CN': { name: '原生工具', description: '包含 Go 后端' },
          'de-DE': { name: 'Native Tool', description: 'Has Go backend' }
        },
        connectivity: 'offline',
        backend: { entry: 'native-tool' }
      })
    )
    for (const platform of BACKEND_PLATFORMS) {
      await writeFile(path.join(releaseDir, `builtin.native-tool-v1.0.0-${platform}.zip`), `zip-${platform}`)
    }

    const uploads = []
    const client = {
      async uploadImmutableAsset(entry) {
        uploads.push(entry)
        return { skipped: false }
      }
    }

    const descriptor = await uploadExtensionReleaseAssets({
      repository: 'pan-Z2l0aHVi/mono',
      extDir,
      releaseDir,
      publicBaseUrl: DEFAULT_R2_PUBLIC_BASE_URL,
      client
    })

    assert.equal(uploads.length, BACKEND_PLATFORMS.length + 1)
    assert.equal(descriptor.name, 'Native Tool')
    assert.equal(descriptor.description, 'Has Go backend')
    assert.deepEqual(Object.keys(descriptor.assets), [...BACKEND_PLATFORMS])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

await test('updateExtensionIndexInR2 verifies R2 heads, handles 412 retry, preserves history, and guards latestVersion', async () => {
  const makeDescriptor = ({ manifestId, version, name, zipBytes }) => {
    const sha256 = sha256Hex(zipBytes)
    const zipName = `${manifestId}-v${version}.zip`
    const checksumsContent = `${sha256}  ${zipName}\n`
    return {
      schemaVersion: 1,
      manifestId,
      name,
      description: `Desc ${version}`,
      connectivity: 'offline',
      hasBackend: false,
      version,
      tagName: `ext/${manifestId}/v${version}`,
      releaseUrl: `${GH_RELEASE_TAG_BASE}/ext%2F${manifestId}%2Fv${version}`,
      publishedAt: '2026-12-26T00:00:00.000Z',
      checksumsUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/extensions/${manifestId}/v${version}/checksums.txt`,
      checksumsObjectKey: `extensions/${manifestId}/v${version}/checksums.txt`,
      checksumsSha256: sha256Hex(checksumsContent),
      checksumsSizeBytes: Buffer.byteLength(checksumsContent, 'utf8'),
      assets: {
        universal: {
          name: zipName,
          objectKey: `extensions/${manifestId}/v${version}/${zipName}`,
          downloadUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/extensions/${manifestId}/v${version}/${zipName}`,
          sizeBytes: Buffer.byteLength(zipBytes),
          sha256
        }
      }
    }
  }

  const betaDesc = makeDescriptor({
    manifestId: 'builtin.alpha-only',
    version: '0.1.0-beta.1',
    name: 'Alpha Only',
    zipBytes: 'beta-zip'
  })
  const olderDesc = makeDescriptor({
    manifestId: 'builtin.text-editor',
    version: '0.1.5',
    name: 'Old Name Should Not Replace',
    zipBytes: 'old-zip'
  })

  const r2Heads = new Map()
  for (const d of [betaDesc, olderDesc]) {
    r2Heads.set(d.assets.universal.objectKey, {
      contentLength: d.assets.universal.sizeBytes,
      metadata: { sha256: d.assets.universal.sha256 }
    })
    r2Heads.set(d.checksumsObjectKey, {
      contentLength: d.checksumsSizeBytes,
      metadata: { sha256: d.checksumsSha256 }
    })
  }

  let getCalls = 0
  let putCalls = 0
  let writtenBody = ''
  const existingIndex = {
    schemaVersion: 1,
    updatedAt: '2026-12-20T00:00:00.000Z',
    extensions: {
      'builtin.text-editor': {
        id: 'builtin.text-editor',
        name: 'Current Stable Name',
        description: 'Current desc',
        connectivity: 'offline',
        hasBackend: false,
        latestVersion: '0.2.0',
        versions: {
          '0.2.0': {
            version: '0.2.0',
            tagName: 'ext/builtin.text-editor/v0.2.0',
            releaseUrl: `${GH_RELEASE_TAG_BASE}/ext%2Fbuiltin.text-editor%2Fv0.2.0`,
            publishedAt: '2026-12-20T00:00:00.000Z',
            checksumsUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/extensions/builtin.text-editor/v0.2.0/checksums.txt`,
            assets: {}
          }
        }
      }
    }
  }

  const client = {
    async headObject(key) {
      return r2Heads.get(key) ?? null
    },
    async getObject(key) {
      assert.equal(key, EXTENSION_INDEX_KEY)
      getCalls += 1
      return {
        body: JSON.stringify(existingIndex),
        etag: getCalls === 1 ? '"etag-stale"' : '"etag-fresh"'
      }
    },
    async putObject(entry) {
      putCalls += 1
      if (putCalls === 1) {
        assert.equal(entry.ifMatch, '"etag-stale"')
        const err = new Error('PreconditionFailed (412)')
        err.diagnostic = 'PreconditionFailed'
        throw err
      }
      assert.equal(entry.ifMatch, '"etag-fresh"')
      writtenBody = await readFile(entry.localPath, 'utf8')
      return { etag: '"etag-final"' }
    }
  }

  const index = await updateExtensionIndexInR2({
    descriptors: [betaDesc, olderDesc],
    client,
    nowIso: '2026-12-26T12:00:00.000Z',
    retryOptions: { baseDelayMs: 0 }
  })

  assert.equal(getCalls, 2)
  assert.equal(putCalls, 2)
  assert.equal(index.extensions['builtin.alpha-only'].latestVersion, null)
  assert.ok(index.extensions['builtin.alpha-only'].versions['0.1.0-beta.1'])

  const docEditor = index.extensions['builtin.text-editor']
  assert.equal(docEditor.latestVersion, '0.2.0')
  assert.equal(docEditor.name, 'Current Stable Name')
  assert.deepEqual(Object.keys(docEditor.versions), ['0.1.5', '0.2.0'])
  assert.deepEqual(JSON.parse(writtenBody), index)
})

await test('rejects unsafe keys, invalid platform enums, and unsupported schemaVersion', async () => {
  assert.throws(
    () =>
      validateReleaseDescriptor({
        schemaVersion: 1,
        manifestId: '__proto__',
        version: '0.1.0',
        hasBackend: false,
        assets: {}
      }),
    /Invalid extension manifestId/
  )

  assert.throws(
    () =>
      validateReleaseDescriptor({
        schemaVersion: 1,
        manifestId: 'builtin.demo',
        version: '0.1.0',
        hasBackend: false,
        checksumsUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/extensions/builtin.demo/v0.1.0/checksums.txt`,
        checksumsObjectKey: 'extensions/builtin.demo/v0.1.0/checksums.txt',
        checksumsSha256: 'a'.repeat(64),
        checksumsSizeBytes: 10,
        assets: {
          'freebsd-x64': {
            name: 'builtin.demo-v0.1.0.zip',
            objectKey: 'extensions/builtin.demo/v0.1.0/builtin.demo-v0.1.0.zip',
            downloadUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/extensions/builtin.demo/v0.1.0/builtin.demo-v0.1.0.zip`,
            sizeBytes: 10,
            sha256: 'a'.repeat(64)
          }
        }
      }),
    /must be "universal"/
  )

  const validDesc = {
    schemaVersion: 1,
    manifestId: 'builtin.demo',
    version: '0.1.0',
    hasBackend: false,
    checksumsUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/extensions/builtin.demo/v0.1.0/checksums.txt`,
    checksumsObjectKey: 'extensions/builtin.demo/v0.1.0/checksums.txt',
    checksumsSha256: 'b'.repeat(64),
    checksumsSizeBytes: 10,
    assets: {
      universal: {
        name: 'builtin.demo-v0.1.0.zip',
        objectKey: 'extensions/builtin.demo/v0.1.0/builtin.demo-v0.1.0.zip',
        downloadUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/extensions/builtin.demo/v0.1.0/builtin.demo-v0.1.0.zip`,
        sizeBytes: 20,
        sha256: 'a'.repeat(64)
      }
    }
  }

  const badSchemaClient = {
    async headObject(key) {
      return key.endsWith('checksums.txt')
        ? { contentLength: 10, metadata: { sha256: 'b'.repeat(64) } }
        : { contentLength: 20, metadata: { sha256: 'a'.repeat(64) } }
    },
    async getObject() {
      return { body: JSON.stringify({ schemaVersion: 2, extensions: {} }), etag: '"e1"' }
    }
  }
  await assert.rejects(
    () => updateExtensionIndexInR2({ descriptors: [validDesc], client: badSchemaClient }),
    /Unsupported extensions\/index\.json schemaVersion: 2/
  )
})

await test('CLI skips cleanly when all 4 S3 env vars are missing and fails on partial config', () => {
  const scriptPath = path.resolve(import.meta.dirname, 'sync-extension-r2.mjs')
  const skipped = spawnSync(process.execPath, [scriptPath, 'update-index'], {
    cwd: path.resolve(import.meta.dirname, '../..'),
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '' }
  })
  assert.equal(skipped.status, 0)
  assert.match(skipped.stdout, /Skipping Cloudflare R2 sync/)

  const partial = spawnSync(process.execPath, [scriptPath, 'upload-assets'], {
    cwd: path.resolve(import.meta.dirname, '../..'),
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH ?? '',
      R2_BUCKET: 'only-bucket'
    }
  })
  assert.equal(partial.status, 1)
  assert.match(partial.stderr, /Partial Cloudflare R2 configuration/)
})

await test('updateExtensionIndexInR2 uses ifNoneMatch * when creating extensions/index.json for the first time', async () => {
  const zipBytes = Buffer.from('first-ext-zip')
  const sha256 = sha256Hex(zipBytes)
  const zipName = 'builtin.first-v0.1.0.zip'
  const checksumsContent = `${sha256}  ${zipName}\n`
  const desc = {
    schemaVersion: 1,
    manifestId: 'builtin.first',
    name: 'First Ext',
    description: 'Initial extension',
    connectivity: 'offline',
    hasBackend: false,
    version: '0.1.0',
    tagName: 'ext/builtin.first/v0.1.0',
    releaseUrl: `${GH_RELEASE_TAG_BASE}/ext%2Fbuiltin.first%2Fv0.1.0`,
    publishedAt: '2026-12-26T00:00:00.000Z',
    checksumsUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/extensions/builtin.first/v0.1.0/checksums.txt`,
    checksumsObjectKey: 'extensions/builtin.first/v0.1.0/checksums.txt',
    checksumsSha256: sha256Hex(checksumsContent),
    checksumsSizeBytes: Buffer.byteLength(checksumsContent, 'utf8'),
    assets: {
      universal: {
        name: zipName,
        objectKey: `extensions/builtin.first/v0.1.0/${zipName}`,
        downloadUrl: `${DEFAULT_R2_PUBLIC_BASE_URL}/extensions/builtin.first/v0.1.0/${zipName}`,
        sizeBytes: zipBytes.length,
        sha256
      }
    }
  }

  let capturedPut = null
  const client = {
    async headObject(key) {
      if (key === desc.checksumsObjectKey) {
        return { contentLength: desc.checksumsSizeBytes, metadata: { sha256: desc.checksumsSha256 } }
      }
      return { contentLength: zipBytes.length, metadata: { sha256 } }
    },
    async getObject() {
      return null
    },
    async putObject(entry) {
      capturedPut = entry
      return { etag: '"created-1"' }
    }
  }

  const index = await updateExtensionIndexInR2({ descriptors: [desc], client })
  assert.equal(capturedPut.ifNoneMatch, '*')
  assert.equal(capturedPut.ifMatch, undefined)
  assert.equal(index.extensions['builtin.first'].latestVersion, '0.1.0')
})

console.log('.github/scripts/sync-extension-r2.test.mjs: all assertions passed')
