// @vitest-environment jsdom
import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { defineComponent, h, nextTick, ref, createApp } from 'vue'

import { resetAdaptiveThumbnailGlobalsForTest, useAdaptiveThumbnailUrl } from '../use-adaptive-thumbnail-url'

class MockResizeObserver {
  static instances: MockResizeObserver[] = []
  callback: ResizeObserverCallback
  observed = new Set<Element>()

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
    MockResizeObserver.instances.push(this)
  }

  observe(target: Element) {
    this.observed.add(target)
  }

  unobserve(target: Element) {
    this.observed.delete(target)
  }

  disconnect() {
    this.observed.clear()
  }

  trigger(target: Element, width: number, height: number) {
    this.callback(
      [
        {
          target,
          contentRect: fromPartial<DOMRectReadOnly>({ width, height }),
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: []
        }
      ],
      fromAny<ResizeObserver, unknown>(this)
    )
  }
}

describe('useAdaptiveThumbnailUrl', () => {
  const origResizeObserver = window.ResizeObserver
  const origDevicePixelRatio = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio')

  beforeEach(() => {
    vi.useFakeTimers()
    MockResizeObserver.instances = []
    Object.defineProperty(window, 'ResizeObserver', {
      configurable: true,
      value: MockResizeObserver
    })
    Object.defineProperty(window, 'devicePixelRatio', {
      configurable: true,
      value: 1
    })
    resetAdaptiveThumbnailGlobalsForTest()
  })

  afterEach(() => {
    resetAdaptiveThumbnailGlobalsForTest()
    Object.defineProperty(window, 'ResizeObserver', {
      configurable: true,
      value: origResizeObserver
    })
    if (origDevicePixelRatio) {
      Object.defineProperty(window, 'devicePixelRatio', origDevicePixelRatio)
    } else {
      Reflect.deleteProperty(window, 'devicePixelRatio')
    }
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('支持 ResizeObserver 忽略 0x0、防抖升档、双槽位晋升以及新档失败保留旧图', async () => {
    let api!: ReturnType<typeof useAdaptiveThumbnailUrl>
    const Comp = defineComponent({
      setup() {
        const elRef = ref<HTMLElement | null>(null)
        api = useAdaptiveThumbnailUrl({
          targetRef: elRef,
          baseUrl: '/resource-thumbnail/src-1',
          fallbackWidth: 200,
          fallbackHeight: 200,
          debounceMs: 150
        })
        return () => h('div', { ref: elRef })
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(Comp)
    app.mount(host)
    await nextTick()

    try {
      // 1. 初始 200px -> 默认 320 省略 size 参数
      expect(api.activeSlot.value).toBe(0)
      expect(api.slots.value[0].src).toBe('/resource-thumbnail/src-1')

      // 模拟首图加载成功
      api.onSlotLoad(0)
      expect(api.isReady.value).toBe(true)

      const ro = MockResizeObserver.instances[0]
      const targetEl = host.firstElementChild as Element
      expect(ro.observed.has(targetEl)).toBe(true)

      // 2. 隐藏态 0x0 回调应被忽略
      ro.trigger(targetEl, 0, 0)
      vi.advanceTimersByTime(200)
      await nextTick()
      expect(api.sizeTier.value).toBe(320)
      expect(api.pendingSlot.value).toBeNull()

      // 3. 容器放大到 500x400 -> 防抖后触发升档 640，写入过渡槽位 1，旧槽位 0 保持不变
      ro.trigger(targetEl, 500, 400)
      expect(api.sizeTier.value).toBe(320)
      vi.advanceTimersByTime(150)
      await nextTick()
      expect(api.sizeTier.value).toBe(640)
      expect(api.pendingSlot.value).toBe(1)
      expect(api.slots.value[0].src).toBe('/resource-thumbnail/src-1')
      expect(api.slots.value[1].src).toBe('/resource-thumbnail/src-1?size=640')

      // 4. 新档 640 加载成功 -> 槽位 1 晋升为 activeSlot，旧槽位 0 清空
      api.onSlotLoad(1)
      expect(api.activeSlot.value).toBe(1)
      expect(api.pendingSlot.value).toBeNull()
      expect(api.slots.value[0].src).toBeNull()
      expect(api.activeSrc.value).toBe('/resource-thumbnail/src-1?size=640')

      // 5. 再放大到 800x600 -> 960 档，若 960 加载失败则丢弃过渡槽位，保留已展示的 640 图
      ro.trigger(targetEl, 800, 600)
      vi.advanceTimersByTime(150)
      await nextTick()
      expect(api.pendingSlot.value).toBe(0)
      api.onSlotError(0)
      expect(api.pendingSlot.value).toBeNull()
      expect(api.activeSlot.value).toBe(1)
      expect(api.activeSrc.value).toBe('/resource-thumbnail/src-1?size=640')
      expect(api.failed.value).toBe(false)
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('首次加载失败后切档仍允许重新尝试而不永久锁死', async () => {
    let api!: ReturnType<typeof useAdaptiveThumbnailUrl>
    const hintW = ref(200)
    const Comp = defineComponent({
      setup() {
        const elRef = ref<HTMLElement | null>(null)
        api = useAdaptiveThumbnailUrl({
          targetRef: elRef,
          baseUrl: '/resource-thumbnail/src-retry',
          fallbackWidth: hintW,
          fallbackHeight: 200,
          debounceMs: 100
        })
        return () => h('div', { ref: elRef })
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(Comp)
    app.mount(host)
    await nextTick()

    try {
      api.onSlotError(0)
      expect(api.failed.value).toBe(true)

      hintW.value = 500
      await nextTick()
      expect(api.failed.value).toBe(false)
      expect(api.activeSrc.value).toBe('/resource-thumbnail/src-retry?size=640')
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('syncCachedComplete waits for img.decode() on non-active tier-swap slot', async () => {
    const targetRef = ref<HTMLElement | null>(null)
    const width = ref(200)
    const height = ref(150)
    const { slots, activeSlot, onSlotLoad, syncCachedComplete } = useAdaptiveThumbnailUrl({
      targetRef,
      baseUrl: () => '/resource-thumbnail/src-cache-decode',
      fallbackWidth: width,
      fallbackHeight: height
    })
    onSlotLoad(activeSlot.value)
    const prevActive = activeSlot.value

    width.value = 900
    height.value = 600
    await nextTick()
    const nextSlot: 0 | 1 = prevActive === 0 ? 1 : 0
    const nextSrc = slots.value[nextSlot].src!

    let resolveDecode!: () => void
    const decodePromise = new Promise<void>(resolve => {
      resolveDecode = resolve
    })
    const fakeImg = fromPartial<HTMLImageElement>({
      getAttribute: (name: string) => (name === 'src' ? nextSrc : null),
      complete: true,
      naturalWidth: 960,
      decode: () => decodePromise
    })

    syncCachedComplete(fakeImg, nextSlot)
    expect(activeSlot.value).toBe(prevActive)

    resolveDecode()
    await decodePromise
    await nextTick()
    expect(activeSlot.value).toBe(nextSlot)
  })

  it('按容器宽度乘 DPR 选择 Cloudflare 物理档位并支持 object-cover 源图比例与源尺寸补全', async () => {
    Object.defineProperty(window, 'devicePixelRatio', {
      configurable: true,
      value: 2
    })
    resetAdaptiveThumbnailGlobalsForTest()
    const cf = 'https://cdn.greypan.com/cdn-cgi/image/width=480,quality=95,format=webp/interweave/samples/a.webp'
    const targetRef = ref<HTMLElement | null>(null)
    const api = useAdaptiveThumbnailUrl({
      targetRef,
      baseUrl: cf,
      fallbackWidth: 400,
      fallbackHeight: 300,
      objectFit: 'contain'
    })
    expect(api.cloudflareWidthTier.value).toBe(800)
    expect(api.targetUrl.value).toBe(
      'https://cdn.greypan.com/cdn-cgi/image/width=800,quality=95,format=webp/interweave/samples/a.webp'
    )

    const sourceWidth = ref(400)
    const sourceHeight = ref(400)
    const cover = useAdaptiveThumbnailUrl({
      targetRef,
      baseUrl: cf,
      fallbackWidth: 50,
      fallbackHeight: 50,
      objectFit: 'cover',
      sourceWidth,
      sourceHeight
    })
    expect(cover.cloudflareWidthTier.value).toBe(160)
    sourceWidth.value = 800
    sourceHeight.value = 400
    await nextTick()
    expect(cover.cloudflareWidthTier.value).toBe(240)
    expect(cover.targetUrl.value).toContain('/width=240,quality=95,format=webp/')
  })

  it('Cloudflare 档位在连续 resize 中防抖，并按迟滞降档', async () => {
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 })
    resetAdaptiveThumbnailGlobalsForTest()
    const cf = 'https://cdn.greypan.com/cdn-cgi/image/width=480,quality=95,format=webp/interweave/samples/a.webp'
    let api!: ReturnType<typeof useAdaptiveThumbnailUrl>
    const Comp = defineComponent({
      setup() {
        const elRef = ref<HTMLElement | null>(null)
        api = useAdaptiveThumbnailUrl({
          targetRef: elRef,
          baseUrl: cf,
          fallbackWidth: 50,
          fallbackHeight: 50,
          objectFit: 'cover',
          sourceWidth: 800,
          sourceHeight: 400,
          debounceMs: 150
        })
        return () => h('div', { ref: elRef })
      }
    })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(Comp)
    app.mount(host)
    await nextTick()
    try {
      expect(api.cloudflareWidthTier.value).toBe(240)
      const ro = MockResizeObserver.instances[0]!
      const targetEl = host.firstElementChild as Element

      ro.trigger(targetEl, 300, 300)
      ro.trigger(targetEl, 500, 500)
      ro.trigger(targetEl, 400, 400)
      expect(api.cloudflareWidthTier.value).toBe(240)
      vi.advanceTimersByTime(150)
      await nextTick()
      expect(api.cloudflareWidthTier.value).toBe(1600)
      expect(api.targetUrl.value).toContain('/width=1600,quality=95,format=webp/')

      ro.trigger(targetEl, 200, 200)
      vi.advanceTimersByTime(150)
      await nextTick()
      expect(api.cloudflareWidthTier.value).toBe(960)

      ro.trigger(targetEl, 190, 190)
      vi.advanceTimersByTime(150)
      await nextTick()
      expect(api.cloudflareWidthTier.value).toBe(960)

      ro.trigger(targetEl, 140, 140)
      vi.advanceTimersByTime(150)
      await nextTick()
      expect(api.cloudflareWidthTier.value).toBe(640)
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('暴露 effectiveSize 并在 targetRef 切换时立即同步新容器尺寸或回退到 fallback', async () => {
    let api!: ReturnType<typeof useAdaptiveThumbnailUrl>
    const elRef = ref<HTMLElement | null>(null)
    const fallbackW = ref(200)
    const fallbackH = ref(160)

    const Comp = defineComponent({
      setup() {
        api = useAdaptiveThumbnailUrl({
          targetRef: elRef,
          baseUrl: '/resource-thumbnail/src-effective',
          fallbackWidth: fallbackW,
          fallbackHeight: fallbackH,
          debounceMs: 100
        })
        return () => h('div')
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(Comp)
    app.mount(host)

    const firstEl = document.createElement('div')
    const secondEl = document.createElement('div')
    const thirdEl = document.createElement('div')
    Object.defineProperty(secondEl, 'clientWidth', { configurable: true, value: 360 })
    Object.defineProperty(secondEl, 'clientHeight', { configurable: true, value: 480 })
    host.append(firstEl, secondEl, thirdEl)

    try {
      // 1. 未测量前使用 fallback 尺寸
      expect(api.effectiveSize.value).toEqual({ width: 200, height: 160 })

      // 2. 绑定 firstEl 并通过 ResizeObserver 上报新尺寸
      elRef.value = firstEl
      await nextTick()
      const ro = MockResizeObserver.instances[0]!
      ro.trigger(firstEl, 320, 240)
      vi.advanceTimersByTime(100)
      await nextTick()
      expect(api.effectiveSize.value).toEqual({ width: 320, height: 240 })

      // 3. 切换到已布局的 secondEl：立即同步新元素 clientWidth/clientHeight，不残留旧尺寸
      elRef.value = secondEl
      await nextTick()
      expect(api.effectiveSize.value).toEqual({ width: 360, height: 480 })

      // 4. 切换到未布局（0x0）的 thirdEl：清空旧测量值并回退到当前 fallback
      fallbackW.value = 260
      fallbackH.value = 200
      elRef.value = thirdEl
      await nextTick()
      expect(api.effectiveSize.value).toEqual({ width: 260, height: 200 })
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('observeResize: false 时不注册 ResizeObserver 也不读 DOM 尺寸，且档位与 URL 一致', async () => {
    let api!: ReturnType<typeof useAdaptiveThumbnailUrl>
    const elRef = ref<HTMLElement | null>(null)
    const fallbackEdge = ref(40)
    const clientWidthGetter = vi.fn<() => number>(() => 40)
    const clientHeightGetter = vi.fn<() => number>(() => 40)

    const Comp = defineComponent({
      setup() {
        api = useAdaptiveThumbnailUrl({
          targetRef: elRef,
          baseUrl: '/resource-thumbnail/fixed-row',
          fallbackWidth: fallbackEdge,
          fallbackHeight: fallbackEdge,
          observeResize: false
        })
        return () => h('div')
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    const targetEl = document.createElement('div')
    Object.defineProperty(targetEl, 'clientWidth', { configurable: true, get: clientWidthGetter })
    Object.defineProperty(targetEl, 'clientHeight', { configurable: true, get: clientHeightGetter })
    host.append(targetEl)
    elRef.value = targetEl

    const app = createApp(Comp)
    app.mount(host)

    try {
      await nextTick()
      expect(MockResizeObserver.instances).toHaveLength(0)
      expect(clientWidthGetter).not.toHaveBeenCalled()
      expect(clientHeightGetter).not.toHaveBeenCalled()
      expect(api.sizeTier.value).toBe(80)
      expect(api.targetUrl.value).toBe('/resource-thumbnail/fixed-row?size=80')

      // fallback 变化时仍会立即更新档位（500px 落入 640 档位）
      fallbackEdge.value = 500
      await nextTick()
      expect(api.sizeTier.value).toBe(640)
      expect(api.targetUrl.value).toBe('/resource-thumbnail/fixed-row?size=640')
    } finally {
      app.unmount()
      host.remove()
    }
  })
})
