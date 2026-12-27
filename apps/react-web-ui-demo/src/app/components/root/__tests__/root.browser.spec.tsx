import '@/assets/global.css'

import { setViewport } from '@greypan/doc-demo-kit/testing/viewport'
import { lucideMoon, lucideSlidersHorizontal, lucideSun, lucideSunMoon } from '@greypan/icons/lucide'
import type {
  WebUiBadge,
  WebUiButton,
  WebUiIcon,
  WebUiInput,
  WebUiPopover,
  WebUiProgress,
  WebUiSegmented,
  WebUiSelect,
  WebUiTheme,
  WebUiToast
} from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { cleanup, render, waitFor } from '@testing-library/react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import { loadShellLocale, LocaleProvider } from '@/i18n/locale'
import { NotFound } from '@/pages/-components/not-found'
import { handleRouteLoadFailure, installRouterProgress } from '@/router/guards'
import { routeProgress } from '@/router/progress'
import { resetUiStore } from '@/stores/ui'

import { Root } from '..'

/*
 * 应用自己的全局样式必须真的进页面：这一档量的是渲染后的结果，样式没到就只剩一串不生效的
 * 类名，和 jsdom 层没有区别。走与 `main.tsx` 相同的普通 `import`，browser mode 会把样式注入
 * 测试页；`import` 失败会看起来是「CSS 进不去」，实际是下面 vite.config 里那条
 * `optimizeDeps.include` 清单不全导致的 mid-run reload（连带把测试模块自己那次 fetch 打掉）。
 */

const DESKTOP_VIEWPORT = { width: 1280, height: 900 }
const MOBILE_VIEWPORT = { width: 568, height: 900 }

function layoutRoot() {
  const element = document.querySelector('web-ui-layout')
  if (!element) throw new Error('web-ui-layout not found')
  return element
}

function findToast(id: string): WebUiToast | undefined {
  const roots = new Set<Document | ShadowRoot>([document])
  for (const root of roots) {
    for (const element of root.querySelectorAll<HTMLElement>('*')) {
      if (element.shadowRoot) roots.add(element.shadowRoot)
    }
  }
  return Array.from(roots)
    .flatMap(root => Array.from(root.querySelectorAll<WebUiToast>('web-ui-toast')))
    .find(toast => toast.toastId === id)
}

function nextFrame(): Promise<void> {
  return new Promise(resolve => requestAnimationFrame(() => resolve()))
}

function navRoot() {
  const element = document.querySelector('[slot="sidebar"]')
  if (!element) throw new Error('sidebar nav not found')
  return element
}

function isDrawerMode() {
  return layoutRoot().mobile
}

/**
 * 导航项的对齐方式。collapsed state 在 demo 里只体现为排布，所以判据是渲染出来的对齐方式本身：
 * collapsed state 那一行把内容居中、label 自身也居中；expanded state 两者都靠左。
 *
 * 不量像素：collapsed 导轨只有 60px，label 放不下会被截断，截断后的文字落点既不是设计契约，也会随字体
 * 与文案变化——用例守的是「collapsed state 换成居中排布、expanded state 保持左对齐」这个结构，不是某个具体像素值。
 */
function navItemAlignment() {
  const link = navRoot().querySelector('a:not([data-brand-masthead])')
  if (!link) throw new Error('nav link not found')
  const label = link.querySelector('span')
  if (!label) throw new Error('nav label not found')

  return {
    rowJustify: getComputedStyle(link).justifyContent,
    labelAlign: getComputedStyle(label).textAlign
  }
}

function buildRouter() {
  const rootRoute = createRootRoute({ component: Root })
  const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: () => null })
  return createRouter({
    routeTree: rootRoute.addChildren([indexRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] })
  })
}

async function mountAppShell(locale: 'zh-CN' | 'en' = 'zh-CN') {
  localStorage.setItem('locale', locale)
  await loadShellLocale(locale)
  render(
    <LocaleProvider>
      <RouterProvider router={buildRouter()} />
    </LocaleProvider>
  )
  await waitFor(() => {
    if (!document.querySelector('web-ui-layout')) throw new Error('layout not mounted')
  })
  await act(async () => {
    await layoutRoot().updateComplete
  })
}

/** 复刻 layout 侧边栏 Toggle 的请求链路：layout 只派发请求，宿主回写受控属性。 */
async function requestCollapse(collapsed: boolean) {
  await act(async () => {
    layoutRoot().dispatchEvent(new CustomEvent('sidebar-collapsed-change', { detail: { collapsed } }))
  })
  await act(async () => {
    await layoutRoot().updateComplete
  })
}

/**
 * 换的是真实视口（`setViewport`），app 的 media query 与 layout 的 `innerWidth` 判定都
 * 由引擎自己给出结论；等的是 drawer 形态真的换了，而不是一段固定时长。
 *
 * 等待必须用 testing-library 的 `waitFor` 而不是 `vi.waitFor`：跨断点时 React 的回写有两条
 * 异步链路（Root 的 `matchMedia` change 监听、layout 那 100ms 去抖的 resize 处理），实测有
 * 一部分落在「换视口」这个动作返回之后。`vi.waitFor` 的轮询期间 act 记账照开，那段回写会
 * 触发 `not wrapped in act`；testing-library 的 `waitFor` 则在这段等待里把
 * `IS_REACT_ACT_ENVIRONMENT` 置为 `false`（RTL `asyncWrapper` 原话：「We just want to run
 * `waitFor` without IS_REACT_ACT_ENVIRONMENT」），即**暂停** act 记账——落在轮询窗口里的异步
 * 回写因此不再被记账、告警消失。它靠的是「临时关掉记账」，不是「把轮询包进 act」；这与
 * `changeViewport` / `openDrawer` 用真 `act()` 包住触发动作是两回事。
 */
async function settleViewport(drawerMode: boolean) {
  await waitFor(() => {
    if (isDrawerMode() !== drawerMode) throw new Error(`drawer 形态没有变成 ${drawerMode}`)
  })
  await act(async () => {
    await layoutRoot().updateComplete
  })
}

/**
 * 换真实视口的触发动作本身包进 act：跨断点时同步落下的那次回写靠它覆盖（实测是切回桌面那
 * 一跳）；异步落下的那次在动作返回后才写，恰好落在 `settleViewport` 的 `waitFor` 窗口里
 * （那段时间 act 记账被 RTL 暂停，所以不会报 `not wrapped in act`）。两者缺一都会复现告警。
 */
async function changeViewport(size: { width: number; height: number }) {
  await act(async () => {
    await setViewport(size.width, size.height)
  })
}

/** 点 layout 自己的移动端入口 button 打开 drawer（真实点击，不是直接写 props）。 */
async function openDrawer() {
  const toggle = layoutRoot().shadowRoot?.querySelector<HTMLElement>('.mobile-toggle')
  if (!toggle) throw new Error('mobile toggle not found')

  // 触发动作是「点击」本身：Lit 的 mobile-toggle 同步派发 `sidebar-open-change`，Root 的
  // onsidebar-open-change 就地 `setSidebarOpen(...)`，所以 act 边界要落在点击上；事后补一个
  // waitFor 只是让 React 闭嘴，回写已经在边界外发生过了。
  await act(async () => {
    await userEvent.click(toggle)
  })
  await vi.waitFor(() => {
    if (navRoot().getBoundingClientRect().width === 0) throw new Error('drawer 没有打开')
  })
  await act(async () => {
    await layoutRoot().updateComplete
  })
}

describe('应用外壳（浏览器）：导航 collapsed state 不跨视口泄漏', () => {
  beforeEach(async () => {
    await changeViewport(DESKTOP_VIEWPORT)
    resetUiStore()
  })

  afterEach(async () => {
    cleanup()
    // locale 与 shell 持久化键留在 origin 上会污染同 origin 的其他 spec。
    localStorage.removeItem('locale')
    localStorage.removeItem('theme-appearance')
    localStorage.removeItem('theme-motion')
    localStorage.removeItem('theme-accent')
    localStorage.removeItem('sidebar-width')
    document.documentElement.style.removeProperty('--wui-color-accent')
    document.documentElement.style.removeProperty('--wui-color-on-accent')
    document.documentElement.style.removeProperty('--wui-color-page')
    document.documentElement.style.removeProperty('--wui-scrollbar-handle')
    window.scrollTo(0, 0)
    await changeViewport(DESKTOP_VIEWPORT)
    resetUiStore()
  })

  it('搜索展开后聚焦，匹配中英文并在收起后保留查询', async () => {
    await mountAppShell()
    const button = document.querySelector<WebUiButton>('web-ui-button[aria-label="搜索"]')!
    await act(async () => {
      await userEvent.click(button)
    })
    const input = await waitFor(() => {
      const element = document
        .querySelector('web-ui-input[aria-label="搜索页面和组件"]')
        ?.shadowRoot?.querySelector('input')
      if (!element || element !== (element.getRootNode() as ShadowRoot).activeElement)
        throw new Error('搜索输入框尚未聚焦')
      return element
    })
    await act(async () => {
      await userEvent.fill(input, '输入框')
    })
    await waitFor(() =>
      expect(document.querySelector('[aria-label="搜索结果"] a[href="/components/input"]')).toBeTruthy()
    )
    await act(async () => {
      await userEvent.clear(input)
    })
    const searchPopoverSelector = 'web-ui-popover:not([data-preferences-popover])'
    expect(document.querySelector<WebUiPopover>(searchPopoverSelector)?.open).toBe(false)
    expect(document.querySelector('[aria-label="搜索结果"] a[href="/components/input"]')).toBeTruthy()
    expect(document.querySelector('[aria-label="搜索结果"] web-ui-empty')).toBeNull()
    await act(async () => {
      await userEvent.fill(input, '输入框')
    })
    const popover = document.querySelector<WebUiPopover>(searchPopoverSelector)!
    await waitFor(() => expect(popover.open).toBe(true))
    await popover.updateComplete
    await act(async () => {
      await userEvent.keyboard('{Enter}')
    })
    expect(document.activeElement?.tagName).toBe('WEB-UI-INPUT')
    await act(async () => {
      await userEvent.keyboard('{ArrowDown}')
    })
    const link = document.querySelector<HTMLAnchorElement>('[aria-label="搜索结果"] a[href="/components/input"]')!
    await waitFor(() => expect(document.activeElement).toBe(link))
    await act(async () => {
      await userEvent.keyboard('{Escape}')
    })
    expect(document.activeElement?.tagName).toBe('WEB-UI-INPUT')
    await waitFor(() => expect(popover.open).toBe(false))
    await popover.updateComplete
    await act(async () => {
      await userEvent.keyboard('{ArrowDown}')
    })
    await waitFor(() => expect(document.activeElement).toBe(link))
    await act(async () => {
      await userEvent.keyboard('{Escape}')
    })
    await act(async () => {
      await userEvent.keyboard('{Escape}')
    })
    await waitFor(() => expect(document.querySelector('web-ui-input[aria-label="搜索页面和组件"]')).toBeNull())
    await act(async () => {
      await userEvent.click(document.querySelector<WebUiButton>('web-ui-button[aria-label="搜索"]')!)
    })
    await waitFor(() =>
      expect(
        document.querySelector('web-ui-input[aria-label="搜索页面和组件"]')?.shadowRoot?.querySelector('input')?.value
      ).toBe('输入框')
    )
  })

  /*
   * 搜索框展开时，header 里的主题/语言/动效选择器与它同属一个搜索上下文。
   * 按在这些同级控件上不能让输入框先 blur → reflow → 吞掉这次 click；搜索框保持展开，
   * 控件自身的点击也要照常生效。
   */
  it('搜索展开后点击 header 其他控件不收起且控件点击生效', async () => {
    await mountAppShell()
    await act(async () => {
      await userEvent.click(document.querySelector<WebUiButton>('web-ui-button[aria-label="搜索"]')!)
    })
    const input = await waitFor(() => {
      const element = document.querySelector<WebUiInput>('web-ui-input[aria-label="搜索页面和组件"]')
      if (!element) throw new Error('搜索输入框尚未出现')
      return element
    })
    await waitFor(() => expect(document.activeElement).toBe(input))

    const select = document.querySelector<WebUiSelect>('web-ui-select[aria-label="全局主题"]')!
    const trigger = select.shadowRoot?.querySelector<HTMLElement>('[role="combobox"]')
    if (!trigger) throw new Error('全局主题触发器未找到')

    await act(async () => {
      await userEvent.click(trigger)
    })
    // 点击生效：主题选择器真的打开了。
    await waitFor(() => expect(select.open).toBe(true))
    // 且搜索框没有被 focusout 提前收起。
    expect(document.querySelector('web-ui-input[aria-label="搜索页面和组件"]')).toBe(input)
  })

  it('搜索展开时点击 header 外部会收起', async () => {
    await mountAppShell()
    await act(async () => {
      await userEvent.click(document.querySelector<WebUiButton>('web-ui-button[aria-label="搜索"]')!)
    })
    await waitFor(() => {
      if (!document.querySelector('web-ui-input[aria-label="搜索页面和组件"]')) throw new Error('搜索输入框尚未出现')
    })

    const outside = document.querySelector<HTMLElement>('[slot="banner"] web-ui-button:not([aria-label="关闭横幅"])')
    if (!outside) throw new Error('banner 文案未找到')
    await act(async () => {
      await userEvent.click(outside)
    })
    await waitFor(() => expect(document.querySelector('web-ui-input[aria-label="搜索页面和组件"]')).toBeNull())
  })

  it('搜索展开时 Escape 收起搜索框', async () => {
    await mountAppShell()
    await act(async () => {
      await userEvent.click(document.querySelector<WebUiButton>('web-ui-button[aria-label="搜索"]')!)
    })
    await waitFor(() => {
      if (!document.querySelector('web-ui-input[aria-label="搜索页面和组件"]')) throw new Error('搜索输入框尚未出现')
    })

    await act(async () => {
      await userEvent.keyboard('{Escape}')
    })
    await waitFor(() => expect(document.querySelector('web-ui-input[aria-label="搜索页面和组件"]')).toBeNull())
  })

  it('导航按类别分组并显示中文小标题', async () => {
    await mountAppShell()
    expect([...navRoot().querySelectorAll('h2')].map(heading => heading.textContent?.trim())).toEqual([
      '通用',
      '布局',
      '表单',
      '展示',
      '反馈'
    ])
    expect(
      [...navRoot().querySelectorAll('[role="group"]')].map(group => [
        group.querySelector('h2')?.textContent?.trim(),
        [...group.querySelectorAll('a:not(web-ui-collapse a)')].map(link => link.getAttribute('aria-label'))
      ])
    ).toEqual([
      ['通用', ['Button', 'Icon']],
      ['布局', ['Layout', 'BackTop', 'Theme']],
      [
        '表单',
        [
          'Input',
          'Textarea',
          'InputNumber',
          'Select',
          'MultiSelect',
          'Autocomplete',
          'Combobox',
          'Switch',
          'Slider',
          'Radio',
          'Checkbox',
          'Segmented'
        ]
      ],
      [
        '展示',
        ['Collapse', 'EditableText', 'Empty', 'GroupedText', 'MiddleEllipsis', 'SVGDrawLines', 'Avatar', 'Badge']
      ],
      [
        '反馈',
        [
          'Dialog',
          'Drawer',
          'Tooltip',
          'Popover',
          'Dropdown',
          'ContextMenu',
          'Toast',
          'ImagePreview',
          'Shake',
          'Spinner',
          'Progress',
          'ProgressCircle'
        ]
      ]
    ])
  })

  it('中文主题选择器使用中文外观名称', async () => {
    await mountAppShell('zh-CN')
    const labels = Array.from(document.querySelectorAll('web-ui-select[aria-label="全局主题"] web-ui-option')).map(
      option => option.textContent?.trim()
    )
    expect(labels).toEqual(expect.arrayContaining(['浅色模式', '深色模式', '跟随系统']))
  })

  it('桌面端 collapse 后导航文字居中，expanded state 左对齐', async () => {
    await mountAppShell()
    const expanded = navItemAlignment()
    expect(expanded.rowJustify).not.toBe('center')
    expect(expanded.labelAlign).not.toBe('center')

    await requestCollapse(true)
    const collapsed = navItemAlignment()

    expect(isDrawerMode()).toBe(false)
    expect(layoutRoot().sidebarCollapsed).toBe(true)
    // collapse 换了一套渲染，且换成的就是「文字居中」那一套。
    expect(collapsed).not.toEqual(expanded)
    expect(collapsed.rowJustify).toBe('center')
    expect(collapsed.labelAlign).toBe('center')
  })

  it('1440px 桌面折叠态沿用完整导航名、超出部分省略，tooltip 提供完整名称，展开态显示完整名称', async () => {
    await changeViewport({ width: 1440, height: 900 })
    await mountAppShell()

    const links = [
      ...navRoot().querySelectorAll<HTMLAnchorElement>('a:not([data-brand-masthead]):not(web-ui-collapse a)')
    ]
    const fullLabels = links.map(link => link.getAttribute('aria-label'))
    expect(links).toHaveLength(41)
    expect(links.map(link => link.querySelector('span')?.textContent?.trim())).toEqual(fullLabels)
    expect(links.slice(4).every(link => link.title === '')).toBe(true)
    expect(links.slice(0, 4).map(link => link.title)).toEqual(['首页', '组件总览', '快速开始', '更新日志'])

    await requestCollapse(true)

    // 折叠导轨的可见文字仍是完整导航名，放不下交给 CSS 省略；可访问名保持全名，
    // 悬停提示由 web-ui-tooltip 提供，不再写同义的 title。
    const collapsedLinks = [...navRoot().querySelectorAll<HTMLAnchorElement>('a:not([data-brand-masthead])')]
    expect(collapsedLinks.map(link => link.querySelector('span')?.textContent?.trim())).toEqual(fullLabels)
    expect(collapsedLinks.map(link => link.getAttribute('aria-label'))).toEqual(fullLabels)
    expect(collapsedLinks.every(link => link.title === '')).toBe(true)
    expect(
      collapsedLinks.every(link => {
        const tooltip = link.closest('web-ui-tooltip')
        return tooltip?.content === link.getAttribute('aria-label')
      })
    ).toBe(true)
    expect(
      collapsedLinks.every(link => {
        const label = link.querySelector('span')
        return !!label && label.getBoundingClientRect().right <= link.getBoundingClientRect().right + 0.5
      })
    ).toBe(true)

    await requestCollapse(false)

    const expandedLinks = [
      ...navRoot().querySelectorAll<HTMLAnchorElement>('a:not([data-brand-masthead]):not(web-ui-collapse a)')
    ]
    expect(expandedLinks.map(link => link.querySelector('span')?.textContent?.trim())).toEqual(fullLabels)
    expect(expandedLinks.every(link => link.closest('web-ui-tooltip') === null)).toBe(true)
    expect(expandedLinks.slice(4).every(link => link.title === '')).toBe(true)
    expect(expandedLinks.slice(0, 4).map(link => link.title)).toEqual(['首页', '组件总览', '快速开始', '更新日志'])
  })

  it('375px 移动视口内全局语言选择器可见', async () => {
    await mountAppShell()
    await changeViewport({ width: 375, height: 812 })
    await settleViewport(true)

    const controls = ['界面偏好', '全局主题', '全局语言'].map(label => {
      const control = document.querySelector<HTMLElement>(`[aria-label="${label}"]`)
      if (!control) throw new Error(`missing global control: ${label}`)
      return control.getBoundingClientRect()
    })

    expect(controls.every(bounds => bounds.width > 0 && bounds.left >= 0 && bounds.right <= window.innerWidth)).toBe(
      true
    )
  })

  it('移动端顶栏在常规宽度保留间距，仅极窄（320px）时收敛间距且不溢出，page 不产生横向滚动', async () => {
    await mountAppShell()

    const measureGaps = async (width: number) => {
      await changeViewport({ width, height: 700 })
      await settleViewport(true)
      const mobileToggle = layoutRoot().shadowRoot?.querySelector<HTMLElement>('.mobile-toggle')
      if (!mobileToggle) throw new Error('missing mobile toggle')
      const toggleRect = mobileToggle.getBoundingClientRect()
      const rects = ['GitHub', '全局语言', '全局主题', '界面偏好', '搜索'].map(label => {
        const control = document.querySelector<HTMLElement>(`[slot="header"] [aria-label="${label}"]`)
        if (!control) throw new Error(`missing global control: ${label}`)
        return control.getBoundingClientRect()
      })
      for (const rect of rects) {
        expect(rect.width).toBeGreaterThan(0)
        expect(rect.left).toBeGreaterThanOrEqual(toggleRect.right - 0.5)
        expect(rect.right).toBeLessThanOrEqual(window.innerWidth + 0.5)
      }
      expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth)
      return rects.slice(1).map((rect, index) => rect.left - rects[index]!.right)
    }

    for (const gap of await measureGaps(390)) {
      expect(gap).toBeGreaterThanOrEqual(7.5)
    }
    for (const gap of await measureGaps(360)) {
      expect(gap).toBeGreaterThanOrEqual(3.5)
    }
    for (const gap of await measureGaps(320)) {
      expect(gap).toBeGreaterThanOrEqual(-0.5)
      expect(gap).toBeLessThan(2)
    }
  })

  it('英文界面下全局图标触发器保留箭头，并随选中值更新图标', async () => {
    await mountAppShell('en')

    const selectOf = (label: string) => {
      const select = document.querySelector<WebUiSelect>(`web-ui-select[aria-label="${label}"]`)
      if (!select) throw new Error(`missing global control: ${label}`)
      return select
    }
    const iconOf = (label: string) => selectOf(label).querySelector<WebUiIcon>('[slot="trigger"]')
    const pick = async (label: string, value: string) => {
      const select = selectOf(label)
      await act(async () => {
        select.value = value
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
    }

    for (const label of ['Global language', 'Global theme']) {
      const select = selectOf(label)
      const trigger = select.shadowRoot?.querySelector<HTMLElement>('[role="combobox"]')
      const arrow = select.shadowRoot?.querySelector<HTMLElement>('.arrow')
      if (!trigger || !arrow) throw new Error(`missing combobox or arrow: ${label}`)

      expect(trigger.getBoundingClientRect().width).toBeGreaterThan(36)
      expect(getComputedStyle(arrow).display).not.toBe('none')
      expect(trigger.getAttribute('aria-label')).toBe(label)
    }

    expect(iconOf('Global theme')?.icon).toBe(lucideSunMoon)

    await pick('Global theme', 'dark')
    expect(iconOf('Global theme')?.icon).toBe(lucideMoon)

    await pick('Global theme', 'light')
    expect(iconOf('Global theme')?.icon).toBe(lucideSun)

    await pick('Global theme', 'system')
    expect(iconOf('Global theme')?.icon).toBe(lucideSunMoon)
  })

  it('挂载时已有 toast，banner 和 header 保持原高度且 toast 贴视口定位', async () => {
    const toastId = 'root-mount-toast'

    try {
      await mountAppShell()
      const naturalBanner = layoutRoot().querySelector<HTMLElement>('[slot="banner"]')
      const naturalHeader = layoutRoot().querySelector<HTMLElement>('[slot="header"]')
      if (!naturalBanner) throw new Error('banner not found')
      if (!naturalHeader) throw new Error('header not found')
      const naturalBannerHeight = naturalBanner.getBoundingClientRect().height
      const naturalHeaderHeight = naturalHeader.getBoundingClientRect().height
      cleanup()

      await act(async () => {
        toast.info('持续显示', { id: toastId, position: 'top-right', duration: 0 })
        await Promise.resolve()
        await nextFrame()
        await nextFrame()
      })
      await mountAppShell()
      const header = layoutRoot().querySelector<HTMLElement>('[slot="header"]')
      const banner = layoutRoot().querySelector<HTMLElement>('[slot="banner"]')
      if (!header) throw new Error('header not found')
      if (!banner) throw new Error('banner not found')

      await waitFor(() => {
        const toastElement = findToast(toastId)
        if (!toastElement?.visible) throw new Error('top-right toast not visible')
        expect(banner.getBoundingClientRect().height).toBeCloseTo(naturalBannerHeight)
        expect(header.getBoundingClientRect().height).toBeCloseTo(naturalHeaderHeight)
        // 视口锚定：toast 不会被推到 header 底边之后。
        expect(toastElement.getBoundingClientRect().top).toBeGreaterThanOrEqual(0)
        expect(toastElement.getBoundingClientRect().top).toBeLessThan(header.getBoundingClientRect().bottom)
      })
    } finally {
      await act(async () => {
        toast.clear()
        await Promise.resolve()
        await nextFrame()
      })
      await waitFor(() => {
        if (findToast(toastId)) throw new Error('toast did not close')
      })
    }
  })

  it('右上角 toast 在页面滚动后仍固定在视口', async () => {
    await mountAppShell()
    const toastId = 'root-sticky-header-toast'

    try {
      await act(async () => {
        toast.info('持续显示', { id: toastId, position: 'top-right', duration: 0 })
        await Promise.resolve()
        await nextFrame()
        await nextFrame()
      })
      const content = layoutRoot().querySelector<HTMLDivElement>(':scope > div:not([slot])')
      if (!content) throw new Error('layout content not found')
      const filler = document.createElement('div')
      filler.style.height = '1800px'
      content.append(filler)

      const beforeScroll = await waitFor(() => {
        const toastElement = findToast(toastId)
        if (!toastElement?.visible) throw new Error('top-right toast not visible')
        return toastElement.getBoundingClientRect()
      })
      const header = layoutRoot().querySelector<HTMLElement>('[slot="header"]')
      if (!header) throw new Error('header not found')
      const headerHeight = header.getBoundingClientRect().height

      await act(async () => {
        window.scrollTo(0, 500)
        await nextFrame()
      })

      await waitFor(() => {
        const toastElement = findToast(toastId)
        const header = layoutRoot().querySelector<HTMLElement>('[slot="header"]')
        if (!toastElement || !header) throw new Error('toast or sticky header not found')
        const afterScroll = toastElement.getBoundingClientRect()

        expect(header.getBoundingClientRect().height).toBeCloseTo(headerHeight)
        expect(afterScroll.top).toBeCloseTo(beforeScroll.top, 0)
        expect(afterScroll.left).toBeCloseTo(beforeScroll.left, 0)
        expect(afterScroll.top).toBeLessThan(header.getBoundingClientRect().bottom)
      })
    } finally {
      await act(async () => {
        toast.clear()
        await Promise.resolve()
        await nextFrame()
      })
      await waitFor(() => {
        if (findToast(toastId)) throw new Error('toast did not close')
      })
      window.scrollTo(0, 0)
    }
  })

  it('banner 关闭按钮桌面端与移动端都靠右', async () => {
    await mountAppShell()
    const banner = layoutRoot().querySelector<HTMLElement>('[slot="banner"]')
    const button = banner?.querySelector<WebUiButton>('web-ui-button[icon]')
    const label = banner?.querySelector<WebUiButton>('web-ui-button:not([icon])')
    if (!banner || !button || !label) throw new Error('banner close button not found')

    // 距中线的有符号距离：靠右取按钮左边减中线，应为正；同时校验按钮与文案的垂直居中和文案居中。
    const expectRightSide = () =>
      waitFor(() => {
        const bannerBounds = banner.getBoundingClientRect()
        const buttonBounds = button.getBoundingClientRect()
        const labelBounds = label.getBoundingClientRect()
        const midpoint = bannerBounds.left + bannerBounds.width / 2
        expect(buttonBounds.left - midpoint).toBeGreaterThan(0)
        expect(labelBounds.left + labelBounds.width / 2).toBeCloseTo(midpoint, 0)
        expect(buttonBounds.top + buttonBounds.height / 2).toBeCloseTo(bannerBounds.top + bannerBounds.height / 2, 0)
      })

    await expectRightSide()

    await changeViewport(MOBILE_VIEWPORT)
    await settleViewport(true)
    await expectRightSide()
  })

  it('移动端断点下 drawer 里的导航回到 expanded state，而不是桌面 collapsed state', async () => {
    await mountAppShell()
    const expanded = navItemAlignment()

    await requestCollapse(true)
    const collapsed = navItemAlignment()
    // 对照：collapse 确实换了一套渲染，否则下面那条「与 expanded state 一致」可能只是因为 collapse 从未生效。
    expect(collapsed).not.toEqual(expanded)

    await changeViewport(MOBILE_VIEWPORT)
    await settleViewport(true)
    await openDrawer()

    // 前提：collapse preference 仍写在 layout 上，且 drawer 此刻真的是当前形态。
    expect(layoutRoot().sidebarCollapsed).toBe(true)
    expect(navItemAlignment()).toEqual(expanded)
  })

  it('跨断点往返后桌面 collapsed state 恢复', async () => {
    await mountAppShell()
    const expanded = navItemAlignment()

    await requestCollapse(true)
    const collapsed = navItemAlignment()

    await changeViewport(MOBILE_VIEWPORT)
    await settleViewport(true)
    await openDrawer()
    expect(navItemAlignment()).toEqual(expanded)

    await changeViewport(DESKTOP_VIEWPORT)
    await settleViewport(false)

    expect(navItemAlignment()).toEqual(collapsed)
  })

  it('内容区底部留有呼吸空白', async () => {
    await mountAppShell()
    const contentShell = layoutRoot().querySelector<HTMLElement>(':scope > div:not([slot])')
    if (!contentShell) throw new Error('content shell not found')

    expect(parseFloat(getComputedStyle(contentShell).paddingBottom)).toBeGreaterThanOrEqual(64)
  })

  it('桌面展开与折叠态下键盘 Tab 可聚焦导航链接并显示 focus ring', async () => {
    await mountAppShell()

    const expectNavTabFocus = async () => {
      let focused: HTMLElement | null = null
      for (let step = 0; step < 10; step++) {
        await userEvent.tab()
        const active = document.activeElement
        if (active instanceof HTMLElement && navRoot().contains(active) && active.tagName === 'A') {
          focused = active
          break
        }
      }
      if (!focused) throw new Error('未能通过 Tab 聚焦到侧边栏导航链接')

      expect(focused.matches(':focus-visible')).toBe(true)
      const style = getComputedStyle(focused)
      expect(style.outlineStyle).toBe('solid')
      const outlineWidth = parseFloat(style.outlineWidth)
      expect(outlineWidth).toBeGreaterThan(0)
      expect(parseFloat(style.outlineOffset)).toBe(-outlineWidth)
    }

    await expectNavTabFocus()

    // 重置焦点到 body，再切到折叠态验证 tooltip 包裹的窄轨链接同样可聚焦且内描边不被裁切
    ;(document.activeElement as HTMLElement | null)?.blur()
    await requestCollapse(true)
    await expectNavTabFocus()
  })

  it('路由慢 loader 显示顶部 progress 并保持旧页，失败时留在当前页并弹出错误 toast', async () => {
    localStorage.setItem('locale', 'zh-CN')
    await loadShellLocale('zh-CN')
    const rootRoute = createRootRoute({ component: Root })
    const homeRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/home',
      component: () => <div data-testid="page-home">HOME</div>
    })
    const changelogRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/changelog',
      loaderDeps: ({ search }) => {
        const raw = search as Record<string, unknown>
        return {
          delay: Number(raw.delay ?? 0) || 0,
          fail: raw.fail === '1'
        }
      },
      loader: async ({ deps, preload }) => {
        try {
          if (deps.delay > 0) await new Promise(resolve => setTimeout(resolve, deps.delay))
          if (deps.fail) throw new Error('route load failed')
        } catch (error) {
          if (preload) throw error
          handleRouteLoadFailure(error, router)
        }
      },
      component: () => <div data-testid="page-changelog">CHANGELOG</div>
    })
    const router = createRouter({
      routeTree: rootRoute.addChildren([homeRoute, changelogRoute]),
      defaultPreload: 'intent',
      defaultPreloadStaleTime: 0,
      defaultPendingMs: Infinity,
      history: createMemoryHistory({ initialEntries: ['/home'] })
    })
    const stopProgress = installRouterProgress(router, routeProgress)

    try {
      render(
        <LocaleProvider>
          <RouterProvider router={router} />
        </LocaleProvider>
      )

      await waitFor(() => {
        if (!document.querySelector('[data-testid="page-home"]')) throw new Error('home not mounted')
      })

      // 1) 意图预取：hover 侧边栏链接不触发顶部 progress
      const changelogLink = navRoot().querySelector<HTMLAnchorElement>('a[href="/changelog"]')!
      await act(async () => {
        await userEvent.hover(changelogLink)
      })
      expect(document.querySelector('[data-phase]')?.getAttribute('data-visible')).toBe('false')

      // 2) 慢 loader：旧页面保持不动，顶部 progress 显示，完成后切换页面并收起
      const navPromise = router.navigate({ to: '/changelog', search: { delay: '350' } })
      await waitFor(() => {
        expect(document.querySelector('[data-phase]')?.getAttribute('data-visible')).toBe('true')
        expect(document.querySelector('[data-testid="page-home"]')).toBeTruthy()
      })
      await act(async () => {
        await navPromise
      })
      await waitFor(() => {
        expect(document.querySelector('[data-testid="page-changelog"]')).toBeTruthy()
      })

      // 3) 失败态：留在当前页，顶部条收起，弹出错误 toast
      await act(async () => {
        await router.navigate({ to: '/changelog', search: { fail: '1' } })
      })
      await waitFor(() => {
        expect(document.querySelector('[data-testid="page-changelog"]')).toBeTruthy()
        expect(document.querySelector('[data-phase]')?.getAttribute('data-visible')).toBe('false')
        const roots = new Set<Document | ShadowRoot>([document])
        for (const r of roots) {
          for (const el of r.querySelectorAll<HTMLElement>('*')) {
            if (el.shadowRoot) roots.add(el.shadowRoot)
          }
        }
        const toasts = Array.from(roots).flatMap(r => Array.from(r.querySelectorAll<WebUiToast>('web-ui-toast')))
        if (!toasts.some(t => t.visible && t.type === 'error')) throw new Error('error toast not visible')
      })
    } finally {
      stopProgress()
      await act(async () => {
        toast.clear()
        await Promise.resolve()
        await nextFrame()
      })
    }
  })

  it('404 页面更新本地化 document.title 并通过「搜索文档」按钮打开搜索弹窗', async () => {
    localStorage.setItem('locale', 'zh-CN')
    await loadShellLocale('zh-CN')
    const rootRoute = createRootRoute({ component: Root, notFoundComponent: NotFound })
    const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/home', component: () => null })
    const router = createRouter({
      routeTree: rootRoute.addChildren([homeRoute]),
      history: createMemoryHistory({ initialEntries: ['/unknown-page-404'] })
    })
    render(
      <LocaleProvider>
        <RouterProvider router={router} />
      </LocaleProvider>
    )
    await waitFor(() => {
      if (document.querySelector('h1')?.textContent !== '页面未找到') throw new Error('404 heading not rendered')
    })
    expect(document.body.textContent).toContain('404')
    expect(document.title).toBe('页面未找到 · Web UI (React)')

    const buttons = Array.from(document.querySelectorAll<WebUiButton>('web-ui-button'))
    const searchBtn = buttons.find(btn => btn.textContent?.includes('搜索文档'))
    expect(searchBtn).toBeTruthy()
    await act(async () => {
      await userEvent.click(searchBtn!)
    })
    await waitFor(() => {
      if (!document.querySelector('web-ui-input[aria-label="搜索页面和组件"]')) {
        throw new Error('搜索输入框尚未出现')
      }
    })
  })

  it('桌面直达侧栏靠后项时仅滚动侧栏不冒泡 window.scrollY，且子路由自动展开支持手动折叠', async () => {
    await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
    localStorage.setItem('locale', 'zh-CN')
    await loadShellLocale('zh-CN')

    const rootRoute = createRootRoute({ component: Root })
    const compRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/components/$component',
      component: () => <div className="h-[2000px]" />
    })
    const subRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/components/$component/$subdoc',
      component: () => <div className="h-[2000px]" />
    })
    const router = createRouter({
      routeTree: rootRoute.addChildren([compRoute, subRoute]),
      history: createMemoryHistory({ initialEntries: ['/components/toast'] })
    })

    render(
      <LocaleProvider>
        <RouterProvider router={router} />
      </LocaleProvider>
    )
    await waitFor(() => {
      if (!document.querySelector('[data-active="true"]')) throw new Error('active nav item not mounted')
    })
    await act(async () => {
      await layoutRoot().updateComplete
      await nextFrame()
      await nextFrame()
    })

    expect(window.scrollY).toBe(0)
    const viewport = navRoot().querySelector<HTMLElement>('[data-overlayscrollbars-viewport]')
    expect(viewport).toBeTruthy()
    expect(viewport!.scrollTop).toBeGreaterThan(0)

    await act(async () => {
      await router.navigate({
        to: '/components/$component/$subdoc',
        params: { component: 'button', subdoc: 'button-group' }
      })
    })
    await waitFor(() => {
      if (document.title !== 'ButtonGroup · Web UI (React)') throw new Error(`unexpected title: ${document.title}`)
    })

    const buttonGroup = navRoot().querySelector('[data-nav-group="/components/button"]')
    expect(buttonGroup).toBeTruthy()
    const toggleBtn = buttonGroup!.querySelector<HTMLButtonElement>('button[aria-expanded]')
    expect(toggleBtn?.getAttribute('aria-expanded')).toBe('true')
    const subLink = buttonGroup!.querySelector('a[href="/components/button/button-group"]')
    expect(subLink?.getAttribute('data-active')).toBe('true')

    await act(async () => {
      await userEvent.click(toggleBtn!)
    })
    expect(toggleBtn?.getAttribute('aria-expanded')).toBe('false')
  })

  it('移动端侧边栏 drawer 保持上下左等距小留白、右侧为拖拽区留宽并维持同心圆角', async () => {
    await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
    await mountAppShell()

    const toggle = layoutRoot().shadowRoot?.querySelector<HTMLElement>('.mobile-toggle')
    expect(toggle).toBeTruthy()
    await act(async () => {
      await userEvent.click(toggle!)
    })

    const drawer = await waitFor(() => {
      const el = layoutRoot().shadowRoot?.querySelector('web-ui-drawer[open]')
      if (!el) throw new Error('mobile drawer not open')
      return el
    })
    const body = drawer.shadowRoot?.querySelector<HTMLElement>('.wui-drawer-body')
    const content = drawer.shadowRoot?.querySelector<HTMLElement>('.wui-drawer-content')
    const dragZone = drawer.shadowRoot?.querySelector<HTMLElement>('.wui-drawer-drag-zone')
    const firstNavLink = navRoot().querySelector<HTMLElement>('a')
    expect(body).toBeTruthy()
    expect(content).toBeTruthy()
    expect(dragZone).toBeTruthy()
    expect(firstNavLink).toBeTruthy()

    const bodyStyle = getComputedStyle(body!)
    const contentStyle = getComputedStyle(content!)
    const paddingTop = parseFloat(contentStyle.paddingTop)
    const paddingRight = parseFloat(contentStyle.paddingRight)
    const paddingBottom = parseFloat(contentStyle.paddingBottom)
    const paddingLeft = parseFloat(contentStyle.paddingLeft)

    expect(paddingTop).toBeGreaterThan(0)
    expect(paddingTop).toBe(paddingLeft)
    expect(paddingBottom).toBe(paddingLeft)
    expect(paddingRight).toBeGreaterThan(paddingLeft)
    expect(paddingRight).toBeGreaterThanOrEqual(parseFloat(getComputedStyle(dragZone!).width))
    expect(parseFloat(bodyStyle.borderTopLeftRadius)).toBeCloseTo(
      firstNavLink!.getBoundingClientRect().height / 2 + paddingLeft,
      0
    )
  })

  it('侧边栏折叠与展开时 brand 图标位置保持不变且仅隐藏文案', async () => {
    await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
    await mountAppShell()

    const layout = layoutRoot()
    const aside = layout.shadowRoot?.querySelector<HTMLElement>('aside')
    if (!aside) throw new Error('layout aside not found')
    const masthead = navRoot().querySelector<HTMLElement>('[data-brand-masthead]')!
    const logo = masthead.querySelector<HTMLImageElement>('img')!
    const expandedWidth = parseFloat(layout.sidebarWidth || '240')
    const collapsedWidth = parseFloat(layout.collapsedWidth || '60')

    await vi.waitFor(() => {
      expect(aside.getAnimations().length).toBe(0)
      expect(Math.abs(aside.getBoundingClientRect().width - expandedWidth)).toBeLessThanOrEqual(0.5)
    })
    expect(masthead.textContent?.trim()).toContain('Web UI')
    const expandedRect = logo.getBoundingClientRect()

    const runToggleAndAssertStable = async (collapsed: boolean) => {
      const targetWidth = collapsed ? collapsedWidth : expandedWidth
      const samples: Array<{ left: number; top: number }> = []
      let rafId = 0
      let active = true
      const sampleFrame = () => {
        if (!active) return
        const currentLogo = navRoot().querySelector<HTMLImageElement>('[data-brand-masthead] img')
        if (currentLogo) {
          const rect = currentLogo.getBoundingClientRect()
          samples.push({ left: rect.left, top: rect.top })
        }
        rafId = requestAnimationFrame(sampleFrame)
      }
      rafId = requestAnimationFrame(sampleFrame)
      try {
        await requestCollapse(collapsed)
        await vi.waitFor(() => {
          expect(aside.getAnimations().length).toBe(0)
          expect(Math.abs(aside.getBoundingClientRect().width - targetWidth)).toBeLessThanOrEqual(0.5)
        })
      } finally {
        active = false
        cancelAnimationFrame(rafId)
      }

      const settledMasthead = navRoot().querySelector<HTMLElement>('[data-brand-masthead]')!
      const settledLogo = settledMasthead.querySelector<HTMLImageElement>('img')!
      const settledRect = settledLogo.getBoundingClientRect()
      samples.push({ left: settledRect.left, top: settledRect.top })

      expect(samples.length).toBeGreaterThan(0)
      for (const sample of samples) {
        expect(Math.abs(sample.left - expandedRect.left)).toBeLessThanOrEqual(1)
        expect(Math.abs(sample.top - expandedRect.top)).toBeLessThanOrEqual(1)
      }
      return settledMasthead
    }

    const collapsedMasthead = await runToggleAndAssertStable(true)
    expect(collapsedMasthead.textContent?.trim()).toBe('')

    const reExpandedMasthead = await runToggleAndAssertStable(false)
    expect(reExpandedMasthead.textContent?.trim()).toContain('Web UI')
  })

  it('侧边栏折叠时顶部 brand 水平居中', async () => {
    await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
    await mountAppShell()
    await requestCollapse(true)

    const firstLink = navRoot().querySelector<HTMLAnchorElement>('a:not([data-brand-masthead])')!
    const masthead = navRoot().querySelector<HTMLElement>('[data-brand-masthead]')!
    const logo = masthead.querySelector<HTMLImageElement>('img')!
    expect(firstLink).toBeTruthy()
    expect(masthead).toBeTruthy()
    expect(logo).toBeTruthy()

    await vi.waitFor(() => {
      const navRect = navRoot().getBoundingClientRect()
      const linkRect = firstLink.getBoundingClientRect()
      const navCenterX = navRect.left + navRect.width / 2
      const linkCenterX = linkRect.left + linkRect.width / 2
      expect(Math.abs(linkCenterX - navCenterX)).toBeLessThanOrEqual(1)
    })

    const navRect = navRoot().getBoundingClientRect()
    const linkRect = firstLink.getBoundingClientRect()
    const mastheadRect = masthead.getBoundingClientRect()
    const logoRect = logo.getBoundingClientRect()

    const navCenterX = navRect.left + navRect.width / 2
    const linkCenterX = linkRect.left + linkRect.width / 2
    const mastheadCenterX = mastheadRect.left + mastheadRect.width / 2
    const logoCenterX = logoRect.left + logoRect.width / 2

    expect(mastheadRect.width).toBeCloseTo(linkRect.width, 0)
    expect(Math.abs(mastheadCenterX - navCenterX)).toBeLessThanOrEqual(1)
    expect(Math.abs(logoCenterX - navCenterX)).toBeLessThanOrEqual(1)
    expect(Math.abs(logoCenterX - linkCenterX)).toBeLessThanOrEqual(1)
  })

  it('侧边栏 brand 区域固定在顶部不随导航滚动', async () => {
    await setViewport(DESKTOP_VIEWPORT.width, 420)
    await mountAppShell()

    const masthead = navRoot().querySelector<HTMLElement>('[data-brand-masthead]')
    const viewport = navRoot().querySelector<HTMLElement>('[data-overlayscrollbars-viewport]')
    expect(masthead).toBeTruthy()
    expect(viewport).toBeTruthy()

    // brand 区域在滚动容器之外，滚下导航后顶部位置保持不变
    expect(viewport!.contains(masthead!)).toBe(false)
    const beforeTop = masthead!.getBoundingClientRect().top
    viewport!.scrollTop = 160
    await nextFrame()
    expect(viewport!.scrollTop).toBeGreaterThan(0)
    expect(Math.abs(masthead!.getBoundingClientRect().top - beforeTop)).toBeLessThanOrEqual(1)
  })

  it('banner 文案包裹在 web-ui-button ghost 变体中', async () => {
    await mountAppShell()

    const banner = document.querySelector<HTMLElement>('[slot="banner"]')
    expect(banner).toBeTruthy()
    expect(banner!.querySelector('a')).toBeNull()

    const actionBtn = banner!.querySelector<WebUiButton>('web-ui-button:not([aria-label="关闭横幅"])')
    const closeIcon = banner!.querySelector<HTMLElement>('web-ui-button[icon] web-ui-icon')
    if (!actionBtn || !closeIcon) throw new Error('banner action button or close icon not found')
    const actionInnerBtn = actionBtn.shadowRoot?.querySelector<HTMLButtonElement>('button')
    if (!actionInnerBtn) throw new Error('banner action inner button not found')
    expect(actionBtn.getAttribute('variant')).toBe('ghost')
    expect(actionBtn.textContent?.trim()).toContain('更新日志')

    const theme = document.querySelector<HTMLElement>('web-ui-theme')
    if (!theme) throw new Error('web-ui-theme not found')
    const readThemeTokens = () => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--wui-color-accent)'
      probe.style.backgroundColor = 'var(--wui-color-page)'
      theme.appendChild(probe)
      const tokens = {
        accent: getComputedStyle(probe).color,
        page: getComputedStyle(probe).backgroundColor
      }
      probe.remove()
      return tokens
    }

    const initialTokens = readThemeTokens()
    const initialBg = getComputedStyle(banner!).backgroundColor
    expect(initialBg).not.toBe('rgba(0, 0, 0, 0)')
    expect(initialBg).not.toBe(initialTokens.accent)
    expect(initialBg).not.toBe(initialTokens.page)
    expect(getComputedStyle(actionInnerBtn).color).toBe(initialTokens.accent)
    expect(getComputedStyle(closeIcon).color).toBe(initialTokens.accent)

    const prevAccent = theme.style.getPropertyValue('--wui-color-accent')
    try {
      theme.style.setProperty('--wui-color-accent', '#bf5af2')
      const updatedTokens = readThemeTokens()
      const updatedBg = getComputedStyle(banner!).backgroundColor
      expect(updatedBg).not.toBe('rgba(0, 0, 0, 0)')
      expect(updatedBg).not.toBe(initialBg)
      expect(updatedBg).not.toBe(updatedTokens.accent)
      expect(updatedBg).not.toBe(updatedTokens.page)
      expect(getComputedStyle(actionInnerBtn).color).toBe(updatedTokens.accent)
      expect(getComputedStyle(closeIcon).color).toBe(updatedTokens.accent)
    } finally {
      if (prevAccent) theme.style.setProperty('--wui-color-accent', prevAccent)
      else theme.style.removeProperty('--wui-color-accent')
    }
  })

  it('顶栏界面偏好 Popover 收纳强调色与动效，支持 badge 圆点同步、自适应宽度 segmented、落盘与搜索互斥', async () => {
    await mountAppShell()

    const theme = document.querySelector<WebUiTheme>('web-ui-theme')!
    const popover = document.querySelector<WebUiPopover>('web-ui-popover[data-preferences-popover]')!
    const badge = popover.querySelector<WebUiBadge>('web-ui-badge[slot="trigger"]')!
    const trigger = badge.querySelector<WebUiButton>('web-ui-button[aria-label="界面偏好"]')!
    const search = document.querySelector<WebUiButton>('web-ui-button[aria-label="搜索"]')!
    expect(trigger).toBeTruthy()
    expect(badge.getAttribute('aria-label')).toContain('当前强调色：')

    const triggerIcon = trigger.querySelector<WebUiIcon>('web-ui-icon')!
    expect(triggerIcon.icon).toEqual(lucideSlidersHorizontal)
    await badge.updateComplete
    const badgeDot = badge.shadowRoot?.querySelector<HTMLElement>('.badge')
    expect(badgeDot).toBeTruthy()

    const centerY = (rect: DOMRect) => rect.top + rect.height / 2
    expect(
      Math.abs(centerY(trigger.getBoundingClientRect()) - centerY(search.getBoundingClientRect()))
    ).toBeLessThanOrEqual(1)

    await act(async () => {
      await userEvent.click(trigger)
    })
    await waitFor(() => expect(popover.open).toBe(true))
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    const grid = popover.querySelector<HTMLElement>('[data-accent-grid]')!
    const swatches = Array.from(grid.querySelectorAll<HTMLElement>('[data-accent-swatch]'))
    expect(swatches).toHaveLength(8)
    for (const swatch of swatches) {
      const rect = swatch.getBoundingClientRect()
      expect(Math.abs(rect.width - rect.height)).toBeLessThanOrEqual(1)
      expect(rect.width).toBeGreaterThan(0)
    }

    const segmented = popover.querySelector<WebUiSegmented>('web-ui-segmented[aria-label="动效"]')!
    expect(segmented.full).toBe(false)
    const lastSwatch = swatches.at(-1)!
    const checkedSwatch = swatches.find(s => s.closest('label')?.querySelector<HTMLInputElement>('input')?.checked)
    expect(checkedSwatch).toBeTruthy()
    expect(checkedSwatch!.querySelector('web-ui-icon')).toBeNull()
    expect(
      Math.abs(lastSwatch.getBoundingClientRect().right - segmented.getBoundingClientRect().right)
    ).toBeLessThanOrEqual(1.5)
    const segTriggers = Array.from(segmented.querySelectorAll<HTMLElement>('web-ui-segmented-trigger'))
    expect(segTriggers).toHaveLength(3)
    const segWidths = segTriggers.map(el => el.getBoundingClientRect().width)
    expect(segWidths[0]).toBeGreaterThan(segWidths[1])
    for (const segTrigger of segTriggers) {
      const inner = segTrigger.shadowRoot?.querySelector<HTMLElement>('.wui-segmented-trigger')
      expect(inner).toBeTruthy()
      expect(inner!.scrollWidth).toBeLessThanOrEqual(inner!.clientWidth + 1)
    }

    await act(async () => {
      await userEvent.click(segTriggers[2]!)
    })
    await waitFor(() => {
      expect(theme.motion).toBe('reduced')
      expect(JSON.parse(localStorage.getItem('theme-motion') ?? 'null')?.v).toBe('reduced')
    })

    const yellowRadio = grid.querySelector<HTMLInputElement>('input[type="radio"][value="#ffbe00"]')!
    await act(async () => {
      await userEvent.click(yellowRadio.closest('label')!)
    })
    await waitFor(() => {
      expect(theme.style.getPropertyValue('--wui-color-accent')).toBe('#ffbe00')
      expect(theme.style.getPropertyValue('--wui-color-on-accent')).toBe('#000000')
      expect(document.documentElement.style.getPropertyValue('--wui-color-accent')).toBe('#ffbe00')
      expect(JSON.parse(localStorage.getItem('theme-accent') ?? 'null')?.v).toBe('#ffbe00')
      expect(getComputedStyle(badgeDot!).backgroundColor).toBe('rgb(255, 190, 0)')
    })

    const blueRadio = grid.querySelector<HTMLInputElement>('input[type="radio"][value="#0088fe"]')!
    const accentProbe = document.createElement('span')
    accentProbe.style.color = 'var(--wui-color-accent)'
    theme.append(accentProbe)
    try {
      await act(async () => {
        await userEvent.click(blueRadio.closest('label')!)
      })
      let lightDefaultAccent = ''
      await waitFor(() => {
        expect(theme.style.getPropertyValue('--wui-color-accent')).toBe('')
        expect(document.documentElement.style.getPropertyValue('--wui-color-accent')).toBe('')
        const expected = getComputedStyle(accentProbe).color
        expect(getComputedStyle(badgeDot!).backgroundColor).toBe(expected)
        lightDefaultAccent = expected
      })

      theme.appearance = 'dark'
      await waitFor(() => {
        expect(theme.resolvedAppearance).toBe('dark')
        const expectedDark = getComputedStyle(accentProbe).color
        expect(getComputedStyle(badgeDot!).backgroundColor).toBe(expectedDark)
        expect(expectedDark).not.toBe(lightDefaultAccent)
      })
    } finally {
      accentProbe.remove()
    }

    await act(async () => {
      await userEvent.click(search)
    })
    await waitFor(() => expect(popover.open).toBe(false))
  })

  it('全局路由进度条挂载于 web-ui-theme 内部，浅色与深色模式下轨道色与页面底色一致', async () => {
    await mountAppShell()

    const theme = document.querySelector<WebUiTheme>('web-ui-theme')!
    const pageSurface = theme.querySelector<HTMLElement>(':scope > div')!
    const progress = theme.querySelector<WebUiProgress>('web-ui-progress')!
    expect(pageSurface).toBeTruthy()
    expect(progress).toBeTruthy()
    await progress.updateComplete

    const readTrackColor = () => {
      const track = progress.shadowRoot?.querySelector<HTMLElement>('.wui-progress-track')
      if (!track) throw new Error('progress track not rendered')
      return getComputedStyle(track).backgroundColor
    }

    theme.appearance = 'light'
    let lightTrackColor = ''
    await waitFor(() => {
      expect(theme.resolvedAppearance).toBe('light')
      const pageColor = getComputedStyle(pageSurface).backgroundColor
      const trackColor = readTrackColor()
      expect(trackColor).toBe(pageColor)
      lightTrackColor = trackColor
    })

    theme.appearance = 'dark'
    let darkTrackColor = ''
    await waitFor(() => {
      expect(theme.resolvedAppearance).toBe('dark')
      const pageColor = getComputedStyle(pageSurface).backgroundColor
      const trackColor = readTrackColor()
      expect(trackColor).toBe(pageColor)
      darkTrackColor = trackColor
    })

    expect(darkTrackColor).not.toBe(lightTrackColor)
  })

  it('header-glow 在顶部与 banner 区间保持透明，正文滚入 header 下方后渐显至 1，回顶归 0', async () => {
    await mountAppShell()
    const layout = layoutRoot()
    await layout.updateComplete

    const spacer = document.createElement('div')
    spacer.style.height = '2400px'
    const mainSlotHost = layout.querySelector<HTMLElement>('main, :scope > div:not([slot])') ?? layout
    mainSlotHost.appendChild(spacer)

    try {
      const header = layout.shadowRoot?.querySelector<HTMLElement>('header')
      if (!header) throw new Error('layout shadow header not found')
      const banner = layout.querySelector<HTMLElement>('[slot="banner"]')
      const bannerHeight = banner ? Math.round(banner.getBoundingClientRect().height) : 0
      const readOpacity = () => Number.parseFloat(getComputedStyle(header, '::before').opacity)

      window.scrollTo(0, 0)
      await waitFor(() => {
        expect(readOpacity()).toBe(0)
      })

      expect(bannerHeight).toBeGreaterThan(12)
      window.scrollTo(0, Math.floor(bannerHeight / 2))
      await waitFor(() => {
        expect(readOpacity()).toBe(0)
      })

      window.scrollTo(0, bannerHeight + 40)
      await waitFor(() => {
        expect(readOpacity()).toBe(1)
      })

      window.scrollTo(0, 0)
      await waitFor(() => {
        expect(readOpacity()).toBe(0)
      })
    } finally {
      spacer.remove()
      window.scrollTo(0, 0)
    }
  })
})
