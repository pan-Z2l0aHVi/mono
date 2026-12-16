import '@/assets/global.css'
import 'virtual:mdm-theme.css'

import { assertNoA11yViolations, flushWebComponents } from '@greypan/monorepo-kit/a11y'
import type { WebUiTheme } from '@greypan/web-ui'
import { createHead } from '@unhead/vue/client'
import { createPinia, disposePinia } from 'pinia'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from 'vue-router/auto-routes'

import App from '@/app/index.vue'
import { loadShellLocale } from '@/i18n/locale'

afterEach(() => {
  localStorage.clear()
  document.body.replaceChildren()
})

describe('dev-kit-demo 无障碍与动效变体冒烟（浏览器）', () => {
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
    const host = document.createElement('div')
    document.body.append(host)
    const router = createRouter({
      history: createMemoryHistory(),
      routes
    })
    await router.push('/home')
    await router.isReady()
    const pinia = createPinia()
    const app = createApp(App).use(pinia).use(router).use(createHead())
    app.mount(host)

    try {
      await nextTick()
      const theme = host.querySelector<WebUiTheme>('web-ui-theme')
      if (theme) theme.motion = 'reduced'
      await flushWebComponents(host)
      await expect(assertNoA11yViolations(host, { profile: 'page' })).resolves.toBeUndefined()
    } finally {
      app.unmount()
      disposePinia(pinia)
      host.remove()
    }
  })
})
