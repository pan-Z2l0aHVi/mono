export interface ResolveProgressiveImageLayersInput {
  mainSrc: string
  cachedSrc?: string | null
  /** 统一对比口径：Cloudflare transform URL 为 cloudflareWidthTier，后端动态缩略图路由为 sizeTier。 */
  cachedWidth?: number | null
  fitSrc?: string | null
  /** 与 cachedWidth 保持同一对比口径。 */
  fitWidth?: number | null
  cachedFailed?: boolean
  fitFailed?: boolean
}

export interface ProgressiveImageLayers {
  cachedSrc: string | null
  fitSrc: string | null
  mainSrc: string
}

/**
 * 规范化图像 URL 作为去重键：
 * - data: / blob: 直接原样返回（避免 new URL().origin 返回 'null' 产生误判）；
 * - HTTP(S) 与相对 URL 按 origin + pathname + 排序后 searchParams + hash 比较；
 * - 解析失败回退原字符串。
 */
export function normalizeImageCacheKey(url: string): string {
  if (!url) return ''
  if (url.startsWith('data:') || url.startsWith('blob:')) return url
  const base = typeof window !== 'undefined' && window.location?.href ? window.location.href : 'http://local.invalid/'
  try {
    const parsed = new URL(url, base)
    const entries = [...parsed.searchParams.entries()].sort((a, b) => {
      if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1
      return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0
    })
    const sorted = new URLSearchParams(entries).toString()
    return `${parsed.origin}${parsed.pathname}${sorted ? `?${sorted}` : ''}${parsed.hash}`
  } catch {
    return url
  }
}

/**
 * 计算三层渐进叠加图像（cached → fit → main）的有效 URL：
 * - 去重：基于 normalizeImageCacheKey 过滤与上层同义的 URL（渲染仍保留原始 URL）；
 * - 不降级：cachedWidth >= fitWidth（同口径）时跳过 fit；
 * - 失败屏蔽：cachedFailed / fitFailed 分别卸载对应层，避免破图覆盖下层。
 */
export function resolveProgressiveImageLayers(input: ResolveProgressiveImageLayersInput): ProgressiveImageLayers {
  const mainKey = normalizeImageCacheKey(input.mainSrc)

  const rawCached = !input.cachedFailed && input.cachedSrc ? input.cachedSrc : null
  const cachedKey = rawCached ? normalizeImageCacheKey(rawCached) : ''
  const cachedSrc = rawCached && cachedKey !== mainKey ? rawCached : null

  const rawFit = !input.fitFailed && input.fitSrc ? input.fitSrc : null
  const fitKey = rawFit ? normalizeImageCacheKey(rawFit) : ''
  const cachedCoversFit =
    cachedSrc !== null &&
    input.cachedWidth !== null &&
    input.cachedWidth !== undefined &&
    input.fitWidth !== null &&
    input.fitWidth !== undefined &&
    Number.isFinite(input.cachedWidth) &&
    Number.isFinite(input.fitWidth) &&
    input.cachedWidth >= input.fitWidth

  const fitSrc =
    rawFit && fitKey !== mainKey && (!cachedSrc || fitKey !== cachedKey) && !cachedCoversFit ? rawFit : null

  return {
    cachedSrc,
    fitSrc,
    mainSrc: input.mainSrc
  }
}
