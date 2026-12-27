// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  createDocSectionHashController,
  createScrollSpyNavigationGuard,
  decodeHashId,
  resolveActiveSectionId
} from '../app-shell/section-hash'

function createDocPage(container: HTMLElement, headings: Array<{ id: string; top: number; visible?: boolean }>) {
  container.innerHTML = ''
  const section = document.createElement('section')
  section.className = 'mdm-markdown'
  const elements = new Map<string, HTMLElement>()
  for (const item of headings) {
    const h = document.createElement('h2')
    h.id = item.id
    h.className = 'mdm-heading'
    h.textContent = item.id
    const visible = item.visible ?? true
    Object.defineProperty(h, 'getClientRects', {
      configurable: true,
      value: () =>
        visible ? [{ top: item.top, height: 24, width: 200, left: 0, right: 200, bottom: item.top + 24 }] : []
    })
    Object.defineProperty(h, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        top: item.top,
        bottom: item.top + 24,
        left: 0,
        right: 200,
        width: 200,
        height: 24,
        x: 0,
        y: item.top,
        toJSON: () => ({})
      })
    })
    section.appendChild(h)
    elements.set(item.id, h)
  }
  container.appendChild(section)
  return { section, elements }
}

function setScrollMetrics(scrollTop: number, scrollHeight = 2000, innerHeight = 800) {
  Object.defineProperty(window, 'scrollY', { configurable: true, value: scrollTop })
  Object.defineProperty(window, 'pageYOffset', { configurable: true, value: scrollTop })
  Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, value: scrollTop })
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: scrollHeight })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: innerHeight })
}

describe('decodeHashId', () => {
  it('安全解码正常与非法百分号编码的 hash', () => {
    expect(decodeHashId('#section-18')).toBe('section-18')
    expect(decodeHashId('section-18')).toBe('section-18')
    expect(decodeHashId('#')).toBe('')
    expect(decodeHashId('')).toBe('')
    expect(decodeHashId('#%E4%B8%AD%E6%96%87')).toBe('中文')
    expect(decodeHashId('#%E0%A4%A')).toBe('%E0%A4%A')
  })
})

describe('resolveActiveSectionId', () => {
  it('无可见标题时返回 undefined（非文档页）', () => {
    expect(
      resolveActiveSectionId({
        headings: [],
        scrollTop: 300,
        maxScrollTop: 1000,
        activationLine: 88
      })
    ).toBeUndefined()
  })

  it('页首（scrollTop <= 2）统一返回 null，包含首标题在激活线内与不可滚动短页', () => {
    expect(
      resolveActiveSectionId({
        headings: [
          { id: 'section-1', top: 72 },
          { id: 'section-2', top: 300 }
        ],
        scrollTop: 0,
        maxScrollTop: 1200,
        activationLine: 88
      })
    ).toBeNull()

    expect(
      resolveActiveSectionId({
        headings: [{ id: 'section-1', top: 72 }],
        scrollTop: 0,
        maxScrollTop: 0,
        activationLine: 88
      })
    ).toBeNull()
  })

  it('按文档序取最后一个 top <= activationLine 的标题，并在触底时命中末尾短章节', () => {
    const headings = [
      { id: 'section-1', top: -200 },
      { id: 'section-2', top: 88 },
      { id: 'section-3', top: 420 }
    ]
    expect(
      resolveActiveSectionId({
        headings,
        scrollTop: 300,
        maxScrollTop: 1200,
        activationLine: 88
      })
    ).toBe('section-2')

    expect(
      resolveActiveSectionId({
        headings,
        scrollTop: 1200,
        maxScrollTop: 1200,
        activationLine: 88
      })
    ).toBe('section-3')
  })
})

describe('createScrollSpyNavigationGuard', () => {
  it('仅消费匹配的 fullPath 令牌，并在异常或未命中时于 finally 安全复位', async () => {
    const guard = createScrollSpyNavigationGuard()
    await guard.track('/getting-started#section-5', async () => {
      expect(guard.consume('/other')).toBe(false)
      expect(guard.consume('/getting-started#section-5')).toBe(true)
      expect(guard.consume('/getting-started#section-5')).toBe(false)
    })

    await expect(
      guard.track('/getting-started#section-6', async () => {
        throw new Error('aborted')
      })
    ).rejects.toThrow('aborted')
    expect(guard.consume('/getting-started#section-6')).toBe(false)
  })

  it('同目标并发 track 使用单调令牌，先结束的旧调用不会误清后发起的令牌', async () => {
    const guard = createScrollSpyNavigationGuard()
    let resolveFirst!: () => void
    let resolveSecond!: () => void

    const first = guard.track(
      '/getting-started#section-5',
      () =>
        new Promise<void>(resolve => {
          resolveFirst = resolve
        })
    )
    const second = guard.track(
      '/getting-started#section-5',
      () =>
        new Promise<void>(resolve => {
          resolveSecond = resolve
        })
    )

    resolveFirst()
    await first
    expect(guard.consume('/getting-started#section-5')).toBe(true)

    resolveSecond()
    await second
  })
})

describe('createDocSectionHashController', () => {
  let container: HTMLElement
  let rafQueue: FrameRequestCallback[]
  let scrollToSpy: ReturnType<typeof vi.fn>
  let resizeCallbacks: ResizeObserverCallback[]
  let originalResizeObserver: typeof ResizeObserver | undefined

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.innerHTML = ''
    document.body.appendChild(container)
    window.history.replaceState({ keep: 'router-state' }, '', '/getting-started')
    setScrollMetrics(0, 2000, 800)

    rafQueue = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => {
      if (id >= 1 && id <= rafQueue.length) {
        rafQueue[id - 1] = () => {}
      }
    })

    scrollToSpy = vi.fn<(arg: ScrollToOptions | number, y?: number) => void>((arg, y) => {
      const nextTop = typeof arg === 'number' ? (y ?? 0) : (arg.top ?? 0)
      setScrollMetrics(nextTop, 2000, 800)
    })
    vi.spyOn(window, 'scrollTo').mockImplementation(scrollToSpy as typeof window.scrollTo)

    resizeCallbacks = []
    originalResizeObserver = globalThis.ResizeObserver
    globalThis.ResizeObserver = class MockResizeObserver {
      callback: ResizeObserverCallback
      constructor(cb: ResizeObserverCallback) {
        this.callback = cb
        resizeCallbacks.push(cb)
      }
      observe() {}
      unobserve() {}
      disconnect() {
        const idx = resizeCallbacks.indexOf(this.callback)
        if (idx !== -1) resizeCallbacks.splice(idx, 1)
      }
    } as unknown as typeof ResizeObserver
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    if (originalResizeObserver) {
      globalThis.ResizeObserver = originalResizeObserver
    }
    document.body.innerHTML = ''
  })

  function flushRaf() {
    const pending = rafQueue.splice(0, rafQueue.length)
    for (const cb of pending) cb(performance.now())
  }

  it('滚动时更新 hash 并保留 history.state、不增加 history.length，且回灌 syncRoute 不自触发回跳', () => {
    createDocPage(container, [
      { id: 'section-1', top: -120 },
      { id: 'section-2', top: 80 },
      { id: 'section-3', top: 500 }
    ])
    const initialLength = window.history.length
    const replaceHash = vi.fn<(nextHash: string) => void>(nextHash => {
      window.history.replaceState(window.history.state, '', `/getting-started${nextHash}`)
      controller.syncRoute()
    })

    const controller = createDocSectionHashController({
      getContainer: () => container,
      replaceHash
    })
    controller.start()

    setScrollMetrics(240, 2000, 800)
    window.dispatchEvent(new Event('scroll'))
    flushRaf()

    expect(replaceHash).toHaveBeenCalledTimes(1)
    expect(replaceHash).toHaveBeenCalledWith('#section-2')
    expect(window.location.hash).toBe('#section-2')
    expect(window.history.state).toEqual({ keep: 'router-state' })
    expect(window.history.length).toBe(initialLength)
    // 回灌 syncRoute 命中单一 lastHandledLocation 去重，不会触发 scrollTo 回拽
    expect(scrollToSpy).not.toHaveBeenCalled()

    // 滚回页首清除 hash
    setScrollMetrics(0, 2000, 800)
    window.dispatchEvent(new Event('scroll'))
    flushRaf()

    expect(replaceHash).toHaveBeenLastCalledWith('')
    expect(window.location.hash).toBe('')
    controller.stop()
  })

  it('刷新带 hash 页面时先对齐目标，且异步 DOM 挂载与布局偏移后自动重对齐', async () => {
    window.history.replaceState({ keep: 's' }, '', '/getting-started#section-18')
    const controller = createDocSectionHashController({
      getContainer: () => container,
      restoreWaitMs: 3000,
      settleWindowMs: 1000
    })
    controller.start()

    // 初始容器为空，MutationObserver 等待中，期间 scroll 不覆盖 hash
    setScrollMetrics(100, 2000, 800)
    window.dispatchEvent(new Event('scroll'))
    flushRaf()
    expect(window.location.hash).toBe('#section-18')

    // 异步文档挂载，section-18 出现在视口 672px 处（scrollTop=100 => rawTop = 100 + 672 - 72 = 700）
    const { elements } = createDocPage(container, [
      { id: 'section-1', top: -80 },
      { id: 'section-18', top: 672 }
    ])
    await Promise.resolve()

    expect(scrollToSpy).toHaveBeenCalledWith({ top: 700, behavior: 'instant' })

    // 模拟异步代码块撑高布局导致 section-18 偏离到 top=140px，触发 ResizeObserver 重对齐
    const el = elements.get('section-18')!
    Object.defineProperty(el, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        top: 140,
        bottom: 164,
        left: 0,
        right: 200,
        width: 200,
        height: 24,
        x: 0,
        y: 140,
        toJSON: () => ({})
      })
    })
    for (const cb of resizeCallbacks.slice()) {
      cb([], {} as ResizeObserver)
    }
    expect(scrollToSpy).toHaveBeenLastCalledWith({ top: 768, behavior: 'instant' })

    // settleWindowMs 到期后释放恢复锁，后续用户滚动恢复正常 hash 追踪
    vi.advanceTimersByTime(1000)
    expect(resizeCallbacks).toHaveLength(0)

    Object.defineProperty(el, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        top: 500,
        bottom: 524,
        left: 0,
        right: 200,
        width: 200,
        height: 24,
        x: 0,
        y: 500,
        toJSON: () => ({})
      })
    })
    setScrollMetrics(200, 2000, 800)
    window.dispatchEvent(new Event('scroll'))
    flushRaf()
    expect(window.location.hash).toBe('#section-1')

    controller.stop()
  })

  it('wheel、.os-scrollbar 拖拽与非输入态滚动按键立即释放恢复锁，但输入框按键不误打断', () => {
    window.history.replaceState(null, '', '/getting-started#section-18')
    createDocPage(container, [
      { id: 'section-1', top: -100 },
      { id: 'section-18', top: 500 }
    ])

    const controller = createDocSectionHashController({
      getContainer: () => container,
      settleWindowMs: 1500
    })
    controller.start()
    expect(resizeCallbacks.length).toBeGreaterThan(0)

    // 输入框中按 Space 不应取消恢复锁
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    expect(resizeCallbacks.length).toBeGreaterThan(0)

    // 拖拽 OverlayScrollbars 滚动条立即取消恢复锁
    const scrollbar = document.createElement('div')
    scrollbar.className = 'os-scrollbar'
    document.body.appendChild(scrollbar)
    scrollbar.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(resizeCallbacks).toHaveLength(0)

    controller.stop()
  })

  it('popstate 后紧随的 hashchange 不强行覆写后退位置，且 stop() 彻底清理待执行 rAF', () => {
    window.history.replaceState(null, '', '/getting-started#section-18')
    createDocPage(container, [
      { id: 'section-1', top: -100 },
      { id: 'section-18', top: 600 }
    ])
    const controller = createDocSectionHashController({
      getContainer: () => container
    })
    controller.start()
    scrollToSpy.mockClear()

    // 模拟浏览器后退到同页另一 hash：先 popstate 后 hashchange
    window.dispatchEvent(new PopStateEvent('popstate'))
    window.history.replaceState(null, '', '/getting-started#section-1')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(scrollToSpy).not.toHaveBeenCalled()

    // stop() 取消挂起的 rAF，避免卸载后误写 URL
    vi.advanceTimersByTime(10)
    setScrollMetrics(300, 2000, 800)
    window.dispatchEvent(new Event('scroll'))
    controller.stop()
    flushRaf()
    expect(window.location.hash).toBe('#section-1')
  })

  it('非文档页无 .mdm-heading 时不修改既有 hash', () => {
    window.history.replaceState(null, '', '/home#custom')
    const controller = createDocSectionHashController({
      getContainer: () => container
    })
    controller.start()
    vi.advanceTimersByTime(5000)

    setScrollMetrics(300, 2000, 800)
    window.dispatchEvent(new Event('scroll'))
    flushRaf()
    expect(window.location.hash).toBe('#custom')
    controller.stop()
  })

  it('replaceHash 异步失败时不抛未捕获 rejection 且回滚去重状态，popstate 异步路由延迟仍不强行覆盖滚动', async () => {
    createDocPage(container, [
      { id: 'section-1', top: -100 },
      { id: 'section-2', top: 80 }
    ])
    const replaceHash = vi.fn<() => Promise<void>>(() => Promise.reject(new Error('nav aborted')))
    const controller = createDocSectionHashController({
      getContainer: () => container,
      replaceHash
    })
    controller.start()

    setScrollMetrics(240, 2000, 800)
    window.dispatchEvent(new Event('scroll'))
    flushRaf()
    await Promise.resolve()
    await Promise.resolve()
    expect(replaceHash).toHaveBeenCalledWith('#section-2')

    window.history.replaceState(null, '', '/getting-started#section-2')
    window.dispatchEvent(new PopStateEvent('popstate'))
    vi.advanceTimersByTime(50)
    scrollToSpy.mockClear()
    controller.syncRoute()
    expect(scrollToSpy).not.toHaveBeenCalled()

    controller.stop()
  })
})
