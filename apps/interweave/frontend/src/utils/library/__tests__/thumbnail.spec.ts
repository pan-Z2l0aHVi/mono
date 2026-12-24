import { describe, expect, it } from 'vite-plus/test'

import {
  appendQueryParam,
  buildAdaptiveThumbnailUrl,
  isBlackFrame,
  isCrossOriginMediaUrl,
  isWritableBackendThumbnailUrl,
  redactSessionMediaUrl,
  selectThumbnailSizeTier
} from '../thumbnail'

describe('resource thumbnail utilities', () => {
  it('识别透明与全黑像素，但保留非黑帧', () => {
    expect(isBlackFrame(new Uint8ClampedArray([0, 0, 0, 0]))).toBe(true)
    expect(isBlackFrame(new Uint8ClampedArray([2, 2, 2, 255, 1, 1, 1, 255]))).toBe(true)
    expect(isBlackFrame(new Uint8ClampedArray([40, 80, 120, 255]))).toBe(false)
  })

  it('准确区分同源相对路径与跨源本地媒体服务 URL，并脱敏会话令牌', () => {
    expect(isCrossOriginMediaUrl('/resource-media/s1')).toBe(false)
    expect(isCrossOriginMediaUrl('blob:http://localhost/abc')).toBe(false)
    expect(isCrossOriginMediaUrl('data:image/jpeg;base64,AA==')).toBe(false)
    expect(isCrossOriginMediaUrl('http://127.0.0.1:45678/s/secret-token/resource-media/s1')).toBe(true)
    expect(redactSessionMediaUrl('http://127.0.0.1:45678/s/secret-token/resource-media/s1')).toBe(
      'http://127.0.0.1:45678/s/[REDACTED]/resource-media/s1'
    )
  })

  it('appendQueryParam 安全附加或覆盖查询参数并保留 hash', () => {
    expect(appendQueryParam('/resource-thumbnail/s1', 'v', '1')).toBe('/resource-thumbnail/s1?v=1')
    expect(appendQueryParam('/resource-thumbnail/s1?foo=bar&v=1#top', 'v', '2')).toBe(
      '/resource-thumbnail/s1?foo=bar&v=2#top'
    )
    expect(appendQueryParam('/resource-thumbnail/s1?foo=bar&keep=1#top', 'v', '2')).toBe(
      '/resource-thumbnail/s1?foo=bar&keep=1&v=2#top'
    )
    expect(appendQueryParam('http://127.0.0.1:45678/s/tok/resource-thumbnail/s1', 'v', '3')).toBe(
      'http://127.0.0.1:45678/s/tok/resource-thumbnail/s1?v=3'
    )
  })

  it('selectThumbnailSizeTier 正确按宽高、DPR 分桶并包含降档迟滞', () => {
    expect(selectThumbnailSizeTier(0, 0, 1)).toBe(320)
    expect(selectThumbnailSizeTier(40, 40, 1)).toBe(80)
    expect(selectThumbnailSizeTier(40, 40, 2)).toBe(80)
    expect(selectThumbnailSizeTier(41, 41, 2)).toBe(160)
    expect(selectThumbnailSizeTier(96, 96, 2)).toBe(320)
    expect(selectThumbnailSizeTier(340, 200, 2)).toBe(960)
    expect(selectThumbnailSizeTier(800, 800, 2)).toBe(1280)
    // 降档迟滞：当前 640 档位，物理像素 318px（接近 320 边界）不立即降档
    expect(selectThumbnailSizeTier(318, 200, 1, 640)).toBe(640)
    // 物理像素降到 280px（低于 320*0.92=294.4 且差 >=16px）才降到 320
    expect(selectThumbnailSizeTier(280, 200, 1, 640)).toBe(320)
    // 跨 >=2 档降档时，若目标 320 未过迟滞阈值但 640 满足，则阶梯降到 640 而非卡在 960
    expect(selectThumbnailSizeTier(310, 200, 1, 960)).toBe(640)
    // 浮点 epsilon 边界：略高于整数档位上限的浮点乘积仍留在当前档位
    expect(selectThumbnailSizeTier(320, 200, 1 + 1e-10)).toBe(320)
    // 非预设 currentTier 不触发滞后降档，直接收敛到目标档位
    expect(selectThumbnailSizeTier(318, 200, 1, 500)).toBe(320)
  })

  it('buildAdaptiveThumbnailUrl 兼容默认 320 省略参数并仅对后端缩略图路由生效', () => {
    expect(buildAdaptiveThumbnailUrl(null, 640)).toBeNull()
    expect(buildAdaptiveThumbnailUrl('data:image/png;base64,AA==', 640, 1)).toBe('data:image/png;base64,AA==')
    expect(buildAdaptiveThumbnailUrl('https://cdn.example.com/pic.jpg?token=abc', 640, 1)).toBe(
      'https://cdn.example.com/pic.jpg?token=abc'
    )
    expect(buildAdaptiveThumbnailUrl('/resource-thumbnail/s1', 320)).toBe('/resource-thumbnail/s1')
    expect(buildAdaptiveThumbnailUrl('/resource-thumbnail/s1', 320, 2)).toBe('/resource-thumbnail/s1?v=2')
    expect(buildAdaptiveThumbnailUrl('/resource-thumbnail/s1', 640)).toBe('/resource-thumbnail/s1?size=640')
    expect(buildAdaptiveThumbnailUrl('/pending-resource-thumbnail/tok', 960, 1)).toBe(
      '/pending-resource-thumbnail/tok?size=960&v=1'
    )
    expect(buildAdaptiveThumbnailUrl('http://127.0.0.1:45678/s/tok/resource-thumbnail/s1', 1280, 3)).toBe(
      'http://127.0.0.1:45678/s/tok/resource-thumbnail/s1?size=1280&v=3'
    )
  })

  it('buildAdaptiveThumbnailUrl 按物理宽度重建 Cloudflare Images URL 并保留版本参数', () => {
    const cf = 'https://cdn.greypan.com/cdn-cgi/image/width=480,quality=82,format=webp/interweave/samples/a.webp'
    expect(buildAdaptiveThumbnailUrl(cf, 960, undefined, 800)).toBe(
      'https://cdn.greypan.com/cdn-cgi/image/width=800,quality=95,format=webp/interweave/samples/a.webp'
    )
    expect(buildAdaptiveThumbnailUrl(cf, 960, 4, 800)).toBe(
      'https://cdn.greypan.com/cdn-cgi/image/width=800,quality=95,format=webp/interweave/samples/a.webp?v=4'
    )
    expect(buildAdaptiveThumbnailUrl(cf, 320, undefined, 0)).toBe(
      'https://cdn.greypan.com/cdn-cgi/image/width=320,quality=95,format=webp/interweave/samples/a.webp'
    )
    expect(buildAdaptiveThumbnailUrl(cf, 960, undefined, 0)).toBe(
      'https://cdn.greypan.com/cdn-cgi/image/width=960,quality=95,format=webp/interweave/samples/a.webp'
    )
    expect(buildAdaptiveThumbnailUrl(cf, 0, undefined, 0)).toBe(
      'https://cdn.greypan.com/cdn-cgi/image/width=320,quality=95,format=webp/interweave/samples/a.webp'
    )
    expect(
      buildAdaptiveThumbnailUrl(
        'https://cdn.greypan.com.evil.test/cdn-cgi/image/width=480,quality=82,format=webp/interweave/samples/a.webp',
        960,
        undefined,
        800
      )
    ).toBe('https://cdn.greypan.com.evil.test/cdn-cgi/image/width=480,quality=82,format=webp/interweave/samples/a.webp')
  })

  it('isWritableBackendThumbnailUrl 只允许真实后端可写缩略图路径', () => {
    expect(isWritableBackendThumbnailUrl('/resource-thumbnail/s1')).toBe(true)
    expect(isWritableBackendThumbnailUrl('/pending-resource-thumbnail/tok?size=320#x')).toBe(true)
    expect(isWritableBackendThumbnailUrl('http://127.0.0.1:45678/s/tok/resource-thumbnail/s1')).toBe(true)
    expect(
      isWritableBackendThumbnailUrl(
        'https://cdn.greypan.com/cdn-cgi/image/width=800,quality=95,format=webp/resource-thumbnail/a.webp'
      )
    ).toBe(false)
    expect(isWritableBackendThumbnailUrl('https://evil.example/resource-thumbnail/s1')).toBe(false)
    expect(isWritableBackendThumbnailUrl('//evil.example/resource-thumbnail/s1')).toBe(false)
    expect(isWritableBackendThumbnailUrl('/\\evil.example/resource-thumbnail/s1')).toBe(false)
    expect(isWritableBackendThumbnailUrl('/\t/evil.example/resource-thumbnail/s1')).toBe(false)
    expect(isWritableBackendThumbnailUrl('/other/resource-thumbnail/s1')).toBe(false)
    expect(isWritableBackendThumbnailUrl('data:image/png;base64,AA==')).toBe(false)
  })
})
