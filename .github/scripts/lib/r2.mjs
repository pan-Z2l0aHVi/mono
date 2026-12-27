import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { run } from './github.mjs'

export const DEFAULT_R2_PUBLIC_BASE_URL = 'https://cdn.greypan.com'
export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable'
export const POINTER_CACHE_CONTROL = 'public, max-age=300'

const S3_REQUIRED_ENV_VARS = ['R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/
const SHA256_RE = /^[0-9a-f]{64}$/

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export function normalizePublicBaseUrl(rawUrl) {
  const trimmed = (rawUrl ?? '').trim().replace(/\/+$/, '')
  if (!/^https:\/\/[^\s/]+(?:\/[^\s]*)?$/.test(trimmed)) {
    throw new Error('R2_PUBLIC_BASE_URL must be a valid https:// URL')
  }
  const parsed = new URL(trimmed)
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('R2_PUBLIC_BASE_URL must be a valid https:// URL without credentials')
  }
  return trimmed
}

export function resolveR2Config(env = process.env) {
  const values = {
    R2_ENDPOINT: (env.R2_ENDPOINT ?? '').trim(),
    R2_BUCKET: (env.R2_BUCKET ?? '').trim(),
    R2_ACCESS_KEY_ID: (env.R2_ACCESS_KEY_ID ?? '').trim(),
    R2_SECRET_ACCESS_KEY: (env.R2_SECRET_ACCESS_KEY ?? '').trim()
  }
  const missing = S3_REQUIRED_ENV_VARS.filter(name => !values[name])

  if (missing.length === S3_REQUIRED_ENV_VARS.length) {
    return {
      configured: false,
      missing,
      skipMessage: `Skipping Cloudflare R2 sync: missing ${missing.join(', ')}`
    }
  }
  if (missing.length > 0) {
    throw new Error(`Partial Cloudflare R2 configuration: missing ${missing.join(', ')}`)
  }

  const publicBaseUrl = normalizePublicBaseUrl(env.R2_PUBLIC_BASE_URL || DEFAULT_R2_PUBLIC_BASE_URL)
  return {
    configured: true,
    endpoint: values.R2_ENDPOINT,
    bucket: values.R2_BUCKET,
    accessKeyId: values.R2_ACCESS_KEY_ID,
    secretAccessKey: values.R2_SECRET_ACCESS_KEY,
    publicBaseUrl
  }
}

export function logR2Warning(message, env = process.env) {
  console.log(env.GITHUB_ACTIONS === 'true' ? `::warning::${message}` : message)
}

export function parseSemver(version) {
  const normalized = typeof version === 'string' ? version.trim().replace(/^v/, '') : ''
  const match = SEMVER_RE.exec(normalized)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : null
  }
}

export function isStableSemver(version) {
  const parsed = parseSemver(version)
  return parsed !== null && parsed.prerelease === null
}

function comparePrereleaseIdentifiers(a, b) {
  const aNum = /^\d+$/.test(a)
  const bNum = /^\d+$/.test(b)
  if (aNum && bNum) return Number(a) - Number(b)
  if (aNum !== bNum) return aNum ? -1 : 1
  if (a === b) return 0
  return a < b ? -1 : 1
}

export function compareSemver(left, right) {
  const a = parseSemver(left)
  const b = parseSemver(right)
  if (!a || !b) {
    throw new Error(`Cannot compare invalid semantic versions: ${left} vs ${right}`)
  }
  if (a.major !== b.major) return a.major - b.major
  if (a.minor !== b.minor) return a.minor - b.minor
  if (a.patch !== b.patch) return a.patch - b.patch
  if (!a.prerelease && !b.prerelease) return 0
  if (!a.prerelease) return 1
  if (!b.prerelease) return -1

  const len = Math.min(a.prerelease.length, b.prerelease.length)
  for (let i = 0; i < len; i += 1) {
    const diff = comparePrereleaseIdentifiers(a.prerelease[i], b.prerelease[i])
    if (diff !== 0) return diff
  }
  return a.prerelease.length - b.prerelease.length
}

export function truncateUtf8Bytes(text, maxBytes) {
  if (typeof text !== 'string' || maxBytes <= 0) return ''
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text

  let bytes = 0
  let result = ''
  for (const ch of text) {
    const chBytes = Buffer.byteLength(ch, 'utf8')
    if (bytes + chBytes > maxBytes) break
    result += ch
    bytes += chBytes
  }
  return result
}

export async function computeFileDigest(filePath) {
  const info = await stat(filePath)
  if (!info.isFile() || info.size <= 0) {
    throw new Error(`File ${filePath} must be a non-empty regular file`)
  }
  const hash = createHash('sha256')
  let bytesRead = 0
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk)
    bytesRead += chunk.length
  }
  return { sha256: hash.digest('hex'), sizeBytes: bytesRead }
}

function diagnosticText(error) {
  return [error?.diagnostic, error?.stderr, error?.message].filter(v => typeof v === 'string').join('\n')
}

export function isR2NotFoundError(error) {
  return /\bNoSuchKey\b|\bNotFound\b|\bNot Found\b|\(404\)|status(?:\s+code)?[:=\s]+404\b/i.test(diagnosticText(error))
}

export function isR2PreconditionFailedError(error) {
  return /\bPreconditionFailed\b|\(412\)|status(?:\s+code)?[:=\s]+412\b/i.test(diagnosticText(error))
}

function normalizeMetadata(raw) {
  const normalized = Object.create(null)
  if (!raw || typeof raw !== 'object') return normalized
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') {
      normalized[key.toLowerCase()] = value
    }
  }
  return normalized
}

export async function retryOnPreconditionFailed(
  fn,
  { maxRetries = 3, baseDelayMs = 150, sleep = defaultSleep, random = Math.random } = {}
) {
  let attempt = 0
  for (;;) {
    try {
      return await fn(attempt)
    } catch (error) {
      if (!isR2PreconditionFailedError(error) || attempt >= maxRetries) {
        throw error
      }
      if (baseDelayMs > 0) {
        const jitter = Math.floor(random() * baseDelayMs)
        await sleep(baseDelayMs * 2 ** attempt + jitter)
      }
      attempt += 1
    }
  }
}

export function createAwsR2Client({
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

  const awsEnv = {
    ...env,
    AWS_ACCESS_KEY_ID: accessKeyId,
    AWS_SECRET_ACCESS_KEY: secretAccessKey,
    AWS_DEFAULT_REGION: 'auto',
    AWS_EC2_METADATA_DISABLED: 'true'
  }

  const execAws = args => run('aws', args, { spawn, cwd, env: awsEnv })

  async function headObject(objectKey) {
    let stdout
    try {
      stdout = execAws([
        's3api',
        'head-object',
        '--bucket',
        bucket,
        '--key',
        objectKey,
        '--endpoint-url',
        endpoint,
        '--output',
        'json'
      ])
    } catch (error) {
      if (isR2NotFoundError(error)) return null
      throw error
    }
    const parsed = stdout.trim() ? JSON.parse(stdout) : {}
    return {
      contentLength: Number(parsed.ContentLength),
      etag: typeof parsed.ETag === 'string' ? parsed.ETag : '',
      metadata: normalizeMetadata(parsed.Metadata)
    }
  }

  async function getObject(objectKey) {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'r2-get-'))
    const outFile = path.join(tempDir, 'object.body')
    try {
      let stdout
      try {
        stdout = execAws([
          's3api',
          'get-object',
          '--bucket',
          bucket,
          '--key',
          objectKey,
          '--endpoint-url',
          endpoint,
          '--output',
          'json',
          outFile
        ])
      } catch (error) {
        if (isR2NotFoundError(error)) return null
        throw error
      }
      const parsed = stdout.trim() ? JSON.parse(stdout) : {}
      const body = await readFile(outFile, 'utf8')
      return {
        body,
        etag: typeof parsed.ETag === 'string' ? parsed.ETag : '',
        metadata: normalizeMetadata(parsed.Metadata)
      }
    } finally {
      await rm(tempDir, { recursive: true, force: true })
    }
  }

  async function putObject({
    localPath,
    objectKey,
    contentType,
    cacheControl,
    contentDisposition,
    metadata,
    ifMatch,
    ifNoneMatch
  }) {
    const args = [
      's3api',
      'put-object',
      '--bucket',
      bucket,
      '--key',
      objectKey,
      '--body',
      localPath,
      '--endpoint-url',
      endpoint,
      '--content-type',
      contentType,
      '--cache-control',
      cacheControl,
      '--output',
      'json'
    ]
    if (contentDisposition) {
      args.push('--content-disposition', contentDisposition)
    }
    if (metadata && typeof metadata === 'object') {
      const pairs = Object.entries(metadata).filter(([, v]) => typeof v === 'string' && v.length > 0)
      if (pairs.length > 0) {
        args.push('--metadata', pairs.map(([k, v]) => `${k}=${v}`).join(','))
      }
    }
    if (ifMatch) {
      args.push('--if-match', ifMatch)
    }
    if (ifNoneMatch) {
      args.push('--if-none-match', ifNoneMatch)
    }
    const stdout = execAws(args)
    const parsed = stdout.trim() ? JSON.parse(stdout) : {}
    return {
      etag: typeof parsed.ETag === 'string' ? parsed.ETag : ''
    }
  }

  function assertHeadMatches(head, objectKey, expectedSizeBytes, expectedSha256, phase) {
    if (!head) {
      throw new Error(`R2 immutable asset verification failed (${phase}): ${objectKey} not found`)
    }
    const remoteSha256 = (head.metadata?.sha256 ?? '').toLowerCase()
    if (!SHA256_RE.test(remoteSha256)) {
      throw new Error(
        `R2 immutable asset ${objectKey} (${phase}) is missing valid x-amz-meta-sha256; refusing to overwrite`
      )
    }
    if (head.contentLength !== expectedSizeBytes || remoteSha256 !== expectedSha256) {
      throw new Error(
        `R2 immutable asset conflict for ${objectKey} (${phase}): remote (size=${head.contentLength}, sha256=${remoteSha256}) != local (size=${expectedSizeBytes}, sha256=${expectedSha256})`
      )
    }
  }

  async function uploadImmutableAsset({
    localPath,
    objectKey,
    contentType,
    contentDisposition,
    expectedSha256,
    expectedSizeBytes
  }) {
    const computed =
      expectedSha256 && expectedSizeBytes
        ? { sha256: expectedSha256, sizeBytes: expectedSizeBytes }
        : await computeFileDigest(localPath)
    const localSha256 = computed.sha256.toLowerCase()
    const localSize = computed.sizeBytes
    if (!SHA256_RE.test(localSha256) || !Number.isFinite(localSize) || localSize <= 0) {
      throw new Error(`Invalid local digest or size for ${objectKey}`)
    }

    const existing = await headObject(objectKey)
    if (existing) {
      assertHeadMatches(existing, objectKey, localSize, localSha256, 'pre-upload')
      return { skipped: true, sha256: localSha256, sizeBytes: localSize }
    }

    try {
      await putObject({
        localPath,
        objectKey,
        contentType,
        cacheControl: IMMUTABLE_CACHE_CONTROL,
        contentDisposition,
        metadata: { sha256: localSha256 },
        ifNoneMatch: '*'
      })
    } catch (error) {
      if (isR2PreconditionFailedError(error)) {
        const recheck = await headObject(objectKey)
        assertHeadMatches(recheck, objectKey, localSize, localSha256, '412-recheck')
        return { skipped: true, sha256: localSha256, sizeBytes: localSize }
      }
      throw error
    }

    const verified = await headObject(objectKey)
    assertHeadMatches(verified, objectKey, localSize, localSha256, 'post-upload')
    return { skipped: false, sha256: localSha256, sizeBytes: localSize }
  }

  return {
    headObject,
    getObject,
    putObject,
    uploadImmutableAsset
  }
}
