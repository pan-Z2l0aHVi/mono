import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiDialog, WebUiRadio, WebUiSegmented } from '@greypan/web-ui'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick } from 'vue'

import { query } from '@/__tests__/test-utils'

import SettingsDialog from '../index.vue'

const defaultViewport = { width: window.innerWidth, height: window.innerHeight }
const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(async () => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
  await page.viewport(defaultViewport.width, defaultViewport.height)
})

async function mountSettingsDialog() {
  await page.viewport(1280, 800)
  setActivePinia(createPinia())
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
    expect(dialogBody.getBoundingClientRect().width).toBeGreaterThan(400)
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

describe('SettingsDialog 卡片左右边缘对齐', () => {
  it('常规、外观与资源库页卡片左右边缘均与顶部 tab 分段控制器对齐且在弹窗内左右对称', async () => {
    const { host, dialogBody } = await mountSettingsDialog()

    const segmented = query<WebUiSegmented>(host, 'web-ui-segmented[aria-label="设置分区"]')
    const assertCardsAligned = () => {
      const bodyRect = dialogBody.getBoundingClientRect()
      const segRect = segmented.getBoundingClientRect()
      const cards = [...host.querySelectorAll<HTMLElement>('[data-overlayscrollbars-viewport] .rounded-\\[18px\\]')]
      expect(cards.length).toBeGreaterThan(0)
      for (const card of cards) {
        const cardRect = card.getBoundingClientRect()
        expect(Math.abs(cardRect.left - segRect.left)).toBeLessThanOrEqual(1)
        expect(Math.abs(cardRect.right - segRect.right)).toBeLessThanOrEqual(1)
        const leftGap = cardRect.left - bodyRect.left
        const rightGap = bodyRect.right - cardRect.right
        expect(Math.abs(leftGap - rightGap)).toBeLessThanOrEqual(1)
      }
    }

    assertCardsAligned()

    await userEvent.click(findTabTrigger(segmented, 'appearance'))
    await vi.waitFor(() => {
      expect(host.textContent).toContain('界面缩放')
    })
    assertCardsAligned()

    await userEvent.click(findTabTrigger(segmented, 'library'))
    await vi.waitFor(() => {
      expect(host.textContent).toContain('自动同步文件夹')
    })
    assertCardsAligned()
  })
})
