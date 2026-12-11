// @vitest-environment jsdom

import type { WebUiDrawer, WebUiSegmented, WebUiSwitch } from '@greypan/web-ui'
import { describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import type { TagColor } from '@/stores/library'

import GalleryAdvancedFilterDrawer from '../GalleryAdvancedFilterDrawer.vue'

function mountFilterDrawer(overrides: Record<string, unknown> = {}) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({
    render: () =>
      h(GalleryAdvancedFilterDrawer, {
        open: true,
        mobile: false,
        filterSource: 'all',
        includeTags: [],
        excludeTags: [],
        tagMatchMode: 'and',
        untaggedOnly: false,
        selectedFormats: [],
        allTagNames: ['摄影', '风景', '人像'],
        tagColors: { 摄影: 'blue', 风景: 'emerald' } as Record<string, TagColor>,
        availableFormats: ['png', 'jpg', 'mp4'],
        hasActiveFilter: false,
        matchedCount: 12,
        totalCount: 12,
        ...overrides
      })
  })
  app.mount(host)
  return {
    host,
    close: () => {
      app.unmount()
      host.remove()
    }
  }
}

describe('GalleryAdvancedFilterDrawer', () => {
  it('桌面端从右侧弹出且禁用拖拽，移动端从底部弹出且开启 draggable 与 fullable', async () => {
    const desktop = mountFilterDrawer({ mobile: false })
    const mobile = mountFilterDrawer({ mobile: true })
    try {
      await nextTick()
      const desktopDrawer = desktop.host.querySelector<WebUiDrawer>(
        'web-ui-drawer[data-gallery-advanced-filter-drawer]'
      )
      const mobileDrawer = mobile.host.querySelector<WebUiDrawer>('web-ui-drawer[data-gallery-advanced-filter-drawer]')

      expect(desktopDrawer?.getAttribute('placement')).toBe('right')
      expect(desktopDrawer?.draggable).toBe(false)
      expect(desktopDrawer?.hasAttribute('fullable')).toBe(true)

      expect(mobileDrawer?.getAttribute('placement')).toBe('bottom')
      expect(mobileDrawer?.draggable).toBe(true)
      expect(mobileDrawer?.hasAttribute('fullable')).toBe(true)
    } finally {
      desktop.close()
      mobile.close()
    }
  })

  it('支持切换来源、仅看未打标开关、点选操作（包含/排除）与右键快速排除', async () => {
    const onSource = vi.fn<(value: string) => void>()
    const onUntagged = vi.fn<(value: boolean) => void>()
    const onInclude = vi.fn<(tag: string) => void>()
    const onExclude = vi.fn<(tag: string) => void>()
    const onFormat = vi.fn<(format: string) => void>()
    const onReset = vi.fn<() => void>()

    const mounted = mountFilterDrawer({
      hasActiveFilter: true,
      matchedCount: 3,
      'onUpdate:filterSource': onSource,
      'onUpdate:untaggedOnly': onUntagged,
      onToggleIncludeTag: onInclude,
      onToggleExcludeTag: onExclude,
      onToggleFormat: onFormat,
      onReset
    })

    try {
      await nextTick()
      // 1. 来源 segmented
      const sourceSeg = mounted.host.querySelector<WebUiSegmented>('web-ui-segmented[aria-label="来源筛选"]')!
      sourceSeg.value = 'file'
      sourceSeg.dispatchEvent(new Event('change', { bubbles: true }))
      expect(onSource).toHaveBeenCalledWith('file')

      // 2. 仅看未打标 switch
      const untaggedSwitch = mounted.host.querySelector<WebUiSwitch>('web-ui-switch[aria-label="仅未打标"]')!
      untaggedSwitch.checked = true
      untaggedSwitch.dispatchEvent(new Event('change', { bubbles: true }))
      expect(onUntagged).toHaveBeenCalledWith(true)

      // 3. 默认点选为「包含」，点击 #摄影 触发 toggleIncludeTag
      const photoBtn = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].find(btn =>
        btn.textContent?.includes('#摄影')
      )!
      photoBtn.click()
      expect(onInclude).toHaveBeenCalledWith('摄影')

      // 4. 切换点选操作为「排除」后，点击 #风景 触发 toggleExcludeTag（移动端友好）
      const actionSeg = mounted.host.querySelector<WebUiSegmented>('web-ui-segmented[aria-label="标签点选操作"]')!
      actionSeg.value = 'exclude'
      actionSeg.dispatchEvent(new Event('change', { bubbles: true }))
      await nextTick()

      const landscapeBtn = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].find(btn =>
        btn.textContent?.includes('#风景')
      )!
      landscapeBtn.click()
      expect(onExclude).toHaveBeenCalledWith('风景')

      // 5. 格式按钮与底部清空筛选卡片
      const pngBtn = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].find(btn =>
        btn.textContent?.includes('.png')
      )!
      pngBtn.click()
      expect(onFormat).toHaveBeenCalledWith('png')

      const resetBtn = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].find(btn =>
        btn.textContent?.includes('清空筛选')
      )!
      resetBtn.click()
      expect(onReset).toHaveBeenCalledTimes(1)
    } finally {
      mounted.close()
    }
  })

  it('标签数超过 8 个时渲染标签搜索框并实时过滤', async () => {
    const manyTags = ['摄影', '风景', '人像', '建筑', '夜景', '微距', '胶片', '航拍', '黑白']
    const mounted = mountFilterDrawer({ allTagNames: manyTags })
    try {
      await nextTick()
      const input = mounted.host.querySelector<HTMLInputElement>('web-ui-input[aria-label="筛选标签"]')
      expect(input).toBeTruthy()
      input!.value = '胶片'
      input!.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()

      const tagButtons = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].filter(btn =>
        btn.textContent?.includes('#')
      )
      expect(tagButtons.map(btn => btn.textContent?.trim())).toEqual(['#胶片'])
    } finally {
      mounted.close()
    }
  })

  it('标签 chip 暴露非颜色无障碍状态（aria-pressed 与 aria-label）', async () => {
    const view = mountFilterDrawer({
      allTagNames: ['photo', 'draft', 'archive'],
      includeTags: ['photo'],
      excludeTags: ['draft']
    })
    try {
      await nextTick()
      const buttons = [...view.host.querySelectorAll('button')]
      const photoBtn = buttons.find(b => b.textContent?.trim() === '#photo')
      const draftBtn = buttons.find(b => b.textContent?.trim() === '− draft')
      const archiveBtn = buttons.find(b => b.textContent?.trim() === '#archive')

      expect(photoBtn?.getAttribute('aria-pressed')).toBe('true')
      expect(photoBtn?.getAttribute('aria-label')).toContain('已包含')
      expect(draftBtn?.getAttribute('aria-pressed')).toBe('mixed')
      expect(draftBtn?.getAttribute('aria-label')).toContain('已排除')
      expect(archiveBtn?.getAttribute('aria-pressed')).toBe('false')
      expect(archiveBtn?.getAttribute('aria-label')).toContain('未选中')
    } finally {
      view.close()
    }
  })
})
