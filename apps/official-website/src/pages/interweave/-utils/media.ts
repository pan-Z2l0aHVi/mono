import { cdnAssetUrl, cdnImageUrl, DEFAULT_CDN_ORIGIN } from '@/utils/media'

export const INTERWEAVE_MEDIA_CDN_ORIGIN = DEFAULT_CDN_ORIGIN
const INTERWEAVE_MEDIA_PREFIX = 'official-website/interweave/'

function interweaveMediaKey(file: string): string {
  return `${INTERWEAVE_MEDIA_PREFIX}${file}`
}

export function interweaveAssetUrl(file: string): string {
  return cdnAssetUrl(interweaveMediaKey(file))
}

export function interweaveImageUrl(file: string, cssWidth: number, dpr?: number): string {
  return cdnImageUrl(interweaveMediaKey(file), cssWidth, { dpr })
}
