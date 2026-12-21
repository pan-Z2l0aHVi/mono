// @vitest-environment jsdom

import type { WebUiCombobox, WebUiDrawer, WebUiSegmented, WebUiSwitch } from '@greypan/web-ui'
import { describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import type { TagColor } from '@/stores/library'

import GalleryAdvancedFilterDrawer from '../index.vue'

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

  it('支持切换来源、仅看未打标开关、点选操作（包含/排除）与底部重置筛选卡片', async () => {
    const onSource = vi.fn<(value: string) => void>()
    const onUntagged = vi.fn<(value: boolean) => void>()
    const onInclude = vi.fn<(tag: string) => void>()
    const onExclude = vi.fn<(tag: string) => void>()
    const onFormat = vi.fn<(format: string) => void>()
    const onReset = vi.fn<() => void>()

    const mounted = mountFilterDrawer({
      hasActiveFilter: true,
      'onUpdate:filterSource': onSource,
      'onUpdate:untaggedOnly': onUntagged,
      onToggleIncludeTag: onInclude,
      onToggleExcludeTag: onExclude,
      onToggleFormat: onFormat,
      onReset
    })

    try {
      await nextTick()
      // 1. 来源 segmented（恢复默认尺寸，不再覆写 28px/12px）
      const sourceSeg = mounted.host.querySelector<WebUiSegmented>('web-ui-segmented[aria-label="来源筛选"]')!
      expect(sourceSeg.getAttribute('class') ?? '').not.toContain('--wui-control-size:28px')
      sourceSeg.value = 'file'
      sourceSeg.dispatchEvent(new Event('change', { bubbles: true }))
      expect(onSource).toHaveBeenCalledWith('file')

      // 2. 仅看未打标 switch
      const untaggedSwitch = mounted.host.querySelector<WebUiSwitch>('web-ui-switch[aria-label="仅未打标"]')!
      untaggedSwitch.checked = true
      untaggedSwitch.dispatchEvent(new Event('change', { bubbles: true }))
      expect(onUntagged).toHaveBeenCalledWith(true)

      // 3. 默认点选为「包含」，点击 #摄影 触发 toggleIncludeTag
      const photoBtn = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].find(
        btn => btn.textContent?.trim() === '摄影'
      )!
      expect(photoBtn.className).toContain('hover:bg-(--wui-color-state-layer-hover)')
      photoBtn.click()
      expect(onInclude).toHaveBeenCalledWith('摄影')

      // 4. 切换点选操作为「排除」后，点击 #风景 触发 toggleExcludeTag（移动端友好）
      const actionSeg = mounted.host.querySelector<WebUiSegmented>('web-ui-segmented[aria-label="标签点选操作"]')!
      expect(actionSeg.getAttribute('class') ?? '').not.toContain('--wui-control-size:28px')
      actionSeg.value = 'exclude'
      actionSeg.dispatchEvent(new Event('change', { bubbles: true }))
      await nextTick()

      const landscapeBtn = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].find(
        btn => btn.textContent?.trim() === '风景'
      )!
      landscapeBtn.click()
      expect(onExclude).toHaveBeenCalledWith('风景')

      // 5. 格式按钮与底部重置筛选卡片（使用中性 hover 底色，非红色底色）
      const pngBtn = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].find(btn =>
        btn.textContent?.includes('.png')
      )!
      pngBtn.click()
      expect(onFormat).toHaveBeenCalledWith('png')

      const resetBtn = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].find(btn =>
        btn.textContent?.includes('重置筛选')
      )!
      expect(resetBtn.className).toContain('hover:bg-(--wui-color-state-layer-hover)')
      expect(resetBtn.className).not.toContain('hover:bg-[color-mix')
      resetBtn.click()
      expect(onReset).toHaveBeenCalledTimes(1)
    } finally {
      mounted.close()
    }
  })

  it('存在可用标签时渲染 web-ui-combobox，支持实时过滤标签云并同步当前模式下的多选标签', async () => {
    const onInclude = vi.fn<(tag: string) => void>()
    const onExclude = vi.fn<(tag: string) => void>()
    const mounted = mountFilterDrawer({
      allTagNames: ['摄影', '风景', '人像', '胶片'],
      includeTags: ['摄影'],
      excludeTags: ['人像'],
      onToggleIncludeTag: onInclude,
      onToggleExcludeTag: onExclude
    })
    try {
      await nextTick()
      const combobox = mounted.host.querySelector<WebUiCombobox>('web-ui-combobox[aria-label="筛选标签"]')
      expect(combobox).toBeTruthy()
      expect(combobox?.getAttribute('variant')).toBe('secondary')
      expect(combobox?.value).toEqual(['摄影'])

      // 输入文本实时过滤下方标签云
      combobox!.dispatchEvent(new CustomEvent('input-value-change', { detail: { value: '胶片' }, bubbles: true }))
      await nextTick()
      const tagButtons = [...mounted.host.querySelectorAll<HTMLButtonElement>('button')].filter(
        btn => btn.getAttribute('data-tag-pill') === 'tag'
      )
      expect(tagButtons.map(btn => btn.textContent?.trim())).toEqual(['胶片'])

      // 通过 combobox 选中新标签触发 toggleIncludeTag
      combobox!.value = ['摄影', '胶片']
      combobox!.dispatchEvent(new Event('change', { bubbles: true }))
      expect(onInclude).toHaveBeenCalledWith('胶片')

      // 切到「排除」模式后，combobox 同步显示 excludeTags 并触发 toggleExcludeTag
      const actionSeg = mounted.host.querySelector<WebUiSegmented>('web-ui-segmented[aria-label="标签点选操作"]')!
      actionSeg.value = 'exclude'
      actionSeg.dispatchEvent(new Event('change', { bubbles: true }))
      await nextTick()
      expect(combobox?.value).toEqual(['人像'])

      combobox!.value = ['人像', '风景']
      combobox!.dispatchEvent(new Event('change', { bubbles: true }))
      expect(onExclude).toHaveBeenCalledWith('风景')
    } finally {
      mounted.close()
    }
  })

  it('标签 chip 暴露非颜色无障碍状态（aria-pressed 与 aria-label），且已选包含态使用灰底胶囊 + 主文字色 + 固有彩色 #', async () => {
    const view = mountFilterDrawer({
      allTagNames: ['风景', '人像', '胶片'],
      tagColors: { 风景: 'emerald', 人像: 'blue' } as Record<string, TagColor>,
      includeTags: ['风景'],
      excludeTags: ['人像']
    })
    try {
      await nextTick()
      const buttons = [...view.host.querySelectorAll('button')]
      const includedBtn = buttons.find(b => b.textContent?.trim() === '风景')
      const excludedBtn = buttons.find(b => b.textContent?.trim() === '人像')
      const defaultBtn = buttons.find(b => b.textContent?.trim() === '胶片')

      expect(includedBtn?.getAttribute('aria-pressed')).toBe('true')
      expect(includedBtn?.getAttribute('aria-label')).toContain('已包含')
      expect(includedBtn?.className).toContain('bg-(--wui-color-state-layer-active)')
      expect(includedBtn?.className).toContain('text-(--wui-color-text)')
      expect(includedBtn?.className).not.toContain('text-(--wui-color-accent)')
      expect(includedBtn?.className).not.toContain('bg-transparent')
      expect(includedBtn?.className).not.toContain('font-semibold')
      const includedHash = includedBtn?.querySelector('web-ui-icon')
      expect(includedHash?.getAttribute('class') ?? '').toContain('text-emerald-600')

      expect(excludedBtn?.getAttribute('aria-pressed')).toBe('mixed')
      expect(excludedBtn?.getAttribute('aria-label')).toContain('已排除')
      expect(excludedBtn?.className).toContain('text-(--wui-color-danger)')
      expect(excludedBtn?.querySelector('.line-through')).toBeTruthy()

      expect(defaultBtn?.getAttribute('aria-pressed')).toBe('false')
      expect(defaultBtn?.getAttribute('aria-label')).toContain('未选中')
      expect(defaultBtn?.className).toContain('bg-transparent')
      expect(defaultBtn?.className).toContain('text-(--wui-color-text-secondary)')
    } finally {
      view.close()
    }
  })
})
