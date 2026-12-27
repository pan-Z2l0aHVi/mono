import { createDocScrollBehavior, createVueRouterSectionHashReplace, isHashOnlyNavigation } from '@greypan/doc-demo-kit'
import { WEB_UI_AGENT_SKILL_SECTION_ID } from '@greypan/doc-demo-kit/web-ui-catalog'
import { createPinia } from 'pinia'
import { describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import readmeZh from '@/generated/readme/README.CN.meta'
import readmeEn from '@/generated/readme/README.meta'
import { loadShellLocale } from '@/i18n/locale'
import Home from '@/pages/home/index.vue'
import { scrollSpyNavigationGuard } from '@/router/guards'

describe('首页查看使用指南锚点与 README 契约', () => {
  it('README.CN.meta 与 README.meta 的 Agent Skill 标题与 WEB_UI_AGENT_SKILL_SECTION_ID 一致', () => {
    const zhNode = readmeZh.find(node => node.id === WEB_UI_AGENT_SKILL_SECTION_ID)
    const enNode = readmeEn.find(node => node.id === WEB_UI_AGENT_SKILL_SECTION_ID)
    expect(zhNode, `README.CN.meta 缺少 id=${WEB_UI_AGENT_SKILL_SECTION_ID}`).toBeTruthy()
    expect(zhNode?.content, 'README.CN.meta 章节序号漂移').toBe('Agent Skill')
    expect(enNode, `README.meta 缺少 id=${WEB_UI_AGENT_SKILL_SECTION_ID}`).toBeTruthy()
    expect(enNode?.content, 'README.meta 章节序号漂移').toBe('Agent Skill')
  })

  it('点击“查看使用指南”跳转到 /getting-started#section-18，且真实 Vue Router 与统一适配器协作跳过 scroll-spy 滚动', async () => {
    localStorage.setItem('locale', 'zh-CN')
    await loadShellLocale()
    const scrollBehaviorResults: unknown[] = []
    const baseScrollBehavior = createDocScrollBehavior(scrollSpyNavigationGuard)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: Home },
        { path: '/getting-started', component: { render: () => h('div', { 'data-testid': 'gs' }) } }
      ],
      scrollBehavior(to, from, savedPosition) {
        const result = baseScrollBehavior(to, from, savedPosition)
        scrollBehaviorResults.push({ fullPath: to.fullPath, hashOnly: isHashOnlyNavigation(to, from), result })
        return result
      }
    })
    await router.push('/')
    await router.isReady()

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp({ render: () => h(RouterView) })
    app.use(createPinia()).use(router).mount(host)

    try {
      const buttons = [...host.querySelectorAll('web-ui-button')]
      const guideBtn = buttons.find(btn => btn.textContent?.includes('查看使用指南')) as HTMLElement | undefined
      expect(guideBtn).toBeTruthy()
      guideBtn!.click()

      await vi.waitFor(() => {
        expect(router.currentRoute.value.path).toBe('/getting-started')
        expect(router.currentRoute.value.hash).toBe(`#${WEB_UI_AGENT_SKILL_SECTION_ID}`)
      })

      scrollBehaviorResults.length = 0
      const replaceHash = createVueRouterSectionHashReplace(router, scrollSpyNavigationGuard)
      await replaceHash('#section-5')

      expect(router.currentRoute.value.hash).toBe('#section-5')
      await vi.waitFor(() => {
        expect(scrollBehaviorResults).toContainEqual({
          fullPath: '/getting-started#section-5',
          hashOnly: true,
          result: false
        })
      })
    } finally {
      app.unmount()
      host.remove()
      localStorage.clear()
    }
  })
})
