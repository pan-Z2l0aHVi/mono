import '@/assets/global.css'
import '@greypan/web-ui/components/button'
import '@greypan/web-ui/components/empty'
import '@greypan/web-ui/components/icon'
import '@greypan/web-ui/components/theme'

import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { createApp, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import type { LibraryRuntime } from '@/services/library'
import { MAP_PALETTES } from '@/utils/map-engine/palette'

import MapPage from '../index.vue'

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

function parseRgb(color: string): [number, number, number, number] {
  const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/)
  if (!match) return [0, 0, 0, 0]
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])]
}

describe('MapPage 浅色外观下空态星图深色底色对比度', () => {
  let host: HTMLDivElement | null = null
  let cleanup: (() => void) | null = null

  afterEach(() => {
    cleanup?.()
    cleanup = null
    host?.remove()
    host = null
  })

  it('外层处于浅色主题时，空态星图容器仍铺设不透明深色星空底色，确保浅色空态标题高对比度可读', async () => {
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

    host = document.createElement('div')
    document.body.appendChild(host)

    const pinia = createPinia()
    const app = createApp({
      render: () => h('web-ui-theme', { appearance: 'light', 'no-reveal': '' }, h(RouterView))
    })
    app.use(pinia)
    app.use(router)
    app.mount(host)
    cleanup = () => app.unmount()

    await expect
      .poll(
        () =>
          host
            ?.querySelector<HTMLElement>('[data-map-viewport]')
            ?.querySelector('web-ui-empty')
            ?.shadowRoot?.querySelector<HTMLElement>('.empty-title') ?? null
      )
      .not.toBeNull()

    const viewport = host.querySelector<HTMLElement>('[data-map-viewport]')
    expect(viewport).not.toBeNull()

    const empty = viewport!.querySelector('web-ui-empty')
    expect(empty).not.toBeNull()

    const bg = getComputedStyle(viewport!).backgroundColor
    const [r, g, b, a] = parseRgb(bg)
    expect(a).toBe(1)

    // 直接与 MAP_PALETTES.dark.background 对齐，不硬编码具体十六进制字面量
    const hex = MAP_PALETTES.dark.background.replace('#', '')
    const expectedR = Number.parseInt(hex.slice(0, 2), 16)
    const expectedG = Number.parseInt(hex.slice(2, 4), 16)
    const expectedB = Number.parseInt(hex.slice(4, 6), 16)
    expect([r, g, b]).toEqual([expectedR, expectedG, expectedB])

    // 验证空态标题在深色底色上的实际对比度达到 WCAG AA (>= 4.5:1)
    const titleEl = empty!.shadowRoot?.querySelector<HTMLElement>('.empty-title')
    expect(titleEl).not.toBeNull()
    const [fgR, fgG, fgB] = parseRgb(getComputedStyle(titleEl!).color)
    const toLinear = (c: number) => {
      const s = c / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    const lum = (rr: number, gg: number, bb: number) =>
      0.2126 * toLinear(rr) + 0.7152 * toLinear(gg) + 0.0722 * toLinear(bb)
    const l1 = Math.max(lum(fgR, fgG, fgB), lum(r, g, b))
    const l2 = Math.min(lum(fgR, fgG, fgB), lum(r, g, b))
    const contrastRatio = (l1 + 0.05) / (l2 + 0.05)
    expect(contrastRatio).toBeGreaterThanOrEqual(4.5)
  })
})
