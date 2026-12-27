import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { createSectionHashController } from '../index'
import { createSectionTracker } from '../tracker'

const INITIAL_URL = `${window.location.pathname}${window.location.search}`

function createScrollablePage(sectionIds: string[], sectionHeight = 900): HTMLDivElement {
  const container = document.createElement('div')
  container.style.position = 'relative'
  container.style.width = '100%'

  const spacerTop = document.createElement('div')
  spacerTop.style.height = '400px'
  container.appendChild(spacerTop)

  for (const id of sectionIds) {
    const section = document.createElement('section')
    section.id = id
    section.style.height = `${sectionHeight}px`
    section.style.boxSizing = 'border-box'
    section.textContent = id
    container.appendChild(section)
  }

  document.body.appendChild(container)
  return container
}

describe('section-hash (browser)', () => {
  let container: HTMLDivElement | null = null
  const activeControllers: Array<{ stop(): void }> = []

  function trackController<T extends { stop(): void }>(controller: T): T {
    activeControllers.push(controller)
    return controller
  }

  beforeEach(() => {
    window.history.replaceState(null, '', INITIAL_URL)
    window.scrollTo({ top: 0, behavior: 'instant' })
  })

  afterEach(() => {
    while (activeControllers.length > 0) {
      activeControllers.pop()?.stop()
    }
    vi.useRealTimers()
    vi.restoreAllMocks()
    container?.remove()
    container = null
    window.history.replaceState(null, '', INITIAL_URL)
    window.scrollTo({ top: 0, behavior: 'instant' })
  })

  it('活跃滚动爆发期（含伴随离散 scrollend）保持零扫描、零测量与零 replaceHash，停顿后单次提交', () => {
    vi.useFakeTimers()
    container = createScrollablePage(['intro', 'highlights', 'faq'])

    const qsaSpy = vi.spyOn(container, 'querySelectorAll')
    const replaceHash = vi.fn<(nextHash: string) => void>()

    const controller = trackController(
      createSectionHashController({
        getContainer: () => container,
        selector: 'section[id]',
        scrollMargin: 80,
        scrollCommitDebounceMs: 150,
        replaceHash
      })
    )
    controller.start()

    const highlightsEl = document.getElementById('highlights')!
    const targetScrollTop = window.scrollY + highlightsEl.getBoundingClientRect().top - 60
    window.scrollTo({ top: targetScrollTop, behavior: 'instant' })

    qsaSpy.mockClear()
    replaceHash.mockClear()

    for (let i = 0; i < 6; i += 1) {
      window.dispatchEvent(new Event('scroll'))
      window.dispatchEvent(new Event('scrollend'))
      vi.advanceTimersByTime(40)
    }

    expect(qsaSpy).toHaveBeenCalledTimes(0)
    expect(replaceHash).toHaveBeenCalledTimes(0)

    vi.advanceTimersByTime(150)

    expect(replaceHash).toHaveBeenCalledTimes(1)
    expect(replaceHash).toHaveBeenCalledWith('#highlights')
    expect(controller.getActiveSectionId()).toBe('highlights')

    controller.stop()
  })

  it('支持按目标元素动态解析 scrollMargin 并在初始直达锚点时精确对齐', () => {
    container = createScrollablePage(['intro', 'faq', 'after'])
    const faqSection = document.getElementById('faq')!
    const faqItem = document.createElement('div')
    faqItem.id = 'faq-3'
    faqItem.style.marginTop = '200px'
    faqItem.style.height = '300px'
    faqSection.appendChild(faqItem)

    window.history.replaceState(null, '', `${INITIAL_URL}#faq-3`)

    const controller = trackController(
      createSectionHashController({
        getContainer: () => container,
        selector: 'section[id]',
        scrollMargin: target => (target?.id.startsWith('faq-') ? 96 : 80)
      })
    )
    controller.start()

    expect(Math.abs(faqItem.getBoundingClientRect().top - 96)).toBeLessThanOrEqual(2)
    expect(controller.getActiveSectionId()).toBe('faq-3')

    controller.stop()
  })

  it('shouldReplaceHash 可保护子锚点在所属区块内不被静默降级，离开区块后正常更新', () => {
    vi.useFakeTimers()
    container = createScrollablePage(['demo', 'faq'])
    const faqSection = document.getElementById('faq')!
    const faqItem = document.createElement('div')
    faqItem.id = 'faq-3'
    faqItem.style.height = '300px'
    faqSection.appendChild(faqItem)

    window.history.replaceState(null, '', `${INITIAL_URL}#faq-3`)
    const replaceHash = vi.fn<(nextHash: string) => void>(nextHash => {
      window.history.replaceState(null, '', `${INITIAL_URL}${nextHash}`)
    })

    const controller = trackController(
      createSectionHashController({
        getContainer: () => container,
        selector: 'section[id]',
        scrollMargin: 80,
        scrollCommitDebounceMs: 100,
        shouldReplaceHash: (currentId, nextId, els) => {
          if (currentId.startsWith('faq-')) return nextId !== 'faq'
          return els.some(el => el.id === currentId)
        },
        replaceHash
      })
    )
    controller.start()

    // 释放恢复锁并在 #faq 区块内小幅滚动：应保留 #faq-3 不降级为 #faq
    window.dispatchEvent(new WheelEvent('wheel'))
    window.scrollTo({ top: window.scrollY + 40, behavior: 'instant' })
    window.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(120)
    expect(replaceHash).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#faq-3')

    // 滚回 #demo 区块：允许更新为 #demo
    const demoEl = document.getElementById('demo')!
    window.scrollTo({ top: window.scrollY + demoEl.getBoundingClientRect().top - 40, behavior: 'instant' })
    window.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(120)
    expect(replaceHash).toHaveBeenCalledWith('#demo')
    expect(window.location.hash).toBe('#demo')

    controller.stop()
  })

  it('shouldCancelRecoveryOnPointerDown 命中时立即释放恢复锁', () => {
    vi.useFakeTimers()
    container = createScrollablePage(['intro', 'highlights'])
    const scrollbar = document.createElement('div')
    scrollbar.className = 'custom-scrollbar'
    document.body.appendChild(scrollbar)

    window.history.replaceState(null, '', `${INITIAL_URL}#highlights`)
    const replaceHash = vi.fn<(nextHash: string) => void>()

    const controller = trackController(
      createSectionHashController({
        getContainer: () => container,
        selector: 'section[id]',
        scrollMargin: 80,
        scrollCommitDebounceMs: 100,
        shouldCancelRecoveryOnPointerDown: event =>
          event.composedPath().some(node => node instanceof Element && node.classList.contains('custom-scrollbar')),
        replaceHash
      })
    )
    controller.start()

    // 处于恢复锁时滚动到 intro：被锁定不提交
    window.scrollTo({ top: 420, behavior: 'instant' })
    // 先派发命中的 pointerdown 释放恢复锁
    scrollbar.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    window.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(120)

    expect(replaceHash).toHaveBeenCalledWith('#intro')

    scrollbar.remove()
    controller.stop()
  })

  it('pagehide 同步 replaceState 兜底，且往返缓存恢复 pageshow(persisted) 时重对齐路由器状态', () => {
    vi.useFakeTimers()
    container = createScrollablePage(['intro', 'highlights'])

    const replaceHash = vi.fn<(nextHash: string) => void>()
    const controller = trackController(
      createSectionHashController({
        getContainer: () => container,
        selector: 'section[id]',
        scrollMargin: 80,
        scrollCommitDebounceMs: 150,
        replaceHash
      })
    )
    controller.start()

    const highlightsEl = document.getElementById('highlights')!
    window.scrollTo({ top: window.scrollY + highlightsEl.getBoundingClientRect().top - 40, behavior: 'instant' })
    window.dispatchEvent(new Event('scroll'))

    // 防抖未到期即触发 pagehide：同步写地址栏
    window.dispatchEvent(new Event('pagehide'))
    expect(window.location.hash).toBe('#highlights')
    expect(replaceHash).not.toHaveBeenCalled()

    // 往返缓存恢复：触发宿主 replaceHash 强制对齐路由器内部状态
    const pageShowEvent = new PageTransitionEvent('pageshow', { persisted: true })
    window.dispatchEvent(pageShowEvent)
    expect(replaceHash).toHaveBeenCalledTimes(1)
    expect(replaceHash).toHaveBeenCalledWith('#highlights')

    controller.stop()
  })

  it('异步挂载的目标元素在 waitObserver 监听到挂载后立即对齐，且未知外部 hash 不被覆写', async () => {
    container = createScrollablePage(['intro'])
    window.history.replaceState(null, '', `${INITIAL_URL}#late-target`)

    const controller = trackController(
      createSectionHashController({
        getContainer: () => container,
        selector: 'section[id]',
        scrollMargin: 80,
        restoreWaitMs: 2000
      })
    )
    controller.start()

    const lateEl = document.createElement('section')
    lateEl.id = 'late-target'
    lateEl.style.height = '900px'
    container.appendChild(lateEl)

    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    expect(Math.abs(lateEl.getBoundingClientRect().top - 80)).toBeLessThanOrEqual(2)
    expect(controller.getActiveSectionId()).toBe('late-target')

    controller.stop()
  })

  it('createSectionTracker 懒失效缓存：重复读取只扫描一次、id/class 变更经 MutationObserver 失效、容器为空不回退观察 document.body', async () => {
    container = createScrollablePage(['intro', 'details'])
    const style = document.createElement('style')
    style.textContent = '.is-hidden-section { display: none; }'
    container.appendChild(style)

    const unnamed = document.createElement('section')
    unnamed.style.height = '300px'
    unnamed.textContent = 'unnamed'
    container.appendChild(unnamed)

    const qsaSpy = vi.spyOn(container, 'querySelectorAll')
    const tracker = createSectionTracker({
      getContainer: () => container,
      selector: 'section[id]'
    })

    try {
      // 1. 重复调用 getSections 命中缓存，只调用一次 querySelectorAll
      const first = tracker.getSections()
      const second = tracker.getSections()
      expect(first.map(el => el.id)).toEqual(['intro', 'details'])
      expect(second).toBe(first)
      expect(qsaSpy).toHaveBeenCalledTimes(1)

      // 2. id 属性变更经 MutationObserver 失效缓存并读到新增章节
      unnamed.id = 'late-id'
      await Promise.resolve()
      const afterIdChange = tracker.getSections()
      expect(afterIdChange.map(el => el.id)).toEqual(['intro', 'details', 'late-id'])
      expect(qsaSpy).toHaveBeenCalledTimes(2)

      // 3. class 属性变更经 MutationObserver 失效缓存并过滤掉隐藏章节
      unnamed.classList.add('is-hidden-section')
      await Promise.resolve()
      const afterClassChange = tracker.getSections()
      expect(afterClassChange.map(el => el.id)).toEqual(['intro', 'details'])
      expect(qsaSpy).toHaveBeenCalledTimes(3)
    } finally {
      tracker.dispose()
    }

    // 4. getContainer 返回 null 时返回空列表，且不回退观察 document.body / document.documentElement
    const observeSpy = vi.spyOn(MutationObserver.prototype, 'observe')
    const emptyTracker = createSectionTracker({
      getContainer: () => null,
      selector: 'section[id]'
    })

    try {
      expect(emptyTracker.getSections()).toEqual([])
      expect(observeSpy).not.toHaveBeenCalled()
    } finally {
      emptyTracker.dispose()
    }
  })
})
