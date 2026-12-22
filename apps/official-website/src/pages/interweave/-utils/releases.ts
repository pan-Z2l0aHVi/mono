import { useEffect, useState } from 'react'

export const REPO_URL = 'https://github.com/pan-Z2l0aHVi/mono'
export const RELEASES_FALLBACK_URL = `${REPO_URL}/releases`
export const RELEASES_API_URL = 'https://api.github.com/repos/pan-Z2l0aHVi/mono/releases?per_page=100'
export const DEFAULT_R2_DOWNLOAD_BASE_URL = 'https://pub-fe49512858e84a0c900227d3a9c9404a.r2.dev'

const RELEASE_CACHE_KEY = 'interweave:latest-release:v3'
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

interface CachedReleasePayload {
  cachedAt: number
  release: InterweaveReleaseInfo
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

export function resolveDownloadManifestUrl(envBaseUrl = import.meta.env.VITE_INTERWEAVE_DOWNLOAD_BASE_URL): string {
  const raw = typeof envBaseUrl === 'string' ? envBaseUrl.trim().replace(/\/+$/, '') : ''
  const base = /^https:\/\/[^\s/]+(?:\/[^\s]*)?$/.test(raw) ? raw : DEFAULT_R2_DOWNLOAD_BASE_URL
  return `${base}/interweave/latest.json`
}

export function parseR2ReleaseManifest(payload: unknown): InterweaveReleaseInfo | null {
  if (!isInterweaveReleaseInfo(payload)) return null
  if (!payload.macosAsset && !payload.windowsAsset && !payload.linuxAsset) return null
  return payload
}

export function readCachedInterweaveRelease(now = Date.now()): InterweaveReleaseInfo | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(RELEASE_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<CachedReleasePayload>
    if (
      typeof parsed.cachedAt !== 'number' ||
      !Number.isFinite(parsed.cachedAt) ||
      now - parsed.cachedAt > RELEASE_CACHE_TTL_MS ||
      now < parsed.cachedAt
    ) {
      return null
    }
    return isInterweaveReleaseInfo(parsed.release) ? parsed.release : null
  } catch {
    return null
  }
}

export function writeCachedInterweaveRelease(release: InterweaveReleaseInfo, now = Date.now()): void {
  try {
    if (typeof localStorage === 'undefined') return
    const payload: CachedReleasePayload = { cachedAt: now, release }
    localStorage.setItem(RELEASE_CACHE_KEY, JSON.stringify(payload))
  } catch {
    // Private browsing or quota errors should not block download rendering.
  }
}

function parseAsset(raw: GitHubAssetPayload): ReleaseAsset | null {
  if (typeof raw.name !== 'string' || typeof raw.browser_download_url !== 'string') return null
  return {
    name: raw.name,
    downloadUrl: raw.browser_download_url,
    sizeBytes: typeof raw.size === 'number' && Number.isFinite(raw.size) ? raw.size : 0
  }
}

export function selectLatestInterweaveRelease(payload: unknown): InterweaveReleaseInfo | null {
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
    const checksumsAsset = assets.find(asset => /sha256|checksum/i.test(asset.name)) ?? null

    return {
      version: item.tag_name.slice('interweave/'.length),
      tagName: item.tag_name,
      releaseUrl: typeof item.html_url === 'string' ? item.html_url : RELEASES_FALLBACK_URL,
      publishedAt: typeof item.published_at === 'string' ? item.published_at : null,
      macosAsset,
      windowsAsset,
      linuxAsset,
      checksumsAsset
    }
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

export interface ReleaseState {
  status: 'loading' | 'ready' | 'fallback'
  release: InterweaveReleaseInfo | null
  platform: DetectedPlatform
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
  init: RequestInit | undefined,
  registerController: (controller: AbortController | null) => void
): Promise<unknown> {
  const controller = new AbortController()
  registerController(controller)
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return (await response.json()) as unknown
  } finally {
    window.clearTimeout(timer)
    registerController(null)
  }
}

export function useLatestInterweaveRelease(): ReleaseState {
  const [state, setState] = useState<ReleaseState>(() => {
    const cached = readCachedInterweaveRelease()
    return {
      status: cached ? 'ready' : 'loading',
      release: cached,
      platform: detectVisitorPlatform()
    }
  })

  useEffect(() => {
    let active = true
    let currentController: AbortController | null = null
    const registerController = (controller: AbortController | null) => {
      currentController = controller
    }

    const loadLatest = async () => {
      try {
        const r2Payload = await fetchJsonWithTimeout(
          resolveDownloadManifestUrl(),
          R2_FETCH_TIMEOUT_MS,
          undefined,
          registerController
        )
        const r2Release = parseR2ReleaseManifest(r2Payload)
        if (r2Release) {
          if (!active) return
          writeCachedInterweaveRelease(r2Release)
          setState(prev => ({ ...prev, status: 'ready', release: r2Release }))
          return
        }
      } catch {
        if (!active) return
      }

      if (!active) return

      try {
        const githubPayload = await fetchJsonWithTimeout(
          RELEASES_API_URL,
          GITHUB_FETCH_TIMEOUT_MS,
          { headers: { Accept: 'application/vnd.github+json' } },
          registerController
        )
        const latest = selectLatestInterweaveRelease(githubPayload)
        if (!active) return
        if (latest) {
          writeCachedInterweaveRelease(latest)
          setState(prev => ({ ...prev, status: 'ready', release: latest }))
        } else {
          setState(prev => (prev.release ? prev : { ...prev, status: 'fallback', release: null }))
        }
      } catch {
        if (!active) return
        setState(prev => (prev.release ? prev : { ...prev, status: 'fallback', release: null }))
      }
    }

    void loadLatest()

    return () => {
      active = false
      currentController?.abort()
    }
  }, [])

  return state
}
