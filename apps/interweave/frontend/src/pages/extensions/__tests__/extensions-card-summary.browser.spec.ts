import '@/assets/global.css'
import '@greypan/web-ui'

import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { applyLocale } from '@/i18n'
import type { ExtensionManifest, ExtensionsRuntime } from '@/services/extensions'
import { useExtensionsStore } from '@/stores/extensions'

import codeEditorManifest from '../../../../../extensions/code-editor/manifest.json'
import richTextEditorManifest from '../../../../../extensions/rich-text-editor/manifest.json'
import textEditorManifest from '../../../../../extensions/text-editor/manifest.json'
import ExtensionsPage from '../index.vue'

const BUILTIN_MANIFESTS = [codeEditorManifest, richTextEditorManifest, textEditorManifest] as ExtensionManifest[]

const apps: { unmount: () => void }[] = []
const hosts: HTMLElement[] = []

afterEach(async () => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
  await applyLocale('zh-CN')
})

async function mountExtensionsPage() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const store = useExtensionsStore()
  store.setRuntimeForTest(
    fromPartial<ExtensionsRuntime>({
      isAvailable: true,
      list: async () =>
        BUILTIN_MANIFESTS.map(manifest => ({
          manifest,
          source: 'builtin' as const,
          installed: false,
          enabled: false
        })),
      checkUpdates: async () => []
    })
  )

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/extensions', component: ExtensionsPage }]
  })
  await router.push('/extensions')
  await router.isReady()

  const host = document.createElement('div')
  host.style.cssText = 'width:100vw;height:100vh;'
  document.body.append(host)
  hosts.push(host)

  const app = createApp({
    render: () => h(ExtensionsPage)
  })
  app.use(pinia)
  app.use(router)
  apps.push(app)
  app.mount(host)
  await nextTick()
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  return { host }
}

describe('扩展中心内置扩展简介单行完整展示 (#1234)', () => {
  for (const locale of ['zh-CN', 'en'] as const) {
    it(`${locale} 模式下默认桌面窗口 (1280×800) 所有内置扩展卡片简介均不发生水平截断`, async () => {
      await page.viewport(1280, 800)
      await applyLocale(locale)
      const { host } = await mountExtensionsPage()

      let cards: HTMLElement[] = []
      await vi.waitFor(() => {
        cards = [...host.querySelectorAll<HTMLElement>('[data-extension-available-card]')]
        expect(cards).toHaveLength(BUILTIN_MANIFESTS.length)
      })
      for (const card of cards) {
        const summary = card.querySelector<HTMLElement>('[data-extension-summary]')
        expect(summary).not.toBeNull()
        expect(summary!.textContent?.trim().length).toBeGreaterThan(0)
        expect(summary!.scrollWidth).toBeLessThanOrEqual(summary!.clientWidth + 1)
      }
    })
  }
})
