import '@/assets/global.css'
import '@greypan/web-ui/components/checkbox'
import '@greypan/web-ui/components/checkbox-group'
import '@greypan/web-ui/components/drawer'
import '@greypan/web-ui/components/theme'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { createApp, h, nextTick } from 'vue'

import ResourceAdvancedFilterDrawer from '../index.vue'

describe('ResourceAdvancedFilterDrawer 格式选项折行布局', () => {
  let host: HTMLDivElement | null = null
  let cleanup: (() => void) | null = null

  afterEach(() => {
    cleanup?.()
    cleanup = null
    host?.remove()
    host = null
  })

  it('窄窗口下多种格式选项自动多行折行且不超出抽屉内容右边界', async () => {
    await page.viewport(800, 600)

    host = document.createElement('div')
    document.body.appendChild(host)

    const formats = ['jpg', 'json', 'md', 'mp3', 'mp4', 'pdf', 'png', 'svg', 'ts', 'txt']
    const app = createApp({
      render: () =>
        h(
          'web-ui-theme',
          { appearance: 'light', 'no-reveal': '' },
          h(ResourceAdvancedFilterDrawer, {
            open: true,
            scope: 'library',
            mobile: false,
            allTagNames: [],
            tagColors: {},
            includeTags: [],
            excludeTags: [],
            tagMatchMode: 'and',
            untaggedOnly: false,
            availableFormats: formats,
            selectedFormats: [],
            filterIngestionOrigins: [],
            hasActiveFilter: false
          })
        )
    })
    app.mount(host)
    cleanup = () => app.unmount()

    await nextTick()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    const card = document.querySelector<HTMLElement>('[data-format-filter-card]')
    const group = document.querySelector<HTMLElement>('[data-format-filter-group]')
    const options = Array.from(document.querySelectorAll<HTMLElement>('[data-format-option]'))

    expect(card).not.toBeNull()
    expect(group).not.toBeNull()
    expect(options.length).toBe(formats.length)

    const cardRect = card!.getBoundingClientRect()
    const optionRects = options.map(el => el.getBoundingClientRect())

    const minTop = Math.min(...optionRects.map(r => r.top))
    const maxTop = Math.max(...optionRects.map(r => r.top))
    // 10 种格式在 380px 抽屉内必然折行（多行分布）
    expect(maxTop).toBeGreaterThan(minTop)

    // 任意格式芯片均完整落在卡片右边界以内，不发生横向截断
    for (const rect of optionRects) {
      expect(rect.width).toBeGreaterThan(0)
      expect(rect.right).toBeLessThanOrEqual(cardRect.right + 1)
    }
  })
})
