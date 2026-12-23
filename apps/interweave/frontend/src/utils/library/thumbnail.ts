import { buildCloudflareImageUrl, isCloudflareImageTransformUrl } from '@greypan/web-ui/cloudflare-image-url'

// 缩略图的最长边与 JPEG 质量。与 Go 侧 assets 包的 defaultThumbnailSize / thumbnailJPEGQuality
// 保持同一档：前端机会性回填的捕获图和后端生成的缩略图在视觉上应当一致。
export const THUMBNAIL_MAX_EDGE = 320
export const THUMBNAIL_JPEG_QUALITY = 0.82
export const INTERWEAVE_CDN_ORIGIN = 'https://cdn.greypan.com'

/** 后端动态压缩图预设分桶档位（物理像素最长边，升序）。 */
export const THUMBNAIL_SIZE_TIERS = [160, 320, 640, 960, 1280] as const
export const DEFAULT_THUMBNAIL_SIZE = 320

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
  const query = queryIndex >= 0 ? base.slice(queryIndex + 1) : ''
  const parts = query ? query.split('&') : []
  let replaced = false
  const nextParts = parts.map(part => {
    const separator = part.indexOf('=')
    const rawKey = separator >= 0 ? part.slice(0, separator) : part
    let decodedKey = rawKey
    try {
      decodedKey = decodeURIComponent(rawKey)
    } catch {
      // 保留非法编码键原样，避免破坏既有 query 语义。
    }
    if (decodedKey !== key) return part
    replaced = true
    return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`
  })
  if (!replaced) {
    nextParts.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
  }
  return `${path}${nextParts.length ? `?${nextParts.join('&')}` : ''}${hash}`
}

/**
 * 根据 CSS 宽高与设备像素比选择后端缩略图档位（160 / 320 / 640 / 960 / 1280）。
 * 非正尺寸回退默认 320；降档时要求物理像素低于目标档位上限至少 8% 且至少 16px，防止边界振荡。
 */
export function selectThumbnailSizeTier(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  currentTier?: number
): number {
  const w = Math.round(cssWidth)
  const h = Math.round(cssHeight)
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return currentTier ?? DEFAULT_THUMBNAIL_SIZE
  }
  const effectiveDpr = Number.isFinite(dpr) && dpr > 0 ? Math.max(1, dpr) : 1
  const physicalEdge = Math.max(w, h) * effectiveDpr

  let targetTier: number = THUMBNAIL_SIZE_TIERS[THUMBNAIL_SIZE_TIERS.length - 1]
  for (const tier of THUMBNAIL_SIZE_TIERS) {
    if (physicalEdge <= tier) {
      targetTier = tier
      break
    }
  }

  if (currentTier !== undefined && targetTier < currentTier) {
    for (const candidate of THUMBNAIL_SIZE_TIERS) {
      if (candidate < targetTier) continue
      if (candidate >= currentTier) return currentTier
      if (physicalEdge <= candidate * 0.92 && candidate - physicalEdge >= 16) {
        return candidate
      }
    }
    return currentTier
  }
  return targetTier
}

function isBackendThumbnailPath(pathname: string): boolean {
  return pathname.startsWith('/resource-thumbnail/') || pathname.startsWith('/pending-resource-thumbnail/')
}

/**
 * 严格判断是否为后端可写缩略图路由，避免把 Cloudflare Images、R2 或任意外部地址
 * 误当成 HEAD/POST 回填目标。
 */
export function isWritableBackendThumbnailUrl(url: string | null | undefined): boolean {
  if (!url) return false
  if (url.startsWith('/') && !url.startsWith('//')) {
    try {
      const parsed = new URL(url, 'http://local.invalid')
      return parsed.origin === 'http://local.invalid' && isBackendThumbnailPath(parsed.pathname)
    } catch {
      return false
    }
  }
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
  const pageOrigin = typeof window !== 'undefined' ? window.location?.origin : ''
  if (pageOrigin && parsed.origin === pageOrigin && isBackendThumbnailPath(parsed.pathname)) {
    return true
  }
  const isLoopback = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsed.hostname)
  return isLoopback && /^\/s\/[^/]+\/(?:resource-thumbnail|pending-resource-thumbnail)\//.test(parsed.pathname)
}

export function isBackendThumbnailUrl(url: string | null | undefined): boolean {
  return isWritableBackendThumbnailUrl(url)
}

/**
 * 为后端缩略图 URL 按档位和可选版本号构造请求地址：
 * - 非后端缩略图路由（如 data:、blob:、外部直链）原样透传；
 * - 默认 320 档位省略 size 参数，保持与既有无参 URL、单测断言及浏览器缓存 100% 兼容。
 */
export function buildAdaptiveThumbnailUrl(
  baseUrl: string | null | undefined,
  sizeTier: number,
  version?: number,
  cloudflareWidth?: number,
  origin = INTERWEAVE_CDN_ORIGIN
): string | null {
  if (!baseUrl) return null
  if (isCloudflareImageTransformUrl(baseUrl, origin)) {
    const displayWidth =
      cloudflareWidth !== undefined && Number.isFinite(cloudflareWidth) && cloudflareWidth > 0
        ? cloudflareWidth
        : Number.isFinite(sizeTier) && sizeTier > 0
          ? sizeTier
          : DEFAULT_THUMBNAIL_SIZE
    let result =
      buildCloudflareImageUrl(baseUrl, {
        origin,
        width: displayWidth,
        quality: 95,
        format: 'webp'
      }) ?? baseUrl
    if (version !== undefined && version > 0) {
      result = appendQueryParam(result, 'v', String(version))
    }
    return result
  }
  if (!isBackendThumbnailUrl(baseUrl)) {
    return baseUrl
  }
  let result = baseUrl
  if (sizeTier > 0 && sizeTier !== DEFAULT_THUMBNAIL_SIZE) {
    result = appendQueryParam(result, 'size', String(sizeTier))
  }
  if (version !== undefined && version > 0) {
    result = appendQueryParam(result, 'v', String(version))
  }
  return result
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
