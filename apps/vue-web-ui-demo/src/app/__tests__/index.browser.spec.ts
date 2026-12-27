import '@/assets/global.css'

import { setViewport } from '@greypan/doc-demo-kit/testing/viewport'
import { lucideLanguages, lucideMoon, lucideSlidersHorizontal, lucideSun, lucideSunMoon } from '@greypan/icons/lucide'
import type {
  WebUiBadge,
  WebUiButton,
  WebUiIcon,
  WebUiPopover,
  WebUiProgress,
  WebUiSegmented,
  WebUiSelect,
  WebUiTheme,
  WebUiToast
} from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { createHead } from '@unhead/vue/client'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'
import { defineComponent, nextTick } from 'vue'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import NotFound from '@/components/not-found/index.vue'
import { loadDemoLocale } from '@/i18n/locale'
import { installRouteGuards } from '@/router/guards'
import { routeProgress } from '@/router/progress'

import AppShell from '../index.vue'

/*
 * 应用自己的全局样式必须真的进页面：这一档量的是渲染后的结果，样式没到就只剩一串不生效的
 * 类名，和 jsdom 层没有区别。走与 `main.ts` 相同的普通 `import`，browser mode 会把样式注入
 * 测试页；`import` 失败会看起来是「CSS 进不去」，实际是下面 vite.config 里那条
 * `optimizeDeps.include` 清单不全导致的 mid-run reload（连带把测试模块自己那次 fetch 打掉）。
 */

const DESKTOP_VIEWPORT = { width: 1280, height: 900 }
const MOBILE_VIEWPORT = { width: 568, height: 900 }
const SHORT_TOAST_MESSAGE = 'Short toast'
const LONG_TOAST_MESSAGE =
  '这是一条必须换行的持续通知，用来验证顶部通知变高以后，全局动画和主题选择器的上缘仍然可以点击。'.repeat(3)

const PageStub = defineComponent({ template: '<div data-testid="page" />' })

function layoutRoot() {
  const element = document.querySelector('web-ui-layout')
  if (!element) throw new Error('web-ui-layout not found')
  return element
}

function bannerIsOpen() {
  return document.querySelector('[slot="banner"]') !== null
}

function bannerCloseButton() {
  const button = document.querySelector('[slot="banner"] web-ui-button[icon]')
  if (!button) throw new Error('banner close button not found')
  return button
}

/** 单次 Playwright click 的动作预算；超时由 Playwright 自己 reject，不占满整个测试预算。 */
const CLICK_ATTEMPT_TIMEOUT_MS = 2_000
/** 点击的有界重试轮数；每轮重新解析节点、重新量中心、重新做命中测试。 */
const CLICK_MAX_ATTEMPTS = 3

/**
 * 点 banner 关闭按钮中心，成功判据是 banner 已从 DOM 消失，而不是 click 没有抛错：banner 是
 * v-if 节点，关闭按钮是唯一把它摘掉的动作；Playwright 可能在 click 已经生效、节点被摘掉之后
 * 仍然报错，此时按「click 没抛错」判负，下一次重试只会去解析一个已经不存在的按钮，把已达成的
 * 目标状态变成 `banner close button not found`。所以调用前 banner 已不存在、或任一轮之后 banner
 * 消失，都按成功返回；banner 还在时才继续解析、命中测试与重试。
 *
 * banner 还在时，布局在点击前后都可能再位移；所以每一轮都重新取按钮、重新量中心、重新做命中测试，
 * 跨轮不缓存任何节点或坐标。
 *
 * 点击本身也按轮给 Playwright 一个有界预算：它默认的重试预算等于整个 Vitest 测试预算，一次 stall
 * 就吃掉 15s，失败只剩 “timed out while waiting for click”。每轮超时后把 Playwright 的原始报错
 * 收进聚合错误，全部失败且 banner 仍在时一次抛出；命中测试本身仍由 `vi.waitFor` 在自己的窗口里重试。
 */
async function clickBannerCloseButtonAtCenter() {
  const failures: string[] = []
  for (let attempt = 1; attempt <= CLICK_MAX_ATTEMPTS; attempt += 1) {
    if (!bannerIsOpen()) return

    let button: Element
    try {
      button = await vi.waitFor(
        () => {
          const button = bannerCloseButton()
          const bounds = button.getBoundingClientRect()
          const x = bounds.left + bounds.width / 2
          const y = bounds.top + bounds.height / 2

          const hitTarget = document.elementFromPoint(x, y)
          expect(
            hitTarget === button || (hitTarget !== null && button.contains(hitTarget)),
            `banner close button center (${x}, ${y}) should hit the button or its contents`
          ).toBe(true)

          return button
        },
        { timeout: 5_000 }
      )
    } catch (error) {
      // 解析窗口内 banner 被顶掉同样是关闭已完成；banner 还在才是真的找不到按钮。
      if (!bannerIsOpen()) return
      throw error
    }

    try {
      await userEvent.click(button, { timeout: CLICK_ATTEMPT_TIMEOUT_MS })
      return
    } catch (error) {
      failures.push(`attempt ${attempt}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  // 最后一轮 click 可能已经关掉了 banner，只是 Playwright 在节点被摘掉后才报错。
  if (!bannerIsOpen()) return

  throw new Error(
    `banner close button click failed after ${CLICK_MAX_ATTEMPTS} attempts of ` +
      `${CLICK_ATTEMPT_TIMEOUT_MS}ms each:\n\n${failures.join('\n\n')}`
  )
}

async function persistentTopToast(message: string) {
  // 空 heading + message：这组用例量的是正文换行后的高度，不是标题行。
  const id = toast.info('', { message, duration: 0 })
  let element: WebUiToast | undefined
  await vi.waitFor(() => {
    element = Array.from(themeOverlayRoot()?.querySelectorAll<WebUiToast>('web-ui-toast') ?? []).find(
      toastElement => toastElement.toastId === id
    )
    expect(element?.visible).toBe(true)
  })
  if (!element) throw new Error('persistent top toast not found')
  return element
}

function themeOverlayRoot(theme = document.querySelector('web-ui-theme')) {
  return (theme as WebUiTheme | null)?.getOverlayRoot()
}

function navRoot() {
  const element = document.querySelector('[aria-label="App navigation"]')
  if (!element) throw new Error('sidebar nav not found')
  return element
}

function isDrawerMode() {
  return !!layoutRoot().shadowRoot?.querySelector('web-ui-drawer')
}

/** collapsed state 居中显示完整导航名（放不下由 CSS 省略），expanded state 左对齐。 */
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

function buildRouter(): Router {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', redirect: '/home' },
      { path: '/home', component: PageStub },
      { path: '/:pathMatch(.*)*', component: PageStub }
    ]
  })
}

let wrapper: VueWrapper | null = null

async function mountAppShell() {
  const router = buildRouter()
  wrapper = mount(AppShell, {
    attachTo: document.body,
    global: { plugins: [createPinia(), router, createHead()] }
  })
  // memory history 的首次导航由 mount 触发，`isReady()` 只能在挂载之后等。
  await router.isReady()
  await nextTick()
  await layoutRoot().updateComplete
}

/** 复刻 layout 侧边栏 Toggle 的请求链路：layout 只派发请求，宿主回写受控属性。 */
async function requestCollapse(collapsed: boolean) {
  layoutRoot().dispatchEvent(new CustomEvent('sidebar-collapsed-change', { detail: { collapsed } }))
  await nextTick()
  await layoutRoot().updateComplete
}

/**
 * 换的是真实视口（`setViewport`），app 的 media query 与 layout 的 `innerWidth` 判定都
 * 由引擎自己给出结论；等的是 drawer 形态真的换了，而不是一段固定时长。
 */
async function settleViewport(drawerMode: boolean) {
  await vi.waitFor(() => {
    if (isDrawerMode() !== drawerMode) throw new Error(`drawer 形态没有变成 ${drawerMode}`)
  })
  await nextTick()
  await layoutRoot().updateComplete
}

/** 点 layout 自己的移动端入口 button 打开 drawer（真实点击，不是直接写 props）。 */
async function openDrawer() {
  const toggle = layoutRoot().shadowRoot?.querySelector<HTMLElement>('.mobile-toggle')
  if (!toggle) throw new Error('mobile toggle not found')

  await userEvent.click(toggle)
  await vi.waitFor(() => {
    if (navRoot().getBoundingClientRect().width === 0) throw new Error('drawer 没有打开')
  })
  await nextTick()
  await layoutRoot().updateComplete
}

describe('应用外壳（浏览器）：导航 collapsed state 不跨视口泄漏', () => {
  beforeEach(async () => {
    await loadDemoLocale('en', false)
    await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
  })

  afterEach(async () => {
    toast.clear()
    document.querySelectorAll('[data-wui-overlay-root]').forEach(node => node.remove())
    wrapper?.unmount()
    wrapper = null
    localStorage.removeItem('theme-appearance')
    localStorage.removeItem('theme-accent')
    localStorage.removeItem('theme-motion')
    document.documentElement.style.removeProperty('--wui-color-accent')
    document.documentElement.style.removeProperty('--wui-color-on-accent')
    document.documentElement.style.removeProperty('--wui-color-page')
    document.documentElement.style.removeProperty('--wui-scrollbar-handle')
    window.scrollTo(0, 0)
    await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
  })

  it('搜索展开后聚焦，匹配中英文并在收起后保留查询', async () => {
    await mountAppShell()
    await userEvent.click(document.querySelector<WebUiButton>('web-ui-button[aria-label="Search"]')!)
    const input = await vi.waitFor(() => {
      const element = document
        .querySelector('web-ui-input[aria-label="Search pages and components"]')
        ?.shadowRoot?.querySelector('input')
      if (!element || element !== (element.getRootNode() as ShadowRoot).activeElement)
        throw new Error('搜索输入框尚未聚焦')
      return element
    })
    await userEvent.fill(input, '输入框')
    await vi.waitFor(() =>
      expect(document.querySelector('[aria-label="Search results"] a[href="/components/input"]')).toBeTruthy()
    )
    await userEvent.clear(input)
    const searchPopoverSelector = 'web-ui-popover:not([data-preferences-popover])'
    await vi.waitFor(() => expect(document.querySelector<WebUiPopover>(searchPopoverSelector)?.open).toBe(false))
    expect(document.querySelector('[aria-label="Search results"] a[href="/components/input"]')).toBeTruthy()
    expect(document.querySelector('[aria-label="Search results"] web-ui-empty')).toBeNull()
    await userEvent.fill(input, '输入框')
    const popover = document.querySelector<WebUiPopover>(searchPopoverSelector)!
    await vi.waitFor(() => expect(popover.open).toBe(true))
    await popover.updateComplete
    await userEvent.keyboard('{Enter}')
    expect(document.activeElement?.tagName).toBe('WEB-UI-INPUT')
    await userEvent.keyboard('{ArrowDown}')
    const link = document.querySelector<HTMLAnchorElement>('[aria-label="Search results"] a[href="/components/input"]')!
    await vi.waitFor(() => expect(document.activeElement).toBe(link))
    await userEvent.keyboard('{Escape}')
    expect(document.activeElement?.tagName).toBe('WEB-UI-INPUT')
    await vi.waitFor(() => expect(popover.open).toBe(false))
    await popover.updateComplete
    await userEvent.keyboard('{ArrowDown}')
    await vi.waitFor(() => expect(document.activeElement).toBe(link))
    await userEvent.keyboard('{Escape}')
    await userEvent.keyboard('{Escape}')
    await vi.waitFor(() =>
      expect(document.querySelector('web-ui-input[aria-label="Search pages and components"]')).toBeNull()
    )
    await userEvent.click(document.querySelector<WebUiButton>('web-ui-button[aria-label="Search"]')!)
    await vi.waitFor(() =>
      expect(
        document
          .querySelector('web-ui-input[aria-label="Search pages and components"]')
          ?.shadowRoot?.querySelector('input')?.value
      ).toBe('输入框')
    )
  })

  it('搜索展开后点击 header 其他控件不收起且控件点击生效', async () => {
    await mountAppShell()
    await userEvent.click(document.querySelector<WebUiButton>('web-ui-button[aria-label="Search"]')!)
    const input = await vi.waitFor(() => {
      const element = document.querySelector<HTMLElement>('web-ui-input[aria-label="Search pages and components"]')
      if (!element) throw new Error('搜索输入框尚未出现')
      return element
    })
    await vi.waitFor(() => expect(document.activeElement).toBe(input))

    const select = document.querySelector<HTMLElement & { open: boolean }>('web-ui-select[aria-label="Global theme"]')!
    const trigger = select.shadowRoot?.querySelector<HTMLElement>('[role="combobox"]')
    if (!trigger) throw new Error('全局主题触发器未找到')

    await userEvent.click(trigger)
    await vi.waitFor(() => expect(select.open).toBe(true))
    expect(document.querySelector('web-ui-input[aria-label="Search pages and components"]')).toBe(input)
  })

  it('搜索展开时点击 header 外部会收起', async () => {
    await mountAppShell()
    await userEvent.click(document.querySelector<WebUiButton>('web-ui-button[aria-label="Search"]')!)
    await vi.waitFor(() => {
      if (!document.querySelector('web-ui-input[aria-label="Search pages and components"]'))
        throw new Error('搜索输入框尚未出现')
    })

    const outside = document.querySelector<HTMLElement>('[slot="banner"] web-ui-button:not([aria-label="关闭横幅"])')
    if (!outside) throw new Error('banner 文案未找到')
    await userEvent.click(outside)
    await vi.waitFor(() =>
      expect(document.querySelector('web-ui-input[aria-label="Search pages and components"]')).toBeNull()
    )
  })

  it('搜索展开时 Escape 收起搜索框', async () => {
    await mountAppShell()
    await userEvent.click(document.querySelector<WebUiButton>('web-ui-button[aria-label="Search"]')!)
    await vi.waitFor(() => {
      if (!document.querySelector('web-ui-input[aria-label="Search pages and components"]'))
        throw new Error('搜索输入框尚未出现')
    })

    await userEvent.keyboard('{Escape}')
    await vi.waitFor(() =>
      expect(document.querySelector('web-ui-input[aria-label="Search pages and components"]')).toBeNull()
    )
  })

  it('top toast 文案和字号变化不改变 header 位置', async () => {
    await mountAppShell()
    const toastElement = await persistentTopToast(SHORT_TOAST_MESSAGE)
    const header = layoutRoot().querySelector<HTMLElement>('[slot="header"]')!
    const shortTop = header.getBoundingClientRect().top
    const shortHeight = toastElement.getBoundingClientRect().height

    toast.info('', { id: toastElement.toastId, message: LONG_TOAST_MESSAGE })
    await vi.waitFor(() => expect(toastElement.getBoundingClientRect().height).toBeGreaterThan(shortHeight))
    expect(header.getBoundingClientRect().top).toBeCloseTo(shortTop)

    const longHeight = toastElement.getBoundingClientRect().height
    toastElement.style.setProperty('--wui-font-size', '24px')
    await vi.waitFor(() => expect(toastElement.getBoundingClientRect().height).toBeGreaterThan(longHeight))
    expect(header.getBoundingClientRect().top).toBeCloseTo(shortTop)

    toastElement.style.removeProperty('--wui-font-size')
  })

  it('top toast 堆栈增长时不改变 banner 和 header 高度，并固定在视口顶部', async () => {
    await mountAppShell()
    const banner = document.querySelector<HTMLElement>('[slot="banner"]')!
    const bannerHeight = banner.getBoundingClientRect().height
    const header = layoutRoot().querySelector<HTMLElement>('[slot="header"]')!
    const headerHeight = header.getBoundingClientRect().height
    const firstToast = await persistentTopToast(LONG_TOAST_MESSAGE)
    toast.info(LONG_TOAST_MESSAGE, { duration: 0 })
    const container = firstToast.parentElement!
    await vi.waitFor(() => expect(container.querySelectorAll('web-ui-toast[visible]').length).toBe(2))

    expect(banner.getBoundingClientRect().height).toBeCloseTo(bannerHeight)
    expect(header.getBoundingClientRect().height).toBeCloseTo(headerHeight)
    await vi.waitFor(() => {
      const toastTop = Math.min(
        ...Array.from(container.querySelectorAll('web-ui-toast'), element => element.getBoundingClientRect().top)
      )
      // 视口锚定：toast 不会被推到 header 底边之后。
      expect(toastTop).toBeGreaterThanOrEqual(0)
      expect(toastTop).toBeLessThan(header.getBoundingClientRect().bottom)
    })
  })

  it('banner 关闭后 toast 显示与隐藏都不会重新占位', async () => {
    await mountAppShell()
    await clickBannerCloseButtonAtCenter()
    await vi.waitFor(() => {
      if (document.querySelector('[slot="banner"]')) throw new Error('banner stayed open without a toast')
    })
    expect(document.querySelector('[slot="banner"]')).toBeNull()

    wrapper?.unmount()
    wrapper = null
    await mountAppShell()

    const toastId = toast.info('Persistent toast for the banner test', {
      id: 'vue-banner-close-regression',
      // 右上角 toast 固定在视口顶边，会盖住 banner 的关闭按钮；这里只为验证占位，避开它。
      position: 'top-left',
      duration: 0
    })
    expect(toastId).toBe('vue-banner-close-regression')
    await vi.waitFor(() => {
      const toastElement = themeOverlayRoot()?.querySelector('web-ui-toast')
      if (!toastElement) throw new Error('persistent toast did not mount')
    })

    await clickBannerCloseButtonAtCenter()
    await vi.waitFor(() => {
      if (document.querySelector('[slot="banner"]')) throw new Error('banner stayed visible with a toast')
    })

    expect(themeOverlayRoot()?.querySelector('web-ui-toast')).not.toBeNull()

    toast.clear()
    await vi.waitFor(() => {
      if (document.querySelector('[slot="banner"]')) throw new Error('empty banner space stayed after toast closed')
    })

    toast.info('Bottom toast should not reserve banner space', {
      id: 'vue-bottom-banner-close-regression',
      duration: 0,
      position: 'bottom-right'
    })
    await vi.waitFor(() => {
      if (!themeOverlayRoot()?.querySelector('web-ui-toast')) throw new Error('bottom toast did not mount')
      if (document.querySelector('[slot="banner"]')) throw new Error('bottom toast reserved banner space')
    })
    toast.clear()
    await vi.waitFor(() => {
      if (themeOverlayRoot()?.querySelector('web-ui-toast')) throw new Error('bottom toast stayed mounted')
    })

    const shadowHost = document.createElement('div')
    try {
      const shadowRoot = shadowHost.attachShadow({ mode: 'open' })
      const nestedTheme = document.createElement('web-ui-theme')
      const target = document.createElement('button')
      nestedTheme.append(target)
      shadowRoot.append(nestedTheme)
      document.body.append(shadowHost)
      await nestedTheme.updateComplete
      await vi.waitFor(() => expect(document.querySelector('[slot="banner"]')).toBeNull())

      nestedTheme.setAttribute('appearance', 'dark')
      await nestedTheme.updateComplete
      await vi.waitFor(() => expect(document.querySelector('[slot="banner"]')).toBeNull())

      toast.info('Persistent scoped toast for the banner test', {
        id: 'vue-scoped-banner-close-regression',
        duration: 0,
        target
      })
      await vi.waitFor(() => {
        if (!nestedTheme.getOverlayRoot()?.querySelector('web-ui-toast')) {
          throw new Error('scoped toast did not mount in the nested theme')
        }
        if (document.querySelector('[slot="banner"]')) throw new Error('nested scoped toast reserved banner space')
      })

      toast.clear()
      await vi.waitFor(() => {
        if (nestedTheme.getOverlayRoot()?.querySelector('web-ui-toast')) throw new Error('scoped toast stayed mounted')
      })
    } finally {
      shadowHost.remove()
    }
  })

  it('banner 关闭按钮桌面端与移动端都靠右', async () => {
    await mountAppShell()
    const banner = document.querySelector<HTMLElement>('[slot="banner"]')
    if (!banner) throw new Error('banner not found')
    const button = bannerCloseButton()
    const label = banner.querySelector<HTMLElement>('web-ui-button:not([icon])')
    if (!label) throw new Error('banner label not found')

    // 距中线的有符号距离：靠右取按钮左边减中线，应为正；同时校验按钮与文案的垂直居中和文案居中。
    const expectRightSide = () =>
      vi.waitFor(() => {
        const bannerBounds = banner.getBoundingClientRect()
        const buttonBounds = button.getBoundingClientRect()
        const labelBounds = label.getBoundingClientRect()
        const midpoint = bannerBounds.left + bannerBounds.width / 2
        expect(buttonBounds.left - midpoint).toBeGreaterThan(0)
        expect(labelBounds.left + labelBounds.width / 2).toBeCloseTo(midpoint, 0)
        expect(buttonBounds.top + buttonBounds.height / 2).toBeCloseTo(bannerBounds.top + bannerBounds.height / 2, 0)
      })

    await expectRightSide()

    await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
    await settleViewport(true)
    await expectRightSide()
  })

  it('全局选择器与导航暴露本地化的可访问名称和选项', async () => {
    await mountAppShell()
    const expectedOptions: Record<string, string[]> = {
      'Global theme': ['Light', 'Dark', 'Follow system']
    }

    for (const [label, options] of Object.entries(expectedOptions)) {
      const select = document.querySelector<WebUiSelect>(`web-ui-select[aria-label="${label}"]`)
      if (!select) throw new Error(`${label} select not found`)
      expect(
        Array.from(select.querySelectorAll('web-ui-option')).map(option => option.textContent?.trim() ?? '')
      ).toEqual(options)
      expect(select.shadowRoot?.querySelector('[role="combobox"]')).not.toBeNull()
    }

    expect(navRoot().getAttribute('aria-label')).toBe('App navigation')
    expect(document.querySelector('nav[aria-label="Main navigation"]')).not.toBeNull()
    expect(
      [...document.querySelectorAll('nav[aria-label="Main navigation"] h2')].map(heading => heading.textContent?.trim())
    ).toEqual(['General', 'Layout', 'Forms', 'Display', 'Feedback'])
    expect(
      [...document.querySelectorAll('nav[aria-label="Main navigation"] [role="group"]')].map(group => [
        group.querySelector('h2')?.textContent?.trim(),
        [...group.querySelectorAll('a:not(web-ui-collapse a)')].map(link => link.getAttribute('aria-label'))
      ])
    ).toEqual([
      ['General', ['Button', 'Icon']],
      ['Layout', ['Layout', 'BackTop', 'Theme']],
      [
        'Forms',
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
        'Display',
        ['Collapse', 'EditableText', 'Empty', 'GroupedText', 'MiddleEllipsis', 'SVGDrawLines', 'Avatar', 'Badge']
      ],
      [
        'Feedback',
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
    await loadDemoLocale('zh-CN', false)
    await nextTick()
    expect(document.querySelector('nav[aria-label="主导航"]')).not.toBeNull()
    expect(
      [...document.querySelectorAll('nav[aria-label="主导航"] h2')].map(heading => heading.textContent?.trim())
    ).toEqual(['通用', '布局', '表单', '展示', '反馈'])
    expect(document.querySelector('web-ui-button[aria-label="界面偏好"]')).not.toBeNull()
  })

  it('全局图标触发器与选中值同步', async () => {
    await mountAppShell()

    const selectOf = (label: string) => {
      const select = document.querySelector<WebUiSelect>(`web-ui-select[aria-label="${label}"]`)
      if (!select) throw new Error(`${label} select not found`)
      return select
    }
    const iconOf = (label: string) => selectOf(label).querySelector<WebUiIcon>('[slot="trigger"]')
    const pick = async (label: string, value: string) => {
      const select = selectOf(label)
      select.value = value
      select.dispatchEvent(new Event('change', { bubbles: true }))
      await nextTick()
    }

    expect(iconOf('Global theme')?.icon).toBe(lucideSunMoon)
    expect(iconOf('Global language')?.icon).toBe(lucideLanguages)

    await pick('Global theme', 'dark')
    expect(iconOf('Global theme')?.icon).toBe(lucideMoon)

    await pick('Global theme', 'light')
    expect(iconOf('Global theme')?.icon).toBe(lucideSun)

    await pick('Global theme', 'system')
    expect(iconOf('Global theme')?.icon).toBe(lucideSunMoon)
  })

  it('移动端顶栏在常规宽度保留间距，仅极窄（320px）时收敛间距且不溢出，page 不产生横向滚动', async () => {
    await setViewport(390, 700)
    await mountAppShell()

    const measureGaps = async (width: number) => {
      await setViewport(width, 700)
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const mobileToggle = layoutRoot().shadowRoot?.querySelector<HTMLElement>('.mobile-toggle')
      if (!mobileToggle) throw new Error('missing mobile toggle')
      const toggleRect = mobileToggle.getBoundingClientRect()
      const github = document.querySelector<WebUiButton>('[slot="header"] web-ui-button[aria-label="GitHub"]')!
      const selects = [...document.querySelectorAll<WebUiSelect>('[slot="header"] web-ui-select')]
      const preferences = document.querySelector<WebUiButton>(
        '[slot="header"] web-ui-button[aria-label="Preferences"]'
      )!
      const search = document.querySelector<WebUiButton>('[slot="header"] web-ui-button[aria-label="Search"]')!
      expect(selects).toHaveLength(2)
      const rects = [github, ...selects, preferences, search].map(control => control.getBoundingClientRect())
      for (const rect of rects) {
        expect(rect.width).toBeGreaterThan(0)
        expect(rect.left).toBeGreaterThanOrEqual(toggleRect.right - 0.5)
        expect(rect.right).toBeLessThanOrEqual(document.documentElement.clientWidth + 0.5)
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

  it('桌面端 collapsed state 沿用完整导航名、超出部分省略，并通过 tooltip 提供完整 label', async () => {
    await mountAppShell()
    const expandedLinks = [
      ...navRoot().querySelectorAll<HTMLAnchorElement>('a:not([data-brand-masthead]):not(web-ui-collapse a)')
    ]
    const expandedLabels = expandedLinks.map(link => link.querySelector('span')?.textContent?.trim() ?? '')
    expect(expandedLinks.length).toBeGreaterThan(0)

    await requestCollapse(true)

    const collapsedLinks = [...navRoot().querySelectorAll<HTMLAnchorElement>('a:not([data-brand-masthead])')]
    const collapsedEntries = collapsedLinks.map(link => {
      const label = link.querySelector('span')

      return {
        accessibleName: link.getAttribute('aria-label'),
        visibleLabel: label?.textContent?.trim() ?? '',
        labelClientWidth: label?.clientWidth ?? 0,
        labelRight: label?.getBoundingClientRect().right ?? 0,
        linkRight: link.getBoundingClientRect().right,
        tooltip: link.closest('web-ui-tooltip')?.content ?? null
      }
    })

    // 折叠导轨不再另设两套短名：可见文字仍是完整导航名，放不下交给 CSS 省略，文字不越出导轨；
    // 完整名称由 web-ui-tooltip 的 content 提供，不再写同义的 title。
    expect(collapsedEntries.map(entry => entry.visibleLabel)).toEqual(expandedLabels)
    expect(collapsedEntries.every(entry => entry.labelClientWidth > 0)).toBe(true)
    expect(collapsedEntries.every(entry => entry.labelRight <= entry.linkRight + 0.5)).toBe(true)
    expect(
      collapsedEntries.every(
        entry =>
          entry.visibleLabel && entry.accessibleName === entry.visibleLabel && entry.tooltip === entry.accessibleName
      )
    ).toBe(true)

    await requestCollapse(false)

    const restoredLinks = [
      ...navRoot().querySelectorAll<HTMLAnchorElement>('a:not([data-brand-masthead]):not(web-ui-collapse a)')
    ]
    expect(restoredLinks.map(link => link.querySelector('span')?.textContent?.trim() ?? '')).toEqual(expandedLabels)
    expect(restoredLinks.every(link => link.closest('web-ui-tooltip') === null)).toBe(true)
    expect(restoredLinks.slice(4).every(link => !link.hasAttribute('title'))).toBe(true)
    expect(restoredLinks.slice(0, 4).map(link => link.getAttribute('title'))).toEqual([
      'Home',
      'Components',
      'Getting Started',
      'Changelog'
    ])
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

  it('移动端断点下 drawer 里的导航回到 expanded state，而不是桌面 collapsed state', async () => {
    await mountAppShell()
    const expanded = navItemAlignment()

    await requestCollapse(true)
    const collapsed = navItemAlignment()
    // 对照：collapse 确实换了一套渲染，否则下面那条「与 expanded state 一致」可能只是因为 collapse 从未生效。
    expect(collapsed).not.toEqual(expanded)

    await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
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

    await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
    await settleViewport(true)
    await openDrawer()
    expect(navItemAlignment()).toEqual(expanded)

    await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
    await settleViewport(false)

    expect(navItemAlignment()).toEqual(collapsed)
  })

  it('正文容器在桌面与移动端均保留底部呼吸留白', async () => {
    await mountAppShell()
    const contentWrapper = layoutRoot().querySelector<HTMLElement>(':scope > div.p-3')
    expect(contentWrapper).not.toBeNull()
    expect(Number.parseFloat(getComputedStyle(contentWrapper!).paddingBottom)).toBeGreaterThanOrEqual(64)

    await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
    await settleViewport(true)
    expect(Number.parseFloat(getComputedStyle(contentWrapper!).paddingBottom)).toBeGreaterThanOrEqual(48)
  })

  it('键盘 Tab 可聚焦侧栏导航项并显示统一 focus ring（展开态与折叠态）', async () => {
    await mountAppShell()
    const firstNavLink = navRoot().querySelector<HTMLAnchorElement>('a')!
    expect(firstNavLink).not.toBeNull()

    // 从 banner 关闭按钮按 Tab，应顺次落到侧栏首条导航链接。
    const closeInner = bannerCloseButton().shadowRoot?.querySelector<HTMLButtonElement>('button')
    expect(closeInner).not.toBeNull()
    closeInner!.focus()
    expect(document.activeElement).toBe(bannerCloseButton())
    await userEvent.tab()
    expect(document.activeElement).toBe(firstNavLink)
    expect(firstNavLink.matches(':focus-visible')).toBe(true)
    const expandedStyle = getComputedStyle(firstNavLink)
    expect(expandedStyle.outlineStyle).toBe('solid')
    const expandedOutlineWidth = parseFloat(expandedStyle.outlineWidth)
    expect(expandedOutlineWidth).toBeGreaterThan(0)
    expect(parseFloat(expandedStyle.outlineOffset)).toBe(-expandedOutlineWidth)

    // 切到折叠态后，wrapped 在 web-ui-tooltip 里的导航链接同样可 Tab 聚焦并保留 focus ring。
    await requestCollapse(true)
    const collapsedNavLink = navRoot().querySelector<HTMLAnchorElement>('a')!
    closeInner!.focus()
    expect(document.activeElement).toBe(bannerCloseButton())
    await userEvent.tab()
    expect(document.activeElement).toBe(collapsedNavLink)
    expect(collapsedNavLink.matches(':focus-visible')).toBe(true)
    const collapsedStyle = getComputedStyle(collapsedNavLink)
    expect(collapsedStyle.outlineStyle).toBe('solid')
    const collapsedOutlineWidth = parseFloat(collapsedStyle.outlineWidth)
    expect(collapsedOutlineWidth).toBeGreaterThan(0)
    expect(parseFloat(collapsedStyle.outlineOffset)).toBe(-collapsedOutlineWidth)
  })

  it('路由慢预取显示顶部 progress 并保持旧页，失败时留在当前页并弹出错误 toast', async () => {
    await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
    localStorage.setItem('locale', 'zh-CN')
    await loadDemoLocale('zh-CN')
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', redirect: '/home' },
        { path: '/home', component: PageStub },
        {
          path: '/slow-page',
          component: () => new Promise<typeof PageStub>(resolve => setTimeout(() => resolve(PageStub), 350))
        },
        {
          path: '/fail-page',
          component: () => Promise.reject(new Error('route chunk load failed'))
        },
        { path: '/changelog', component: PageStub },
        { path: '/:pathMatch(.*)*', component: PageStub }
      ]
    })
    installRouteGuards(router, routeProgress)
    await router.push('/home')
    await router.isReady()

    const host = document.createElement('div')
    document.body.append(host)
    const mounted = mount(AppShell, {
      attachTo: host,
      global: { plugins: [createPinia(), router, createHead()] }
    })

    try {
      await nextTick()
      await layoutRoot().updateComplete

      // 1) 意图预取：hover 侧栏链接不触发顶部 progress
      const changelogLink = document.querySelector<HTMLAnchorElement>('[slot="sidebar"] a[href="/changelog"]')!
      await userEvent.hover(changelogLink)
      expect(document.querySelector('[data-phase]')?.getAttribute('data-visible')).toBe('false')

      // 2) 慢路由 chunk：保持旧路径 /home 并显示顶部 progress，完成后切换到 /slow-page
      const navPromise = router.push('/slow-page')
      await vi.waitFor(() => {
        expect(document.querySelector('[data-phase]')?.getAttribute('data-visible')).toBe('true')
        expect(router.currentRoute.value.path).toBe('/home')
      })
      await navPromise
      expect(router.currentRoute.value.path).toBe('/slow-page')

      // 3) 失败态：留在当前页 /home，顶部条收起，弹出错误 toast
      await router.push('/home')
      await router.push('/fail-page').catch(() => {})
      expect(router.currentRoute.value.path).toBe('/home')
      await vi.waitFor(() => {
        expect(document.querySelector('[data-phase]')?.getAttribute('data-visible')).toBe('false')
        const roots = new Set<Document | ShadowRoot>([document])
        for (const r of roots) {
          for (const el of r.querySelectorAll<HTMLElement>('*')) {
            if (el.shadowRoot) roots.add(el.shadowRoot)
          }
        }
        const toasts = Array.from(roots).flatMap(r => Array.from(r.querySelectorAll<WebUiToast>('web-ui-toast')))
        expect(toasts.some(t => t.visible && t.type === 'error')).toBe(true)
      })
    } finally {
      toast.clear()
      mounted.unmount()
      host.remove()
    }
  })

  it('404 页面更新本地化 document.title 并通过「Search Docs」按钮打开搜索弹窗', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', redirect: '/home' },
        { path: '/home', component: { template: '<div />' } },
        { path: '/:pathMatch(.*)*', component: NotFound }
      ]
    })
    await router.push('/unknown-page-404')
    wrapper = mount(AppShell, {
      attachTo: document.body,
      global: { plugins: [createPinia(), router, createHead()] }
    })
    await router.isReady()
    await nextTick()
    await layoutRoot().updateComplete

    await vi.waitFor(() => expect(document.querySelector('h1')?.textContent).toBe('Page Not Found'))
    expect(document.body.textContent).toContain('404')
    await vi.waitFor(() => expect(document.title).toBe('Page Not Found · Web UI (Vue)'))

    const buttons = Array.from(document.querySelectorAll<WebUiButton>('web-ui-button'))
    const searchBtn = buttons.find(btn => btn.textContent?.includes('Search Docs'))
    expect(searchBtn).toBeTruthy()
    await userEvent.click(searchBtn!)

    await vi.waitFor(() =>
      expect(document.querySelector('web-ui-input[aria-label="Search pages and components"]')).toBeTruthy()
    )
  })

  it('桌面直达侧栏靠后项时仅滚动侧栏不冒泡 window.scrollY，且子路由自动展开支持手动折叠', async () => {
    await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/components/:component', component: { template: '<div class="h-[2000px]" />' } },
        { path: '/components/:component/:subdoc', component: { template: '<div class="h-[2000px]" />' } }
      ]
    })
    await router.push('/components/toast')
    wrapper = mount(AppShell, {
      attachTo: document.body,
      global: { plugins: [createPinia(), router, createHead()] }
    })
    await router.isReady()
    await nextTick()
    await layoutRoot().updateComplete
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    expect(window.scrollY).toBe(0)
    const sidebar = document.querySelector('[slot="sidebar"]')!
    const viewport = sidebar.querySelector<HTMLElement>('[data-overlayscrollbars-viewport]')
    expect(viewport).toBeTruthy()
    expect(viewport!.scrollTop).toBeGreaterThan(0)

    await router.push('/components/button/button-group')
    await nextTick()
    await vi.waitFor(() => expect(document.title).toBe('ButtonGroup · Web UI (Vue)'))

    const buttonGroup = sidebar.querySelector('[data-nav-group="/components/button"]')
    expect(buttonGroup).toBeTruthy()
    const toggleBtn = buttonGroup!.querySelector<HTMLButtonElement>('button[aria-expanded]')
    expect(toggleBtn?.getAttribute('aria-expanded')).toBe('true')
    const subLink = buttonGroup!.querySelector('a[href="/components/button/button-group"]')
    expect(subLink?.getAttribute('data-active')).toBe('true')

    await userEvent.click(toggleBtn!)
    expect(toggleBtn?.getAttribute('aria-expanded')).toBe('false')
  })

  it('移动端侧边栏 drawer 保持上下左等距小留白、右侧为拖拽区留宽并维持同心圆角', async () => {
    await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:pathMatch(.*)*', component: PageStub }]
    })
    await router.push('/')
    wrapper = mount(AppShell, {
      attachTo: document.body,
      global: { plugins: [createPinia(), router, createHead()] }
    })
    await router.isReady()
    await nextTick()
    await layoutRoot().updateComplete

    const toggle = layoutRoot().shadowRoot?.querySelector<HTMLElement>('.mobile-toggle')
    expect(toggle).toBeTruthy()
    await userEvent.click(toggle!)

    const drawer = await vi.waitFor(() => {
      const el = layoutRoot().shadowRoot?.querySelector('web-ui-drawer[open]')
      expect(el).toBeTruthy()
      return el!
    })
    const body = drawer.shadowRoot?.querySelector<HTMLElement>('.wui-drawer-body')
    const content = drawer.shadowRoot?.querySelector<HTMLElement>('.wui-drawer-content')
    const dragZone = drawer.shadowRoot?.querySelector<HTMLElement>('.wui-drawer-drag-zone')
    const firstNavLink = document.querySelector<HTMLElement>('[slot="sidebar"] a')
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
    await mountAppShell()
    await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)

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
    await mountAppShell()
    await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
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
    await mountAppShell()
    await setViewport(DESKTOP_VIEWPORT.width, 420)

    const masthead = navRoot().querySelector<HTMLElement>('[data-brand-masthead]')
    const viewport = navRoot().querySelector<HTMLElement>('[data-overlayscrollbars-viewport]')
    expect(masthead).toBeTruthy()
    expect(viewport).toBeTruthy()

    expect(viewport!.contains(masthead!)).toBe(false)
    await vi.waitFor(() => {
      expect(viewport!.scrollHeight).toBeGreaterThan(viewport!.clientHeight)
    })
    const beforeTop = masthead!.getBoundingClientRect().top
    viewport!.scrollTop = 160
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
    expect(viewport!.scrollTop).toBeGreaterThan(0)
    expect(Math.abs(masthead!.getBoundingClientRect().top - beforeTop)).toBeLessThanOrEqual(1)
  })

  it('banner 文案包裹在 web-ui-button ghost 变体中', async () => {
    await mountAppShell()

    const banner = document.querySelector<HTMLElement>('[slot="banner"]')
    expect(banner).toBeTruthy()
    expect(banner!.querySelector('a')).toBeNull()

    const actionBtn = banner!.querySelector<WebUiButton>('web-ui-button:not([icon])')
    const closeIcon = banner!.querySelector<HTMLElement>('web-ui-button[icon] web-ui-icon')
    if (!actionBtn || !closeIcon) throw new Error('banner action button or close icon not found')
    const actionInnerBtn = actionBtn.shadowRoot?.querySelector<HTMLButtonElement>('button')
    if (!actionInnerBtn) throw new Error('banner action inner button not found')
    expect(actionBtn.getAttribute('variant')).toBe('ghost')
    expect(actionBtn.textContent?.trim()).toMatch(/更新日志|changelog/i)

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
    const trigger = badge.querySelector<WebUiButton>('web-ui-button[aria-label="Preferences"]')!
    const search = document.querySelector<WebUiButton>('web-ui-button[aria-label="Search"]')!
    expect(trigger).toBeTruthy()
    expect(badge.getAttribute('aria-label')).toContain('Current accent:')

    const triggerIcon = trigger.querySelector<WebUiIcon>('web-ui-icon')!
    expect(triggerIcon.icon).toEqual(lucideSlidersHorizontal)
    await badge.updateComplete
    const badgeDot = badge.shadowRoot?.querySelector<HTMLElement>('.badge')
    expect(badgeDot).toBeTruthy()

    const centerY = (rect: DOMRect) => rect.top + rect.height / 2
    expect(
      Math.abs(centerY(trigger.getBoundingClientRect()) - centerY(search.getBoundingClientRect()))
    ).toBeLessThanOrEqual(1)

    await userEvent.click(trigger)
    await vi.waitFor(() => expect(popover.open).toBe(true))
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    const grid = popover.querySelector<HTMLElement>('[data-accent-grid]')!
    const swatches = Array.from(grid.querySelectorAll<HTMLElement>('[data-accent-swatch]'))
    expect(swatches).toHaveLength(8)
    for (const swatch of swatches) {
      const rect = swatch.getBoundingClientRect()
      expect(Math.abs(rect.width - rect.height)).toBeLessThanOrEqual(1)
      expect(rect.width).toBeGreaterThan(0)
    }

    // 动效 segmented 按文案自然宽度右对齐（Follow system 更宽）且英文不裁切，色卡右侧与 segmented 右侧对齐
    const segmented = popover.querySelector<WebUiSegmented>('web-ui-segmented[aria-label="Motion"]')!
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

    // 切换动效并校验落盘
    await userEvent.click(segTriggers[2]!)
    await vi.waitFor(() => {
      expect(theme.motion).toBe('reduced')
      expect(JSON.parse(localStorage.getItem('theme-motion') ?? 'null')?.v).toBe('reduced')
    })

    // 切换强调色并校验 badge dot 同步与落盘
    const yellowRadio = grid.querySelector<HTMLInputElement>('input[type="radio"][value="#ffbe00"]')!
    await userEvent.click(yellowRadio.closest('label')!)
    await vi.waitFor(() => {
      expect(theme.style.getPropertyValue('--wui-color-accent')).toBe('#ffbe00')
      expect(theme.style.getPropertyValue('--wui-color-on-accent')).toBe('#000000')
      expect(document.documentElement.style.getPropertyValue('--wui-color-accent')).toBe('#ffbe00')
      expect(JSON.parse(localStorage.getItem('theme-accent') ?? 'null')?.v).toBe('#ffbe00')
      expect(getComputedStyle(badgeDot!).backgroundColor).toBe('rgb(255, 190, 0)')
    })

    // 切回默认蓝后移除内联覆写，恢复 web-ui-theme 原生亮/暗分档
    const blueRadio = grid.querySelector<HTMLInputElement>('input[type="radio"][value="#0088fe"]')!
    const accentProbe = document.createElement('span')
    accentProbe.style.color = 'var(--wui-color-accent)'
    theme.append(accentProbe)
    try {
      await userEvent.click(blueRadio.closest('label')!)
      let lightDefaultAccent = ''
      await vi.waitFor(() => {
        expect(theme.style.getPropertyValue('--wui-color-accent')).toBe('')
        expect(document.documentElement.style.getPropertyValue('--wui-color-accent')).toBe('')
        const expected = getComputedStyle(accentProbe).color
        expect(getComputedStyle(badgeDot!).backgroundColor).toBe(expected)
        lightDefaultAccent = expected
      })

      theme.appearance = 'dark'
      await vi.waitFor(() => {
        expect(theme.resolvedAppearance).toBe('dark')
        const expectedDark = getComputedStyle(accentProbe).color
        expect(getComputedStyle(badgeDot!).backgroundColor).toBe(expectedDark)
        expect(expectedDark).not.toBe(lightDefaultAccent)
      })
    } finally {
      accentProbe.remove()
    }

    // 360px 窄视口英文下动效分段控件换行后仍不越出弹窗内容区且不裁切
    const prevWidth = window.innerWidth
    const prevHeight = window.innerHeight
    await setViewport(360, 740)
    try {
      await vi.waitFor(() => {
        const panel = popover.shadowRoot?.querySelector<HTMLElement>('.popover-panel')
        expect(panel).toBeTruthy()
        const panelRect = panel!.getBoundingClientRect()
        const segRect = segmented.getBoundingClientRect()
        expect(segRect.right).toBeLessThanOrEqual(panelRect.right + 1)
        expect(segRect.left).toBeGreaterThanOrEqual(panelRect.left - 1)
        expect(Math.abs(lastSwatch.getBoundingClientRect().right - segRect.right)).toBeLessThanOrEqual(1.5)
        for (const segTrigger of segTriggers) {
          const inner = segTrigger.shadowRoot?.querySelector<HTMLElement>('.wui-segmented-trigger')
          expect(inner).toBeTruthy()
          expect(inner!.scrollWidth).toBeLessThanOrEqual(inner!.clientWidth + 1)
        }
      })
    } finally {
      await setViewport(prevWidth, prevHeight)
    }

    // 展开搜索时自动收起偏好弹窗
    await userEvent.click(search)
    await vi.waitFor(() => expect(popover.open).toBe(false))
  })

  it('全局路由进度条轨道色在浅色、深色与跟随系统模式下与页面底色一致', async () => {
    await mountAppShell()

    const theme = document.querySelector<WebUiTheme>('web-ui-theme')!
    const pageSurface = theme.querySelector<HTMLElement>(':scope > div')!
    const progress = document.querySelector<WebUiProgress>('web-ui-progress')!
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
    await vi.waitFor(() => {
      expect(theme.resolvedAppearance).toBe('light')
      const pageColor = getComputedStyle(pageSurface).backgroundColor
      const trackColor = readTrackColor()
      expect(trackColor).toBe(pageColor)
      lightTrackColor = trackColor
    })

    theme.appearance = 'dark'
    let darkTrackColor = ''
    await vi.waitFor(() => {
      expect(theme.resolvedAppearance).toBe('dark')
      const pageColor = getComputedStyle(pageSurface).backgroundColor
      const trackColor = readTrackColor()
      expect(trackColor).toBe(pageColor)
      darkTrackColor = trackColor
    })
    expect(darkTrackColor).not.toBe(lightTrackColor)

    theme.appearance = 'system'
    await vi.waitFor(() => {
      const expectedSystem = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
      expect(theme.resolvedAppearance).toBe(expectedSystem)
      const pageColor = getComputedStyle(pageSurface).backgroundColor
      expect(readTrackColor()).toBe(pageColor)
    })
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
      await vi.waitFor(() => {
        expect(readOpacity()).toBe(0)
      })

      expect(bannerHeight).toBeGreaterThan(12)
      window.scrollTo(0, Math.floor(bannerHeight / 2))
      await vi.waitFor(() => {
        expect(readOpacity()).toBe(0)
      })

      window.scrollTo(0, bannerHeight + 40)
      await vi.waitFor(() => {
        expect(readOpacity()).toBe(1)
      })

      window.scrollTo(0, 0)
      await vi.waitFor(() => {
        expect(readOpacity()).toBe(0)
      })
    } finally {
      spacer.remove()
      window.scrollTo(0, 0)
    }
  })
})
