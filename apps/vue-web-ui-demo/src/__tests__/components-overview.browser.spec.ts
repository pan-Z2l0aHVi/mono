import '@/assets/global.css'

import { setViewport } from '@greypan/doc-demo-kit/testing/viewport'
import { COMPONENTS_OVERVIEW_ITEMS } from '@greypan/doc-demo-kit/web-ui-catalog'
import type { WebUiCheckbox, WebUiDialog, WebUiRadio, WebUiTheme } from '@greypan/web-ui'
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

let activeWrapper: VueWrapper | null = null

function assertNoControlShadowOverflow(container: HTMLElement) {
  const controls = container.querySelectorAll('web-ui-input, web-ui-textarea, web-ui-select, web-ui-autocomplete')
  for (const el of controls) {
    const hostRect = el.getBoundingClientRect()
    const shadow = el.shadowRoot
    if (!shadow) continue
    let maxRight = hostRect.right
    for (const node of shadow.querySelectorAll('*')) {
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

    const ui = useUiStore(pinia)
    ui.setAppearance('dark')
    await expect.poll(() => query<WebUiTheme>(document, 'web-ui-theme').appearance).toBe('dark')

    // 在无浮层锁滚动的状态下先校验移动端零横向溢出与控件无内部溢出
    await setViewport(390, 844)
    expect(window.innerWidth).toBe(390)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    assertNoControlShadowOverflow(container)

    await setViewport(1280, 900)
    const dialog = query<WebUiDialog>(container, 'web-ui-dialog')
    const dialogTrigger = query<HTMLElement>(container, '[data-testid="overview-dialog-trigger"]')
    await userEvent.click(dialogTrigger)
    await expect.poll(() => dialog.open).toBe(true)
  })
})
