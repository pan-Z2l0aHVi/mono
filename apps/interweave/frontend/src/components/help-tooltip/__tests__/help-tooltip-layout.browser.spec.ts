import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiButton, WebUiDialog, WebUiRadio, WebUiSegmented } from '@greypan/web-ui'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

import { query } from '@/__tests__/test-utils'
import SettingsDialog from '@/app/components/app-layout/components/settings-dialog/index.vue'
import type {
  McpSettingsLibrarySubPage as LibrarySubPage,
  McpSettingsTab as SettingsTab
} from '@/composables/use-mcp-ui-filter-sync'

import HelpTooltip from '../index.vue'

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

      const anchor = query<HTMLElement>(helpBox, ':scope > span')
      const plainRect = plainBox.getBoundingClientRect()
      const helpRect = helpBox.getBoundingClientRect()
      const anchorRect = anchor.getBoundingClientRect()
      const btnRect = btn.getBoundingClientRect()

      expect(Math.abs(helpRect.height - plainRect.height), `${size} 高度不应被 ? 按钮撑大`).toBeLessThanOrEqual(0.5)
      expect(Math.abs(helpRect.width - plainRect.width), `${size} 宽度不应被 ? 按钮撑大`).toBeLessThanOrEqual(0.5)
      expect(btnRect.left, `${size} ? 按钮应位于锚点容器右侧`).toBeGreaterThan(helpRect.right)
      // HelpTooltip 相对自身 inline-flex 锚点（:scope > span）垂直居中；外层 block div 的 21px 行盒基线
      // 会随各平台系统字体度量偏移 0.5–1.5px，不能拿外层 div 中线替代锚点中线。
      const anchorCenterY = anchorRect.top + anchorRect.height / 2
      const btnCenterY = btnRect.top + btnRect.height / 2
      expect(Math.abs(btnCenterY - anchorCenterY), `${size} ? 按钮应与锚点垂直居中对齐`).toBeLessThanOrEqual(1)
    }
  })

  it('支持通过 side/align/offsetX/offsetY/triggerClass 外部配置 ? 按钮的对齐方式与位置', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)

    const anchorBlock = () => h('div', { class: 'h-16 w-24' }, '多行锚点')

    const app = createApp({
      render: () =>
        h('div', { class: 'flex flex-col items-start gap-6 p-12' }, [
          h('div', { 'data-case': 'start' }, [
            h(HelpTooltip, { content: '顶部对齐', label: '顶部对齐说明', align: 'start' }, { default: anchorBlock })
          ]),
          h('div', { 'data-case': 'center' }, [
            h(HelpTooltip, { content: '居中对齐', label: '居中对齐说明', align: 'center' }, { default: anchorBlock })
          ]),
          h('div', { 'data-case': 'end' }, [
            h(HelpTooltip, { content: '底部对齐', label: '底部对齐说明', align: 'end' }, { default: anchorBlock })
          ]),
          h('div', { 'data-case': 'offset' }, [
            h(
              HelpTooltip,
              { content: '偏移微调', label: '偏移微调说明', align: 'center', offsetX: 12, offsetY: 2 },
              { default: anchorBlock }
            )
          ]),
          h('div', { 'data-case': 'left' }, [
            h(
              HelpTooltip,
              { content: '左侧定位', label: '左侧定位说明', side: 'left', offsetX: 8, triggerClass: 'custom-help-pos' },
              { default: anchorBlock }
            )
          ])
        ])
    })
    apps.push(app)
    app.mount(host)
    await nextTick()

    const measure = async (name: string) => {
      const box = query<HTMLElement>(host, `[data-case="${name}"]`)
      const tooltip = query<HTMLElement>(box, 'web-ui-tooltip')
      const btn = query<WebUiButton>(box, 'web-ui-button')
      await btn.updateComplete
      return {
        boxRect: box.getBoundingClientRect(),
        btnRect: btn.getBoundingClientRect(),
        tooltip
      }
    }

    const startM = await measure('start')
    const centerM = await measure('center')
    const endM = await measure('end')
    const offsetM = await measure('offset')
    const leftM = await measure('left')

    // 垂直对齐单调关系：start 相对锚点顶偏上 < center < end
    const startRelY = startM.btnRect.top - startM.boxRect.top
    const centerRelY = centerM.btnRect.top - centerM.boxRect.top
    const endRelY = endM.btnRect.top - endM.boxRect.top
    expect(startRelY).toBeLessThan(centerRelY)
    expect(centerRelY).toBeLessThan(endRelY)

    // offsetX 与 offsetY 生效
    const centerGapX = centerM.btnRect.left - centerM.boxRect.right
    const offsetGapX = offsetM.btnRect.left - offsetM.boxRect.right
    expect(offsetGapX).toBeGreaterThan(centerGapX)
    const offsetRelY = offsetM.btnRect.top - offsetM.boxRect.top
    expect(offsetRelY).toBeGreaterThan(centerRelY)

    // side="left" 位于锚点左侧，且透传 triggerClass
    expect(leftM.btnRect.right).toBeLessThan(leftM.boxRect.left)
    expect(leftM.tooltip.classList.contains('custom-help-pos')).toBe(true)
  })

  it('SettingsDialog 中的 ? 按钮不撑高标题/行且不与右侧开关重叠', async () => {
    await page.viewport(1280, 800)
    setActivePinia(createPinia())
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)

    const tab = ref<SettingsTab>('general')
    const librarySubPage = ref<LibrarySubPage>('root')
    const app = createApp({
      render: () =>
        h(SettingsDialog, {
          open: true,
          tab: tab.value,
          librarySubPage: librarySubPage.value,
          'onUpdate:tab': (next: SettingsTab) => {
            tab.value = next
          },
          'onUpdate:librarySubPage': (next: LibrarySubPage) => {
            librarySubPage.value = next
          }
        })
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
      const row = btn.closest<HTMLElement>('[data-settings-card-row]')!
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
      expect(host.querySelector('[data-settings-library-entry="sync"]')).not.toBeNull()
    })
    await userEvent.click(query<HTMLElement>(host, '[data-settings-library-entry="sync"]'))
    await vi.waitFor(() => {
      expect(host.querySelector('web-ui-button[aria-label="自动同步文件夹说明"]')).not.toBeNull()
    })

    const syncBtn = query<WebUiButton>(host, 'web-ui-button[aria-label="自动同步文件夹说明"]')
    await syncBtn.updateComplete
    const syncTitle = query<HTMLElement>(host, '[data-settings-dialog-title]')
    const syncHeader = query<HTMLElement>(host, '[data-settings-dialog-header]')
    const backBtn = query<WebUiButton>(host, 'web-ui-button[data-settings-library-back]')
    await backBtn.updateComplete
    const helpAnchor = syncBtn.closest<HTMLElement>('span')!
    const captionRow = helpAnchor.parentElement!

    const titleRect = syncTitle.getBoundingClientRect()
    const headerRect = syncHeader.getBoundingClientRect()
    const backRect = backBtn.getBoundingClientRect()
    const btnRect = syncBtn.getBoundingClientRect()
    const helpAnchorRect = helpAnchor.getBoundingClientRect()
    const captionRect = captionRow.getBoundingClientRect()

    // ? 按钮脱离文档流：锚点与标题等高，header 只由返回按钮决定，分组标题行不被 ? 按钮撑大
    expect(Math.abs(helpAnchorRect.height - titleRect.height)).toBeLessThanOrEqual(0.5)
    expect(headerRect.height).toBeLessThanOrEqual(backRect.height + 0.5)
    expect(captionRect.height).toBeLessThanOrEqual(titleRect.height + 0.5)
    // 分组标题位于 header 下方，? 按钮位于标题右侧并与标题垂直居中、不与 header 重叠
    expect(captionRect.top).toBeGreaterThanOrEqual(headerRect.bottom)
    expect(btnRect.left).toBeGreaterThanOrEqual(titleRect.right)
    expect(btnRect.top).toBeGreaterThanOrEqual(headerRect.bottom)
    expect(Math.abs((btnRect.top + btnRect.bottom) / 2 - (titleRect.top + titleRect.bottom) / 2)).toBeLessThanOrEqual(1)
  })
})
