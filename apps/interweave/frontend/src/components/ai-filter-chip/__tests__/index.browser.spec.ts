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

function readAnimationNames(element: Element): string {
  return getComputedStyle(element).animationName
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
  it('液态光团装饰层与 TagPill 对齐的排版/层级契约成立', async () => {
    const view = await mount({ condition: 'GitHub 链接', count: 18 })
    try {
      const { chip, theme } = view
      const waves = [...chip.querySelectorAll<HTMLElement>('.ai-filter-chip-wave')]
      const badge = query<HTMLElement>(chip, '[data-ai-filter-badge]')
      const condition = query<HTMLElement>(chip, '[data-ai-filter-condition]')
      const count = query<HTMLElement>(chip, '[data-ai-filter-count]')
      const content = badge.parentElement
      expect(content).toBeTruthy()

      expect(waves).toHaveLength(3)
      const backdrop = query<HTMLElement>(chip, '.ai-filter-chip-backdrop')
      const chipStyle = getComputedStyle(chip)
      expect(parseFloat(chipStyle.borderRadius)).toBeGreaterThan(0)
      expect(getComputedStyle(backdrop).overflow).toBe('hidden')
      expect(chipStyle.isolation).toBe('isolate')
      expect(chip.getBoundingClientRect().height).toBeCloseTo(26, 0.5)

      for (const wave of waves) {
        expect(getComputedStyle(wave).pointerEvents).toBe('none')
        expect(wave.getAttribute('aria-hidden')).toBe('true')
        expect(getComputedStyle(wave).backgroundImage).toContain('radial-gradient')
      }

      expect(getComputedStyle(content!).position).not.toBe('static')
      expect(Number(getComputedStyle(content!).zIndex)).toBeGreaterThan(Number(getComputedStyle(waves[0]!).zIndex))

      const conditionRect = condition.getBoundingClientRect()
      const hit = document.elementFromPoint(
        conditionRect.left + conditionRect.width / 2,
        conditionRect.top + conditionRect.height / 2
      )
      expect(waves).not.toContain(hit)
      expect(chip.contains(hit)).toBe(true)

      const probe = document.createElement('span')
      probe.style.color = 'var(--wui-color-text)'
      theme.append(probe)
      const primaryColor = getComputedStyle(probe).color
      probe.style.color = 'var(--wui-color-text-secondary)'
      const secondaryColor = getComputedStyle(probe).color
      probe.remove()

      const badgeStyle = getComputedStyle(badge)
      const conditionStyle = getComputedStyle(condition)
      const countStyle = getComputedStyle(count)

      // AI 筛选前缀与裸数字对齐普通 TagPill 次要灰字（12px），无内嵌底槽
      expect(badgeStyle.backgroundImage).toBe('none')
      expect(badgeStyle.color).toBe(secondaryColor)
      expect(conditionStyle.color).toBe(primaryColor)
      expect(countStyle.color).toBe(secondaryColor)
      expect(countStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)')
      expect(countStyle.fontSize).toBe('12px')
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

  it('dark 外观下光团切换为 screen 滤色混合且文字与裸数字按主题令牌保持可读', async () => {
    const view = await mount({ condition: 'GitHub 链接', count: 18, appearance: 'dark' })
    try {
      const { chip, theme } = view
      const waves = [...chip.querySelectorAll<HTMLElement>('.ai-filter-chip-wave')]
      const badge = query<HTMLElement>(chip, '[data-ai-filter-badge]')
      const condition = query<HTMLElement>(chip, '[data-ai-filter-condition]')
      const count = query<HTMLElement>(chip, '[data-ai-filter-count]')

      expect(waves).toHaveLength(3)
      expect(getComputedStyle(chip).backgroundColor).toBe('rgb(22, 23, 32)')
      expect(getComputedStyle(waves[0]!).backgroundImage).toContain('255, 112, 72')
      for (const wave of waves) {
        expect(getComputedStyle(wave).mixBlendMode).toBe('screen')
        expect(getComputedStyle(wave).backgroundImage).toContain('radial-gradient')
      }

      const probe = document.createElement('span')
      probe.style.color = 'var(--wui-color-text)'
      theme.append(probe)
      const primaryColor = getComputedStyle(probe).color
      probe.style.color = 'var(--wui-color-text-secondary)'
      const secondaryColor = getComputedStyle(probe).color
      probe.remove()

      expect(getComputedStyle(condition).color).toBe(primaryColor)
      expect(getComputedStyle(badge).color).toBe(secondaryColor)
      expect(getComputedStyle(count).color).toBe(secondaryColor)
    } finally {
      view.unmount()
    }
  })

  it('超长条件在 max-w-72 + 窄视口下截断且不溢出，前缀宽度不变', async () => {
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
      const narrowHost = document.createElement('div')
      narrowHost.style.width = '220px'
      document.body.append(narrowHost)
      hosts.push(narrowHost)
      const narrowApp = createApp({
        render: () =>
          h('web-ui-theme', { appearance: 'light' }, [h(AiFilterChip, { condition: LONG_CONDITION, count: 128 })])
      })
      narrowApp.mount(narrowHost)
      await nextTick()
      try {
        const narrowChip = query<HTMLElement>(narrowHost, '[data-ai-filter-pill]')
        expect(narrowChip.getBoundingClientRect().width).toBeLessThanOrEqual(220.5)
        expect(narrowChip.scrollWidth).toBeLessThanOrEqual(narrowChip.clientWidth + 1)
      } finally {
        narrowApp.unmount()
        narrowHost.remove()
      }
    } finally {
      await page.viewport(initialViewport.width, initialViewport.height)
    }
  })

  it('应用内 reduced-motion 下停止全部光团动画并保留静态色彩层次', async () => {
    const view = await mount({ condition: 'GitHub 链接', count: 18 })
    try {
      const { chip, theme } = view
      const waves = [...chip.querySelectorAll<HTMLElement>('.ai-filter-chip-wave')]
      expect(waves).toHaveLength(3)

      for (const wave of waves) {
        expect(readAnimationNames(wave)).not.toBe('none')
      }

      theme.setAttribute('motion', 'reduced')
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

      for (const wave of waves) {
        expect(readAnimationNames(wave)).toBe('none')
        expect(getComputedStyle(wave).willChange).toBe('auto')
        expect(getComputedStyle(wave).display).not.toBe('none')
        expect(getComputedStyle(wave).backgroundImage).toContain('radial-gradient')
      }
    } finally {
      view.unmount()
    }
  })

  it('系统 prefers-reduced-motion 下同样停止全部光团动画', async () => {
    const resetMedia = await emulateMediaFeature('prefers-reduced-motion', 'reduce')
    const view = await mount({ condition: 'GitHub 链接', count: 18 })
    try {
      expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true)
      const waves = [...view.chip.querySelectorAll<HTMLElement>('.ai-filter-chip-wave')]
      expect(waves).toHaveLength(3)

      for (const wave of waves) {
        expect(readAnimationNames(wave)).toBe('none')
        expect(getComputedStyle(wave).willChange).toBe('auto')
        expect(getComputedStyle(wave).backgroundImage).toContain('radial-gradient')
      }
    } finally {
      view.unmount()
      await resetMedia()
    }
  })

  it('forced-colors 下隐藏光团装饰层并用系统边框与系统文字色保持可读', async () => {
    const resetMedia = await emulateMediaFeature('forced-colors', 'active')
    const view = await mount({ condition: 'GitHub 链接', count: 18 })
    try {
      expect(window.matchMedia('(forced-colors: active)').matches).toBe(true)
      const { chip } = view
      const waves = [...chip.querySelectorAll<HTMLElement>('.ai-filter-chip-wave')]
      const badge = query<HTMLElement>(chip, '[data-ai-filter-badge]')
      const condition = query<HTMLElement>(chip, '[data-ai-filter-condition]')

      expect(waves).toHaveLength(3)
      const backdrop = query<HTMLElement>(chip, '.ai-filter-chip-backdrop')
      expect(getComputedStyle(backdrop).display).toBe('none')
      expect(getComputedStyle(chip).borderStyle).toBe('solid')
      expect(getComputedStyle(badge).color).not.toBe('rgba(0, 0, 0, 0)')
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
