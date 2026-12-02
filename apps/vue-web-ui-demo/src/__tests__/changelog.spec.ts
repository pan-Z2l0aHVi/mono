import '@/locales/main.loader.js'

import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { describe, expect, it } from 'vite-plus/test'
import { createSSRApp, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { renderToString } from 'vue/server-renderer'
import { loadLocale } from 'wuchale/load-utils'

import Changelog from '../pages/changelog.vue'

// 壳文案（含静态「更新日志」H1）经 wuchale 改写：先提交语种 catalog，断言里才有文本。
await loadLocale('zh-CN')

/*
 * 整份 CHANGELOG.md 有 3k+ 节点，jsdom 挂载在 CI 的负载下会撞默认的 5s。这里只验产出内容，
 * 用静态渲染把 DOM 构建换成字符串拼接，断言与挂载后取 DOM 等价。
 */
describe('更新日志页', () => {
  it('从 CHANGELOG.md 原样渲染整份文档', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Changelog }] })
    await router.push('/')
    const app = createSSRApp({ render: () => h(Changelog) })
      .use(router)
      .use(VueQueryPlugin, { queryClient: new QueryClient() })
    const markup = await renderToString(app)

    // 页面壳在 markdown 之外补一个静态 H1；markdown 自带的包名 H1 原样保留。
    expect(markup).toMatch(/<h1 class="mdm-heading">更新日志<\/h1>/)
    expect(markup).toMatch(
      /<h1[^>]*><a[^>]*href="#section-1"[^>]*><web-ui-icon[^>]*class="mdm-heading-mark"[^>]*><\/web-ui-icon><span>@greypan\/web-ui<\/span><\/a><\/h1>/
    )
    // 版本号来自 CHANGELOG.md，会随发版变化：这里只校验形状，不写死具体版本。
    expect(markup).toMatch(
      /<h2[^>]*><a[^>]*href="#section-2"[^>]*><web-ui-icon[^>]*class="mdm-heading-mark"[^>]*><\/web-ui-icon><span>\d+\.\d+\.\d+<\/span><\/a><\/h2>/
    )
    expect(markup).toContain('mdm-heading')
    // 围栏代码块来自 CHANGELOG.md，渲染成 codeblock 卡片。
    expect(markup).toContain('data-codeblock')
    expect(markup).not.toContain('# @greypan/web-ui')
  })
})
