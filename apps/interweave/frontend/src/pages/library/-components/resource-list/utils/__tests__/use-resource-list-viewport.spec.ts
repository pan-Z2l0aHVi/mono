// @vitest-environment jsdom
import type { WindowVirtualizer } from 'virtua/vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'

import type { ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { useResourceListViewport } from '../use-resource-list-viewport'

class MockResizeObserver {
  static instances: MockResizeObserver[] = []
  observe = vi.fn<(target: Element) => void>()
  unobserve = vi.fn<(target: Element) => void>()
  disconnect = vi.fn<() => void>()
  callback: ResizeObserverCallback
  constructor(cb: ResizeObserverCallback) {
    this.callback = cb
    MockResizeObserver.instances.push(this)
  }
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

describe('useResourceListViewport', () => {
  const originalResizeObserver = window.ResizeObserver
  const originalRaf = window.requestAnimationFrame
  const originalCancelRaf = window.cancelAnimationFrame
  const originalScrollTo = window.scrollTo
  const originalInnerHeight = window.innerHeight
  const scrollHeightDescriptor = Object.getOwnPropertyDescriptor(document.documentElement, 'scrollHeight')
  let rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = []
  let nextRafId = 1

  function flushRaf() {
    const batch = rafQueue.splice(0)
    for (const item of batch) {
      item.cb(performance.now())
    }
  }

  beforeEach(() => {
    MockResizeObserver.instances = []
    rafQueue = []
    nextRafId = 1
    window.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver
    window.requestAnimationFrame = vi.fn<(cb: FrameRequestCallback) => number>(cb => {
      const id = nextRafId++
      rafQueue.push({ id, cb })
      return id
    })
    window.cancelAnimationFrame = vi.fn<(id: number) => void>(id => {
      rafQueue = rafQueue.filter(item => item.id !== id)
    })
    window.scrollTo = vi.fn<(options?: ScrollToOptions) => void>() as unknown as typeof window.scrollTo
  })

  afterEach(() => {
    window.ResizeObserver = originalResizeObserver
    window.requestAnimationFrame = originalRaf
    window.cancelAnimationFrame = originalCancelRaf
    window.scrollTo = originalScrollTo
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: originalInnerHeight
    })
    if (scrollHeightDescriptor) {
      Object.defineProperty(document.documentElement, 'scrollHeight', scrollHeightDescriptor)
    } else {
      delete (document.documentElement as { scrollHeight?: unknown }).scrollHeight
    }
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('纯滚动不触发 listSizer 的 getBoundingClientRect 重测，headerHeight 变化与 window resize 会重测并更新落点', async () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 400 })
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 2000
    })

    const rowsRef = ref<HTMLElement | null>(null)
    const listSizerRef = ref<HTMLElement | null>(null)
    const virtualizerRef = ref<InstanceType<typeof WindowVirtualizer> | null>({
      getItemOffset: () => 500,
      getItemSize: () => 64
    } as unknown as InstanceType<typeof WindowVirtualizer>)
    const editingNameKey = ref<string | null>(null)
    const headerHeight = ref(80)
    let api!: ReturnType<typeof useResourceListViewport>

    const Comp = defineComponent({
      setup() {
        api = useResourceListViewport({
          rowsRef,
          listSizerRef,
          virtualizerRef,
          resources: () => [makeResource('r1')],
          editingNameKey: () => editingNameKey.value,
          headerHeight: () => headerHeight.value
        })
        return () => h('div')
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(Comp)
    app.mount(host)

    let currentTop = 120
    const sizer = document.createElement('div')
    const getRectSpy = vi.spyOn(sizer, 'getBoundingClientRect').mockImplementation(() => ({
      top: currentTop,
      left: 0,
      right: 600,
      bottom: currentTop + 500,
      width: 600,
      height: 500,
      x: 0,
      y: currentTop,
      toJSON: () => ({})
    }))

    try {
      listSizerRef.value = sizer
      await nextTick()
      expect(getRectSpy).toHaveBeenCalledTimes(1)

      // 连续触发多次 scroll 并刷完 rAF：不应再触发 getBoundingClientRect
      window.dispatchEvent(new Event('scroll'))
      window.dispatchEvent(new Event('scroll'))
      flushRaf()
      expect(getRectSpy).toHaveBeenCalledTimes(1)

      // 列表上方 header 变高（sizer 尺寸不变、top 下移至 220）：重测一次并更新 scrollIndexIntoView 落点
      currentTop = 220
      headerHeight.value = 180
      await nextTick()
      flushRaf()
      expect(getRectSpy).toHaveBeenCalledTimes(2)
      api.scrollIndexIntoView(0)
      // top = 220 + 500 = 720, bottom = 784, viewport = 400 => scrollTo({ top: 384 })
      expect(window.scrollTo).toHaveBeenCalledWith({ top: 384 })

      // window resize 触发后，刷完 rAF 应重测一次
      window.dispatchEvent(new Event('resize'))
      flushRaf()
      expect(getRectSpy).toHaveBeenCalledTimes(3)
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('仅在存在编辑行时按需绑定 scroll 夹持监听，编辑态滚动会夹持且退出/卸载后立即解绑', async () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 400 })
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 2000
    })

    const rowsRef = ref<HTMLElement | null>(null)
    const listSizerRef = ref<HTMLElement | null>(null)
    const virtualizerRef = ref<InstanceType<typeof WindowVirtualizer> | null>({
      getItemOffset: () => 500,
      getItemSize: () => 64
    } as unknown as InstanceType<typeof WindowVirtualizer>)
    const editingNameKey = ref<string | null>(null)
    const addSpy = vi.spyOn(window, 'addEventListener')
    const removeSpy = vi.spyOn(window, 'removeEventListener')

    const Comp = defineComponent({
      setup() {
        useResourceListViewport({
          rowsRef,
          listSizerRef,
          virtualizerRef,
          resources: () => [makeResource('r1')],
          editingNameKey: () => editingNameKey.value
        })
        return () => h('div')
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(Comp)
    app.mount(host)

    try {
      const scrollAdds = () => addSpy.mock.calls.filter(([type]) => type === 'scroll').length
      const scrollRemoves = () => removeSpy.mock.calls.filter(([type]) => type === 'scroll').length

      // 非编辑态：不注册任何 window scroll 监听
      expect(scrollAdds()).toBe(0)

      // 进入编辑态：按需绑定 1 个 scroll 监听，且越界滚动会触发 window.scrollTo 夹持
      editingNameKey.value = 'r1'
      await nextTick()
      expect(scrollAdds()).toBe(1)
      vi.mocked(window.scrollTo).mockClear()
      window.dispatchEvent(new Event('scroll'))
      expect(window.scrollTo).toHaveBeenCalledTimes(1)

      // 退出编辑态：立即解绑
      editingNameKey.value = null
      await nextTick()
      expect(scrollRemoves()).toBe(1)

      // 再次进入编辑态后直接卸载组件：卸载时也必须解绑 scroll 监听
      editingNameKey.value = 'r1'
      await nextTick()
      expect(scrollAdds()).toBe(2)
      app.unmount()
      expect(scrollRemoves()).toBe(2)
    } finally {
      host.remove()
    }
  })
})
