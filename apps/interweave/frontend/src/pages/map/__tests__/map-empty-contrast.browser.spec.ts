import '@/assets/global.css'
import '@greypan/web-ui/components/button'
import '@greypan/web-ui/components/button-group'
import '@greypan/web-ui/components/empty'
import '@greypan/web-ui/components/icon'
import '@greypan/web-ui/components/theme'
import '@greypan/web-ui/components/tooltip'

import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { createApp, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import type { LibraryRuntime } from '@/services/library'
import { MAP_PALETTES } from '@/utils/map-engine/palette'

import MapPage from '../index.vue'

type Rgba = [number, number, number, number]

const TOOLBAR_BUTTON_TEST_IDS = [
  'map-motion-toggle-btn',
  'map-zoom-out-btn',
  'map-zoom-in-btn',
  'map-fit-view-btn',
  'map-search-trigger'
] as const

function makeEmptyRuntime(): LibraryRuntime {
  return fromPartial<LibraryRuntime>({
    isAvailable: true,
    resources: {
      list: async () => []
    },
    map: {
      getUniverse: async () => ({
        stars: [],
        planets: [],
        comets: [],
        links: [],
        hierarchyLinks: [],
        totalResources: 0,
        totalTags: 0
      })
    },
    system: {
      fileManagerIcon: async () => ''
    },
    events: {
      onSyncBatchApplied: () => () => {},
      onSourceAvailability: () => () => {},
      onLibraryChanged: () => () => {}
    }
  })
}

function parseRgb(color: string): Rgba {
  const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/)
  if (!match) return [0, 0, 0, 0]
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])]
}

function parseCssColor(raw: string): Rgba {
  const value = raw.trim()
  if (value.startsWith('#')) {
    const hex = value.slice(1)
    if (hex.length === 3) {
      return [
        Number.parseInt(hex[0] + hex[0], 16),
        Number.parseInt(hex[1] + hex[1], 16),
        Number.parseInt(hex[2] + hex[2], 16),
        1
      ]
    }
    if (hex.length === 6) {
      return [
        Number.parseInt(hex.slice(0, 2), 16),
        Number.parseInt(hex.slice(2, 4), 16),
        Number.parseInt(hex.slice(4, 6), 16),
        1
      ]
    }
  }
  return parseRgb(value)
}

function resolveEffectiveBackground(el: Element): Rgba {
  let current: Element | null = el
  while (current) {
    const bg = parseRgb(getComputedStyle(current).backgroundColor)
    if (bg[3] > 0) return bg
    if (current.parentElement) {
      current = current.parentElement
      continue
    }
    const root = current.getRootNode()
    current = root instanceof ShadowRoot ? root.host : null
  }
  return [255, 255, 255, 1]
}

function contrastRatio(fg: Rgba, bg: Rgba): number {
  const toLinear = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const lum = ([r, g, b]: Rgba) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
  const l1 = Math.max(lum(fg), lum(bg))
  const l2 = Math.min(lum(fg), lum(bg))
  return (l1 + 0.05) / (l2 + 0.05)
}

function requireElement<T extends Element>(root: ParentNode, selector: string, label: string): T {
  const el = root.querySelector<T>(selector)
  if (!el) throw new Error(`缺少 ${label}: ${selector}`)
  return el
}

function requireShadowElement<T extends Element>(host: Element, selector: string, label: string): T {
  const root = host.shadowRoot
  if (!root) throw new Error(`${label} 缺少 shadowRoot`)
  return requireElement<T>(root, selector, label)
}

function toolbarIconColor(host: HTMLElement, testId: string): Rgba {
  const button = requireElement<HTMLElement>(host, `[data-testid="${testId}"]`, `工具栏按钮 ${testId}`)
  const icon = requireElement<HTMLElement>(button, 'web-ui-icon', `工具栏图标 ${testId}`)
  const svg = requireShadowElement<SVGElement>(icon, 'svg', `工具栏图标 ${testId}`)
  return parseRgb(getComputedStyle(svg).color)
}

describe('MapPage 空态星图跟随外层主题继承背景与对比度', () => {
  let host: HTMLDivElement | null = null
  let cleanup: (() => void) | null = null

  afterEach(() => {
    cleanup?.()
    cleanup = null
    host?.remove()
    host = null
  })

  async function mountEmptyMap(appearance: 'light' | 'dark') {
    await page.viewport(1024, 720)

    const runtime = makeEmptyRuntime()
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/map', component: MapPage, props: { runtime } },
        { path: '/library', component: { template: '<div />' } }
      ]
    })
    await router.push('/map')
    await router.isReady()

    const container = document.createElement('div')
    host = container
    document.body.appendChild(container)

    const pinia = createPinia()
    const app = createApp({
      render: () =>
        h('web-ui-theme', { appearance, 'no-reveal': '' }, [
          h(
            'div',
            {
              'data-test-page-surface': '',
              // 模拟 AppLayout 壳层：页面底色与文字色都由外层全局主题注入
              style: { backgroundColor: 'var(--wui-color-page)', color: 'var(--wui-color-text)' }
            },
            [h(RouterView)]
          )
        ])
    })
    app.use(pinia)
    app.use(router)
    app.mount(container)
    cleanup = () => app.unmount()

    await expect
      .poll(() =>
        container
          .querySelector('[data-map-viewport]')
          ?.querySelector('web-ui-empty')
          ?.shadowRoot?.querySelector('.empty-title')
      )
      .not.toBeNull()

    const viewport = requireElement<HTMLElement>(container, '[data-map-viewport]', '星图视口')
    const empty = requireElement<HTMLElement>(viewport, 'web-ui-empty', '空态组件')
    const header = requireElement<HTMLElement>(container, 'header', '星图页 header')
    const outerTheme = requireElement<Element>(container, 'web-ui-theme', '外层主题')
    const titleEl = requireShadowElement<HTMLElement>(empty, '.empty-title', '空态标题')
    const descriptionEl = requireShadowElement<HTMLElement>(empty, '.empty-description', '空态描述')

    const expectedPageBg = parseCssColor(getComputedStyle(outerTheme).getPropertyValue('--wui-color-page'))
    const surface = requireElement<HTMLElement>(container, '[data-test-page-surface]', '页面底色层')
    const titleBg = resolveEffectiveBackground(titleEl)
    const descriptionBg = resolveEffectiveBackground(descriptionEl)
    const headerBg = resolveEffectiveBackground(header)

    return {
      nestedThemeInViewport: viewport.querySelector('web-ui-theme') !== null,
      headerHasNestedTheme: header.querySelector('web-ui-theme') !== null,
      emptyInheritsOuterTheme: empty.closest('web-ui-theme') === outerTheme,
      headerInheritsOuterTheme: header.closest('web-ui-theme') === outerTheme,
      viewportBgAlpha: parseRgb(getComputedStyle(viewport).backgroundColor)[3],
      expectedPageBg,
      surfaceBg: parseRgb(getComputedStyle(surface).backgroundColor),
      titleBg,
      titleContrast: contrastRatio(parseRgb(getComputedStyle(titleEl).color), titleBg),
      descriptionContrast: contrastRatio(parseRgb(getComputedStyle(descriptionEl).color), descriptionBg),
      toolbarContrasts: TOOLBAR_BUTTON_TEST_IDS.map(testId => ({
        testId,
        contrast: contrastRatio(toolbarIconColor(container, testId), headerBg)
      }))
    }
  }

  it.each(['light', 'dark'] as const)(
    '%s 模式空态继承外层主题背景，标题/副标题/工具栏图标对比度达标',
    async appearance => {
      const snapshot = await mountEmptyMap(appearance)

      // 空态不挂载内层星图专属主题，直接继承外层全局主题
      expect(snapshot.nestedThemeInViewport).toBe(false)
      expect(snapshot.headerHasNestedTheme).toBe(false)
      expect(snapshot.emptyInheritsOuterTheme).toBe(true)
      expect(snapshot.headerInheritsOuterTheme).toBe(true)

      // [data-map-viewport] 不再强制铺设深色星图底色，交由外层主题页面背景透出
      expect(snapshot.viewportBgAlpha).toBe(0)
      expect(snapshot.surfaceBg).toEqual(snapshot.expectedPageBg)
      expect(snapshot.titleBg).toEqual(snapshot.expectedPageBg)
      expect(snapshot.titleBg).not.toEqual(parseCssColor(MAP_PALETTES.dark.background))

      // 标题与副标题满足 WCAG AA 正文对比度（>= 4.5:1）
      expect(snapshot.titleContrast).toBeGreaterThanOrEqual(4.5)
      expect(snapshot.descriptionContrast).toBeGreaterThanOrEqual(4.5)

      // 顶部工具栏图标继承主题语义色，满足 WCAG AA 非文本对比度（>= 3:1）
      for (const { contrast } of snapshot.toolbarContrasts) {
        expect(contrast).toBeGreaterThanOrEqual(3)
      }
    }
  )
})
