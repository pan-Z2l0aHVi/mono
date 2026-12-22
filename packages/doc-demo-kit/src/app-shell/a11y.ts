import type { DemoLocale } from '../content'

export interface ShellLayoutAriaLabels {
  collapseSidebar: string
  expandSidebar: string
  resizeSidebar: string
  openNavigationMenu: string
  mainNavigation: string
}

/**
 * 返回 `@greypan/web-ui` `<web-ui-layout>` 在文档站点的本地化无障碍标签（遵循 ADR-0003）。
 */
export function webUiLayoutAriaLabels(locale: DemoLocale): ShellLayoutAriaLabels {
  if (locale === 'en') {
    return {
      collapseSidebar: 'Collapse sidebar',
      expandSidebar: 'Expand sidebar',
      resizeSidebar: 'Resize sidebar',
      openNavigationMenu: 'Open navigation menu',
      mainNavigation: 'Main navigation'
    }
  }
  return {
    collapseSidebar: '收起侧边栏',
    expandSidebar: '展开侧边栏',
    resizeSidebar: '调整侧边栏宽度',
    openNavigationMenu: '打开导航菜单',
    mainNavigation: '主导航'
  }
}

/**
 * 返回 `@greypan/web-ui` `<web-ui-back-top>` 在文档站点的本地化无障碍标签。
 */
export function webUiBackTopAriaLabel(locale: DemoLocale): string {
  return locale === 'en' ? 'Back to top' : '返回顶部'
}
