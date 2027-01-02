import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  POINTER_CACHE_CONTROL,
  compareSemver,
  computeFileDigest,
  createAwsR2Client,
  isStableSemver,
  logR2Warning,
  normalizePublicBaseUrl,
  parseSemver,
  resolveR2Config,
  retryOnPreconditionFailed
} from './lib/r2.mjs'

export const EXTENSION_INDEX_KEY = 'extensions/index.json'
export const EXTENSION_INDEX_SCHEMA_VERSION = 1
export const BACKEND_PLATFORMS = Object.freeze([
  'darwin-arm64',
  'darwin-amd64',
  'linux-amd64',
  'linux-arm64',
  'windows-amd64'
])
export const ALLOWED_PLATFORM_KEYS = Object.freeze(['universal', ...BACKEND_PLATFORMS])

const MANIFEST_ID_RE = /^[a-z0-9][a-z0-9._-]*$/
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const SHA256_RE = /^[0-9a-f]{64}$/

export function validateManifestId(manifestId) {
  if (typeof manifestId !== 'string' || !MANIFEST_ID_RE.test(manifestId) || FORBIDDEN_KEYS.has(manifestId)) {
    throw new Error(`Invalid extension manifestId: ${manifestId}`)
  }
  return manifestId
}

export function validateExtensionVersion(version) {
  if (typeof version !== 'string' || !parseSemver(version) || version.startsWith('v')) {
    throw new Error(`Invalid extension semantic version: ${version}`)
  }
  if (FORBIDDEN_KEYS.has(version)) {
    throw new Error(`Forbidden extension version key: ${version}`)
  }
  return version
}

export function validateZipBasename(zipName) {
  if (
    typeof zipName !== 'string' ||
    !zipName ||
    zipName.includes('/') ||
    zipName.includes('\\') ||
    zipName.includes('..') ||
    path.basename(zipName) !== zipName ||
    !zipName.endsWith('.zip')
  ) {
    throw new Error(`Invalid extension archive filename: ${zipName}`)
  }
  return zipName
}

function validatePlatformKey(platformKey, hasBackend) {
  if (typeof platformKey !== 'string' || FORBIDDEN_KEYS.has(platformKey)) {
    throw new Error(`Invalid platform key: ${platformKey}`)
  }
  if (hasBackend) {
    if (!BACKEND_PLATFORMS.includes(platformKey)) {
      throw new Error(`Backend extension platform key must be one of ${BACKEND_PLATFORMS.join(', ')}: ${platformKey}`)
    }
  } else if (platformKey !== 'universal') {
    throw new Error(`Pure frontend extension platform key must be "universal", got: ${platformKey}`)
  }
  return platformKey
}

function resolveManifestLocaleText(manifest, manifestId) {
  const rawLocales = manifest?.locales
  if (!rawLocales || typeof rawLocales !== 'object' || Array.isArray(rawLocales)) {
    return { name: manifestId, description: '' }
  }
  const entries = Object.entries(rawLocales)
    .filter(([key, value]) => key.trim() && value && typeof value === 'object' && !Array.isArray(value))
    .map(([key, value]) => [key.trim().replace(/_/g, '-').toLowerCase(), value])
  if (entries.length === 0) {
    return { name: manifestId, description: '' }
  }
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const enEntry = entries.find(([key]) => key === 'en')
  const ordered = enEntry
    ? [enEntry[1], ...entries.filter(([key]) => key !== 'en').map(([, v]) => v)]
    : entries.map(([, v]) => v)

  const pick = field => {
    for (const item of ordered) {
      if (typeof item[field] === 'string' && item[field].trim()) {
        return item[field].trim()
      }
    }
    return ''
  }

  return {
    name: pick('name') || manifestId,
    description: pick('description')
  }
}

export async function uploadExtensionReleaseAssets({
  repository,
  extDir,
  releaseDir,
  publicBaseUrl,
  metadataOutPath,
  client,
  publishedAt
}) {
  if (!/^[^/]+\/[^/]+$/.test(repository ?? '')) {
    throw new Error('repository must be owner/repository')
  }
  const baseUrl = normalizePublicBaseUrl(publicBaseUrl)
  const manifestPath = path.join(extDir, 'manifest.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))

  const manifestId = validateManifestId(manifest.id)
  const version = validateExtensionVersion(manifest.version)
  const hasBackend = Boolean(
    manifest.backend && typeof manifest.backend.entry === 'string' && manifest.backend.entry.trim()
  )
  const { name, description } = resolveManifestLocaleText(manifest, manifestId)
  const tagName = `ext/${manifestId}/v${version}`
  const releasePrefix = `${baseUrl}/extensions/${encodeURIComponent(manifestId)}/v${version}`
  const objectPrefix = `extensions/${manifestId}/v${version}`

  const expectedFiles = hasBackend
    ? BACKEND_PLATFORMS.map(platform => ({
        platform,
        zipName: validateZipBasename(`${manifestId}-v${version}-${platform}.zip`)
      }))
    : [
        {
          platform: 'universal',
          zipName: validateZipBasename(`${manifestId}-v${version}.zip`)
        }
      ]

  const assets = Object.create(null)
  const checksumLines = []

  for (const { platform, zipName } of expectedFiles) {
    const localPath = path.join(releaseDir, zipName)
    const { sha256, sizeBytes } = await computeFileDigest(localPath)
    const objectKey = `${objectPrefix}/${zipName}`
    await client.uploadImmutableAsset({
      localPath,
      objectKey,
      contentType: 'application/zip',
      contentDisposition: `attachment; filename="${zipName}"`,
      expectedSha256: sha256,
      expectedSizeBytes: sizeBytes
    })
    assets[platform] = {
      name: zipName,
      objectKey,
      downloadUrl: `${releasePrefix}/${encodeURIComponent(zipName)}`,
      sizeBytes,
      sha256
    }
    checksumLines.push(`${sha256}  ${zipName}`)
  }

  checksumLines.sort()
  const checksumsContent = `${checksumLines.join('\n')}\n`
  const checksumsSha256 = createHash('sha256').update(checksumsContent, 'utf8').digest('hex')
  const checksumsSizeBytes = Buffer.byteLength(checksumsContent, 'utf8')
  const checksumsObjectKey = `${objectPrefix}/checksums.txt`

  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ext-r2-checksums-'))
  try {
    const checksumsLocalPath = path.join(tempDir, 'checksums.txt')
    await writeFile(checksumsLocalPath, checksumsContent, 'utf8')
    await client.uploadImmutableAsset({
      localPath: checksumsLocalPath,
      objectKey: checksumsObjectKey,
      contentType: 'text/plain; charset=utf-8',
      expectedSha256: checksumsSha256,
      expectedSizeBytes: checksumsSizeBytes
    })
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }

  const descriptor = {
    schemaVersion: EXTENSION_INDEX_SCHEMA_VERSION,
    manifestId,
    name,
    description,
    connectivity: typeof manifest.connectivity === 'string' ? manifest.connectivity : 'offline',
    hasBackend,
    version,
    tagName,
    releaseUrl: `https://github.com/${repository}/releases/tag/${encodeURIComponent(tagName)}`,
    publishedAt: typeof publishedAt === 'string' && publishedAt.length > 0 ? publishedAt : new Date().toISOString(),
    checksumsUrl: `${releasePrefix}/checksums.txt`,
    checksumsObjectKey,
    checksumsSha256,
    checksumsSizeBytes,
    assets: Object.fromEntries(Object.entries(assets))
  }

  if (metadataOutPath) {
    await mkdir(path.dirname(metadataOutPath), { recursive: true })
    await writeFile(metadataOutPath, `${JSON.stringify(descriptor, null, 2)}\n`, 'utf8')
  }

  return descriptor
}

export function validateReleaseDescriptor(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Extension release descriptor must be an object')
  }
  if (raw.schemaVersion !== EXTENSION_INDEX_SCHEMA_VERSION) {
    throw new Error(`Unsupported extension descriptor schemaVersion: ${raw.schemaVersion}`)
  }
  const manifestId = validateManifestId(raw.manifestId)
  const version = validateExtensionVersion(raw.version)
  const hasBackend = Boolean(raw.hasBackend)
  if (!raw.assets || typeof raw.assets !== 'object' || Array.isArray(raw.assets)) {
    throw new Error(`Descriptor for ${manifestId}@${version} is missing assets`)
  }
  const entries = Object.entries(raw.assets)
  if (entries.length === 0) {
    throw new Error(`Descriptor for ${manifestId}@${version} has no assets`)
  }
  if (hasBackend && entries.length !== BACKEND_PLATFORMS.length) {
    throw new Error(`Backend extension ${manifestId}@${version} must provide all ${BACKEND_PLATFORMS.length} platforms`)
  }
  if (!hasBackend && entries.length !== 1) {
    throw new Error(`Pure frontend extension ${manifestId}@${version} must provide exactly 1 universal asset`)
  }

  const normalizedAssets = Object.create(null)
  for (const [platformKey, asset] of entries) {
    validatePlatformKey(platformKey, hasBackend)
    if (!asset || typeof asset !== 'object') {
      throw new Error(`Invalid asset entry for ${manifestId}@${version} (${platformKey})`)
    }
    const zipName = validateZipBasename(asset.name)
    const sha256 = typeof asset.sha256 === 'string' ? asset.sha256.toLowerCase() : ''
    if (!SHA256_RE.test(sha256)) {
      throw new Error(`Invalid sha256 for ${manifestId}@${version} (${platformKey})`)
    }
    if (typeof asset.sizeBytes !== 'number' || !Number.isFinite(asset.sizeBytes) || asset.sizeBytes <= 0) {
      throw new Error(`Invalid sizeBytes for ${manifestId}@${version} (${platformKey})`)
    }
    if (typeof asset.downloadUrl !== 'string' || !asset.downloadUrl.startsWith('https://')) {
      throw new Error(`Invalid downloadUrl for ${manifestId}@${version} (${platformKey})`)
    }
    const expectedObjectKey = `extensions/${manifestId}/v${version}/${zipName}`
    if (asset.objectKey !== expectedObjectKey) {
      throw new Error(`Unexpected objectKey for ${manifestId}@${version} (${platformKey}): ${asset.objectKey}`)
    }
    normalizedAssets[platformKey] = {
      name: zipName,
      objectKey: expectedObjectKey,
      downloadUrl: asset.downloadUrl,
      sizeBytes: asset.sizeBytes,
      sha256
    }
  }

  const expectedChecksumsKey = `extensions/${manifestId}/v${version}/checksums.txt`
  if (raw.checksumsObjectKey !== expectedChecksumsKey) {
    throw new Error(`Unexpected checksumsObjectKey for ${manifestId}@${version}`)
  }
  const checksumsSha256 = typeof raw.checksumsSha256 === 'string' ? raw.checksumsSha256.toLowerCase() : ''
  if (!SHA256_RE.test(checksumsSha256)) {
    throw new Error(`Invalid checksumsSha256 for ${manifestId}@${version}`)
  }
  if (
    typeof raw.checksumsSizeBytes !== 'number' ||
    !Number.isFinite(raw.checksumsSizeBytes) ||
    raw.checksumsSizeBytes <= 0
  ) {
    throw new Error(`Invalid checksumsSizeBytes for ${manifestId}@${version}`)
  }
  if (typeof raw.checksumsUrl !== 'string' || !raw.checksumsUrl.startsWith('https://')) {
    throw new Error(`Invalid checksumsUrl for ${manifestId}@${version}`)
  }

  return {
    manifestId,
    name: typeof raw.name === 'string' && raw.name ? raw.name : manifestId,
    description: typeof raw.description === 'string' ? raw.description : '',
    connectivity: typeof raw.connectivity === 'string' && raw.connectivity ? raw.connectivity : 'offline',
    hasBackend,
    version,
    tagName: typeof raw.tagName === 'string' && raw.tagName ? raw.tagName : `ext/${manifestId}/v${version}`,
    releaseUrl: typeof raw.releaseUrl === 'string' && raw.releaseUrl.startsWith('https://') ? raw.releaseUrl : '',
    publishedAt: typeof raw.publishedAt === 'string' && raw.publishedAt ? raw.publishedAt : new Date().toISOString(),
    checksumsUrl: raw.checksumsUrl,
    checksumsObjectKey: expectedChecksumsKey,
    checksumsSha256,
    checksumsSizeBytes: raw.checksumsSizeBytes,
    assets: normalizedAssets
  }
}

async function verifyDescriptorInR2(client, descriptor) {
  const verifyObject = async (objectKey, expectedSize, expectedSha256) => {
    const head = await client.headObject(objectKey)
    if (!head) {
      throw new Error(`R2 object missing before index update: ${objectKey}`)
    }
    const remoteSha256 = (head.metadata?.sha256 ?? '').toLowerCase()
    if (head.contentLength !== expectedSize || remoteSha256 !== expectedSha256) {
      throw new Error(
        `R2 object verification mismatch for ${objectKey}: remote (size=${head.contentLength}, sha256=${remoteSha256}) != expected (size=${expectedSize}, sha256=${expectedSha256})`
      )
    }
  }

  for (const asset of Object.values(descriptor.assets)) {
    await verifyObject(asset.objectKey, asset.sizeBytes, asset.sha256)
  }
  await verifyObject(descriptor.checksumsObjectKey, descriptor.checksumsSizeBytes, descriptor.checksumsSha256)
}

function parseExistingIndex(rawBody) {
  let parsed
  try {
    parsed = JSON.parse(rawBody)
  } catch (error) {
    throw new Error(`Existing ${EXTENSION_INDEX_KEY} is not valid JSON: ${error.message}`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Existing ${EXTENSION_INDEX_KEY} must be a JSON object`)
  }
  if (parsed.schemaVersion !== EXTENSION_INDEX_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported ${EXTENSION_INDEX_KEY} schemaVersion: ${parsed.schemaVersion} (expected ${EXTENSION_INDEX_SCHEMA_VERSION})`
    )
  }
  if (!parsed.extensions || typeof parsed.extensions !== 'object' || Array.isArray(parsed.extensions)) {
    throw new Error(`Existing ${EXTENSION_INDEX_KEY} is missing extensions map`)
  }

  const safeExtensions = Object.create(null)
  for (const [extId, entry] of Object.entries(parsed.extensions)) {
    if (FORBIDDEN_KEYS.has(extId) || !MANIFEST_ID_RE.test(extId)) {
      throw new Error(`Existing ${EXTENSION_INDEX_KEY} contains unsafe extension key: ${extId}`)
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`Existing ${EXTENSION_INDEX_KEY} has malformed entry for ${extId}`)
    }
    const safeVersions = Object.create(null)
    if (entry.versions && typeof entry.versions === 'object' && !Array.isArray(entry.versions)) {
      for (const [ver, verEntry] of Object.entries(entry.versions)) {
        if (FORBIDDEN_KEYS.has(ver) || !parseSemver(ver)) {
          throw new Error(`Existing ${EXTENSION_INDEX_KEY} contains unsafe version key ${ver} for ${extId}`)
        }
        safeVersions[ver] = verEntry
      }
    }
    safeExtensions[extId] = {
      id: extId,
      name: typeof entry.name === 'string' ? entry.name : extId,
      description: typeof entry.description === 'string' ? entry.description : '',
      connectivity: typeof entry.connectivity === 'string' ? entry.connectivity : 'offline',
      hasBackend: Boolean(entry.hasBackend),
      latestVersion:
        typeof entry.latestVersion === 'string' && isStableSemver(entry.latestVersion) ? entry.latestVersion : null,
      versions: safeVersions
    }
  }
  return safeExtensions
}

export function mergeExtensionDescriptors(existingExtensions, descriptors, nowIso = new Date().toISOString()) {
  const extensions = Object.create(null)
  for (const [extId, entry] of Object.entries(existingExtensions)) {
    const copiedVersions = Object.create(null)
    for (const [ver, verEntry] of Object.entries(entry.versions ?? {})) {
      copiedVersions[ver] = verEntry
    }
    extensions[extId] = {
      ...entry,
      versions: copiedVersions
    }
  }

  for (const desc of descriptors) {
    const extId = desc.manifestId
    const existing = extensions[extId]
    const versions = existing ? existing.versions : Object.create(null)

    const publicAssets = Object.create(null)
    for (const platformKey of Object.keys(desc.assets).sort()) {
      const a = desc.assets[platformKey]
      publicAssets[platformKey] = {
        name: a.name,
        downloadUrl: a.downloadUrl,
        sizeBytes: a.sizeBytes,
        sha256: a.sha256
      }
    }

    versions[desc.version] = {
      version: desc.version,
      tagName: desc.tagName,
      releaseUrl: desc.releaseUrl,
      publishedAt: desc.publishedAt,
      checksumsUrl: desc.checksumsUrl,
      assets: Object.fromEntries(Object.entries(publicAssets))
    }

    const currentLatest = existing?.latestVersion ?? null
    const incomingStable = isStableSemver(desc.version)
    const shouldPromoteTopLevel =
      incomingStable && (currentLatest === null || compareSemver(desc.version, currentLatest) >= 0)

    if (!existing) {
      extensions[extId] = {
        id: extId,
        name: desc.name,
        description: desc.description,
        connectivity: desc.connectivity,
        hasBackend: desc.hasBackend,
        latestVersion: incomingStable ? desc.version : null,
        versions
      }
    } else if (shouldPromoteTopLevel) {
      extensions[extId] = {
        id: extId,
        name: desc.name,
        description: desc.description,
        connectivity: desc.connectivity,
        hasBackend: desc.hasBackend,
        latestVersion: desc.version,
        versions
      }
    } else {
      extensions[extId] = {
        ...existing,
        versions
      }
    }
  }

  const sortedExtensions = Object.create(null)
  for (const extId of Object.keys(extensions).sort()) {
    const entry = extensions[extId]
    const sortedVersions = Object.create(null)
    for (const ver of Object.keys(entry.versions).sort(compareSemver)) {
      sortedVersions[ver] = entry.versions[ver]
    }
    sortedExtensions[extId] = {
      id: entry.id,
      name: entry.name,
      description: entry.description,
      connectivity: entry.connectivity,
      hasBackend: entry.hasBackend,
      latestVersion: entry.latestVersion,
      versions: Object.fromEntries(Object.entries(sortedVersions))
    }
  }

  return {
    schemaVersion: EXTENSION_INDEX_SCHEMA_VERSION,
    updatedAt: nowIso,
    extensions: Object.fromEntries(Object.entries(sortedExtensions))
  }
}

export async function updateExtensionIndexInR2({ descriptors, client, nowIso, retryOptions }) {
  const validated = descriptors.map(validateReleaseDescriptor)
  if (validated.length === 0) {
    return null
  }

  for (const desc of validated) {
    await verifyDescriptorInR2(client, desc)
  }

  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ext-r2-index-'))
  try {
    const indexPath = path.join(tempDir, 'index.json')
    let finalIndex = null

    await retryOnPreconditionFailed(async () => {
      const existingObj = await client.getObject(EXTENSION_INDEX_KEY)
      const existingExtensions = existingObj ? parseExistingIndex(existingObj.body) : Object.create(null)

      if (existingObj && !existingObj.etag) {
        throw new Error(`Existing ${EXTENSION_INDEX_KEY} did not return an ETag for conditional write`)
      }

      finalIndex = mergeExtensionDescriptors(existingExtensions, validated, nowIso ?? new Date().toISOString())
      await writeFile(indexPath, `${JSON.stringify(finalIndex, null, 2)}\n`, 'utf8')

      await client.putObject({
        localPath: indexPath,
        objectKey: EXTENSION_INDEX_KEY,
        contentType: 'application/json; charset=utf-8',
        cacheControl: POINTER_CACHE_CONTROL,
        ifMatch: existingObj ? existingObj.etag : undefined,
        ifNoneMatch: existingObj ? undefined : '*'
      })
    }, retryOptions)

    return finalIndex
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}

async function collectJsonFilesRecursive(dir) {
  const results = []
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return results
    }
    throw error
  }
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...(await collectJsonFilesRecursive(fullPath)))
    } else if (entry.isFile() && entry.name.endsWith('.json')) {
      results.push(fullPath)
    }
  }
  return results.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  if (command !== 'upload-assets' && command !== 'update-index') {
    throw new Error('usage: node sync-extension-r2.mjs <upload-assets|update-index> [options]')
  }

  const config = resolveR2Config(process.env)
  if (!config.configured) {
    logR2Warning(config.skipMessage, process.env)
    return
  }

  const client = createAwsR2Client({
    endpoint: config.endpoint,
    bucket: config.bucket,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey
  })

  if (command === 'upload-assets') {
    let extDir = process.env.EXT_DIR ?? ''
    let releaseDir = process.env.RELEASE_DIR ?? ''
    let metadataOutPath = process.env.METADATA_OUT ?? ''
    const repository = process.env.GITHUB_REPOSITORY ?? ''

    for (let i = 0; i < rest.length; i += 1) {
      if (rest[i] === '--ext-dir' && rest[i + 1]) {
        extDir = rest[i + 1]
        i += 1
      } else if (rest[i] === '--release-dir' && rest[i + 1]) {
        releaseDir = rest[i + 1]
        i += 1
      } else if (rest[i] === '--metadata-out' && rest[i + 1]) {
        metadataOutPath = rest[i + 1]
        i += 1
      }
    }

    if (!extDir) throw new Error('EXT_DIR or --ext-dir is required')
    if (!releaseDir) releaseDir = path.join(extDir, 'release')

    const descriptor = await uploadExtensionReleaseAssets({
      repository,
      extDir,
      releaseDir,
      publicBaseUrl: config.publicBaseUrl,
      metadataOutPath,
      client
    })
    console.log(`Uploaded extension ${descriptor.manifestId}@${descriptor.version} assets to Cloudflare R2`)
    return
  }

  const metadataFiles = []
  let metadataDir = ''
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] === '--metadata-dir' && rest[i + 1]) {
      metadataDir = rest[i + 1]
      i += 1
    } else if (rest[i] === '--metadata' && rest[i + 1]) {
      metadataFiles.push(rest[i + 1])
      i += 1
    }
  }
  if (metadataDir) {
    metadataFiles.push(...(await collectJsonFilesRecursive(metadataDir)))
  }

  if (metadataFiles.length === 0) {
    logR2Warning('No extension R2 metadata artifacts found; skipping extensions/index.json update', process.env)
    return
  }

  const descriptors = []
  for (const file of metadataFiles) {
    descriptors.push(JSON.parse(await readFile(file, 'utf8')))
  }

  const index = await updateExtensionIndexInR2({ descriptors, client })
  console.log(
    `Updated ${EXTENSION_INDEX_KEY} in Cloudflare R2 (${descriptors.length} release(s) merged, ${Object.keys(index.extensions).length} total extensions)`
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
