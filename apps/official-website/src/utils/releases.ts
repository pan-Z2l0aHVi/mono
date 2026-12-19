import { useEffect, useState } from 'react'

export const REPO_URL = 'https://github.com/pan-Z2l0aHVi/mono'
export const RELEASES_FALLBACK_URL = `${REPO_URL}/releases`
export const RELEASES_API_URL = 'https://api.github.com/repos/pan-Z2l0aHVi/mono/releases?per_page=100'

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
    const checksumsAsset = assets.find(asset => /sha256|checksum/i.test(asset.name)) ?? null

    return {
      version: item.tag_name.slice('interweave/'.length),
      tagName: item.tag_name,
      releaseUrl: typeof item.html_url === 'string' ? item.html_url : RELEASES_FALLBACK_URL,
      publishedAt: typeof item.published_at === 'string' ? item.published_at : null,
      macosAsset,
      windowsAsset,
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

export function useLatestInterweaveRelease(): ReleaseState {
  const [state, setState] = useState<ReleaseState>(() => ({
    status: 'loading',
    release: null,
    platform: detectVisitorPlatform()
  }))

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 7000)

    void fetch(RELEASES_API_URL, {
      signal: controller.signal,
      headers: { Accept: 'application/vnd.github+json' }
    })
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json() as Promise<unknown>
      })
      .then(payload => {
        const latest = selectLatestInterweaveRelease(payload)
        if (latest) {
          setState(prev => ({ ...prev, status: 'ready', release: latest }))
        } else {
          setState(prev => ({ ...prev, status: 'fallback', release: null }))
        }
      })
      .catch(() => {
        setState(prev => ({ ...prev, status: 'fallback', release: null }))
      })
      .finally(() => {
        window.clearTimeout(timer)
      })

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [])

  return state
}
