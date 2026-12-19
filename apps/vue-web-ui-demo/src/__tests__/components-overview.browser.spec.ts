import '@/assets/global.css'

import { setViewport } from '@greypan/doc-demo-kit/testing/viewport'
import { COMPONENTS_OVERVIEW_ITEMS } from '@greypan/doc-demo-kit/web-ui-catalog'
import type { WebUiCheckbox, WebUiDialog, WebUiDrawer, WebUiRadio, WebUiTheme } from '@greypan/web-ui'
import { createHead } from '@unhead/vue/client'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from 'vue-router/auto-routes'

import { query } from '@/__tests__/test-utils'
import AppShell from '@/app/index.vue'
import { loadDemoLocale } from '@/i18n/locale'
import { installRouteGuards } from '@/router/guards'
import { routeProgress } from '@/router/progress'
import { useUiStore } from '@/stores/ui'

type PreviewHost = HTMLElement & {
  swipe: boolean
  closable: boolean
  indicator: boolean
  toolbar: boolean
  nav: boolean
}

function findImagePreview(): PreviewHost | null {
  const theme = document.querySelector('web-ui-theme')
  return (
    (theme?.shadowRoot?.querySelector('web-ui-image-preview') as PreviewHost | null) ??
    (document.querySelector('web-ui-image-preview') as PreviewHost | null)
  )
}

let activeWrapper: VueWrapper | null = null

function assertNoControlShadowOverflow(container: HTMLElement) {
  const controls = container.querySelectorAll(
    'web-ui-input, web-ui-textarea, web-ui-select, web-ui-multi-select, web-ui-autocomplete, web-ui-combobox'
  )
  for (const el of controls) {
    const hostRect = el.getBoundingClientRect()
    const shadow = el.shadowRoot
    if (!shadow) continue
    let maxRight = hostRect.right
    for (const node of shadow.querySelectorAll('*')) {
      if (getComputedStyle(node).visibility === 'hidden') continue
      const r = node.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        maxRight = Math.max(maxRight, r.right)
      }
    }
    expect(maxRight - hostRect.right).toBeLessThanOrEqual(1)
  }
}

describe('Vue /components 组件总览浏览器冒烟', () => {
  afterEach(async () => {
    findImagePreview()?.remove()
    activeWrapper?.unmount()
    activeWrapper = null
    localStorage.clear()
    await setViewport(1280, 900)
  })

  it('桌面与移动视口下无横向溢出、表单控件无内部溢出、单多选初态正确且核心交互触发器可用', async () => {
    await setViewport(1280, 900)
    localStorage.setItem('locale', 'zh-CN')
    await loadDemoLocale('zh-CN')

    const router = createRouter({
      history: createMemoryHistory(),
      routes
    })
    installRouteGuards(router, routeProgress)
    await router.push('/components')
    await router.isReady()

    const pinia = createPinia()
    setActivePinia(pinia)
    const head = createHead()
    activeWrapper = mount(AppShell, {
      attachTo: document.body,
      global: {
        plugins: [pinia, router, head]
      }
    })
    await nextTick()

    const container = query<HTMLElement>(document, '[data-testid="components-overview"]')
    expect(container.querySelectorAll('[data-overview-component]').length).toBe(COMPONENTS_OVERVIEW_ITEMS.length)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    assertNoControlShadowOverflow(container)

    await expect.poll(() => query<WebUiRadio>(container, 'web-ui-radio').checked).toBe(true)
    await expect.poll(() => query<WebUiCheckbox>(container, 'web-ui-checkbox').checked).toBe(true)

    // Dialog 底部按钮序（保存更改 primary 在上，取消 secondary 在下）
    const dialog = query<WebUiDialog>(container, 'web-ui-dialog')
    const dialogFooterButtons = Array.from(dialog.querySelectorAll('web-ui-button[slot="footer"]'))
    expect(dialogFooterButtons.map(btn => btn.getAttribute('variant'))).toEqual(['primary', 'secondary'])

    // Drawer 8 层嵌套配置与桌面端方向（right、draggable、fullable、无 closable、1~7 层有 secondary full 按钮、第 8 层无）
    const drawers = Array.from(container.querySelectorAll<WebUiDrawer>('web-ui-drawer'))
    expect(drawers.length).toBe(8)
    const drawer = drawers[0]
    expect(drawer.draggable).toBe(true)
    expect(drawer.fullable).toBe(true)
    expect(drawer.closable).toBe(false)
    expect(drawer.placement).toBe('right')
    const drawerNextBtn = query<HTMLElement>(drawer, 'web-ui-button[slot="footer"]')
    expect(drawerNextBtn.getAttribute('variant')).toBe('secondary')
    expect(drawerNextBtn.hasAttribute('full')).toBe(true)
    expect(drawers[drawers.length - 1].querySelector('[slot="footer"]')).toBeNull()

    // 点击抽屉触发器并连续打开第 2 层
    const drawerTrigger = query<HTMLElement>(container, '[data-testid="overview-drawer-trigger"]')
    await userEvent.click(drawerTrigger)
    await expect.poll(() => drawers[0].open).toBe(true)
    await userEvent.click(drawerNextBtn)
    await expect.poll(() => drawers[1].open).toBe(true)
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => drawers[1].open).toBe(false)
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => drawers[0].open).toBe(false)

    // Empty 同时具备标题与描述、SVGDrawLines 为 ghost 图标按钮、Shake 具备页面抖动按钮
    const empty = query<HTMLElement>(container, 'web-ui-empty')
    expect(empty.getAttribute('title')).toBeTruthy()
    expect(empty.getAttribute('description')).toBeTruthy()
    expect(query<HTMLElement>(container, '[data-overview-component="svg-draw-lines"]').getAttribute('variant')).toBe(
      'ghost'
    )
    expect(container.querySelector('[data-testid="overview-shake-page"]')).not.toBeNull()

    const ui = useUiStore(pinia)
    ui.setAppearance('dark')
    await expect.poll(() => query<WebUiTheme>(document, 'web-ui-theme').appearance).toBe('dark')

    // 移动端视口：无横向溢出、抽屉自动切为 bottom 弹出
    await setViewport(390, 844)
    expect(window.innerWidth).toBe(390)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    assertNoControlShadowOverflow(container)
    await expect.poll(() => drawer.placement).toBe('bottom')

    // 移动端点击图片预览：开启 swipe / closable / indicator，不开启 toolbar / nav
    const previewTrigger = query<HTMLElement>(container, '[data-overview-component="image-preview"]')
    await userEvent.click(previewTrigger)
    await expect.poll(() => findImagePreview()).not.toBeNull()
    const mobilePreview = findImagePreview()!
    expect(mobilePreview.swipe).toBe(true)
    expect(mobilePreview.closable).toBe(true)
    expect(mobilePreview.indicator).toBe(true)
    expect(mobilePreview.toolbar).toBe(false)
    expect(mobilePreview.nav).toBe(false)
    mobilePreview.remove()

    // 切回桌面视口：抽屉回到 right、图片预览开启 toolbar / closable / nav / indicator、对话框可打开
    await setViewport(1280, 900)
    await expect.poll(() => drawer.placement).toBe('right')
    await userEvent.click(previewTrigger)
    await expect.poll(() => findImagePreview()).not.toBeNull()
    const desktopPreview = findImagePreview()!
    expect(desktopPreview.toolbar).toBe(true)
    expect(desktopPreview.closable).toBe(true)
    expect(desktopPreview.nav).toBe(true)
    expect(desktopPreview.indicator).toBe(true)
    expect(desktopPreview.swipe).toBe(false)
    desktopPreview.remove()

    const dialogTrigger = query<HTMLElement>(container, '[data-testid="overview-dialog-trigger"]')
    await userEvent.click(dialogTrigger)
    await expect.poll(() => dialog.open).toBe(true)
  })
})
