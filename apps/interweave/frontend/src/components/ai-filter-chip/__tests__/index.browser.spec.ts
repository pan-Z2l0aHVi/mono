import '@/assets/global.css'
import '@greypan/web-ui'

import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { cdp } from 'vite-plus/test/browser-playwright/context'
import { createApp, h, nextTick } from 'vue'

import { query } from '@/__tests__/test-utils'

import AiFilterChip from '../index.vue'

const LONG_CONDITION = '超长无空格筛选条件_AI_FILTER_CONDITION_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.repeat(4)

const hosts: HTMLElement[] = []

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove()
})

interface MountOptions {
  condition?: string
  count?: number
  disabled?: boolean
  title?: string
  maxWidthClass?: string
  appearance?: 'light' | 'dark'
  motion?: 'system' | 'reduced'
  onClose?: () => void
}

async function mount(options: MountOptions = {}) {
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)

  const app = createApp({
    render: () =>
      h('web-ui-theme', { appearance: options.appearance ?? 'light', motion: options.motion ?? 'system' }, [
        h(AiFilterChip, {
          condition: options.condition,
          count: options.count,
          disabled: options.disabled,
          title: options.title,
          class: options.maxWidthClass,
          onClose: options.onClose
        })
      ])
  })
  app.mount(host)
  await nextTick()
  const theme = query<HTMLElement & { updateComplete?: Promise<unknown> }>(host, 'web-ui-theme')
  await theme.updateComplete
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

  const chip = query<HTMLElement>(host, '[data-ai-filter-pill]')
  return {
    host,
    theme,
    chip,
    unmount: () => {
      app.unmount()
      host.remove()
    }
  }
}

function readAnimationNames(element: Element, pseudo?: string): string {
  return getComputedStyle(element, pseudo).animationName
}

function createCdpClient() {
  return fromAny<{ send(method: string, params?: Record<string, unknown>): Promise<unknown> }, unknown>(cdp())
}

async function emulateMediaFeature(name: string, value: string) {
  const client = createCdpClient()
  await client.send('Emulation.setEmulatedMedia', { features: [{ name, value }] })
  return async () => {
    await client.send('Emulation.setEmulatedMedia', { features: [] })
  }
}

describe('AiFilterChip 浏览器行为', () => {
  it('装饰层与圆角/层级契约成立，AI 徽标与条件文本视觉分层清晰', async () => {
    const view = await mount({ condition: 'GitHub 链接', count: 18 })
    try {
      const { chip } = view
      const surface = query<HTMLElement>(chip, '.ai-filter-chip-surface')
      const aura = query<HTMLElement>(chip, '.ai-filter-chip-aura')
      const ripples = [...chip.querySelectorAll<HTMLElement>('.ai-filter-chip-ripple')]
      const badge = query<HTMLElement>(chip, '[data-ai-filter-badge]')
      const condition = query<HTMLElement>(chip, '[data-ai-filter-condition]')
      const count = query<HTMLElement>(chip, '[data-ai-filter-count]')
      const content = badge.parentElement
      expect(content).toBeTruthy()
      expect(getComputedStyle(count).fontFamily).toMatch(/ui-monospace|SFMono-Regular|Menlo|Monaco|Consolas/i)
      expect(getComputedStyle(count).fontVariantNumeric).toContain('tabular-nums')

      expect(ripples).toHaveLength(2)
      const chipRadius = getComputedStyle(chip).borderRadius
      expect(parseFloat(chipRadius)).toBeGreaterThan(0)

      const chipRect = chip.getBoundingClientRect()
      for (const layer of [surface, aura, ...ripples]) {
        const layerRect = layer.getBoundingClientRect()
        expect(layerRect.left).toBeCloseTo(chipRect.left, 1)
        expect(layerRect.top).toBeCloseTo(chipRect.top, 1)
        expect(layerRect.width).toBeCloseTo(chipRect.width, 1)
        expect(layerRect.height).toBeCloseTo(chipRect.height, 1)
        expect(getComputedStyle(layer).borderRadius).toBe(chipRadius)
        expect(getComputedStyle(layer).pointerEvents).toBe('none')
        expect(layer.getAttribute('aria-hidden')).toBe('true')
      }

      expect(getComputedStyle(content!).position).not.toBe('static')
      expect(Number(getComputedStyle(content!).zIndex)).toBeGreaterThan(Number(getComputedStyle(surface).zIndex))
      expect(getComputedStyle(surface).zIndex).toBe('1')

      const conditionRect = condition.getBoundingClientRect()
      const hit = document.elementFromPoint(
        conditionRect.left + conditionRect.width / 2,
        conditionRect.top + conditionRect.height / 2
      )
      expect(hit).not.toBe(surface)
      expect(chip.contains(hit)).toBe(true)

      const badgeStyle = getComputedStyle(badge)
      const conditionStyle = getComputedStyle(condition)
      expect(badgeStyle.backgroundImage).toContain('linear-gradient')
      expect(conditionStyle.backgroundImage).toBe('none')
      expect(conditionStyle.color).not.toBe('rgba(0, 0, 0, 0)')
      expect(conditionStyle.color).not.toBe(badgeStyle.color)
      const probe = document.createElement('span')
      probe.style.color = 'var(--wui-color-text)'
      chip.append(probe)
      const themeTextColor = getComputedStyle(probe).color
      probe.remove()
      expect(conditionStyle.color).toBe(themeTextColor)
      expect(badgeStyle.color).toBe('rgb(255, 255, 255)')
      expect(count.textContent?.trim()).toBe('18')

      const closeButton = query<HTMLElement & { updateComplete?: Promise<unknown> }>(
        chip,
        '[aria-label="移除 AI 筛选"]'
      )
      await closeButton.updateComplete
      expect(closeButton.getAttribute('variant')).toBe('ghost')
      const innerButton = query<HTMLButtonElement>(closeButton.shadowRoot, 'button')
      expect(getComputedStyle(innerButton).backdropFilter).toBe('none')
    } finally {
      view.unmount()
    }
  })

  it('dark 外观下徽标与条件仍按主题令牌保持可读分层', async () => {
    const view = await mount({ condition: 'GitHub 链接', count: 18, appearance: 'dark' })
    try {
      const { chip, theme } = view
      const badge = query<HTMLElement>(chip, '[data-ai-filter-badge]')
      const condition = query<HTMLElement>(chip, '[data-ai-filter-condition]')
      const count = query<HTMLElement>(chip, '[data-ai-filter-count]')
      const surface = query<HTMLElement>(chip, '.ai-filter-chip-surface')

      const badgeStyle = getComputedStyle(badge)
      const conditionStyle = getComputedStyle(condition)
      expect(badgeStyle.backgroundImage).toContain('linear-gradient')
      expect(badgeStyle.color).toBe('rgb(255, 255, 255)')
      expect(conditionStyle.backgroundImage).toBe('none')
      expect(conditionStyle.color).not.toBe(badgeStyle.color)
      expect(conditionStyle.color).not.toBe('rgba(0, 0, 0, 0)')
      expect(getComputedStyle(count).color).not.toBe('rgba(0, 0, 0, 0)')
      expect(getComputedStyle(surface).backgroundImage).toContain('gradient')

      const probe = document.createElement('span')
      probe.style.color = 'var(--wui-color-text)'
      theme.append(probe)
      expect(conditionStyle.color).toBe(getComputedStyle(probe).color)
      probe.style.color = 'var(--wui-color-text-secondary)'
      expect(getComputedStyle(count).color).toBe(getComputedStyle(probe).color)
      probe.remove()
    } finally {
      view.unmount()
    }
  })

  it('超长条件在 max-w-72 + 窄视口下截断且不溢出，徽标宽度不变', async () => {
    const initialViewport = { width: window.innerWidth, height: window.innerHeight }
    await page.viewport(320, 640)

    try {
      const shortView = await mount({ condition: '短条件', count: 3, maxWidthClass: 'max-w-72' })
      let shortBadgeWidth = 0
      try {
        shortBadgeWidth = query<HTMLElement>(shortView.chip, '[data-ai-filter-badge]').getBoundingClientRect().width
      } finally {
        shortView.unmount()
      }

      const longView = await mount({ condition: LONG_CONDITION, count: 128, maxWidthClass: 'max-w-72' })
      try {
        const { chip } = longView
        const badge = query<HTMLElement>(chip, '[data-ai-filter-badge]')
        const condition = query<HTMLElement>(chip, '[data-ai-filter-condition]')
        const count = query<HTMLElement>(chip, '[data-ai-filter-count]')
        const closeButton = query<HTMLElement>(chip, '[aria-label="移除 AI 筛选"]')

        const chipRect = chip.getBoundingClientRect()
        expect(chipRect.width).toBeLessThanOrEqual(288.5)
        expect(chip.scrollWidth).toBeLessThanOrEqual(chip.clientWidth + 1)
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)

        expect(Math.abs(badge.getBoundingClientRect().width - shortBadgeWidth)).toBeLessThanOrEqual(1)
        expect(badge.scrollWidth).toBeLessThanOrEqual(badge.clientWidth + 1)
        expect(getComputedStyle(condition).textOverflow).toBe('ellipsis')
        expect(getComputedStyle(condition).overflowX).toBe('hidden')
        expect(condition.scrollWidth).toBeGreaterThan(condition.clientWidth)

        for (const child of [badge, condition, count, closeButton]) {
          const rect = child.getBoundingClientRect()
          expect(rect.width).toBeGreaterThan(0)
          expect(rect.left).toBeGreaterThanOrEqual(chipRect.left - 1)
          expect(rect.right).toBeLessThanOrEqual(chipRect.right + 1)
        }
      } finally {
        longView.unmount()
      }
    } finally {
      await page.viewport(initialViewport.width, initialViewport.height)
    }
  })

  it('动效层存在，应用内 reduced-motion 下停止动画并隐藏涟漪但保留静态边框', async () => {
    const view = await mount({ condition: 'GitHub 链接', count: 18 })
    try {
      const { chip, theme } = view
      const surface = query<HTMLElement>(chip, '.ai-filter-chip-surface')
      const aura = query<HTMLElement>(chip, '.ai-filter-chip-aura')
      const ripple = query<HTMLElement>(chip, '.ai-filter-chip-ripple')
      const badge = query<HTMLElement>(chip, '[data-ai-filter-badge]')
      const core = query<HTMLElement>(chip, '.ai-filter-chip-core')

      expect(readAnimationNames(chip)).not.toBe('none')
      expect(readAnimationNames(aura)).not.toBe('none')
      expect(readAnimationNames(ripple)).not.toBe('none')
      expect(readAnimationNames(badge, '::after')).not.toBe('none')
      expect(readAnimationNames(core)).not.toBe('none')
      expect(getComputedStyle(surface).backgroundImage).toContain('gradient')

      theme.setAttribute('motion', 'reduced')
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

      expect(readAnimationNames(chip)).toBe('none')
      expect(readAnimationNames(aura)).toBe('none')
      expect(readAnimationNames(ripple)).toBe('none')
      expect(readAnimationNames(badge, '::after')).toBe('none')
      expect(readAnimationNames(core)).toBe('none')
      expect(getComputedStyle(ripple).display).toBe('none')
      expect(getComputedStyle(surface).display).not.toBe('none')
      expect(getComputedStyle(surface).backgroundImage).toContain('gradient')
    } finally {
      view.unmount()
    }
  })

  it('系统 prefers-reduced-motion 下同样停止动画并隐藏涟漪', async () => {
    const resetMedia = await emulateMediaFeature('prefers-reduced-motion', 'reduce')
    const view = await mount({ condition: 'GitHub 链接', count: 18 })
    try {
      expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true)
      const { chip } = view
      const surface = query<HTMLElement>(chip, '.ai-filter-chip-surface')
      const aura = query<HTMLElement>(chip, '.ai-filter-chip-aura')
      const ripple = query<HTMLElement>(chip, '.ai-filter-chip-ripple')
      const badge = query<HTMLElement>(chip, '[data-ai-filter-badge]')
      const core = query<HTMLElement>(chip, '.ai-filter-chip-core')

      expect(readAnimationNames(chip)).toBe('none')
      expect(readAnimationNames(aura)).toBe('none')
      expect(readAnimationNames(ripple)).toBe('none')
      expect(readAnimationNames(badge, '::after')).toBe('none')
      expect(readAnimationNames(core)).toBe('none')
      expect(getComputedStyle(ripple).display).toBe('none')
      expect(getComputedStyle(surface).backgroundImage).toContain('gradient')
    } finally {
      view.unmount()
      await resetMedia()
    }
  })

  it('forced-colors 下隐藏装饰层并用系统色保留徽标与条件可读性', async () => {
    const resetMedia = await emulateMediaFeature('forced-colors', 'active')
    const view = await mount({ condition: 'GitHub 链接', count: 18 })
    try {
      expect(window.matchMedia('(forced-colors: active)').matches).toBe(true)
      const { chip } = view
      const aura = query<HTMLElement>(chip, '.ai-filter-chip-aura')
      const ripple = query<HTMLElement>(chip, '.ai-filter-chip-ripple')
      const surface = query<HTMLElement>(chip, '.ai-filter-chip-surface')
      const badge = query<HTMLElement>(chip, '[data-ai-filter-badge]')
      const condition = query<HTMLElement>(chip, '[data-ai-filter-condition]')

      for (const layer of [aura, ripple, surface]) {
        expect(getComputedStyle(layer).display).toBe('none')
      }
      expect(getComputedStyle(badge, '::after').display).toBe('none')
      expect(getComputedStyle(chip).borderStyle).toBe('solid')
      expect(getComputedStyle(badge).color).not.toBe('rgba(0, 0, 0, 0)')
      expect(getComputedStyle(badge).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
      expect(getComputedStyle(condition).color).not.toBe('rgba(0, 0, 0, 0)')
    } finally {
      view.unmount()
      await resetMedia()
    }
  })

  it('disabled 时根标记 aria-disabled，宿主与内层点击均不触发 close', async () => {
    const onClose = vi.fn<() => void>()
    const view = await mount({ condition: 'GitHub 链接', count: 18, disabled: true, onClose })
    try {
      const { chip } = view
      expect(chip.getAttribute('aria-disabled')).toBe('true')
      const closeButton = query<HTMLElement & { updateComplete?: Promise<unknown> }>(
        chip,
        '[aria-label="移除 AI 筛选"]'
      )
      await closeButton.updateComplete
      expect(closeButton.hasAttribute('disabled')).toBe(true)
      closeButton.click()
      await nextTick()
      expect(onClose).not.toHaveBeenCalled()

      const innerButton = query<HTMLButtonElement>(closeButton.shadowRoot, 'button')
      expect(innerButton.disabled).toBe(true)
      innerButton.click()
      await nextTick()
      expect(onClose).not.toHaveBeenCalled()
    } finally {
      view.unmount()
    }
  })

  it('正常态点击关闭按钮触发一次 close', async () => {
    const onClose = vi.fn<() => void>()
    const view = await mount({ condition: 'GitHub 链接', count: 18, onClose })
    try {
      const closeButton = query<HTMLElement & { updateComplete?: Promise<unknown> }>(
        view.chip,
        '[aria-label="移除 AI 筛选"]'
      )
      await closeButton.updateComplete
      closeButton.click()
      await nextTick()
      expect(onClose).toHaveBeenCalledTimes(1)
    } finally {
      view.unmount()
    }
  })
})
