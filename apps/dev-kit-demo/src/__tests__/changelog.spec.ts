import { createHead } from '@unhead/vue/client'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createMemoryHistory, createRouter } from 'vue-router'

import { ensureExampleDoc } from '@/i18n/locale'

import BrowserKitChangelog from '../pages/browser-kit/changelog/index.vue'
import CodeblockSandboxChangelog from '../pages/codeblock-sandbox/changelog/index.vue'
import DepsReloadChangelog from '../pages/deps-reload/changelog/index.vue'
import JsKitChangelog from '../pages/js-kit/changelog/index.vue'
import UnpluginWebComponentsChangelog from '../pages/unplugin-web-components/changelog/index.vue'

enableAutoUnmount(afterEach)

describe('更新日志页', () => {
  it('从 js-kit CHANGELOG.md 原样渲染文档', async () => {
    await ensureExampleDoc('js-kit/CHANGELOG')
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: JsKitChangelog }]
    })
    await router.push('/')
    await router.isReady()
    const wrapper = mount(JsKitChangelog, { global: { plugins: [router, createHead()] } })
    await flushPromises()

    const markup = wrapper.html()
    // 页面壳在 markdown 之外补一个静态 H1；markdown 自带的包名 H1 原样保留。
    expect(markup).toMatch(/<h1 class="mdm-heading">更新日志<\/h1>/)
    expect(markup).toMatch(
      /<h1[^>]*>\s*<a[^>]*href="#section-1"[^>]*>\s*<web-ui-icon[^>]*class="mdm-heading-mark"[^>]*>\s*<\/web-ui-icon>\s*<span>@greypan\/js-kit<\/span>\s*<\/a>\s*<\/h1>/
    )
    expect(markup).toMatch(
      /<h2[^>]*>\s*<a[^>]*href="#section-2"[^>]*>\s*<web-ui-icon[^>]*class="mdm-heading-mark"[^>]*>\s*<\/web-ui-icon>\s*<span>\d+\.\d+\.\d+<\/span>\s*<\/a>\s*<\/h2>/
    )
    expect(markup).toContain('mdm-heading')
    wrapper.unmount()
  })

  it('从 browser-kit CHANGELOG.md 原样渲染文档', async () => {
    await ensureExampleDoc('browser-kit/CHANGELOG')
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: BrowserKitChangelog }]
    })
    await router.push('/')
    await router.isReady()
    const wrapper = mount(BrowserKitChangelog, { global: { plugins: [router, createHead()] } })
    await flushPromises()

    const markup = wrapper.html()
    expect(markup).toMatch(/<h1 class="mdm-heading">更新日志<\/h1>/)
    expect(markup).toMatch(
      /<h1[^>]*>\s*<a[^>]*href="#section-1"[^>]*>\s*<web-ui-icon[^>]*class="mdm-heading-mark"[^>]*>\s*<\/web-ui-icon>\s*<span>@greypan\/browser-kit<\/span>\s*<\/a>\s*<\/h1>/
    )
    expect(markup).toMatch(
      /<h2[^>]*>\s*<a[^>]*href="#section-2"[^>]*>\s*<web-ui-icon[^>]*class="mdm-heading-mark"[^>]*>\s*<\/web-ui-icon>\s*<span>\d+\.\d+\.\d+<\/span>\s*<\/a>\s*<\/h2>/
    )
    expect(markup).toContain('mdm-heading')
    wrapper.unmount()
  })

  it('从 deps-reload CHANGELOG.md 原样渲染文档', async () => {
    await ensureExampleDoc('deps-reload/CHANGELOG')
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: DepsReloadChangelog }]
    })
    await router.push('/')
    await router.isReady()
    const wrapper = mount(DepsReloadChangelog, { global: { plugins: [router, createHead()] } })
    await flushPromises()

    const markup = wrapper.html()
    expect(markup).toMatch(/<h1 class="mdm-heading">更新日志<\/h1>/)
    expect(markup).toMatch(
      /<h1[^>]*>\s*<a[^>]*href="#section-1"[^>]*>\s*<web-ui-icon[^>]*class="mdm-heading-mark"[^>]*>\s*<\/web-ui-icon>\s*<span>@greypan\/deps-reload<\/span>\s*<\/a>\s*<\/h1>/
    )
    expect(markup).toMatch(
      /<h2[^>]*>\s*<a[^>]*href="#section-2"[^>]*>\s*<web-ui-icon[^>]*class="mdm-heading-mark"[^>]*>\s*<\/web-ui-icon>\s*<span>\d+\.\d+\.\d+<\/span>\s*<\/a>\s*<\/h2>/
    )
    expect(markup).toContain('mdm-heading')
    wrapper.unmount()
  })

  it('从 unplugin-web-components CHANGELOG.md 原样渲染文档', async () => {
    await ensureExampleDoc('unplugin-web-components/CHANGELOG')
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: UnpluginWebComponentsChangelog }]
    })
    await router.push('/')
    await router.isReady()
    const wrapper = mount(UnpluginWebComponentsChangelog, { global: { plugins: [router, createHead()] } })
    await flushPromises()

    const markup = wrapper.html()
    expect(markup).toMatch(/<h1 class="mdm-heading">更新日志<\/h1>/)
    expect(markup).toMatch(
      /<h1[^>]*>\s*<a[^>]*href="#section-1"[^>]*>\s*<web-ui-icon[^>]*class="mdm-heading-mark"[^>]*>\s*<\/web-ui-icon>\s*<span>@greypan\/unplugin-web-components<\/span>\s*<\/a>\s*<\/h1>/
    )
    expect(markup).toMatch(
      /<h2[^>]*>\s*<a[^>]*href="#section-2"[^>]*>\s*<web-ui-icon[^>]*class="mdm-heading-mark"[^>]*>\s*<\/web-ui-icon>\s*<span>\d+\.\d+\.\d+<\/span>\s*<\/a>\s*<\/h2>/
    )
    expect(markup).toContain('mdm-heading')
    wrapper.unmount()
  })

  it('从 codeblock-sandbox CHANGELOG.md 原样渲染文档', async () => {
    await ensureExampleDoc('codeblock-sandbox/CHANGELOG')
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: CodeblockSandboxChangelog }]
    })
    await router.push('/')
    await router.isReady()
    const wrapper = mount(CodeblockSandboxChangelog, { global: { plugins: [router, createHead()] } })
    await flushPromises()

    const markup = wrapper.html()
    expect(markup).toMatch(/<h1 class="mdm-heading">更新日志<\/h1>/)
    expect(markup).toMatch(
      /<h1[^>]*>\s*<a[^>]*href="#section-1"[^>]*>\s*<web-ui-icon[^>]*class="mdm-heading-mark"[^>]*>\s*<\/web-ui-icon>\s*<span>@greypan\/codeblock-sandbox<\/span>\s*<\/a>\s*<\/h1>/
    )
    expect(markup).toMatch(
      /<h2[^>]*>\s*<a[^>]*href="#section-2"[^>]*>\s*<web-ui-icon[^>]*class="mdm-heading-mark"[^>]*>\s*<\/web-ui-icon>\s*<span>\d+\.\d+\.\d+<\/span>\s*<\/a>\s*<\/h2>/
    )
    expect(markup).toContain('mdm-heading')
    wrapper.unmount()
  })
})
