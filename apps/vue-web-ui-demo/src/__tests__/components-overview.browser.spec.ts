import '@/assets/global.css'

import { setViewport } from '@greypan/doc-demo-kit/testing/viewport'
import { COMPONENTS_OVERVIEW_ITEMS } from '@greypan/doc-demo-kit/web-ui-catalog'
import type { WebUiDialog, WebUiTheme } from '@greypan/web-ui'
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

describe('Vue /components 组件总览浏览器冒烟', () => {
  afterEach(async () => {
    activeWrapper?.unmount()
    activeWrapper = null
    localStorage.clear()
    await setViewport(1280, 900)
  })

  it('桌面与移动视口下无横向溢出、主题切换正常且核心交互触发器可用', async () => {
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

    const ui = useUiStore(pinia)
    ui.setAppearance('dark')
    await expect.poll(() => query<WebUiTheme>(document, 'web-ui-theme').appearance).toBe('dark')

    // 在无浮层锁滚动的状态下先校验移动端零横向溢出
    await setViewport(390, 844)
    expect(window.innerWidth).toBe(390)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)

    await setViewport(1280, 900)
    const dialog = query<WebUiDialog>(container, 'web-ui-dialog')
    const dialogTrigger = query<HTMLElement>(container, '[data-testid="overview-dialog-trigger"]')
    await userEvent.click(dialogTrigger)
    await expect.poll(() => dialog.open).toBe(true)
  })
})
