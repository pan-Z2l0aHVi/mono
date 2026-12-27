// 筛选按钮的强调行为：筛选生效不再把图标染成 accent；只在筛选面板折叠且存在激活筛选时
// 显示 web-ui-badge 小圆点（不是数字）。强调 class 是应用层 Tailwind arbitrary property，
// 必须加载全局样式表后按计算色验证。
import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiBadge, WebUiButton, WebUiIcon } from '@greypan/web-ui'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick } from 'vue'

import type { AvailabilityFilter, ResourceKind, SortOption, SourceType } from '@/stores/library'

import GalleryToolbar from '../../../../gallery/-components/gallery-toolbar/index.vue'
import Toolbar from '../index.vue'

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

interface ToolbarProps {
  filterSource: SourceType | 'all'
  filterKinds: ResourceKind[]
  filterAvailability: AvailabilityFilter
  filterTags: string[]
  filterOpen?: boolean
}

async function innerButtonBackground(host: HTMLElement, ariaLabel: string) {
  const button = host.querySelector<WebUiButton>(`web-ui-button[aria-label="${ariaLabel}"]`)!
  await button.updateComplete
  const inner = button.shadowRoot?.querySelector('button')
  if (!inner) throw new Error(`${ariaLabel} 未渲染内层 button`)
  return getComputedStyle(inner).backgroundColor
}

async function mountToolbar(props: ToolbarProps) {
  const host = document.createElement('div')
  const theme = document.createElement('web-ui-theme')
  theme.setAttribute('appearance', 'light')
  theme.append(host)
  document.body.append(theme)
  hosts.push(theme)
  const app = createApp({
    setup() {
      return () =>
        h(Toolbar, {
          searchQuery: '',
          filterSource: props.filterSource,
          filterKinds: props.filterKinds,
          filterAvailability: props.filterAvailability,
          filterTags: props.filterTags,
          sort: 'name' satisfies SortOption,
          sortDirection: 'asc',
          hasActiveFilter:
            props.filterSource !== 'all' ||
            props.filterKinds.length > 0 ||
            props.filterAvailability !== 'all' ||
            props.filterTags.length > 0,
          filterOpen: props.filterOpen ?? false,
          searchOpen: false,
          selectionMode: false,
          selectedCount: 0,
          visibleCount: 3,
          allVisibleSelected: false,
          mobile: false,
          canGoBack: false,
          canGoForward: false,
          canRestore: false
        })
    }
  })
  apps.push(app)
  app.mount(host)
  await nextTick()
  const button = host.querySelector<WebUiButton>('web-ui-button[aria-label="筛选和排序"]')!
  const icon = button.querySelector('web-ui-icon')!
  await icon.updateComplete
  const badge = host.querySelector<WebUiBadge>('web-ui-badge')!
  await badge.updateComplete
  return { host, icon, theme, badge }
}

/** 把 token 在主题作用域里落到计算色，作为期望值（不写死 rgb 字面量）。 */
function accentColor(theme: HTMLElement): string {
  const probe = document.createElement('span')
  probe.style.color = 'var(--wui-color-accent)'
  theme.append(probe)
  const value = getComputedStyle(probe).color
  probe.remove()
  return value
}

function iconColor(icon: HTMLElement): string {
  const svg = icon.shadowRoot?.querySelector('svg')
  if (!svg) throw new Error('筛选图标未渲染 svg')
  return getComputedStyle(svg).color
}

function badgeState(badge: WebUiBadge) {
  const dot = badge.shadowRoot?.querySelector('.badge-dot') ?? null
  const badgeElement = badge.shadowRoot?.querySelector('.badge') ?? null
  return {
    hasBadge: badgeElement !== null,
    hasDot: dot !== null,
    text: badgeElement?.textContent?.trim() ?? '',
    ariaLabel: badge.getAttribute('aria-label')
  }
}

describe('Toolbar 筛选图标与折叠徽标（真实浏览器）', () => {
  it('筛选生效时图标也不取 accent；展开态不展示徽标', async () => {
    const active = await mountToolbar({
      filterSource: 'file',
      filterKinds: [],
      filterAvailability: 'all',
      filterTags: [],
      filterOpen: true
    })
    expect(iconColor(active.icon), '筛选生效也不应染成 accent').not.toBe(accentColor(active.theme))
    expect(badgeState(active.badge)).toEqual({ hasBadge: false, hasDot: false, text: '', ariaLabel: null })
    expect(await innerButtonBackground(active.host, '筛选和排序'), '展开态 icon button 保持默认玻璃底色，不加深').toBe(
      await innerButtonBackground(active.host, '搜索')
    )
    const filterButton = active.host.querySelector<WebUiButton>('web-ui-button[aria-label="筛选和排序"]')!
    expect(filterButton.getAttribute('class') ?? '', '展开态不通过应用层 class 覆盖按钮变量').toBe('')
    await userEvent.hover(filterButton)
    expect(await innerButtonBackground(active.host, '筛选和排序'), '展开态悬停仍应加深背景').not.toBe(
      await innerButtonBackground(active.host, '搜索')
    )

    const inactive = await mountToolbar({
      filterSource: 'all',
      filterKinds: [],
      filterAvailability: 'all',
      filterTags: [],
      filterOpen: false
    })
    expect(iconColor(inactive.icon), '无筛选：同样保持继承色').not.toBe(accentColor(inactive.theme))
    expect(badgeState(inactive.badge)).toEqual({ hasBadge: false, hasDot: false, text: '', ariaLabel: null })
  })

  it('筛选面板折叠且筛选生效时只展示小圆点，不显示数字', async () => {
    const active = await mountToolbar({
      filterSource: 'file',
      filterKinds: ['document' as never],
      filterAvailability: 'available',
      filterTags: ['ui'],
      filterOpen: false
    })
    expect(iconColor(active.icon), '折叠态也不应染成 accent').not.toBe(accentColor(active.theme))
    expect(badgeState(active.badge)).toEqual({
      hasBadge: true,
      hasDot: true,
      text: '',
      ariaLabel: '已应用筛选'
    })
  })

  it('画廊工具栏同样在折叠且筛选生效时显示圆点，展开后隐藏且图标不变色', async () => {
    const mountGallery = async (filterOpen: boolean) => {
      const host = document.createElement('div')
      const theme = document.createElement('web-ui-theme')
      theme.setAttribute('appearance', 'light')
      theme.append(host)
      document.body.append(theme)
      hosts.push(theme)
      const app = createApp({
        render: () =>
          h(GalleryToolbar, {
            selectedKind: 'all',
            searchQuery: '',
            includeTags: [],
            excludeTags: [],
            untaggedOnly: false,
            filterSource: 'file',
            selectedFormats: [],
            sort: 'name' satisfies SortOption,
            sortDirection: 'asc',
            cardSize: 'medium',
            hasActiveFilter: true,
            filterOpen,
            searchOpen: false,
            selectionMode: false,
            selectedCount: 0,
            visibleCount: 3,
            allVisibleSelected: false,
            mobile: false,
            canGoBack: false,
            canGoForward: false
          })
      })
      apps.push(app)
      app.mount(host)
      await nextTick()
      const icon = host.querySelector<WebUiIcon>('web-ui-button[aria-label="筛选和排序"] web-ui-icon')!
      await icon.updateComplete
      const badge = host.querySelector<WebUiBadge>('web-ui-badge')!
      await badge.updateComplete
      return { icon, theme, badge }
    }

    const collapsed = await mountGallery(false)
    expect(iconColor(collapsed.icon)).not.toBe(accentColor(collapsed.theme))
    expect(badgeState(collapsed.badge)).toEqual({
      hasBadge: true,
      hasDot: true,
      text: '',
      ariaLabel: '已应用筛选'
    })

    const expanded = await mountGallery(true)
    expect(iconColor(expanded.icon)).not.toBe(accentColor(expanded.theme))
    expect(badgeState(expanded.badge)).toEqual({ hasBadge: false, hasDot: false, text: '', ariaLabel: null })
  })
})
