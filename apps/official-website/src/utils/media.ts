import {
  buildCloudflareImageUrl,
  buildR2AssetUrl,
  selectCloudflareImageWidth,
  type CloudflareImageFormat
} from '@greypan/web-ui/cloudflare-image-url'

export const DEFAULT_CDN_ORIGIN = 'https://cdn.greypan.com'

export interface CdnAssetUrlOptions {
  origin?: string
}

export interface CdnImageUrlOptions extends CdnAssetUrlOptions {
  dpr?: number
  quality?: number
  format?: CloudflareImageFormat
}

export function cdnAssetUrl(key: string, options: CdnAssetUrlOptions = {}): string {
  const origin = options.origin ?? DEFAULT_CDN_ORIGIN
  return buildR2AssetUrl(key, origin) ?? `${origin}/${key}`
}

export function cdnImageUrl(key: string, cssWidth: number, options: CdnImageUrlOptions = {}): string {
  const origin = options.origin ?? DEFAULT_CDN_ORIGIN
  const width = selectCloudflareImageWidth(cssWidth, { dpr: options.dpr })
  return (
    buildCloudflareImageUrl(key, {
      origin,
      width,
      quality: options.quality ?? 95,
      format: options.format ?? 'webp'
    }) ?? cdnAssetUrl(key, { origin })
  )
}
