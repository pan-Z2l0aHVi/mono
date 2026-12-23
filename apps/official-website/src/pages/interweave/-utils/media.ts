import {
  buildCloudflareImageUrl,
  buildR2AssetUrl,
  selectCloudflareImageWidth
} from '@greypan/web-ui/cloudflare-image-url'

export const INTERWEAVE_MEDIA_CDN_ORIGIN = 'https://cdn.greypan.com'
const INTERWEAVE_MEDIA_PREFIX = 'official-website/interweave/'

function interweaveMediaKey(file: string): string {
  return `${INTERWEAVE_MEDIA_PREFIX}${file}`
}

function currentDpr(): number {
  return typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
}

export function interweaveAssetUrl(file: string): string {
  return (
    buildR2AssetUrl(interweaveMediaKey(file), INTERWEAVE_MEDIA_CDN_ORIGIN) ??
    `${INTERWEAVE_MEDIA_CDN_ORIGIN}/${interweaveMediaKey(file)}`
  )
}

export function interweaveImageUrl(file: string, cssWidth: number, dpr = currentDpr()): string {
  const width = selectCloudflareImageWidth(cssWidth, { dpr })
  return (
    buildCloudflareImageUrl(interweaveMediaKey(file), {
      origin: INTERWEAVE_MEDIA_CDN_ORIGIN,
      width,
      quality: 95,
      format: 'webp'
    }) ?? interweaveAssetUrl(file)
  )
}
