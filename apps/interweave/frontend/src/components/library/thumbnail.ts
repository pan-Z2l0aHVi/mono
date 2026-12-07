// 缩略图的最长边与 JPEG 质量。与 Go 侧 media 包的 thumbnailMaxEdge / thumbnailJPEGQuality
// 保持同一档：前端机会性回填的捕获图和后端生成的缩略图在视觉上应当一致。
export const THUMBNAIL_MAX_EDGE = 320
export const THUMBNAIL_JPEG_QUALITY = 0.82

/** 黑帧采样画布边长：32×32 足以判定平均亮度，避免在原尺寸画布上频繁 getImageData。 */
export const SAMPLE_CANVAS_EDGE = 32

export function isBlackFrame(pixels: Uint8ClampedArray, threshold = 2) {
  if (pixels.length < 4) return true

  const pixelCount = Math.floor(pixels.length / 4)
  const step = Math.max(1, Math.floor(pixelCount / 32))
  let samples = 0
  let luminance = 0
  for (let pixel = 0; pixel < pixelCount; pixel += step) {
    const offset = pixel * 4
    if (pixels[offset + 3] === 0) continue
    samples++
    luminance += pixels[offset] * 0.2126 + pixels[offset + 1] * 0.7152 + pixels[offset + 2] * 0.0722
  }
  return samples === 0 || luminance / samples <= threshold
}

/** 将画布异步编码为 JPEG Blob；受限环境（如 jsdom）下安全返回 null。 */
export function canvasToJpegBlob(canvas: HTMLCanvasElement, quality = THUMBNAIL_JPEG_QUALITY): Promise<Blob | null> {
  if (typeof canvas.toBlob !== 'function') return Promise.resolve(null)
  return new Promise(resolve => {
    try {
      canvas.toBlob(blob => resolve(blob), 'image/jpeg', quality)
    } catch {
      resolve(null)
    }
  })
}

/**
 * 为相对路径或绝对 URL 安全附加/覆盖查询参数，保留已有参数与 hash。
 * 用于回填成功后给缩略图地址附加 `?v=<version>` 以穿透浏览器缓存。
 */
export function appendQueryParam(url: string, key: string, value: string): string {
  const hashIndex = url.indexOf('#')
  const base = hashIndex >= 0 ? url.slice(0, hashIndex) : url
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : ''
  const queryIndex = base.indexOf('?')
  const path = queryIndex >= 0 ? base.slice(0, queryIndex) : base
  const params = new URLSearchParams(queryIndex >= 0 ? base.slice(queryIndex + 1) : '')
  params.set(key, value)
  return `${path}?${params.toString()}${hash}`
}

/**
 * 判断媒体 URL 是否跨源（例如 Windows 本地媒体服务 http://127.0.0.1:<port>/s/...）。
 * 同源相对路径、data: 和 blob: 不需要设置 crossOrigin="anonymous"。
 */
export function isCrossOriginMediaUrl(url: string | null | undefined): boolean {
  if (!url) return false
  if (url.startsWith('/') || url.startsWith('blob:') || url.startsWith('data:')) return false
  if (typeof window === 'undefined' || !window.location?.origin) return false
  try {
    const parsed = new URL(url, window.location.origin)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    return parsed.origin !== window.location.origin
  } catch {
    return false
  }
}

/** 脱敏本地媒体服务 URL 中的会话令牌，避免写入日志或报错信息。 */
export function redactSessionMediaUrl(url: string | null | undefined): string {
  if (!url) return ''
  return url.replace(/\/s\/[^/]+\//, '/s/[REDACTED]/')
}

/**
 * 为远程视频封面兜底 URL 附加 `#t=0.1` 片段（若尚未携带 hash），
 * 促使 WebKit / Chromium 在 `preload="metadata"` 下解码并绘制首帧画面而非空白黑屏。
 */
export function appendVideoPosterFragment(url: string): string {
  return url.includes('#') ? url : `${url}#t=0.1`
}
