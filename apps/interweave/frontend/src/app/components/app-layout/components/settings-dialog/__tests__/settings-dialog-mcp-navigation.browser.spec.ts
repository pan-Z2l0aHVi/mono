import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiDialog, WebUiRadio, WebUiSegmented } from '@greypan/web-ui'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

import { query } from '@/__tests__/test-utils'
import type { McpSettingsLibrarySubPage, McpSettingsTab } from '@/composables/use-mcp-ui-filter-sync'
import { useSettingsStore } from '@/stores/settings'

import SettingsDialog from '../index.vue'

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

describe('SettingsDialog 受控导航与 MCP 直达', () => {
  it('覆盖冷挂载直达子页、热切换子页、手动切 Tab 重置子页、宿主手动重开回常规、以及关闭后同 tick 直达子页', async () => {
    await page.viewport(1280, 720)
    setActivePinia(createPinia())
    const settings = useSettingsStore()
    settings.snapshot = { ...settings.snapshot, mcpEnabled: true }

    const open = ref(true)
    const tab = ref<McpSettingsTab>('library')
    const librarySubPage = ref<McpSettingsLibrarySubPage>('sync')
    const emittedTabs: McpSettingsTab[] = []
    const emittedSubPages: McpSettingsLibrarySubPage[] = []

    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)

    const app = createApp({
      render: () =>
        h(SettingsDialog, {
          open: open.value,
          tab: tab.value,
          librarySubPage: librarySubPage.value,
          'onUpdate:open': (v: boolean) => {
            open.value = v
          },
          'onUpdate:tab': (nextTab: McpSettingsTab) => {
            tab.value = nextTab
            emittedTabs.push(nextTab)
          },
          'onUpdate:librarySubPage': (nextSubPage: McpSettingsLibrarySubPage) => {
            librarySubPage.value = nextSubPage
            emittedSubPages.push(nextSubPage)
          }
        })
    })
    apps.push(app)
    app.mount(host)
    await nextTick()

    const dialog = query<WebUiDialog>(host, 'web-ui-dialog')
    await dialog.updateComplete

    // 1) 冷挂载：直接停在「自动同步文件夹」子页，不被内部重置覆盖且不产生回声事件
    await vi.waitFor(() => {
      expect(host.querySelector('[data-sync-empty-state]')).not.toBeNull()
      expect(query<HTMLElement>(host, '[data-settings-dialog-title]').textContent?.trim()).toBe('自动同步文件夹')
    })
    expect(emittedTabs).toEqual([])
    expect(emittedSubPages).toEqual([])

    // 2) 已打开状态下热切换到 RSS 子页
    tab.value = 'library'
    librarySubPage.value = 'rss'
    await nextTick()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-rss-empty-state]')).not.toBeNull()
      expect(query<HTMLElement>(host, '[data-settings-dialog-title]').textContent?.trim()).toBe('RSS 订阅')
    })
    expect(emittedTabs).toEqual([])
    expect(emittedSubPages).toEqual([])

    // 3) 用户在弹窗内手动切换 Tab：直接 emit update:tab 并同步将 librarySubPage 重置为 root
    const segmented = query<WebUiSegmented>(host, 'web-ui-segmented[aria-label="设置分区"]')
    const appearanceTrigger = [...segmented.querySelectorAll<WebUiRadio>('web-ui-segmented-trigger')].find(
      item => item.value === 'appearance'
    )
    if (!appearanceTrigger) throw new Error('appearance tab trigger not found')
    await userEvent.click(appearanceTrigger)
    await vi.waitFor(() => {
      expect(segmented.value).toBe('appearance')
      expect(host.querySelector('[data-rss-empty-state]')).toBeNull()
    })
    expect(tab.value).toBe('appearance')
    expect(librarySubPage.value).toBe('root')
    expect(emittedTabs).toEqual(['appearance'])
    expect(emittedSubPages).toEqual(['root'])

    // 4) 模拟宿主关闭后手动重开（宿主置回 general/root）：回归「常规」且重置子页
    tab.value = 'library'
    librarySubPage.value = 'rss'
    await nextTick()
    open.value = false
    await nextTick()
    tab.value = 'general'
    librarySubPage.value = 'root'
    open.value = true
    await nextTick()
    await vi.waitFor(() => {
      expect(query<HTMLElement>(host, '[data-settings-dialog-title]').textContent?.trim()).toBe('设置')
      expect(host.querySelector('[data-rss-empty-state]')).toBeNull()
      expect(host.querySelector('[data-sync-empty-state]')).toBeNull()
    })

    // 5) 关闭后同 tick 更新 tab/librarySubPage 并重新打开：直达目标子页而不被 open watcher 覆盖
    open.value = false
    await nextTick()
    tab.value = 'library'
    librarySubPage.value = 'sync'
    open.value = true
    await nextTick()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-sync-empty-state]')).not.toBeNull()
      expect(query<HTMLElement>(host, '[data-settings-dialog-title]').textContent?.trim()).toBe('自动同步文件夹')
    })
  })
})
