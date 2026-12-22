import { describe, expect, it } from 'vite-plus/test'

import { createAppShellState, webUiBackTopAriaLabel, webUiLayoutAriaLabels } from '../app-shell'

describe('app-shell a11y helpers', () => {
  it('returns Chinese aria labels for zh-CN', () => {
    expect(webUiLayoutAriaLabels('zh-CN')).toEqual({
      mainNavigation: '主导航',
      openNavigationMenu: '打开导航菜单',
      collapseSidebar: '收起侧边栏',
      expandSidebar: '展开侧边栏',
      resizeSidebar: '调整侧边栏宽度'
    })
    expect(webUiBackTopAriaLabel('zh-CN')).toBe('返回顶部')
  })

  it('returns English aria labels for en', () => {
    expect(webUiLayoutAriaLabels('en')).toEqual({
      mainNavigation: 'Main navigation',
      openNavigationMenu: 'Open navigation menu',
      collapseSidebar: 'Collapse sidebar',
      expandSidebar: 'Expand sidebar',
      resizeSidebar: 'Resize sidebar'
    })
    expect(webUiBackTopAriaLabel('en')).toBe('Back to top')
  })

  it('supports custom defaultSidebarWidthPx in createAppShellState', () => {
    const shell = createAppShellState({ defaultSidebarWidthPx: '260px' })
    expect(shell.getSnapshot().sidebarWidth).toBe('260px')
  })
})
