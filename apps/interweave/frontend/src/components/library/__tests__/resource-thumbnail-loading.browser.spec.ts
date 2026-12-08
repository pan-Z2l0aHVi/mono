import '../../../assets/global.css'
import '@greypan/web-ui'

import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { cdp } from 'vite-plus/test/browser-playwright/context'
import { createApp, h, nextTick } from 'vue'

import { query } from '@/__tests__/test-utils'
import type { ResourceSourceView } from '@/stores/library'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ResourceThumbnail from '../ResourceThumbnail.vue'
import { resetThumbnailState } from '../thumbnailState'

const PENDING_MEDIA_PREFIX = '/__test-pending-media'

interface CdpSession {
  send: (method: string, params?: Record<string, unknown>) => Promise<unknown>
}

async function enablePendingMediaIntercept(): Promise<void> {
  const session = fromAny<CdpSession, unknown>(cdp())
  // 通过 CDP Fetch 拦截同源测试路径并保持请求挂起，避免外网依赖或 404 快速失败提前卸载 spinner。
  await session.send('Fetch.enable', {
    patterns: [{ urlPattern: `*${PENDING_MEDIA_PREFIX}*` }]
  })
}

async function disablePendingMediaIntercept(): Promise<void> {
  const session = fromAny<CdpSession, unknown>(cdp())
  await session.send('Fetch.disable')
}

function makeUrlSource(overrides: Partial<ResourceSourceView> = {}): ResourceSourceView {
  return {
    id: 'loading-source',
    type: 'url',
    location: `${PENDING_MEDIA_PREFIX}/media`,
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: null,
    thumbnailUrl: null,
    metadata: null,
    ...overrides
  }
}

function mountThumbnail(props: InstanceType<typeof ResourceThumbnail>['$props']) {
  const host = document.createElement('div')
  host.style.padding = '24px'
  host.style.pointerEvents = 'none'
  document.body.append(host)
  const app = createApp({
    render: () => h(ResourceThumbnail, props)
  })
  app.mount(host)
  return {
    host,
    unmount() {
      app.unmount()
      host.remove()
    }
  }
}

function measureLoadingAlignment(host: HTMLElement) {
  const box = query<HTMLElement>(host, ':scope > div > div')
  const icon = query<HTMLElement>(host, 'web-ui-icon')
  const spinner = query<HTMLElement>(host, 'web-ui-spinner')

  const boxRect = box.getBoundingClientRect()
  const iconRect = icon.getBoundingClientRect()
  const spinnerRect = spinner.getBoundingClientRect()

  const boxCenterX = boxRect.left + boxRect.width / 2
  const boxCenterY = boxRect.top + boxRect.height / 2

  return {
    iconDx: Math.abs(iconRect.left + iconRect.width / 2 - boxCenterX),
    iconDy: Math.abs(iconRect.top + iconRect.height / 2 - boxCenterY),
    spinnerDx: Math.abs(spinnerRect.left + spinnerRect.width / 2 - boxCenterX),
    spinnerDy: Math.abs(spinnerRect.top + spinnerRect.height / 2 - boxCenterY),
    iconOverflowBottom: iconRect.bottom - boxRect.bottom
  }
}

describe('ResourceThumbnail 加载态布局（真实浏览器）', () => {
  beforeEach(async () => {
    await enablePendingMediaIntercept()
    vi.useFakeTimers()
  })

  afterEach(async () => {
    vi.useRealTimers()
    resetThumbnailState()
    document.body.innerHTML = ''
    await disablePendingMediaIntercept()
  })

  it('缩略图加载中时占位图标与 spinner 均严格居中且不互相挤压偏移', async () => {
    const source = makeUrlSource({
      id: 'loading-video-1',
      location: `${PENDING_MEDIA_PREFIX}/slow-video.mp4`,
      thumbnailUrl: `${PENDING_MEDIA_PREFIX}/resource-thumbnail/loading-video-1`
    })
    const mounted = mountThumbnail({
      kind: ResourceKind.ResourceKindVideo,
      source,
      mediaUrl: null,
      thumbnailUrl: source.thumbnailUrl
    })

    try {
      // 推进超过 250ms 防闪烁延时，使 fallback icon 与 spinner 同时呈现
      vi.advanceTimersByTime(260)
      await nextTick()
      const alignment = measureLoadingAlignment(mounted.host)
      expect(
        Math.max(alignment.iconDx, alignment.iconDy, alignment.spinnerDx, alignment.spinnerDy)
      ).toBeLessThanOrEqual(1)
      expect(alignment.iconOverflowBottom).toBeLessThanOrEqual(0.5)
    } finally {
      mounted.unmount()
    }
  })

  it('图片兜底加载中时占位图标与 spinner 同样严格居中且不被 <img> 挤压偏移', async () => {
    const source = makeUrlSource({
      id: 'loading-image-fallback-1',
      location: `${PENDING_MEDIA_PREFIX}/slow-image.jpg`
    })
    const mounted = mountThumbnail({
      kind: ResourceKind.ResourceKindImage,
      source,
      mediaUrl: null,
      thumbnailUrl: null
    })

    try {
      vi.advanceTimersByTime(260)
      await nextTick()
      const alignment = measureLoadingAlignment(mounted.host)
      expect(
        Math.max(alignment.iconDx, alignment.iconDy, alignment.spinnerDx, alignment.spinnerDy)
      ).toBeLessThanOrEqual(1)
      expect(alignment.iconOverflowBottom).toBeLessThanOrEqual(0.5)
    } finally {
      mounted.unmount()
    }
  })
})
