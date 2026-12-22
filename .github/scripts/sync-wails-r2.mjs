import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { run } from './lib/github.mjs'

const TAG_PREFIX = 'interweave/v'

export function expectedR2Assets(version) {
  return [
    {
      key: 'macosAsset',
      name: `interweave-${version}-macos-arm64.dmg`,
      contentType: 'application/octet-stream',
      attachment: true
    },
    {
      key: 'windowsAsset',
      name: `interweave-${version}-windows-x64.exe`,
      contentType: 'application/octet-stream',
      attachment: true
    },
    {
      key: 'linuxAsset',
      name: `interweave-${version}-linux-x64.deb`,
      contentType: 'application/octet-stream',
      attachment: true
    },
    {
      key: 'checksumsAsset',
      name: 'checksums.txt',
      contentType: 'text/plain; charset=utf-8',
      attachment: false
    }
  ]
}

export function normalizePublicBaseUrl(rawUrl) {
  const trimmed = (rawUrl ?? '').trim().replace(/\/+$/, '')
  if (!/^https:\/\/[^\s/]+(?:\/[^\s]*)?$/.test(trimmed)) {
    throw new Error('R2_PUBLIC_BASE_URL must be a valid https:// URL')
  }
  return trimmed
}

export function buildR2ReleaseManifest({ repository, version, publicBaseUrl, sizes, publishedAt }) {
  if (!/^[^/]+\/[^/]+$/.test(repository ?? '')) {
    throw new Error('repository must be owner/repository')
  }
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version ?? '')) {
    throw new Error('version must be a semantic version')
  }

  const baseUrl = normalizePublicBaseUrl(publicBaseUrl)
  const tagName = `${TAG_PREFIX}${version}`
  const releasePrefix = `${baseUrl}/interweave/v${version}`
  const assets = expectedR2Assets(version)

  const manifest = {
    version: `v${version}`,
    tagName,
    releaseUrl: `https://github.com/${repository}/releases/tag/${encodeURIComponent(tagName)}`,
    publishedAt: typeof publishedAt === 'string' && publishedAt.length > 0 ? publishedAt : new Date().toISOString(),
    macosAsset: null,
    windowsAsset: null,
    linuxAsset: null,
    checksumsAsset: null
  }

  for (const asset of assets) {
    const sizeBytes = sizes.get(asset.name)
    if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes <= 0) {
      throw new Error(`release asset ${asset.name} must have a positive byte size`)
    }
    manifest[asset.key] = {
      name: asset.name,
      downloadUrl: `${releasePrefix}/${encodeURIComponent(asset.name)}`,
      sizeBytes
    }
  }

  return manifest
}

export function createAwsR2Uploader({
  endpoint,
  bucket,
  accessKeyId,
  secretAccessKey,
  spawn = spawnSync,
  cwd = process.cwd(),
  env = process.env
}) {
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error('R2 endpoint, bucket, accessKeyId, and secretAccessKey are required')
  }
  if (!/^https:\/\/[^\s/]+(?:\/[^\s]*)?$/.test(endpoint)) {
    throw new Error('R2_ENDPOINT must be a valid https:// URL')
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new Error('R2_BUCKET must be a valid bucket name')
  }
  const uploadEnv = {
    ...env,
    AWS_ACCESS_KEY_ID: accessKeyId,
    AWS_SECRET_ACCESS_KEY: secretAccessKey,
    AWS_DEFAULT_REGION: 'auto',
    AWS_EC2_METADATA_DISABLED: 'true'
  }

  return {
    uploadFile({ localPath, objectKey, contentType, cacheControl, contentDisposition }) {
      const args = [
        's3',
        'cp',
        localPath,
        `s3://${bucket}/${objectKey}`,
        '--endpoint-url',
        endpoint,
        '--content-type',
        contentType,
        '--cache-control',
        cacheControl,
        '--only-show-errors'
      ]
      if (contentDisposition) {
        args.push('--content-disposition', contentDisposition)
      }
      run('aws', args, { spawn, cwd, env: uploadEnv })
    }
  }
}

export async function syncWailsReleaseToR2({
  repository,
  version,
  assetsDirectory,
  publicBaseUrl,
  uploader,
  publishedAt
}) {
  const assets = expectedR2Assets(version)
  const sizes = new Map()

  for (const asset of assets) {
    const localPath = path.join(assetsDirectory, asset.name)
    const info = await stat(localPath)
    if (!info.isFile() || info.size <= 0) {
      throw new Error(`release asset ${asset.name} must be a non-empty file`)
    }
    sizes.set(asset.name, info.size)
  }

  const manifest = buildR2ReleaseManifest({
    repository,
    version,
    publicBaseUrl,
    sizes,
    publishedAt
  })

  for (const asset of assets) {
    const localPath = path.join(assetsDirectory, asset.name)
    await uploader.uploadFile({
      localPath,
      objectKey: `interweave/v${version}/${asset.name}`,
      contentType: asset.contentType,
      cacheControl: 'public, max-age=31536000, immutable',
      contentDisposition: asset.attachment ? `attachment; filename="${asset.name}"` : undefined
    })
  }

  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'interweave-r2-'))
  try {
    const manifestPath = path.join(tempDir, 'latest.json')
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
    await uploader.uploadFile({
      localPath: manifestPath,
      objectKey: 'interweave/latest.json',
      contentType: 'application/json; charset=utf-8',
      cacheControl: 'public, max-age=300'
    })
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }

  return manifest
}

async function main() {
  const repository = process.env.GITHUB_REPOSITORY
  const version = process.env.VERSION
  const assetsDirectory = process.env.ASSETS_DIRECTORY ?? 'release-assets/publish'
  const endpoint = (process.env.R2_ENDPOINT ?? '').trim()
  const bucket = (process.env.R2_BUCKET ?? '').trim()
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID ?? '').trim()
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY ?? '').trim()
  const publicBaseUrl = (process.env.R2_PUBLIC_BASE_URL ?? '').trim()

  const missing = [
    ['R2_ENDPOINT', endpoint],
    ['R2_BUCKET', bucket],
    ['R2_ACCESS_KEY_ID', accessKeyId],
    ['R2_SECRET_ACCESS_KEY', secretAccessKey],
    ['R2_PUBLIC_BASE_URL', publicBaseUrl]
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name)

  if (missing.length > 0) {
    const message = `Skipping Cloudflare R2 sync: missing ${missing.join(', ')}`
    console.log(process.env.GITHUB_ACTIONS === 'true' ? `::warning::${message}` : message)
    return
  }

  if (!repository || !version) {
    throw new Error('GITHUB_REPOSITORY and VERSION are required')
  }

  const uploader = createAwsR2Uploader({ endpoint, bucket, accessKeyId, secretAccessKey })
  const manifest = await syncWailsReleaseToR2({
    repository,
    version,
    assetsDirectory,
    publicBaseUrl,
    uploader
  })
  console.log(`Synced Interweave ${manifest.version} release assets and latest.json to Cloudflare R2`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
