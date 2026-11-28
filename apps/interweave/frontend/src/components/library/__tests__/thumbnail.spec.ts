import { describe, expect, it } from 'vite-plus/test'

import { appendQueryParam, isBlackFrame, isCrossOriginMediaUrl, redactSessionMediaUrl } from '../thumbnail'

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
    expect(appendQueryParam('http://127.0.0.1:45678/s/tok/resource-thumbnail/s1', 'v', '3')).toBe(
      'http://127.0.0.1:45678/s/tok/resource-thumbnail/s1?v=3'
    )
  })
})
