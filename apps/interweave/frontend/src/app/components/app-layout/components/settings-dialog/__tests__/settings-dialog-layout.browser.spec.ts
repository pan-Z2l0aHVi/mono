import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiDialog, WebUiRadio, WebUiSegmented } from '@greypan/web-ui'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick } from 'vue'

import { query } from '@/__tests__/test-utils'
import { useSettingsStore } from '@/stores/settings'

import SettingsDialog from '../index.vue'

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

async function mountSettingsDialog() {
  await page.viewport(1280, 520)
  setActivePinia(createPinia())
  const settings = useSettingsStore()
  settings.snapshot = { ...settings.snapshot, mcpEnabled: true }
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)

  const app = createApp({
    render: () => h(SettingsDialog, { open: true })
  })
  apps.push(app)
  app.mount(host)
  await nextTick()

  const dialog = query<WebUiDialog>(host, 'web-ui-dialog')
  await dialog.updateComplete
  const dialogBody = query<HTMLElement>(dialog.shadowRoot, '.wui-dialog-body')
  await vi.waitFor(() => {
    expect(dialogBody.getAnimations().length).toBe(0)
    // 等入场缩放从 1.1 收敛到 1，否则几何测量会被 transform 放大。
    expect(Math.abs(dialogBody.getBoundingClientRect().width - 480)).toBeLessThanOrEqual(1)
  })
  return { host, dialog, dialogBody }
}

function findTabTrigger(segmented: WebUiSegmented, value: string): WebUiRadio {
  const trigger = [...segmented.querySelectorAll<WebUiRadio>('web-ui-segmented-trigger')].find(
    item => item.value === value
  )
  if (!trigger) throw new Error(`tab trigger "${value}" not found`)
  return trigger
}

async function nextFrame() {
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
}

describe('SettingsDialog 布局稳定性与边缘对齐', () => {
  it('三个分页对话框高度一致；滚动视口底缘与卡片左右留白对齐且滚到底时无额外底部空白', async () => {
    const { host, dialogBody } = await mountSettingsDialog()

    const segmented = query<WebUiSegmented>(host, 'web-ui-segmented[aria-label="设置分区"]')
    const assertCardsAligned = () => {
      const segRect = segmented.getBoundingClientRect()
      const cards = [...host.querySelectorAll<HTMLElement>('[data-overlayscrollbars-viewport] .rounded-\\[18px\\]')]
      expect(cards.length).toBeGreaterThan(0)
      for (const card of cards) {
        const cardRect = card.getBoundingClientRect()
        expect(Math.abs(cardRect.left - segRect.left)).toBeLessThanOrEqual(1)
        expect(Math.abs(cardRect.right - segRect.right)).toBeLessThanOrEqual(1)
      }
    }

    const assertViewportBottomAligned = () => {
      const bodyRect = dialogBody.getBoundingClientRect()
      const viewport = query<HTMLElement>(host, '[data-overlayscrollbars-viewport]')
      const viewportRect = viewport.getBoundingClientRect()
      const firstCard = query<HTMLElement>(host, '[data-overlayscrollbars-viewport] .rounded-\\[18px\\]')
      const sideGap = firstCard.getBoundingClientRect().left - bodyRect.left
      const viewportBottomInset = bodyRect.bottom - viewportRect.bottom
      expect(sideGap).toBeGreaterThan(0)
      expect(Math.abs(viewportBottomInset - sideGap)).toBeLessThanOrEqual(1)
    }

    const assertScrollBottomAligned = async () => {
      const bodyRect = dialogBody.getBoundingClientRect()
      const viewport = query<HTMLElement>(host, '[data-overlayscrollbars-viewport]')
      viewport.scrollTop = viewport.scrollHeight
      await nextFrame()
      const cards = [...host.querySelectorAll<HTMLElement>('[data-overlayscrollbars-viewport] .rounded-\\[18px\\]')]
      const lastCardRect = cards.at(-1)!.getBoundingClientRect()
      const firstCardRect = cards[0]!.getBoundingClientRect()
      const sideGap = firstCardRect.left - bodyRect.left
      const bottomGap = bodyRect.bottom - lastCardRect.bottom
      expect(Math.abs(bottomGap - sideGap)).toBeLessThanOrEqual(1)
    }

    const initialHeight = dialogBody.getBoundingClientRect().height
    assertCardsAligned()
    assertViewportBottomAligned()
    await assertScrollBottomAligned()
    assertCardsAligned()
    assertViewportBottomAligned()

    await userEvent.click(findTabTrigger(segmented, 'appearance'))
    await vi.waitFor(() => {
      expect(host.textContent).toContain('界面缩放')
    })
    await nextFrame()
    expect(Math.abs(dialogBody.getBoundingClientRect().height - initialHeight)).toBeLessThanOrEqual(1)
    assertCardsAligned()
    assertViewportBottomAligned()
    await assertScrollBottomAligned()

    await userEvent.click(findTabTrigger(segmented, 'library'))
    await vi.waitFor(() => {
      expect(host.textContent).toContain('自动同步文件夹')
    })
    await nextFrame()
    expect(Math.abs(dialogBody.getBoundingClientRect().height - initialHeight)).toBeLessThanOrEqual(1)
    assertCardsAligned()
    assertViewportBottomAligned()
  })
})
