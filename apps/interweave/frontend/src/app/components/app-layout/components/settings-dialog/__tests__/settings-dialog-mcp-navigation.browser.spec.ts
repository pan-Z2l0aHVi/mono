import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiDialog } from '@greypan/web-ui'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

import { query } from '@/__tests__/test-utils'
import type { McpSettingsLibrarySubPage, McpSettingsTab } from '@/composables/use-mcp-ui-filter-sync'
import { useSettingsStore } from '@/stores/settings'

import SettingsDialog from '../index.vue'

interface SettingsNavigationTarget {
  seq: number
  tab: McpSettingsTab
  librarySubPage: McpSettingsLibrarySubPage
}

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

describe('SettingsDialog MCP 程序化导航', () => {
  it('覆盖冷挂载直达子页、热切换子页、手工重开回常规、以及关闭后同 tick 程序化打开子页', async () => {
    await page.viewport(1280, 720)
    setActivePinia(createPinia())
    const settings = useSettingsStore()
    settings.snapshot = { ...settings.snapshot, mcpEnabled: true }

    const open = ref(true)
    const navigation = ref<SettingsNavigationTarget | null>({
      seq: 1,
      tab: 'library',
      librarySubPage: 'sync'
    })
    const emittedTabs: McpSettingsTab[] = []
    const emittedSubPages: McpSettingsLibrarySubPage[] = []

    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)

    const app = createApp({
      render: () =>
        h(SettingsDialog, {
          open: open.value,
          navigation: navigation.value,
          'onUpdate:open': (v: boolean) => {
            open.value = v
          },
          'onUpdate:tab': (tab: McpSettingsTab) => {
            emittedTabs.push(tab)
          },
          'onUpdate:librarySubPage': (subPage: McpSettingsLibrarySubPage) => {
            emittedSubPages.push(subPage)
          }
        })
    })
    apps.push(app)
    app.mount(host)
    await nextTick()

    const dialog = query<WebUiDialog>(host, 'web-ui-dialog')
    await dialog.updateComplete

    // 1) 冷挂载：直接停在「自动同步文件夹」子页，不被 watch(activeTab) 清空
    await vi.waitFor(() => {
      expect(host.querySelector('[data-sync-empty-state]')).not.toBeNull()
      expect(query<HTMLElement>(host, '[data-settings-dialog-title]').textContent?.trim()).toBe('自动同步文件夹')
    })
    expect(emittedTabs.at(-1)).toBe('library')
    expect(emittedSubPages.at(-1)).toBe('sync')

    // 2) 已打开状态下热切换到 RSS 子页
    navigation.value = { seq: 2, tab: 'library', librarySubPage: 'rss' }
    await nextTick()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-rss-empty-state]')).not.toBeNull()
      expect(query<HTMLElement>(host, '[data-settings-dialog-title]').textContent?.trim()).toBe('RSS 订阅')
    })
    expect(emittedTabs.at(-1)).toBe('library')
    expect(emittedSubPages.at(-1)).toBe('rss')

    // 3) 关闭后不递增 navigation.seq（模拟用户手工重开设置）：应回归「常规」且重置子页
    open.value = false
    await nextTick()
    open.value = true
    await nextTick()
    await vi.waitFor(() => {
      expect(query<HTMLElement>(host, '[data-settings-dialog-title]').textContent?.trim()).toBe('设置')
      expect(host.querySelector('[data-rss-empty-state]')).toBeNull()
      expect(host.querySelector('[data-sync-empty-state]')).toBeNull()
    })
    expect(emittedTabs.at(-1)).toBe('general')
    expect(emittedSubPages.at(-1)).toBe('root')

    // 4) 关闭后同 tick 更新 navigation.seq 并重新打开：直达目标子页而不被 open watcher 覆盖
    open.value = false
    await nextTick()
    navigation.value = { seq: 3, tab: 'library', librarySubPage: 'sync' }
    open.value = true
    await nextTick()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-sync-empty-state]')).not.toBeNull()
      expect(query<HTMLElement>(host, '[data-settings-dialog-title]').textContent?.trim()).toBe('自动同步文件夹')
    })
    expect(emittedTabs.at(-1)).toBe('library')
    expect(emittedSubPages.at(-1)).toBe('sync')
  })
})
