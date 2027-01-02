// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, defineComponent, h, nextTick, onBeforeUnmount, onMounted } from 'vue'

import type { ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

const masonryScrollListenerCount = vi.fn<() => void>()

// 模拟真实 virtua/vue WindowMasonry：在 window scroll 时会自行 emit('scroll')。
// 若 GalleryMasonry 同时监听 window scroll 且绑定 @scroll="markScrolling"，单次滚动将触发双次 masonryScroll。
vi.mock('virtua/vue', () => ({
  WindowMasonry: defineComponent({
    name: 'WindowMasonry',
    props: {
      data: { type: Array, default: () => [] },
      lanes: { type: Number, default: 3 },
      gap: { type: Number, default: 16 },
      bufferSize: { type: Number, default: 320 }
    },
    emits: ['scroll'],
    setup(_props, { emit }) {
      const onScroll = () => {
        masonryScrollListenerCount()
        emit('scroll', window.scrollY)
      }
      onMounted(() => window.addEventListener('scroll', onScroll, { passive: true }))
      onBeforeUnmount(() => window.removeEventListener('scroll', onScroll))
      return () => h('div', { 'data-mock-window-masonry': '' })
    }
  })
}))

import GalleryMasonry from '../index.vue'

if (!customElements.get('web-ui-context-menu')) {
  customElements.define(
    'web-ui-context-menu',
    class extends HTMLElement {
      openAt() {}
      close() {}
    }
  )
}

function makeResource(id: string): ResourceView {
  return {
    id,
    title: id,
    note: '',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    sources: [],
    preferred: null,
    tags: [],
    tagNames: [],
    available: true,
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 1024
  }
}

describe('GalleryMasonry 滚动去重与冷却期', () => {
  const clientWidthDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')

  beforeEach(() => {
    vi.useFakeTimers()
    masonryScrollListenerCount.mockReset()
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 900
    })
  })

  afterEach(() => {
    if (clientWidthDescriptor) {
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidthDescriptor)
    } else {
      delete (HTMLElement.prototype as { clientWidth?: unknown }).clientWidth
    }
    vi.useRealTimers()
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('单次 window 滚动只触发一次 masonryScroll，且滚动冷却期 pointer-events-none 行为正常', async () => {
    const onMasonryScroll = vi.fn<() => void>()
    const host = document.createElement('div')
    document.body.append(host)

    const app = createApp({
      render: () =>
        h(GalleryMasonry, {
          resources: [makeResource('r1')],
          cardSize: 'medium',
          selectionMode: false,
          checkedIds: [],
          activeHoverVideoId: null,
          playingAudioId: null,
          audioPlaying: false,
          audioProgress: 0,
          resolveDefaultOpenWith: async () => '',
          resolveDefaultOpenWithIcon: async () => null,
          fileManagerIconUrl: null,
          onMasonryScroll
        })
    })
    app.mount(host)

    try {
      await nextTick()
      // 负向门槛：确认 WindowMasonry 已挂载且自身也监听了 window scroll
      expect(host.querySelector('[data-mock-window-masonry]')).not.toBeNull()
      const container = host.querySelector<HTMLElement>('web-ui-context-menu > div')
      expect(container).not.toBeNull()

      // 确认单次 window 滚动仅派发一次 masonryScroll（不再因 WindowMasonry @scroll 双次触发）
      document.dispatchEvent(new Event('scroll', { bubbles: true }))
      await nextTick()
      expect(masonryScrollListenerCount).toHaveBeenCalledTimes(1)
      expect(onMasonryScroll).toHaveBeenCalledTimes(1)
      expect(container!.classList.contains('pointer-events-none')).toBe(true)

      // 冷却期（150ms）结束后恢复 pointer-events
      vi.advanceTimersByTime(150)
      await nextTick()
      expect(container!.classList.contains('pointer-events-none')).toBe(false)
    } finally {
      app.unmount()
      host.remove()
    }
  })
})
