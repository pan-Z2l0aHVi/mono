import {
  buildCloudflareImageUrl,
  buildR2AssetUrl,
  DEFAULT_CDN_ORIGIN,
  selectCloudflareImageWidth,
  type CloudflareImageFormat
} from '@greypan/asset-cdn'

export { DEFAULT_CDN_ORIGIN }

const INTERWEAVE_MEDIA_PREFIX = 'official-website/interweave/'
const URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z\d+.-]*:/

function validateCdnAssetKey(key: string): string {
  const invalid = () => new Error(`Invalid CDN asset key: ${key}`)
  if (typeof key !== 'string' || key.length === 0 || key.trim() !== key) {
    throw invalid()
  }
  if (
    key.includes('\\') ||
    key.startsWith('/') ||
    key.startsWith('//') ||
    URI_SCHEME_RE.test(key) ||
    key.includes('?') ||
    key.includes('#')
  ) {
    throw invalid()
  }
  const segments = key.split('/')
  for (const segment of segments) {
    let decoded: string
    try {
      decoded = decodeURIComponent(segment)
    } catch {
      throw invalid()
    }
    if (decoded === '' || decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\')) {
      throw invalid()
    }
  }
  return key
}

export interface CdnAssetUrlOptions {
  origin?: string
}

export interface CdnImageUrlOptions extends CdnAssetUrlOptions {
  dpr?: number
  quality?: number
  format?: CloudflareImageFormat
}

export function cdnAssetUrl(key: string, options: CdnAssetUrlOptions = {}): string {
  const validKey = validateCdnAssetKey(key)
  const origin = options.origin ?? DEFAULT_CDN_ORIGIN
  const url = buildR2AssetUrl(validKey, origin)
  if (url === null) {
    throw new Error(`Invalid CDN asset key: ${key}`)
  }
  return url
}

export function cdnImageUrl(key: string, cssWidth: number, options: CdnImageUrlOptions = {}): string {
  const validKey = validateCdnAssetKey(key)
  const origin = options.origin ?? DEFAULT_CDN_ORIGIN
  const width = selectCloudflareImageWidth(cssWidth, { dpr: options.dpr })
  const url = buildCloudflareImageUrl(validKey, {
    origin,
    width,
    ...(options.quality !== undefined ? { quality: options.quality } : {}),
    ...(options.format !== undefined ? { format: options.format } : {})
  })
  if (url === null) {
    throw new Error(`Invalid CDN asset key: ${key}`)
  }
  return url
}

export function interweaveAssetUrl(file: string): string {
  return cdnAssetUrl(`${INTERWEAVE_MEDIA_PREFIX}${validateCdnAssetKey(file)}`)
}

export function interweaveImageUrl(file: string, cssWidth: number, dpr?: number): string {
  return cdnImageUrl(`${INTERWEAVE_MEDIA_PREFIX}${validateCdnAssetKey(file)}`, cssWidth, { dpr })
}
