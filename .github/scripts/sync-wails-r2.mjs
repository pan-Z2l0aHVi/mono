import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  DEFAULT_R2_PUBLIC_BASE_URL,
  POINTER_CACHE_CONTROL,
  compareSemver,
  computeFileDigest,
  createAwsR2Client,
  isStableSemver,
  logR2Warning,
  normalizePublicBaseUrl,
  resolveR2Config,
  retryOnPreconditionFailed,
  truncateUtf8Bytes
} from './lib/r2.mjs'
import { buildReleaseNotes, extractChangelogSection } from './lib/release-notes.mjs'
import { isValidCanonicalEd25519Signature } from './sign-wails-checksums.mjs'

export { DEFAULT_R2_PUBLIC_BASE_URL, createAwsR2Client, normalizePublicBaseUrl }

const TAG_PREFIX = 'interweave/v'
const DEFAULT_CHANGELOG_PATH = 'apps/interweave/CHANGELOG.md'
const MAX_RELEASE_NOTES_BYTES = 16 * 1024
const SHA256_RE = /^[0-9a-f]{64}$/

export function expectedR2Assets(version) {
  return [
    {
      key: 'macosAsset',
      name: `interweave-${version}-macos-arm64.dmg`,
      contentType: 'application/octet-stream',
      attachment: true,
      binary: true
    },
    {
      key: 'windowsAsset',
      name: `interweave-${version}-windows-x64.exe`,
      contentType: 'application/octet-stream',
      attachment: true,
      binary: true
    },
    {
      key: 'linuxAsset',
      name: `interweave-${version}-linux-x64.deb`,
      contentType: 'application/octet-stream',
      attachment: true,
      binary: true
    },
    {
      key: 'checksumsAsset',
      name: 'checksums.txt',
      contentType: 'text/plain; charset=utf-8',
      attachment: false,
      binary: false
    },
    {
      key: 'checksumsSignatureAsset',
      name: 'checksums.txt.sig',
      contentType: 'text/plain; charset=utf-8',
      attachment: false,
      binary: false
    }
  ]
}

export function parseChecksumsFile(content, version) {
  const expectedBinaries = expectedR2Assets(version)
    .filter(asset => asset.binary)
    .map(asset => asset.name)
  const parsed = new Map()
  for (const rawLine of content.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    const match = line.match(/^([0-9a-fA-F]{64})[ \t]+\*?(.+)$/)
    if (!match) {
      throw new Error(`invalid checksums.txt line: ${line}`)
    }
    const digest = match[1].toLowerCase()
    const name = match[2].trim().replace(/^\.\//, '')
    if (!name || name.includes('/') || name.includes('\\') || parsed.has(name)) {
      throw new Error(`invalid or duplicate checksums.txt entry: ${line}`)
    }
    parsed.set(name, digest)
  }
  if (parsed.size !== expectedBinaries.length || expectedBinaries.some(name => !parsed.has(name))) {
    throw new Error('checksums.txt must list all desktop binaries exactly once')
  }
  return parsed
}

export function buildR2ReleaseManifest({
  repository,
  version,
  publicBaseUrl,
  sizes,
  digests,
  releaseNotes = '',
  publishedAt
}) {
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
    releaseNotes: truncateUtf8Bytes(typeof releaseNotes === 'string' ? releaseNotes : '', MAX_RELEASE_NOTES_BYTES),
    macosAsset: null,
    windowsAsset: null,
    linuxAsset: null,
    checksumsAsset: null,
    checksumsSignatureAsset: null
  }

  for (const asset of assets) {
    const sizeBytes = sizes.get(asset.name)
    if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes <= 0) {
      throw new Error(`release asset ${asset.name} must have a positive byte size`)
    }
    const entry = {
      name: asset.name,
      downloadUrl: `${releasePrefix}/${encodeURIComponent(asset.name)}`,
      sizeBytes
    }
    if (asset.binary) {
      const sha256 = digests?.get(asset.name)?.toLowerCase() ?? ''
      if (!SHA256_RE.test(sha256)) {
        throw new Error(`release asset ${asset.name} must have a valid 64-char hex sha256`)
      }
      entry.sha256 = sha256
    }
    manifest[asset.key] = entry
  }

  return manifest
}

export async function resolveDesktopReleaseNotes({
  repository,
  version,
  mergeSha,
  changelogPath = DEFAULT_CHANGELOG_PATH,
  env = process.env
}) {
  try {
    const changelogContent = await readFile(changelogPath, 'utf8')
    let notes = ''
    if (mergeSha && /^[a-f\d]{40}$/i.test(mergeSha)) {
      notes = buildReleaseNotes({
        repository,
        version,
        mergeSha,
        changelogContent,
        changelogPath: path.isAbsolute(changelogPath) ? DEFAULT_CHANGELOG_PATH : changelogPath
      })
    } else {
      notes = extractChangelogSection(changelogContent, version) ?? ''
    }
    return truncateUtf8Bytes(notes, MAX_RELEASE_NOTES_BYTES)
  } catch (error) {
    logR2Warning(
      `Failed to extract release notes for Interweave v${version}; degrading to empty string: ${error.message}`,
      env
    )
    return ''
  }
}

export async function syncWailsReleaseToR2({
  repository,
  version,
  assetsDirectory,
  publicBaseUrl,
  client,
  publishedAt,
  releaseNotes = '',
  retryOptions
}) {
  const assets = expectedR2Assets(version)
  const sizes = new Map()
  const digests = new Map()

  const checksumsPath = path.join(assetsDirectory, 'checksums.txt')
  const checksumsContent = await readFile(checksumsPath, 'utf8')
  const declaredChecksums = parseChecksumsFile(checksumsContent, version)

  const checksumsSigPath = path.join(assetsDirectory, 'checksums.txt.sig')
  const checksumsSigContent = await readFile(checksumsSigPath, 'utf8')
  if (!isValidCanonicalEd25519Signature(checksumsSigContent)) {
    throw new Error('checksums.txt.sig must be a valid canonical Base64 Ed25519 signature')
  }

  for (const asset of assets) {
    const localPath = path.join(assetsDirectory, asset.name)
    const { sha256, sizeBytes } = await computeFileDigest(localPath)
    if (asset.binary && declaredChecksums.get(asset.name) !== sha256) {
      throw new Error(
        `checksum mismatch for ${asset.name}: checksums.txt=${declaredChecksums.get(asset.name)} != local=${sha256}`
      )
    }
    sizes.set(asset.name, sizeBytes)
    digests.set(asset.name, sha256)
  }

  const manifest = buildR2ReleaseManifest({
    repository,
    version,
    publicBaseUrl,
    sizes,
    digests,
    releaseNotes,
    publishedAt
  })

  for (const asset of assets) {
    const localPath = path.join(assetsDirectory, asset.name)
    await client.uploadImmutableAsset({
      localPath,
      objectKey: `interweave/v${version}/${asset.name}`,
      contentType: asset.contentType,
      contentDisposition: asset.attachment ? `attachment; filename="${asset.name}"` : undefined,
      expectedSha256: digests.get(asset.name),
      expectedSizeBytes: sizes.get(asset.name)
    })
  }

  if (!isStableSemver(version)) {
    return { manifest, updatedLatest: false, reason: 'prerelease' }
  }

  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'interweave-r2-'))
  try {
    const manifestPath = path.join(tempDir, 'latest.json')
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

    let updatedLatest = false
    let reason = 'updated'

    await retryOnPreconditionFailed(async () => {
      const existing = await client.getObject('interweave/latest.json')
      if (existing) {
        let currentManifest
        try {
          currentManifest = JSON.parse(existing.body)
        } catch (error) {
          throw new Error(`Existing interweave/latest.json is not valid JSON: ${error.message}`)
        }
        const currentVersion = typeof currentManifest?.version === 'string' ? currentManifest.version : ''
        if (currentVersion && isStableSemver(currentVersion) && compareSemver(version, currentVersion) < 0) {
          updatedLatest = false
          reason = 'older-than-latest'
          return
        }
        if (!existing.etag) {
          throw new Error('Existing interweave/latest.json did not return an ETag for conditional write')
        }
        await client.putObject({
          localPath: manifestPath,
          objectKey: 'interweave/latest.json',
          contentType: 'application/json; charset=utf-8',
          cacheControl: POINTER_CACHE_CONTROL,
          ifMatch: existing.etag
        })
      } else {
        await client.putObject({
          localPath: manifestPath,
          objectKey: 'interweave/latest.json',
          contentType: 'application/json; charset=utf-8',
          cacheControl: POINTER_CACHE_CONTROL,
          ifNoneMatch: '*'
        })
      }
      updatedLatest = true
      reason = 'updated'
    }, retryOptions)

    return { manifest, updatedLatest, reason }
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}

async function main() {
  const config = resolveR2Config(process.env)
  if (!config.configured) {
    logR2Warning(config.skipMessage, process.env)
    return
  }

  const repository = process.env.GITHUB_REPOSITORY
  const version = process.env.VERSION
  const mergeSha = (process.env.MERGE_SHA ?? '').trim()
  const assetsDirectory = process.env.ASSETS_DIRECTORY ?? 'release-assets/publish'
  const changelogPath = process.env.CHANGELOG_PATH ?? DEFAULT_CHANGELOG_PATH

  if (!repository || !version) {
    throw new Error('GITHUB_REPOSITORY and VERSION are required')
  }

  const releaseNotes = await resolveDesktopReleaseNotes({
    repository,
    version,
    mergeSha,
    changelogPath,
    env: process.env
  })

  const client = createAwsR2Client({
    endpoint: config.endpoint,
    bucket: config.bucket,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey
  })
  const result = await syncWailsReleaseToR2({
    repository,
    version,
    assetsDirectory,
    publicBaseUrl: config.publicBaseUrl,
    client,
    releaseNotes
  })
  console.log(
    `Synced Interweave ${result.manifest.version} release assets to Cloudflare R2 (latest.json ${result.updatedLatest ? 'updated' : `skipped: ${result.reason}`})`
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
