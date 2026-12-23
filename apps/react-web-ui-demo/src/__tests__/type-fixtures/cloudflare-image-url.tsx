import {
  buildCloudflareImageUrl,
  CLOUDFLARE_IMAGE_WIDTHS,
  selectCloudflareImageWidth,
  type CloudflareImageFormat
} from '@greypan/web-ui/cloudflare-image-url'

const format: CloudflareImageFormat = 'webp'
const width: number = selectCloudflareImageWidth(400, { dpr: 2 })
const url: string | null = buildCloudflareImageUrl('samples/demo.webp', {
  origin: 'https://cdn.greypan.com',
  width,
  format
})

export const cloudflareImageUrlFixture = {
  widths: CLOUDFLARE_IMAGE_WIDTHS,
  url
}
