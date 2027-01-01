import '@/assets/global.css'
import '@greypan/web-ui'

import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { applyLocale } from '@/i18n'
import type { ExtensionManifest, ExtensionsRuntime } from '@/services/extensions'
import { useExtensionsStore } from '@/stores/extensions'

import codeEditorManifest from '../../../../../extensions/code-editor/manifest.json'
import richTextEditorManifest from '../../../../../extensions/rich-text-editor/manifest.json'
import ExtensionsPage from '../index.vue'

const BUILTIN_MANIFESTS = [codeEditorManifest, richTextEditorManifest] as ExtensionManifest[]

const apps: { unmount: () => void }[] = []
const hosts: HTMLElement[] = []

afterEach(async () => {
  vi.restoreAllMocks()
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
  await applyLocale('zh-CN')
})

function hasVisibleOutline(el: HTMLElement): boolean {
  const style = getComputedStyle(el)
  return (
    style.outlineStyle !== 'none' && style.outlineColor !== 'rgba(0, 0, 0, 0)' && style.outlineColor !== 'transparent'
  )
}

function advanceClockPastPointerWindow(offsetMs = 2500): void {
  const realNow = Date.now.bind(Date)
  vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offsetMs)
}

async function mountInstalledExtensionsPage() {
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
          installed: true,
          enabled: true,
          sizeBytes: 405 * 1024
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

describe('扩展页卡片右键菜单与详情抽屉关闭焦点环回归（浏览器）', () => {
  it('右键打开扩展卡片菜单停留 >1s 后按 Escape 关闭不应显示焦点环，按 Tab 后恢复可见', async () => {
    await page.viewport(1280, 800)
    const { host } = await mountInstalledExtensionsPage()

    let cards: HTMLElement[] = []
    await vi.waitFor(() => {
      cards = [...host.querySelectorAll<HTMLElement>('[data-extension-card]')]
      expect(cards.length).toBeGreaterThanOrEqual(2)
    })

    const firstCard = cards[0]!

    await userEvent.click(firstCard, { button: 'right' })
    await vi.waitFor(() => {
      expect(document.querySelector('dialog[data-wui-menu-scrim][open]')).not.toBeNull()
    })

    advanceClockPastPointerWindow()

    await userEvent.keyboard('{Escape}')
    await vi.waitFor(() => {
      expect(document.querySelector('dialog[data-wui-menu-scrim]')).toBeNull()
      expect(document.activeElement).toBe(firstCard)
    })

    expect(firstCard.dataset.wuiPointerFocus).toBe('true')
    expect(hasVisibleOutline(firstCard), '右键菜单关闭归还焦点到卡片时不应显示焦点环').toBe(false)

    // 按 Tab 后卡片焦点环抑制立即解除，下一可聚焦控件正常亮环
    await userEvent.keyboard('{Tab}')
    await vi.waitFor(() => {
      expect(document.activeElement).not.toBe(firstCard)
    })
    expect(firstCard.hasAttribute('data-wui-pointer-focus')).toBe(false)
    const active = document.activeElement as HTMLElement
    expect(active.hasAttribute('data-wui-pointer-focus')).toBe(false)
    let focusTarget: HTMLElement = active
    while (focusTarget.shadowRoot?.activeElement instanceof HTMLElement) {
      focusTarget = focusTarget.shadowRoot.activeElement
    }
    expect(hasVisibleOutline(focusTarget), 'Tab 导航后下一聚焦控件应正常显示焦点环').toBe(true)
  })

  it('鼠标左键点击打开详情抽屉停留 >1s 后按 Escape 关闭不显示焦点环；键盘 Enter 打开关闭则显示', async () => {
    await page.viewport(1280, 800)
    const { host } = await mountInstalledExtensionsPage()

    let firstCard: HTMLElement | null = null
    await vi.waitFor(() => {
      firstCard = host.querySelector<HTMLElement>('[data-extension-card]')
      expect(firstCard).not.toBeNull()
    })

    const card = firstCard!
    const drawer = host.querySelector<HTMLElement>('[data-extension-detail-drawer]')!

    // 1. 鼠标点击卡片打开详情抽屉 → 停留 >1s → Escape 关闭
    await userEvent.click(card)
    await vi.waitFor(() => {
      expect(drawer.shadowRoot?.querySelector('dialog[open]')).not.toBeNull()
    })

    advanceClockPastPointerWindow()

    await userEvent.keyboard('{Escape}')
    await vi.waitFor(() => {
      expect(drawer.shadowRoot?.querySelector('dialog[open]')).toBeNull()
      expect(document.activeElement).toBe(card)
    })

    expect(card.dataset.wuiPointerFocus).toBe('true')
    expect(hasVisibleOutline(card), '鼠标打开详情抽屉后 Escape 关闭不应显示焦点环').toBe(false)

    // 2. 键盘 Enter 打开详情抽屉 → Escape 关闭 → 焦点环正常可见
    vi.restoreAllMocks()
    card.focus()
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => {
      expect(drawer.shadowRoot?.querySelector('dialog[open]')).not.toBeNull()
    })

    await userEvent.keyboard('{Escape}')
    await vi.waitFor(() => {
      expect(drawer.shadowRoot?.querySelector('dialog[open]')).toBeNull()
      expect(document.activeElement).toBe(card)
    })

    expect(card.hasAttribute('data-wui-pointer-focus')).toBe(false)
    expect(card.matches(':focus-visible')).toBe(true)
    expect(hasVisibleOutline(card), '键盘打开详情抽屉后 Escape 关闭应显示焦点环').toBe(true)
  })
})
