// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  createDocScrollBehavior,
  createDocSectionHashController,
  createHeadingTracker,
  createScrollSpyNavigationGuard,
  createTanStackRouterSectionHashReplace,
  createVueRouterSectionHashReplace,
  decodeHashId,
  encodeHashFragment,
  escapeCssId,
  formatLocationKey,
  isHashOnlyNavigation,
  resolveActiveSectionId
} from '../app-shell/section-hash'

describe('resolveActiveSectionId & 纯函数契约', () => {
  it('decodeHashId 安全解码并容错非法百分号编码', () => {
    expect(decodeHashId('')).toBe('')
    expect(decodeHashId('#')).toBe('')
    expect(decodeHashId('#section-18')).toBe('section-18')
    expect(decodeHashId('#%E4%B8%AD%E6%96%87')).toBe('中文')
    expect(decodeHashId('#%E0%A4%A')).toBe('%E0%A4%A')
  })

  it('encodeHashFragment / formatLocationKey / escapeCssId 规范化输出', () => {
    expect(encodeHashFragment('section-18')).toBe('#section-18')
    expect(encodeHashFragment('中文')).toBe('#%E4%B8%AD%E6%96%87')
    expect(formatLocationKey('/docs', '?a=1', 'section-2')).toBe('/docs?a=1#section-2')
    expect(formatLocationKey('/docs', '', '')).toBe('/docs')
    expect(escapeCssId('1-overview')).toBe('\\31 -overview')
    expect(escapeCssId('-1-top')).toBe('-\\31 -top')
    expect(escapeCssId('-')).toBe('\\-')
    expect(escapeCssId('v2.0')).toBe('v2\\.0')
  })

  it('无可见标题时返回 undefined（非文档页不修改 hash）', () => {
    expect(
      resolveActiveSectionId({
        headings: [],
        scrollTop: 500,
        maxScrollTop: 2000,
        activationLine: 88
      })
    ).toBeUndefined()
  })

  it('页首 scrollTop <= 2 返回 null（清除 hash）', () => {
    expect(
      resolveActiveSectionId({
        headings: [
          { id: 'section-1', top: 60 },
          { id: 'section-2', top: 400 }
        ],
        scrollTop: 0,
        maxScrollTop: 1000,
        activationLine: 88
      })
    ).toBeNull()
  })

  it('滚至页底时命中最后一个可见标题', () => {
    expect(
      resolveActiveSectionId({
        headings: [
          { id: 'section-1', top: -1200 },
          { id: 'section-2', top: -600 },
          { id: 'section-3', top: 320 }
        ],
        scrollTop: 1499,
        maxScrollTop: 1500,
        activationLine: 88
      })
    ).toBe('section-3')
  })

  it('中间滚动返回最后一个 top <= activationLine 的标题', () => {
    expect(
      resolveActiveSectionId({
        headings: [
          { id: 'section-1', top: -300 },
          { id: 'section-2', top: 80 },
          { id: 'section-3', top: 240 }
        ],
        scrollTop: 400,
        maxScrollTop: 1500,
        activationLine: 88
      })
    ).toBe('section-2')
  })
})

describe('路由适配器契约', () => {
  it('createScrollSpyNavigationGuard 仅匹配目标 fullPath，支持 nextTick 消费并在失败/中止/宏任务兜底时清理', async () => {
    const guard = createScrollSpyNavigationGuard()
    let seenTarget = false
    let seenOther = false

    await guard.track('/getting-started#section-5', async () => undefined)
    // Vue Router 4 在 replace() resolve 后的微任务（nextTick）中调用 scrollBehavior
    seenOther = guard.consume('/getting-started#section-18')
    seenTarget = guard.consume('/getting-started#section-5')

    expect(seenOther).toBe(false)
    expect(seenTarget).toBe(true)
    expect(guard.consume('/getting-started#section-5')).toBe(false)

    // 返回 NavigationFailure（truthy）时立即清理，不残留到下次导航
    await guard.track('/getting-started#section-7', async () => ({ type: 4 }))
    expect(guard.consume('/getting-started#section-7')).toBe(false)

    // 未被 scrollBehavior 消费时，在单次宏任务后自动回收
    await guard.track('/getting-started#section-8', async () => undefined)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(guard.consume('/getting-started#section-8')).toBe(false)

    await expect(
      guard.track('/getting-started#section-9', async () => {
        throw new Error('aborted')
      })
    ).rejects.toThrow('aborted')
    expect(guard.consume('/getting-started#section-9')).toBe(false)
  })

  it('isHashOnlyNavigation 排除 Vue Router START_LOCATION 初始加载', () => {
    expect(
      isHashOnlyNavigation(
        { path: '/', fullPath: '/#section-1', matched: [{}] },
        { path: '/', fullPath: '/', matched: [] }
      )
    ).toBe(false)
    expect(
      isHashOnlyNavigation(
        { path: '/docs', fullPath: '/docs?tab=1#section-2', matched: [{}] },
        { path: '/docs', fullPath: '/docs?tab=1#section-1', matched: [{}] }
      )
    ).toBe(true)
    expect(
      isHashOnlyNavigation(
        { path: '/docs', fullPath: '/docs?tab=2#section-2', matched: [{}] },
        { path: '/docs', fullPath: '/docs?tab=1#section-2', matched: [{}] }
      )
    ).toBe(false)
  })

  it('createDocScrollBehavior 优先级正确且安全处理数字开头、编码中文与裸 #', () => {
    const guard = createScrollSpyNavigationGuard()
    const scrollBehavior = createDocScrollBehavior(guard, 72)

    expect(
      scrollBehavior(
        { path: '/a', fullPath: '/a#section-1', hash: '#section-1' },
        { path: '/', fullPath: '/' },
        { left: 0, top: 240 }
      )
    ).toEqual({
      left: 0,
      top: 240
    })

    expect(scrollBehavior({ path: '/a', fullPath: '/a#', hash: '#' }, { path: '/', fullPath: '/' }, null)).toEqual({
      top: 0
    })

    const heading = document.createElement('h2')
    heading.id = '1-overview'
    document.body.appendChild(heading)
    try {
      expect(
        scrollBehavior(
          { path: '/a', fullPath: '/a#1-overview', hash: '#1-overview' },
          { path: '/', fullPath: '/' },
          null
        )
      ).toEqual({ el: heading, top: 72 })
    } finally {
      heading.remove()
    }

    const unmounted = scrollBehavior(
      { path: '/a', fullPath: '/a#v2.0', hash: '#v2.0' },
      { path: '/', fullPath: '/' },
      null
    )
    expect(unmounted).toEqual({ el: '#v2\\.0', top: 72 })
  })

  it('createVueRouterSectionHashReplace 与 createTanStackRouterSectionHashReplace 透传规范参数', async () => {
    const guard = createScrollSpyNavigationGuard()
    const replaceSpy = vi.fn<() => Promise<void>>(async () => undefined)
    const vueReplace = createVueRouterSectionHashReplace(
      {
        currentRoute: { value: { path: '/docs', query: { tab: 'api' } } },
        resolve: loc => ({ fullPath: `${loc.path}?tab=api${loc.hash}` }),
        replace: replaceSpy
      },
      guard
    )
    await vueReplace('#section-3')
    expect(replaceSpy).toHaveBeenCalledWith({ path: '/docs', query: { tab: 'api' }, hash: '#section-3' })

    const navigateSpy = vi.fn<() => Promise<void>>(async () => undefined)
    const tanStackReplace = createTanStackRouterSectionHashReplace({ navigate: navigateSpy })
    await tanStackReplace('#section-4')
    expect(navigateSpy).toHaveBeenLastCalledWith({
      to: '.',
      params: true,
      search: true,
      hash: 'section-4',
      replace: true,
      resetScroll: false,
      hashScrollIntoView: false
    })
    await tanStackReplace('')
    expect(navigateSpy).toHaveBeenLastCalledWith({
      to: '.',
      params: true,
      search: true,
      hash: undefined,
      replace: true,
      resetScroll: false,
      hashScrollIntoView: false
    })
  })
})

describe('createHeadingTracker 懒失效标题缓存', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('重复读取命中缓存不重复 querySelectorAll，DOM/属性变化与容器卸载后自动失效并解绑', async () => {
    let container: HTMLElement | null = document.createElement('div')
    const markdown = document.createElement('div')
    markdown.className = 'mdm-markdown'
    const h1 = document.createElement('h2')
    h1.className = 'mdm-heading'
    h1.id = 'section-1'
    Object.defineProperty(h1, 'getClientRects', {
      configurable: true,
      value: () => ({ length: 1, item: () => null, [Symbol.iterator]: [][Symbol.iterator] })
    })
    markdown.appendChild(h1)
    container.appendChild(markdown)
    document.body.appendChild(container)

    const querySpy = vi.spyOn(container, 'querySelectorAll')
    const tracker = createHeadingTracker({ getContainer: () => container })

    expect(tracker.getHeadings().map(h => h.id)).toEqual(['section-1'])
    expect(tracker.getHeadings().map(h => h.id)).toEqual(['section-1'])
    expect(querySpy).toHaveBeenCalledTimes(1)

    // 修改标题 id 属性应使缓存失效
    h1.id = 'section-renamed'
    await Promise.resolve()
    expect(tracker.getHeadings().map(h => h.id)).toEqual(['section-renamed'])
    expect(querySpy).toHaveBeenCalledTimes(2)

    // 容器变为 null 时清空缓存且不回退观察 document.body
    container.remove()
    container = null
    expect(tracker.getHeadings()).toEqual([])

    tracker.dispose()
  })
})

describe('createDocSectionHashController 性能优化与全边界契约', () => {
  let scrollYValue = 0
  let scrollHeightValue = 3000
  let container: HTMLDivElement
  let headingTops: Record<string, number>
  let scrollToSpy: ReturnType<typeof vi.spyOn>
  let resizeCallbacks: Array<() => void>
  let originalResizeObserver: typeof globalThis.ResizeObserver | undefined
  let hasOwnResizeObserver = false

  function mountDocHeadings(ids: string[]) {
    container.innerHTML = ''
    const markdown = document.createElement('div')
    markdown.className = 'mdm-markdown'
    for (const id of ids) {
      const h = document.createElement('h2')
      h.id = id
      h.className = 'mdm-heading'
      Object.defineProperty(h, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
          top: (headingTops[id] ?? 0) - scrollYValue,
          left: 0,
          bottom: (headingTops[id] ?? 0) - scrollYValue + 32,
          right: 200,
          width: 200,
          height: 32,
          x: 0,
          y: (headingTops[id] ?? 0) - scrollYValue,
          toJSON: () => ({})
        })
      })
      Object.defineProperty(h, 'getClientRects', {
        configurable: true,
        value: () => ({ length: 1, item: () => null, [Symbol.iterator]: [][Symbol.iterator] })
      })
      markdown.appendChild(h)
    }
    container.appendChild(markdown)
  }

  beforeEach(() => {
    vi.useFakeTimers()
    scrollYValue = 0
    scrollHeightValue = 3000
    headingTops = { 'section-1': 120, 'section-2': 600, 'section-3': 1200 }
    resizeCallbacks = []

    container = document.createElement('div')
    document.body.innerHTML = ''
    document.body.appendChild(container)
    window.history.replaceState({ idx: 0 }, '', '/getting-started')

    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollYValue })
    Object.defineProperty(window, 'pageYOffset', { configurable: true, get: () => scrollYValue })
    Object.defineProperty(document.documentElement, 'scrollTop', {
      configurable: true,
      get: () => scrollYValue,
      set: v => {
        scrollYValue = v
      }
    })
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      get: () => scrollHeightValue
    })

    scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation((arg1: unknown) => {
      if (typeof arg1 === 'object' && arg1 !== null && 'top' in arg1) {
        scrollYValue = Number((arg1 as ScrollToOptions).top ?? 0)
      }
    })

    hasOwnResizeObserver = Object.prototype.hasOwnProperty.call(globalThis, 'ResizeObserver')
    originalResizeObserver = globalThis.ResizeObserver
    globalThis.ResizeObserver = class MockResizeObserver {
      private cb: () => void
      constructor(cb: () => void) {
        this.cb = cb
      }
      observe() {
        resizeCallbacks.push(this.cb)
      }
      unobserve() {}
      disconnect() {
        resizeCallbacks = resizeCallbacks.filter(fn => fn !== this.cb)
      }
    } as unknown as typeof ResizeObserver
  })

  afterEach(() => {
    scrollToSpy.mockRestore()
    if (hasOwnResizeObserver) {
      globalThis.ResizeObserver = originalResizeObserver as typeof ResizeObserver
    } else {
      delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver
    }
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('活跃高频滚动期间零 querySelectorAll、零 replaceHash（即便伴随离散 scrollend）；停顿后由尾部防抖单次提交', () => {
    mountDocHeadings(['section-1', 'section-2', 'section-3'])
    const replaceHash = vi.fn<(nextHash: string) => void>(nextHash => {
      window.history.replaceState(window.history.state, '', `/getting-started${nextHash}`)
    })
    const onSectionCommit = vi.fn<(sectionId: string | null) => void>()
    const querySpy = vi.spyOn(container, 'querySelectorAll')

    const controller = createDocSectionHashController({
      getContainer: () => container,
      replaceHash,
      onSectionCommit,
      scrollCommitDebounceMs: 150
    })
    controller.start()
    querySpy.mockClear()

    // 连续触发 10 次高频滚动跨越多个章节（含离散滚轮在 Chromium 中伴随触发的 scrollend）
    for (let i = 1; i <= 10; i++) {
      scrollYValue = i * 120
      window.dispatchEvent(new Event('scroll'))
      window.dispatchEvent(new Event('scrollend'))
      vi.advanceTimersByTime(20)
    }

    // 滚动爆发期间零 DOM 扫描、零路由替换
    expect(querySpy).toHaveBeenCalledTimes(0)
    expect(replaceHash).toHaveBeenCalledTimes(0)
    expect(controller.getActiveSectionId()).toBeNull()

    // 停顿达到尾部防抖阈值后单次提交
    vi.advanceTimersByTime(130)
    expect(querySpy).toHaveBeenCalledTimes(1)
    expect(replaceHash).toHaveBeenCalledTimes(1)
    expect(replaceHash).toHaveBeenLastCalledWith('#section-3')
    expect(controller.getActiveSectionId()).toBe('section-3')
    expect(onSectionCommit).toHaveBeenCalledWith('section-3')

    // 滚回顶部后由 debounce 兜底提交清空 hash（复用标题缓存，不再 querySelectorAll）
    scrollYValue = 0
    window.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(149)
    expect(replaceHash).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(replaceHash).toHaveBeenCalledTimes(2)
    expect(replaceHash).toHaveBeenLastCalledWith('')
    expect(querySpy).toHaveBeenCalledTimes(1)
    expect(controller.getActiveSectionId()).toBeNull()

    controller.stop()
  })

  it('visibilitychange(hidden) 发起异步 replaceHash 未落定前触发 pagehide，仍同步 replaceState 落盘且 pageshow 恢复对齐', async () => {
    mountDocHeadings(['section-1', 'section-2', 'section-3'])
    let resolveReplace!: () => void
    const replaceHash = vi.fn<() => Promise<void>>(
      () =>
        new Promise<void>(resolve => {
          resolveReplace = resolve
        })
    )

    const controller = createDocSectionHashController({
      getContainer: () => container,
      replaceHash,
      scrollCommitDebounceMs: 150
    })
    controller.start()

    scrollYValue = 580
    window.dispatchEvent(new Event('scroll'))

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(replaceHash).toHaveBeenCalledWith('#section-2')
    expect(window.location.hash).toBe('')

    // 异步 replaceHash 尚未 settle 时紧接触发 pagehide：必须同步落盘
    window.dispatchEvent(new Event('pagehide'))
    expect(window.location.hash).toBe('#section-2')

    resolveReplace()
    await Promise.resolve()

    // 往返缓存恢复触发 pageshow(persisted=true) 时重新对齐路由器
    const pageShowEvent = new Event('pageshow') as PageTransitionEvent
    Object.defineProperty(pageShowEvent, 'persisted', { value: true })
    window.dispatchEvent(pageShowEvent)
    expect(replaceHash).toHaveBeenCalledTimes(2)
    expect(replaceHash).toHaveBeenLastCalledWith('#section-2')

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    controller.stop()
  })

  it('跨路由切换清空在途 inFlightCommitUrl，后续 pagehide 不会将旧页面 hash 覆盖新路由', () => {
    mountDocHeadings(['section-1', 'section-2'])
    const replaceHash = vi.fn<() => Promise<void>>(() => new Promise<void>(() => {}))

    const controller = createDocSectionHashController({
      getContainer: () => container,
      replaceHash
    })
    controller.start()

    scrollYValue = 580
    window.dispatchEvent(new Event('scroll'))
    controller.flush()
    expect(replaceHash).toHaveBeenCalledWith('#section-2')

    // 导航到新页面后触发 pagehide，绝不能把旧在途 /getting-started#section-2 写回地址栏
    window.history.pushState({ idx: 1 }, '', '/components/button')
    controller.syncRoute()
    window.dispatchEvent(new Event('pagehide'))
    expect(window.location.pathname).toBe('/components/button')
    expect(window.location.hash).toBe('')

    controller.stop()
  })

  it('恢复锁期间 scrollend 不误覆写目标 hash，且 wheel / 非编辑态 keydown / 滚动条 pointerdown 立即释放恢复锁', () => {
    mountDocHeadings(['section-1', 'section-2'])
    window.history.replaceState({ idx: 0 }, '', '/getting-started#section-2')
    const replaceHash = vi.fn<() => void>()

    const controller = createDocSectionHashController({
      getContainer: () => container,
      replaceHash,
      settleWindowMs: 1500
    })
    controller.start()
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 528, behavior: 'instant' })
    expect(resizeCallbacks.length).toBeGreaterThan(0)

    // 恢复锁期间的 scrollend 不得触发 replaceHash
    window.dispatchEvent(new Event('scrollend'))
    expect(replaceHash).not.toHaveBeenCalled()

    // 输入框内的 PageDown 不得取消恢复锁
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }))
    expect(resizeCallbacks.length).toBeGreaterThan(0)

    // 非编辑元素上的 PageDown 立即释放恢复锁
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }))
    expect(resizeCallbacks.length).toBe(0)

    // 重新进入恢复锁并验证 .os-scrollbar pointerdown 释放
    controller.syncRoute({ restoreHash: true, force: true })
    expect(resizeCallbacks.length).toBeGreaterThan(0)
    const scrollbar = document.createElement('div')
    scrollbar.className = 'os-scrollbar'
    document.body.appendChild(scrollbar)
    scrollbar.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(resizeCallbacks.length).toBe(0)

    // 重新进入恢复锁并验证 wheel 释放
    controller.syncRoute({ restoreHash: true, force: true })
    expect(resizeCallbacks.length).toBeGreaterThan(0)
    window.dispatchEvent(new Event('wheel'))
    expect(resizeCallbacks.length).toBe(0)

    controller.stop()
  })

  it('replaceHash 异步失败时回滚去重状态：后续非 popstate syncRoute 仍能重新进入恢复对齐', async () => {
    mountDocHeadings(['section-1', 'section-2'])
    const replaceHash = vi.fn<() => Promise<void>>(() => Promise.reject(new Error('navigation aborted')))

    const controller = createDocSectionHashController({
      getContainer: () => container,
      replaceHash
    })
    controller.start()

    scrollYValue = 580
    window.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(150)
    expect(replaceHash).toHaveBeenCalledWith('#section-2')

    await Promise.resolve()
    await Promise.resolve()

    scrollToSpy.mockClear()
    scrollYValue = 0
    window.history.replaceState(window.history.state, '', '/getting-started#section-2')
    // 未回滚时 lastHandledLocation === '/getting-started#section-2' 会直接短路跳过；回滚后应重新对齐
    controller.syncRoute()
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 528, behavior: 'instant' })

    controller.stop()
  })

  it('popstate 后退不强行覆写既有阅读位置', () => {
    mountDocHeadings(['section-1', 'section-2'])
    window.history.replaceState({ idx: 0 }, '', '/getting-started')
    const controller = createDocSectionHashController({ getContainer: () => container })
    controller.start()
    scrollToSpy.mockClear()

    window.history.replaceState({ idx: 0 }, '', '/getting-started#section-2')
    window.dispatchEvent(new PopStateEvent('popstate'))
    controller.syncRoute()
    expect(scrollToSpy).not.toHaveBeenCalled()

    controller.stop()
  })

  it('保留非章节外部自定义 hash', () => {
    mountDocHeadings(['section-1', 'section-2'])
    window.history.replaceState({ idx: 0 }, '', '/getting-started#custom-external-anchor')
    const replaceHash = vi.fn<() => void>()
    const controller = createDocSectionHashController({
      getContainer: () => container,
      replaceHash
    })
    controller.start()
    vi.advanceTimersByTime(5000)

    scrollYValue = 580
    window.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(150)
    expect(replaceHash).not.toHaveBeenCalled()

    controller.stop()
  })

  it('replaceHash 在途期间触发内部 hashchange 回声不会提前销毁 inFlightCommitUrl 或触发误恢复', () => {
    mountDocHeadings(['section-1', 'section-2'])
    const replaceHash = vi.fn<() => Promise<void>>(
      () =>
        new Promise<void>(() => {
          // 模拟路由器尚未 resolve，但浏览器已触发 hashchange 回声
        })
    )
    const controller = createDocSectionHashController({
      getContainer: () => container,
      replaceHash
    })
    controller.start()
    scrollToSpy.mockClear()

    scrollYValue = 580
    window.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(150)
    expect(replaceHash).toHaveBeenCalledWith('#section-2')

    // 模拟 URL 尚未变更时先触发一次相同 location key 的内部回声，以及随后 pagehide 兜底
    window.history.replaceState({ idx: 2 }, '', '/getting-started#section-2')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(scrollToSpy).not.toHaveBeenCalled()

    // 若 URL 实际尚未写入，pagehide 仍应能通过未被清除的 inFlightCommitUrl 同步兜底
    window.history.replaceState({ idx: 2 }, '', '/getting-started')
    window.dispatchEvent(new PageTransitionEvent('pagehide'))
    expect(window.location.hash).toBe('#section-2')

    controller.stop()
  })

  it('异步等待目标标题挂载期间用户主动滚动超阈值会取消恢复锁，不再抢回滚动位置', async () => {
    window.history.replaceState({ idx: 0 }, '', '/getting-started#section-async')
    const controller = createDocSectionHashController({ getContainer: () => container })
    controller.start()
    scrollToSpy.mockClear()

    // 等待目标挂载期间用户主动滚动 200px，应触发漂移取消恢复锁
    scrollYValue = 200
    window.dispatchEvent(new Event('scroll'))

    // 目标标题稍后挂载时，不应再被强行拉回目标位置
    mountDocHeadings(['section-1', 'section-async'])
    await Promise.resolve()
    expect(scrollToSpy).not.toHaveBeenCalled()

    controller.stop()
  })

  it('初始隐藏的目标标题通过属性切换变为可见时可自动完成恢复对齐', async () => {
    const md = document.createElement('div')
    md.className = 'mdm-markdown'
    const hiddenHeading = document.createElement('h2')
    hiddenHeading.className = 'mdm-heading'
    hiddenHeading.id = 'section-hidden'
    hiddenHeading.setAttribute('hidden', '')
    let visible = false
    hiddenHeading.getClientRects = () => (visible ? [{ width: 200, height: 32 }] : []) as unknown as DOMRectList
    hiddenHeading.getBoundingClientRect = () =>
      ({
        top: 600 - scrollYValue,
        bottom: 632 - scrollYValue,
        left: 0,
        right: 200,
        width: 200,
        height: 32,
        x: 0,
        y: 600 - scrollYValue,
        toJSON: () => ({})
      }) as DOMRect
    md.appendChild(hiddenHeading)
    container.appendChild(md)

    window.history.replaceState({ idx: 0 }, '', '/getting-started#section-hidden')
    const controller = createDocSectionHashController({ getContainer: () => container })
    controller.start()
    expect(scrollToSpy).not.toHaveBeenCalled()

    visible = true
    hiddenHeading.removeAttribute('hidden')
    await Promise.resolve()
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 528, behavior: 'instant' })

    controller.stop()
  })
})
