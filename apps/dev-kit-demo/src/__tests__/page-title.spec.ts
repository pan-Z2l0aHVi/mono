import type { MetaNode } from '@greypan/md-to-meta'
import { describe, expect, it } from 'vite-plus/test'

import { resolveDevKitPageTitle } from '../app/page-title'

function docWithH1(content: string): MetaNode[] {
  return [{ label: 'h1', content }]
}

describe('resolveDevKitPageTitle', () => {
  it('壳页按当前语种选择 zh / en 标题', () => {
    const docs = new Map<string, readonly MetaNode[]>()
    expect(resolveDevKitPageTitle('/home', 'zh-CN', docs)).toBe('总览 — Dev Kit Demo')
    expect(resolveDevKitPageTitle('/home', 'en', docs)).toBe('Overview — Dev Kit Demo')
    expect(resolveDevKitPageTitle('/js-kit/getting-started', 'zh-CN', docs)).toBe('js-kit 快速开始 — Dev Kit Demo')
    expect(resolveDevKitPageTitle('/js-kit/getting-started', 'en', docs)).toBe('js-kit Getting Started — Dev Kit Demo')
  })

  it('有效模块页取首个 h1 文本与简短包名，区分同名 shortcut', () => {
    const docs = new Map<string, readonly MetaNode[]>([
      ['browser-kit/storage', docWithH1('存储')],
      ['js-kit/shortcut', docWithH1('安全调用 <code>safeCall</code>')],
      ['browser-kit/shortcut', docWithH1('事件简写')]
    ])

    expect(resolveDevKitPageTitle('/browser-kit/storage', 'zh-CN', docs)).toBe('存储 · browser-kit — Dev Kit Demo')
    expect(resolveDevKitPageTitle('/js-kit/shortcut', 'zh-CN', docs)).toBe('安全调用 safeCall · js-kit — Dev Kit Demo')
    expect(resolveDevKitPageTitle('/browser-kit/shortcut', 'zh-CN', docs)).toBe('事件简写 · browser-kit — Dev Kit Demo')

    docs.set('browser-kit/storage', docWithH1('Storage'))
    expect(resolveDevKitPageTitle('/browser-kit/storage', 'en', docs)).toBe('Storage · browser-kit — Dev Kit Demo')
  })

  it('无效模块或未知路由返回本地化 404 标题', () => {
    const docs = new Map<string, readonly MetaNode[]>()
    expect(resolveDevKitPageTitle('/js-kit/nonexistent', 'zh-CN', docs)).toBe('页面未找到 — Dev Kit Demo')
    expect(resolveDevKitPageTitle('/js-kit/nonexistent', 'en', docs)).toBe('Page Not Found — Dev Kit Demo')
    expect(resolveDevKitPageTitle('/unknown/path', 'zh-CN', docs)).toBe('页面未找到 — Dev Kit Demo')
    expect(resolveDevKitPageTitle('/unknown/path', 'en', docs)).toBe('Page Not Found — Dev Kit Demo')
  })
})
