import '@/assets/global.css'

import { assertNoA11yViolations, flushWebComponents } from '@greypan/monorepo-kit/a11y'
import type { WebUiTheme } from '@greypan/web-ui'
import { createHead } from '@unhead/vue/client'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { defineComponent, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import AppShell from '@/app/index.vue'
import { loadShellLocale } from '@/i18n/locale'

let wrapper: VueWrapper | null = null

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  localStorage.clear()
  document.body.replaceChildren()
})

describe('vue-web-ui-demo 无障碍与动效变体冒烟（浏览器）', () => {
  it('web-ui-theme[motion="reduced"] 在非 OS reduced-motion 下激活 Tailwind motion-reduce 变体', async () => {
    const theme = document.createElement('web-ui-theme') as WebUiTheme
    theme.motion = 'full'
    const probe = document.createElement('div')
    probe.className = 'transition-transform duration-150 motion-reduce:transition-none'
    theme.append(probe)
    document.body.append(theme)
    await theme.updateComplete

    expect(getComputedStyle(probe).transitionProperty).toContain('transform')

    theme.motion = 'reduced'
    await theme.updateComplete
    expect(getComputedStyle(probe).transitionProperty).toBe('none')
  })

  it('应用外壳页面级 axe-core 扫描零违规', async () => {
    await loadShellLocale()
    const PageStub = defineComponent({
      template: '<section><h1>Web UI Vue Demo</h1><p>Overview content</p></section>'
    })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/home', component: PageStub }]
    })
    await router.push('/home')
    await router.isReady()

    wrapper = mount(AppShell, {
      attachTo: document.body,
      global: { plugins: [createPinia(), router, createHead()] }
    })
    await nextTick()
    const root = wrapper.element as HTMLElement
    const theme = root.closest<WebUiTheme>('web-ui-theme') ?? root.querySelector<WebUiTheme>('web-ui-theme')
    if (theme) theme.motion = 'reduced'
    await flushWebComponents(root)

    await expect(assertNoA11yViolations(root, { profile: 'page' })).resolves.toBeUndefined()
  })
})
