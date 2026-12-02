import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type * as tanstackRouter from '@tanstack/react-router'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vite-plus/test'

import { Changelog } from '../components/changelog'

vi.mock('@tanstack/react-router', async importOriginal => {
  const actual = await importOriginal<typeof tanstackRouter>()
  return {
    ...actual,
    useSearch: () => ({})
  }
})

/*
 * 整份 CHANGELOG.md 有 3k+ 节点，jsdom 挂载在 CI 的负载下会撞默认的 5s。这里只验产出内容，
 * 用静态渲染把 DOM 构建换成字符串拼接，断言与挂载后取 DOM 等价。
 */
describe('更新日志页', () => {
  it('从 CHANGELOG.md 原样渲染整份文档', () => {
    const client = new QueryClient()
    const markup = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <Changelog />
      </QueryClientProvider>
    )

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
  })
})
