// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { scrollActiveSidebarLink, type SidebarScrollContainer } from '../app-shell/sidebar-scroll'

interface MockViewportOptions {
  scrollTop?: number
  scrollHeight?: number
  clientHeight?: number
  viewportTop?: number
  linkTop?: number
  linkHeight?: number
  hasActiveLink?: boolean
  useOsInstance?: boolean
}

function createMockContainer(options: MockViewportOptions = {}) {
  const {
    scrollTop = 0,
    scrollHeight = 1000,
    clientHeight = 300,
    viewportTop = 100,
    linkTop = 500,
    linkHeight = 36,
    hasActiveLink = true,
    useOsInstance = true
  } = options

  const activeLink = document.createElement('a')
  activeLink.dataset.active = 'true'
  activeLink.scrollIntoView = vi.fn<() => void>()
  vi.spyOn(activeLink, 'getBoundingClientRect').mockReturnValue({
    top: linkTop,
    bottom: linkTop + linkHeight,
    height: linkHeight,
    left: 0,
    right: 200,
    width: 200,
    x: 0,
    y: linkTop,
    toJSON: () => ({})
  })

  const viewport = document.createElement('div')
  viewport.setAttribute('data-overlayscrollbars-viewport', '')
  let currentScrollTop = scrollTop
  Object.defineProperty(viewport, 'scrollTop', {
    get: () => currentScrollTop,
    set: (value: number) => {
      currentScrollTop = value
    }
  })
  Object.defineProperty(viewport, 'scrollHeight', { value: scrollHeight })
  Object.defineProperty(viewport, 'clientHeight', { value: clientHeight })
  vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue({
    top: viewportTop,
    bottom: viewportTop + clientHeight,
    height: clientHeight,
    left: 0,
    right: 200,
    width: 200,
    x: 0,
    y: viewportTop,
    toJSON: () => ({})
  })

  if (hasActiveLink) {
    viewport.appendChild(activeLink)
  }

  const root = document.createElement('div')
  root.appendChild(viewport)

  const container: SidebarScrollContainer = {
    osInstance: useOsInstance ? () => ({ elements: () => ({ viewport }) }) : () => null,
    getElement: () => root
  }

  return { container, viewport, activeLink }
}

afterEach(() => vi.restoreAllMocks())

describe('scrollActiveSidebarLink', () => {
  it('首屏 center 模式直接写 scrollport.scrollTop 居中，绝不调用 scrollIntoView', () => {
    // linkTopInContent = 0 + (500 - 100) = 400; center = 400 - (300 - 36) / 2 = 268
    const { container, viewport, activeLink } = createMockContainer({
      scrollTop: 0,
      scrollHeight: 1000,
      clientHeight: 300,
      viewportTop: 100,
      linkTop: 500,
      linkHeight: 36
    })

    expect(scrollActiveSidebarLink(container, { block: 'center' })).toBe(true)
    expect(viewport.scrollTop).toBe(268)
    expect(activeLink.scrollIntoView).not.toHaveBeenCalled()
  })

  it('center 模式将结果钳制在 [0, maxScrollTop] 之间', () => {
    const topItem = createMockContainer({
      scrollTop: 0,
      scrollHeight: 1000,
      clientHeight: 300,
      viewportTop: 100,
      linkTop: 120,
      linkHeight: 36
    })
    expect(scrollActiveSidebarLink(topItem.container, { block: 'center' })).toBe(false)
    expect(topItem.viewport.scrollTop).toBe(0)

    const bottomItem = createMockContainer({
      scrollTop: 0,
      scrollHeight: 1000,
      clientHeight: 300,
      viewportTop: 100,
      linkTop: 1050,
      linkHeight: 36
    })
    // maxScrollTop = 1000 - 300 = 700
    expect(scrollActiveSidebarLink(bottomItem.container, { block: 'center' })).toBe(true)
    expect(bottomItem.viewport.scrollTop).toBe(700)
  })

  it('nearest 模式在激活项已在可视区内时不改动 scrollTop', () => {
    const { container, viewport } = createMockContainer({
      scrollTop: 200,
      scrollHeight: 1000,
      clientHeight: 300,
      viewportTop: 100,
      // linkTopInContent = 200 + (150 - 100) = 250, bottom = 286, 可视区 [200, 500]
      linkTop: 150,
      linkHeight: 36
    })

    expect(scrollActiveSidebarLink(container, { block: 'nearest' })).toBe(false)
    expect(viewport.scrollTop).toBe(200)
  })

  it('nearest 模式在激活项位于可视区上方或下方时仅做最小幅度微调', () => {
    const above = createMockContainer({
      scrollTop: 300,
      scrollHeight: 1000,
      clientHeight: 300,
      viewportTop: 100,
      // linkTopInContent = 300 + (20 - 100) = 220 < 300
      linkTop: 20,
      linkHeight: 36
    })
    expect(scrollActiveSidebarLink(above.container, { block: 'nearest' })).toBe(true)
    expect(above.viewport.scrollTop).toBe(220)

    const below = createMockContainer({
      scrollTop: 100,
      scrollHeight: 1000,
      clientHeight: 300,
      viewportTop: 100,
      // linkTopInContent = 100 + (450 - 100) = 450, bottom = 486 > 400 -> 486 - 300 = 186
      linkTop: 450,
      linkHeight: 36
    })
    expect(scrollActiveSidebarLink(below.container, { block: 'nearest' })).toBe(true)
    expect(below.viewport.scrollTop).toBe(186)
  })

  it('支持降级查找 [data-overlayscrollbars-viewport]，缺失容器或激活项时返回 false', () => {
    const fallback = createMockContainer({ useOsInstance: false, linkTop: 500 })
    expect(scrollActiveSidebarLink(fallback.container, { block: 'center' })).toBe(true)
    expect(fallback.viewport.scrollTop).toBe(268)

    const noActive = createMockContainer({ hasActiveLink: false })
    expect(scrollActiveSidebarLink(noActive.container, { block: 'center' })).toBe(false)
    expect(scrollActiveSidebarLink(null)).toBe(false)
  })
})
