export const CLOUDFLARE_IMAGE_WIDTHS = [160, 240, 320, 480, 640, 800, 960, 1280, 1600, 1920, 2560] as const

export const DEFAULT_CLOUDFLARE_IMAGE_QUALITY = 95

export type CloudflareImageFormat = 'webp' | 'auto'

export interface CloudflareImageWidthOptions {
  dpr?: number
  currentWidth?: number
}

export interface CloudflareImageUrlOptions {
  origin: string
  width: number
  quality?: number
  format?: CloudflareImageFormat
}

const MIN_QUALITY = 40
const MAX_QUALITY = 95
const MAX_WIDTH = CLOUDFLARE_IMAGE_WIDTHS[CLOUDFLARE_IMAGE_WIDTHS.length - 1]
const FLOAT_EPSILON = 1e-6
const NON_TRANSFORMABLE_EXTENSION = /\.(?:svg|gif)$/i

function resolveDpr(dpr?: number): number {
  const raw = dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1)
  return Number.isFinite(raw) && raw > 0 ? Math.max(1, raw) : 1
}

function normalizeOrigin(origin: string): string {
  let parsed: URL
  try {
    parsed = new URL(origin)
  } catch {
    throw new TypeError(`Invalid Cloudflare image origin: ${origin}`)
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  ) {
    throw new TypeError(`Invalid Cloudflare image origin: ${origin}`)
  }
  return parsed.origin
}

function tryNormalizeOrigin(origin: string | null | undefined): string | null {
  if (!origin) return null
  try {
    return normalizeOrigin(origin)
  } catch {
    return null
  }
}

function normalizeWidthTier(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return 0
  const rounded = Math.ceil(width - FLOAT_EPSILON)
  for (const tier of CLOUDFLARE_IMAGE_WIDTHS) {
    if (rounded <= tier) return tier
  }
  return MAX_WIDTH
}

function normalizeQuality(quality: number | undefined): number {
  if (quality === undefined || !Number.isFinite(quality)) return DEFAULT_CLOUDFLARE_IMAGE_QUALITY
  return Math.max(MIN_QUALITY, Math.min(MAX_QUALITY, Math.round(quality)))
}

function normalizeFormat(format: CloudflareImageFormat | undefined): CloudflareImageFormat {
  return format === 'auto' ? 'auto' : 'webp'
}

function splitRelativeUrl(raw: string): { path: string; search: string; hash: string } {
  let base = raw
  let hash = ''
  const hashIndex = base.indexOf('#')
  if (hashIndex >= 0) {
    hash = base.slice(hashIndex)
    base = base.slice(0, hashIndex)
  }
  let search = ''
  const queryIndex = base.indexOf('?')
  if (queryIndex >= 0) {
    search = base.slice(queryIndex)
    base = base.slice(0, queryIndex)
  }
  return { path: base, search, hash }
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

function decodePathSegments(path: string): string[] {
  return path.split('/').map(decodePathSegment)
}

function encodePathSegments(segments: readonly string[]): string {
  return segments.map(encodeURIComponent).join('/')
}

function isTraversalSegment(segment: string): boolean {
  return segment === '.' || segment === '..'
}

interface ParsedObjectPath {
  isTransform: boolean
  invalid: boolean
  segments: string[]
}

function parseObjectPath(pathname: string): ParsedObjectPath {
  const segments = decodePathSegments(pathname.replace(/^\/+/, ''))
  const isTransformPrefix = segments[0] === 'cdn-cgi' && segments[1] === 'image'
  if (segments.every(segment => !segment) || segments.some(isTraversalSegment)) {
    return { isTransform: isTransformPrefix, invalid: true, segments: [] }
  }
  if (!isTransformPrefix) return { isTransform: false, invalid: false, segments }
  if (segments.length < 4 || segments.some(segment => !segment)) {
    return { isTransform: true, invalid: true, segments: [] }
  }
  const keySegments = segments.slice(3)
  if (keySegments[0] === 'cdn-cgi' && keySegments[1] === 'image') {
    return { isTransform: true, invalid: true, segments: [] }
  }
  return { isTransform: true, invalid: false, segments: keySegments }
}

interface ResolvedImageSource {
  segments: string[]
  search: string
  hash: string
}

function resolveTrustedSource(
  source: string,
  trustedOrigin: string
): { passthrough: true } | { passthrough: false; resolved: ResolvedImageSource } {
  const absolute = /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(source) || source.startsWith('//')
  if (absolute) {
    let parsed: URL
    try {
      parsed = new URL(source, `${trustedOrigin}/`)
    } catch {
      return { passthrough: true }
    }
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.origin !== trustedOrigin ||
      parsed.username ||
      parsed.password
    ) {
      return { passthrough: true }
    }
    const parsedPath = parseObjectPath(parsed.pathname)
    if (parsedPath.invalid || parsedPath.segments.length === 0) return { passthrough: true }
    return {
      passthrough: false,
      resolved: { segments: parsedPath.segments, search: parsed.search, hash: parsed.hash }
    }
  }

  const relative = splitRelativeUrl(source)
  const stripped = relative.path.replace(/^\/+/, '')
  if (!stripped) return { passthrough: true }
  const parsedPath = parseObjectPath(stripped)
  if (parsedPath.invalid || parsedPath.segments.length === 0) return { passthrough: true }
  return {
    passthrough: false,
    resolved: { segments: parsedPath.segments, search: relative.search, hash: relative.hash }
  }
}

function rawObjectUrl(origin: string, source: ResolvedImageSource): string {
  return `${origin}/${encodePathSegments(source.segments)}${source.search}${source.hash}`
}

export function selectCloudflareImageWidth(cssWidth: number, options: CloudflareImageWidthOptions = {}): number {
  if (!Number.isFinite(cssWidth) || cssWidth <= 0) return 0
  const physical = cssWidth * resolveDpr(options.dpr)
  const target = normalizeWidthTier(Math.min(physical, MAX_WIDTH))
  const current = options.currentWidth
  if (
    current === undefined ||
    !Number.isFinite(current) ||
    !CLOUDFLARE_IMAGE_WIDTHS.includes(current as (typeof CLOUDFLARE_IMAGE_WIDTHS)[number]) ||
    target >= current
  ) {
    return target
  }

  for (const candidate of CLOUDFLARE_IMAGE_WIDTHS) {
    if (candidate < target) continue
    if (candidate >= current) return current
    if (physical <= candidate * 0.92 && candidate - physical >= 16) {
      return candidate
    }
  }
  return current
}

export function isCloudflareImageTransformUrl(source: string | null | undefined, origin: string): boolean {
  if (!source) return false
  const trustedOrigin = tryNormalizeOrigin(origin)
  if (!trustedOrigin) return false
  if (source.startsWith('data:') || source.startsWith('blob:')) return false
  let parsed: URL
  try {
    parsed = new URL(source, `${trustedOrigin}/`)
  } catch {
    return false
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.origin !== trustedOrigin ||
    parsed.username ||
    parsed.password
  ) {
    return false
  }
  const parsedPath = parseObjectPath(parsed.pathname)
  return parsedPath.isTransform && !parsedPath.invalid
}

export function buildR2AssetUrl(source: string | null | undefined, origin: string): string | null {
  if (source === null || source === undefined) return null
  if (!source) return source
  if (source.startsWith('data:') || source.startsWith('blob:')) return source
  const trustedOrigin = normalizeOrigin(origin)
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(source) || source.startsWith('//')) return source
  const relative = splitRelativeUrl(source)
  const key = relative.path.replace(/^\/+/, '')
  if (!key) return source
  const segments = decodePathSegments(key)
  if (segments.some(isTraversalSegment)) return source
  return `${trustedOrigin}/${encodePathSegments(segments)}${relative.search}${relative.hash}`
}

export function buildCloudflareImageUrl(
  source: string | null | undefined,
  options: CloudflareImageUrlOptions
): string | null {
  if (source === null || source === undefined) return null
  if (!source) return source
  if (source.startsWith('data:') || source.startsWith('blob:')) return source
  const trustedOrigin = normalizeOrigin(options.origin)
  const resolved = resolveTrustedSource(source, trustedOrigin)
  if (resolved.passthrough) return source

  const rawUrl = rawObjectUrl(trustedOrigin, resolved.resolved)
  const lastSegment = resolved.resolved.segments[resolved.resolved.segments.length - 1] ?? ''
  if (NON_TRANSFORMABLE_EXTENSION.test(lastSegment)) return rawUrl
  const tier = normalizeWidthTier(options.width)
  if (tier === 0) return rawUrl
  const quality = normalizeQuality(options.quality)
  const format = normalizeFormat(options.format)
  return `${trustedOrigin}/cdn-cgi/image/width=${tier},quality=${quality},format=${format}/${encodePathSegments(
    resolved.resolved.segments
  )}${resolved.resolved.search}${resolved.resolved.hash}`
}
