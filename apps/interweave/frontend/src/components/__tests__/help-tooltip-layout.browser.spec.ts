import '../../assets/global.css'
import '@greypan/web-ui'

import type { WebUiButton, WebUiDialog, WebUiRadio, WebUiSegmented } from '@greypan/web-ui'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick } from 'vue'

import { query } from '@/__tests__/test-utils'

import HelpTooltip from '../HelpTooltip.vue'
import SettingsDialog from '../SettingsDialog.vue'

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

describe('HelpTooltip 脱离文档流定位与不撑大外层容器（真实浏览器）', () => {
  it('不同字号下包裹 HelpTooltip 后的容器尺寸与纯文本完全一致，且 ? 按钮定位在右侧旁边', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)

    const app = createApp({
      render: () =>
        h('div', { class: 'flex flex-col items-start gap-4 p-8' }, [
          h('div', { 'data-case': 'xs-plain' }, [
            h('span', { class: 'inline-block text-xs text-(--wui-color-text-secondary)' }, '自动同步文件夹')
          ]),
          h('div', { 'data-case': 'xs-help' }, [
            h(
              HelpTooltip,
              { content: '说明内容', label: '自动同步文件夹说明' },
              {
                default: () => h('span', { class: 'text-xs text-(--wui-color-text-secondary)' }, '自动同步文件夹')
              }
            )
          ]),
          h('div', { 'data-case': 'sm-plain' }, [
            h('span', { class: 'inline-block text-sm text-(--wui-color-text)' }, '启用 MCP 服务')
          ]),
          h('div', { 'data-case': 'sm-help' }, [
            h(
              HelpTooltip,
              { content: '说明内容', label: '启用 MCP 服务说明' },
              {
                default: () => h('span', { class: 'text-sm text-(--wui-color-text)' }, '启用 MCP 服务')
              }
            )
          ])
        ])
    })
    apps.push(app)
    app.mount(host)
    await nextTick()

    for (const size of ['xs', 'sm'] as const) {
      const plainBox = query<HTMLElement>(host, `[data-case="${size}-plain"]`)
      const helpBox = query<HTMLElement>(host, `[data-case="${size}-help"]`)
      const btn = query<WebUiButton>(helpBox, 'web-ui-button')
      await btn.updateComplete

      const plainRect = plainBox.getBoundingClientRect()
      const helpRect = helpBox.getBoundingClientRect()
      const btnRect = btn.getBoundingClientRect()

      expect(Math.abs(helpRect.height - plainRect.height), `${size} 高度不应被 ? 按钮撑大`).toBeLessThanOrEqual(0.5)
      expect(Math.abs(helpRect.width - plainRect.width), `${size} 宽度不应被 ? 按钮撑大`).toBeLessThanOrEqual(0.5)
      expect(btnRect.left, `${size} ? 按钮应位于锚点容器右侧`).toBeGreaterThan(helpRect.right)
      const helpCenterY = helpRect.top + helpRect.height / 2
      const btnCenterY = btnRect.top + btnRect.height / 2
      expect(Math.abs(btnCenterY - helpCenterY), `${size} ? 按钮应与锚点垂直居中对齐`).toBeLessThanOrEqual(1)
    }
  })

  it('SettingsDialog 中的 ? 按钮不撑高标题/行且不与右侧开关重叠', async () => {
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

    for (const label of ['开机自启说明', '自动检查更新说明', '启用 MCP 服务说明']) {
      const btn = query<WebUiButton>(host, `web-ui-button[aria-label="${label}"]`)
      await btn.updateComplete
      const row = btn.closest<HTMLElement>('.settings-card-row')!
      const sw = query<HTMLElement>(row, 'web-ui-switch')
      const btnRect = btn.getBoundingClientRect()
      const swRect = sw.getBoundingClientRect()
      expect(btnRect.right, `${label} 不应与右侧开关重叠`).toBeLessThan(swRect.left)
    }

    const segmented = query<WebUiSegmented>(host, 'web-ui-segmented[aria-label="设置分区"]')
    const libraryTab = [...segmented.querySelectorAll<WebUiRadio>('web-ui-segmented-trigger')].find(
      item => item.value === 'library'
    )!
    await userEvent.click(libraryTab)
    await vi.waitFor(() => {
      expect(host.textContent).toContain('自动同步文件夹')
    })

    const syncBtn = query<WebUiButton>(host, 'web-ui-button[aria-label="自动同步文件夹说明"]')
    await syncBtn.updateComplete
    const syncRow = syncBtn.closest<HTMLElement>('div')!
    const syncText = query<HTMLElement>(syncRow, 'span.text-xs')
    expect(
      Math.abs(syncRow.getBoundingClientRect().height - syncText.getBoundingClientRect().height)
    ).toBeLessThanOrEqual(0.5)
  })
})
