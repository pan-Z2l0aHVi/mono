import { useEffect, useState } from 'react'

import { siteStorage } from '@/utils/storage'

export const REPO_URL = 'https://github.com/pan-Z2l0aHVi/mono'
export const RELEASES_FALLBACK_URL = `${REPO_URL}/releases`
export const RELEASES_API_URL = 'https://api.github.com/repos/pan-Z2l0aHVi/mono/releases?per_page=100'
export const DEFAULT_R2_DOWNLOAD_BASE_URL = 'https://cdn.greypan.com'

const RELEASE_CACHE_KEY = 'interweave:latest-release:v4'
const RELEASE_CACHE_TTL_MS = 60 * 60 * 1000
const R2_FETCH_TIMEOUT_MS = 4500
const GITHUB_FETCH_TIMEOUT_MS = 7000

export type DetectedPlatform = 'macos' | 'windows' | 'linux' | 'other'

export interface ReleaseAsset {
  name: string
  downloadUrl: string
  sizeBytes: number
}

export interface InterweaveReleaseInfo {
  version: string
  tagName: string
  releaseUrl: string
  publishedAt: string | null
  macosAsset: ReleaseAsset | null
  windowsAsset: ReleaseAsset | null
  linuxAsset: ReleaseAsset | null
  checksumsAsset: ReleaseAsset | null
}

export interface ReleaseState {
  status: 'loading' | 'ready' | 'fallback'
  release: InterweaveReleaseInfo | null
  platform: DetectedPlatform
}

export interface ReleaseCacheAdapter {
  read: () => InterweaveReleaseInfo | null
  write: (release: InterweaveReleaseInfo) => void
}

export interface ReleaseResolverAdapters {
  fetch?: typeof globalThis.fetch
  manifestBaseUrl?: string
  cache?: ReleaseCacheAdapter
  signal?: AbortSignal
  r2TimeoutMs?: number
  githubTimeoutMs?: number
}

interface GitHubAssetPayload {
  name?: unknown
  browser_download_url?: unknown
  size?: unknown
}

interface GitHubReleasePayload {
  tag_name?: unknown
  html_url?: unknown
  published_at?: unknown
  draft?: unknown
  prerelease?: unknown
  assets?: unknown
}

function isReleaseAsset(value: unknown): value is ReleaseAsset {
  if (!value || typeof value !== 'object') return false
  const asset = value as Record<string, unknown>
  return (
    typeof asset.name === 'string' &&
    asset.name.length > 0 &&
    typeof asset.downloadUrl === 'string' &&
    asset.downloadUrl.startsWith('https://') &&
    typeof asset.sizeBytes === 'number' &&
    Number.isFinite(asset.sizeBytes) &&
    asset.sizeBytes >= 0
  )
}

function isInterweaveReleaseInfo(value: unknown): value is InterweaveReleaseInfo {
  if (!value || typeof value !== 'object') return false
  const info = value as Record<string, unknown>
  return (
    typeof info.version === 'string' &&
    info.version.length > 0 &&
    typeof info.tagName === 'string' &&
    info.tagName.startsWith('interweave/v') &&
    typeof info.releaseUrl === 'string' &&
    info.releaseUrl.startsWith('https://') &&
    (info.publishedAt === null || typeof info.publishedAt === 'string') &&
    (info.macosAsset === null || isReleaseAsset(info.macosAsset)) &&
    (info.windowsAsset === null || isReleaseAsset(info.windowsAsset)) &&
    (info.linuxAsset === null || isReleaseAsset(info.linuxAsset)) &&
    (info.checksumsAsset === null || isReleaseAsset(info.checksumsAsset))
  )
}

function hasPlatformAsset(release: InterweaveReleaseInfo): boolean {
  return Boolean(release.macosAsset || release.windowsAsset || release.linuxAsset)
}

const defaultCacheAdapter: ReleaseCacheAdapter = {
  read() {
    const raw = siteStorage.get<unknown>(RELEASE_CACHE_KEY)
    return isInterweaveReleaseInfo(raw) && hasPlatformAsset(raw) ? raw : null
  },
  write(release) {
    siteStorage.set(RELEASE_CACHE_KEY, release, RELEASE_CACHE_TTL_MS)
  }
}

function resolveDownloadManifestUrl(envBaseUrl = import.meta.env.VITE_INTERWEAVE_DOWNLOAD_BASE_URL): string {
  const raw = typeof envBaseUrl === 'string' ? envBaseUrl.trim().replace(/\/+$/, '') : ''
  const base = /^https:\/\/[^\s/]+(?:\/[^\s]*)?$/.test(raw) ? raw : DEFAULT_R2_DOWNLOAD_BASE_URL
  return `${base}/interweave/latest.json`
}

function parseR2ReleaseManifest(payload: unknown): InterweaveReleaseInfo | null {
  if (!isInterweaveReleaseInfo(payload)) return null
  if (!hasPlatformAsset(payload)) return null
  return payload
}

function parseAsset(raw: GitHubAssetPayload): ReleaseAsset | null {
  if (typeof raw.name !== 'string' || raw.name.length === 0) return null
  if (typeof raw.browser_download_url !== 'string' || !raw.browser_download_url.startsWith('https://')) {
    return null
  }
  let sizeBytes = 0
  if (raw.size !== undefined) {
    if (typeof raw.size !== 'number' || !Number.isFinite(raw.size) || raw.size < 0) return null
    sizeBytes = raw.size
  }
  return {
    name: raw.name,
    downloadUrl: raw.browser_download_url,
    sizeBytes
  }
}

function selectLatestInterweaveRelease(payload: unknown): InterweaveReleaseInfo | null {
  if (!Array.isArray(payload)) return null

  for (const entry of payload) {
    if (!entry || typeof entry !== 'object') continue
    const item = entry as GitHubReleasePayload
    if (item.draft === true || item.prerelease === true) continue
    if (typeof item.tag_name !== 'string' || !item.tag_name.startsWith('interweave/v')) continue

    const assets = Array.isArray(item.assets)
      ? item.assets
          .filter((a): a is GitHubAssetPayload => Boolean(a && typeof a === 'object'))
          .map(parseAsset)
          .filter((a): a is ReleaseAsset => a !== null)
      : []

    const macosAsset = assets.find(asset => asset.name.toLowerCase().endsWith('.dmg')) ?? null
    const windowsAsset = assets.find(asset => asset.name.toLowerCase().endsWith('.exe')) ?? null
    const linuxAsset = assets.find(asset => asset.name.toLowerCase().endsWith('.deb')) ?? null
    const checksumsAsset =
      assets.find(asset => asset.name.toLowerCase() === 'checksums.txt') ??
      assets.find(asset => /sha256|checksum/i.test(asset.name) && !asset.name.toLowerCase().endsWith('.sig')) ??
      null

    const releaseUrl =
      typeof item.html_url === 'string' && item.html_url.startsWith('https://') ? item.html_url : RELEASES_FALLBACK_URL

    const candidate: InterweaveReleaseInfo = {
      version: item.tag_name.slice('interweave/'.length),
      tagName: item.tag_name,
      releaseUrl,
      publishedAt: typeof item.published_at === 'string' ? item.published_at : null,
      macosAsset,
      windowsAsset,
      linuxAsset,
      checksumsAsset
    }

    if (!hasPlatformAsset(candidate) || !isInterweaveReleaseInfo(candidate)) continue
    return candidate
  }

  return null
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  const mb = bytes / (1024 * 1024)
  return `${mb.toFixed(1)} MB`
}

export function detectVisitorPlatform(): DetectedPlatform {
  if (typeof navigator === 'undefined') return 'other'
  const ua = navigator.userAgent.toLowerCase()
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macos'
  if (ua.includes('windows')) return 'windows'
  if (ua.includes('linux') && !ua.includes('android')) return 'linux'
  return 'other'
}

async function fetchJsonWithTimeout(
  fetchImpl: typeof globalThis.fetch,
  url: string,
  timeoutMs: number,
  init: RequestInit | undefined,
  externalSignal: AbortSignal | undefined
): Promise<unknown> {
  const controller = new AbortController()
  const onAbort = () => {
    controller.abort(externalSignal?.reason)
  }

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason)
    } else {
      externalSignal.addEventListener('abort', onAbort, { once: true })
    }
  }

  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return (await response.json()) as unknown
  } finally {
    globalThis.clearTimeout(timer)
    externalSignal?.removeEventListener('abort', onAbort)
  }
}

export async function resolveLatestInterweaveRelease(
  adapters: ReleaseResolverAdapters = {}
): Promise<InterweaveReleaseInfo | null> {
  const fetchImpl = adapters.fetch ?? globalThis.fetch
  const cache = adapters.cache ?? defaultCacheAdapter
  const externalSignal = adapters.signal
  const manifestUrl = resolveDownloadManifestUrl(adapters.manifestBaseUrl)
  const r2TimeoutMs = adapters.r2TimeoutMs ?? R2_FETCH_TIMEOUT_MS
  const githubTimeoutMs = adapters.githubTimeoutMs ?? GITHUB_FETCH_TIMEOUT_MS

  if (externalSignal?.aborted) return null

  try {
    const r2Payload = await fetchJsonWithTimeout(fetchImpl, manifestUrl, r2TimeoutMs, undefined, externalSignal)
    if (externalSignal?.aborted) return null
    const r2Release = parseR2ReleaseManifest(r2Payload)
    if (r2Release) {
      cache.write(r2Release)
      return r2Release
    }
  } catch {
    if (externalSignal?.aborted) return null
  }

  if (externalSignal?.aborted) return null

  try {
    const githubPayload = await fetchJsonWithTimeout(
      fetchImpl,
      RELEASES_API_URL,
      githubTimeoutMs,
      { headers: { Accept: 'application/vnd.github+json' } },
      externalSignal
    )
    if (externalSignal?.aborted) return null
    const latest = selectLatestInterweaveRelease(githubPayload)
    if (latest) {
      cache.write(latest)
      return latest
    }
  } catch {
    return null
  }

  return null
}

export function useLatestInterweaveRelease(): ReleaseState {
  const [state, setState] = useState<ReleaseState>(() => {
    const cached = defaultCacheAdapter.read()
    return {
      status: cached ? 'ready' : 'loading',
      release: cached,
      platform: detectVisitorPlatform()
    }
  })

  useEffect(() => {
    const controller = new AbortController()

    void resolveLatestInterweaveRelease({ signal: controller.signal }).then(latest => {
      if (controller.signal.aborted) return
      if (latest) {
        setState(prev => ({ ...prev, status: 'ready', release: latest }))
      } else {
        setState(prev => (prev.release ? prev : { ...prev, status: 'fallback', release: null }))
      }
    })

    return () => {
      controller.abort()
    }
  }, [])

  return state
}
