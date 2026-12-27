import '@/assets/global.css'
import 'virtual:mdm-theme.css'

import { DEFAULT_THEME_ACCENT, THEME_ACCENT_PRESETS } from '@greypan/doc-demo-kit'
import { setViewport } from '@greypan/doc-demo-kit/testing/viewport'
import { lucideSlidersHorizontal } from '@greypan/icons/lucide'
import { MDM_TABLE_WRAP_CLASS } from '@greypan/md-to-meta/contract'
import type {
  WebUiBadge,
  WebUiButton,
  WebUiCollapse,
  WebUiIcon,
  WebUiInput,
  WebUiLayout,
  WebUiPopover,
  WebUiProgress,
  WebUiSegmented,
  WebUiTheme
} from '@greypan/web-ui'
import { createHead } from '@unhead/vue/client'
import { createPinia, disposePinia } from 'pinia'
import { describe, expect, it } from 'vite-plus/test'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from 'vue-router/auto-routes'

import App from '@/app/index.vue'
import { loadDemoLocale, loadShellLocale } from '@/i18n/locale'

async function getNavCollapses(host: HTMLElement) {
  const [js, browser, depsReload, unplugin, codeblock] = await Promise.all([
    waitFor(() => host.querySelector<WebUiCollapse>('[data-nav-collapse="js-kit"]')),
    waitFor(() => host.querySelector<WebUiCollapse>('[data-nav-collapse="browser-kit"]')),
    waitFor(() => host.querySelector<WebUiCollapse>('[data-nav-collapse="deps-reload"]')),
    waitFor(() => host.querySelector<WebUiCollapse>('[data-nav-collapse="unplugin-web-components"]')),
    waitFor(() => host.querySelector<WebUiCollapse>('[data-nav-collapse="codeblock-sandbox"]'))
  ])
  await Promise.all([
    js.updateComplete,
    browser.updateComplete,
    depsReload.updateComplete,
    unplugin.updateComplete,
    codeblock.updateComplete
  ])
  return { js, browser, depsReload, unplugin, codeblock }
}

async function mountAppAt(initialPath: string) {
  await setViewport(1280, 800)
  await loadShellLocale()
  const host = document.createElement('div')
  document.body.appendChild(host)
  const router = createRouter({
    history: createMemoryHistory(),
    routes
  })
  await router.push(initialPath)
  await router.isReady()
  const pinia = createPinia()
  const app = createApp(App).use(pinia).use(router).use(createHead())
  app.mount(host)
  return {
    host,
    router,
    cleanup: () => {
      app.unmount()
      disposePinia(pinia)
      host.remove()
      localStorage.clear()
      document.documentElement.style.removeProperty('--wui-color-accent')
      document.documentElement.style.removeProperty('--wui-color-on-accent')
      document.documentElement.style.removeProperty('--wui-color-page')
      document.documentElement.style.removeProperty('--wui-scrollbar-handle')
      window.scrollTo(0, 0)
    }
  }
}

async function waitFor<T>(fn: () => T | null | undefined, timeout = 5000): Promise<T> {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    const val = fn()
    if (val) return val
    await new Promise(r => setTimeout(r, 30))
  }
  throw new Error(`Timed out waiting for condition after ${Date.now() - start}ms`)
}

function waitForPaintFrame(): Promise<void> {
  return new Promise(resolve => requestAnimationFrame(() => resolve()))
}

describe('dev-kit-demo 浏览器端冒烟测试', () => {
  it('首页展示 Hero 快捷按钮、工具库与构建插件入口卡片及全部 17 个模块卡片', async () => {
    const { host, cleanup } = await mountAppAt('/home')
    try {
      const heroActions = await waitFor(() => host.querySelector<HTMLElement>('[data-testid="home-hero-actions"]'))
      expect(heroActions.querySelectorAll('web-ui-button')).toHaveLength(2)

      const entrySection = await waitFor(() => host.querySelector<HTMLElement>('section[aria-label="工具包入口"]'))
      expect(entrySection.textContent).toContain('工具库')
      expect(entrySection.textContent).toContain('构建插件')
      expect(entrySection.textContent).toContain('@greypan/js-kit')
      expect(entrySection.textContent).toContain('@greypan/browser-kit')
      expect(entrySection.textContent).toContain('@greypan/deps-reload')
      expect(entrySection.textContent).toContain('@greypan/unplugin-web-components')

      const moduleSection = await waitFor(() => host.querySelector<HTMLElement>('section[aria-label="模块清单"]'))
      const expectedPaths = [
        '/js-kit/plugin-system',
        '/js-kit/url',
        '/js-kit/date',
        '/js-kit/number',
        '/js-kit/string',
        '/js-kit/timer',
        '/js-kit/paradigm',
        '/js-kit/shortcut',
        '/js-kit/utility-types',
        '/browser-kit/storage',
        '/browser-kit/tracker',
        '/browser-kit/env',
        '/browser-kit/dom',
        '/browser-kit/file',
        '/browser-kit/copy',
        '/browser-kit/history-nav',
        '/browser-kit/section-hash'
      ]
      const cards = Array.from(moduleSection.querySelectorAll<HTMLAnchorElement>('a[data-quick-link-card]'))
      expect(moduleSection.textContent).toContain('@greypan/js-kit')
      expect(moduleSection.textContent).toContain('@greypan/browser-kit')
      expect(cards).toHaveLength(expectedPaths.length)
      const cardPaths = cards.map(card => new URL(card.href, window.location.origin).pathname)
      for (const expectedPath of expectedPaths) {
        expect(cardPaths).toContain(expectedPath)
      }
    } finally {
      cleanup()
    }
  })

  it('侧边栏一级菜单通过 web-ui-collapse 折叠展开、无参考线，120px 窄宽与收起态均仅由 click 触发且无横向溢出', async () => {
    const { host, router, cleanup } = await mountAppAt('/home')
    try {
      const {
        js: jsCollapse,
        browser: browserCollapse,
        depsReload: depsReloadCollapse,
        unplugin: unpluginCollapse,
        codeblock: codeblockCollapse
      } = await getNavCollapses(host)
      const jsTrigger = await waitFor(() => host.querySelector<HTMLButtonElement>('[data-nav-group="js-kit"]'))
      const browserTrigger = await waitFor(() =>
        host.querySelector<HTMLButtonElement>('[data-nav-group="browser-kit"]')
      )
      const jsContent = jsCollapse.querySelector<HTMLElement>('[slot="content"]')!

      // 一级菜单沿用圆角胶囊样式，子菜单无左侧参考线
      expect(jsTrigger.classList.contains('rounded-full')).toBe(true)
      expect(jsContent.querySelector('.border-l')).toBeNull()

      // /home 首页默认全部折叠
      expect(jsCollapse.open).toBe(false)
      expect(browserCollapse.open).toBe(false)
      expect(depsReloadCollapse.open).toBe(false)
      expect(unpluginCollapse.open).toBe(false)
      expect(codeblockCollapse.open).toBe(false)
      await waitFor(() => (jsContent.getBoundingClientRect().height === 0 ? true : null))

      // 手动点击支持独立展开多个分组，再点击可收起
      jsTrigger.click()
      await waitFor(() => (jsCollapse.open ? true : null))
      await waitFor(() => (jsContent.getBoundingClientRect().height > 0 ? true : null))
      expect(browserCollapse.open).toBe(false)

      browserTrigger.click()
      await waitFor(() => (browserCollapse.open ? true : null))
      expect(jsCollapse.open).toBe(true)

      // 点击收起：open 变为 false，动画落稳态后内容高度归 0，且不影响其他已展开分组
      jsTrigger.click()
      await waitFor(() => (!jsCollapse.open ? true : null))
      await waitFor(() => (jsContent.getBoundingClientRect().height === 0 ? true : null))
      expect(browserCollapse.open).toBe(true)

      // 导航至子路由后自动展开对应一级菜单且保留已展开的其它分组；再收起时一级菜单呈现 selected 灰底
      await router.push('/js-kit/number')
      await waitFor(() => (jsCollapse.open ? true : null))
      await waitFor(() => (jsContent.getBoundingClientRect().height > 0 ? true : null))
      expect(browserCollapse.open).toBe(true)
      expect(jsTrigger.getAttribute('data-group-active')).toBe('true')
      expect(jsTrigger.getAttribute('data-active')).toBeNull()

      jsTrigger.click()
      await waitFor(() => (!jsCollapse.open ? true : null))
      await waitFor(() => (jsTrigger.getAttribute('data-active') === 'true' ? true : null))
      jsTrigger.click()
      await waitFor(() => (jsCollapse.open ? true : null))

      // 模拟最小侧栏宽度 120px：检查导航区域无横向溢出
      const layout = host.querySelector<WebUiLayout>('web-ui-layout')!
      layout.sidebarWidth = '120px'
      const nav = host.querySelector<HTMLElement>('nav[aria-label="主导航"]')!
      await waitFor(() => (nav.clientWidth <= 120 ? true : null))
      expect(nav.scrollWidth).toBeLessThanOrEqual(nav.clientWidth)

      // 模拟侧边栏收起态：一级菜单渲染为带 tooltip 的圆形箭头按钮，无横向溢出
      layout.sidebarCollapsed = true
      layout.dispatchEvent(new CustomEvent('sidebar-collapsed-change', { detail: { collapsed: true } }))
      const collapsedTrigger = await waitFor(() => {
        const btn = host.querySelector<HTMLButtonElement>('[data-nav-group="js-kit"]')
        const tip = btn?.closest('web-ui-tooltip') as (HTMLElement & { content?: string }) | null
        return tip && (tip.content === 'js-kit' || tip.getAttribute('content') === 'js-kit') ? btn : null
      })
      expect(collapsedTrigger.classList.contains('rounded-full')).toBe(true)
      expect(collapsedTrigger.getBoundingClientRect().width).toBeLessThanOrEqual(40)
      await waitFor(() => (nav.clientWidth <= 60 ? true : null))
      expect(nav.scrollWidth).toBeLessThanOrEqual(nav.clientWidth)

      // 收起态下 tooltip 的 open-change 冒泡不得改变子菜单展开状态，仅 click 可切换
      const tooltip = collapsedTrigger.closest('web-ui-tooltip')!
      tooltip.dispatchEvent(new CustomEvent('open-change', { detail: { open: false }, bubbles: true, composed: true }))
      await waitForPaintFrame()
      await waitForPaintFrame()
      expect(jsCollapse.open).toBe(true)

      collapsedTrigger.click()
      await waitFor(() => (!jsCollapse.open ? true : null))

      tooltip.dispatchEvent(new CustomEvent('open-change', { detail: { open: true }, bubbles: true, composed: true }))
      await waitForPaintFrame()
      await waitForPaintFrame()
      expect(jsCollapse.open).toBe(false)

      collapsedTrigger.click()
      await waitFor(() => (jsCollapse.open ? true : null))
    } finally {
      cleanup()
    }
  })

  it('直接进入子包路由时仅默认展开当前所属菜单树', async () => {
    const { host, cleanup } = await mountAppAt('/browser-kit/history-nav')
    try {
      const {
        js: jsCollapse,
        browser: browserCollapse,
        depsReload: depsReloadCollapse,
        unplugin: unpluginCollapse,
        codeblock: codeblockCollapse
      } = await getNavCollapses(host)

      expect(browserCollapse.open).toBe(true)
      expect(jsCollapse.open).toBe(false)
      expect(depsReloadCollapse.open).toBe(false)
      expect(unpluginCollapse.open).toBe(false)
      expect(codeblockCollapse.open).toBe(false)
    } finally {
      cleanup()
    }
  })

  it('iframe 沙箱渲染 web-ui 控件、ts/js 切换不卸载沙箱、纯 ts 模块隐藏语言切换器', async () => {
    const { host, router, cleanup } = await mountAppAt('/js-kit/number')
    try {
      const codeblock = await waitFor(() => host.querySelector('[data-codeblock]'))
      const triggers = codeblock.querySelectorAll('web-ui-segmented-trigger')
      expect(triggers.length).toBe(2)

      const frame = await waitFor(() => codeblock.querySelector<HTMLIFrameElement>('iframe'))
      const input = await waitFor(() => frame.contentDocument?.querySelector<HTMLElement>('web-ui-input') ?? null)
      input.dataset.marker = 'same-instance'
      await waitFor(() => (frame.getBoundingClientRect().height >= 48 ? true : null))

      ;(triggers[1] as HTMLElement).click()
      await waitForPaintFrame()
      await waitForPaintFrame()
      expect(codeblock.querySelector<HTMLIFrameElement>('iframe')).toBe(frame)
      expect(frame.contentDocument?.querySelector<HTMLElement>('web-ui-input')?.dataset.marker).toBe('same-instance')

      // 导航至纯类型模块 utility-types：应仅有 ts 围栏（no-derive），无语言切换器
      await router.push('/js-kit/utility-types')
      const utilDoc = await waitFor(() => host.querySelector('[data-example-doc="js-kit/utility-types"]'))
      const utilBlock = await waitFor(() => utilDoc.querySelector('[data-codeblock="ts"]'))
      expect(utilBlock.querySelectorAll('web-ui-segmented-trigger').length).toBe(0)

      // 导航至动态路由模块 date：应渲染文档内容与自动衍生的 ts/js 切换器
      await router.push('/js-kit/date')
      const dateDoc = await waitFor(() => host.querySelector('[data-example-doc="js-kit/date"]'))
      expect(dateDoc.textContent).toContain('formatRelativeTime')
      expect(dateDoc.textContent).toContain('timestampMilliseconds')
      const dateBlock = await waitFor(() => dateDoc.querySelector('[data-codeblock]'))
      expect(dateBlock.querySelectorAll('web-ui-segmented-trigger').length).toBe(2)
    } finally {
      cleanup()
    }
  })

  it('history-nav 沙箱 pushState 改写 URL 后点击工具条重载按钮可恢复初始沙箱且不污染宿主路由', async () => {
    const { host, router, cleanup } = await mountAppAt('/browser-kit/history-nav')
    try {
      const codeblock = await waitFor(() => host.querySelector('[data-codeblock]'))
      const firstFrame = await waitFor(() => codeblock.querySelector<HTMLIFrameElement>('iframe'))
      const pushBtn = await waitFor(
        () =>
          Array.from(firstFrame.contentDocument?.querySelectorAll<HTMLElement>('web-ui-button') ?? []).find(
            b => b.textContent === 'Push'
          ) ?? null
      )
      pushBtn.click()
      await waitFor(() => (firstFrame.contentWindow?.location.search.includes('step=1') ? true : null))
      expect(router.currentRoute.value.fullPath).toBe('/browser-kit/history-nav')

      const reloadBtn = await waitFor(() => codeblock.querySelector<HTMLElement>('[data-reload-sandbox]'))
      reloadBtn.click()

      const nextFrame = await waitFor(() => {
        const el = codeblock.querySelector<HTMLIFrameElement>('iframe')
        return el && el !== firstFrame ? el : null
      })
      await waitFor(() =>
        nextFrame.contentDocument?.querySelector('pre')?.textContent?.includes('[init]') ? true : null
      )
      expect(nextFrame.contentWindow?.location.search).toContain('id=browser-kit')
    } finally {
      cleanup()
    }
  })

  it('构建插件文档路由可正常渲染且未知插件子路径展示 404', async () => {
    const { host, router, cleanup } = await mountAppAt('/deps-reload/vite')
    try {
      const depsDoc = await waitFor(() => host.querySelector('[data-example-doc="deps-reload/vite"]'))
      expect(depsDoc.textContent).toContain('Vite')

      await router.push('/unplugin-web-components/html-injection')
      const unpluginDoc = await waitFor(() =>
        host.querySelector('[data-example-doc="unplugin-web-components/html-injection"]')
      )
      expect(unpluginDoc.textContent).toContain('HTML')

      await router.push('/deps-reload/not-a-real-doc')
      await waitFor(() => (host.textContent?.includes('404') ? true : null))
      expect(host.textContent).toContain('404')
    } finally {
      cleanup()
    }
  })

  it('访问非叶子的一级分组路由自动重定向至首个子路由（getting-started）', async () => {
    const { host, router, cleanup } = await mountAppAt('/deps-reload')
    try {
      expect(router.currentRoute.value.path).toBe('/deps-reload/getting-started')
      await router.push('/')
      expect(router.currentRoute.value.path).toBe('/home')
      await router.push('/deps-reload')
      await waitFor(() => host.querySelector('[data-example-doc="deps-reload/README"]'))

      for (const pkg of ['js-kit', 'browser-kit', 'unplugin-web-components']) {
        await router.push(`/${pkg}`)
        expect(router.currentRoute.value.path).toBe(`/${pkg}/getting-started`)
      }
    } finally {
      cleanup()
    }
  })

  it('未知模块路径展示 404 状态页', async () => {
    const { host, cleanup } = await mountAppAt('/js-kit/not-a-real-module')
    try {
      await waitFor(() => (host.textContent?.includes('404') ? true : null))
      expect(host.textContent).toContain('404')
    } finally {
      cleanup()
    }
  })

  it('顶栏界面偏好 Popover 内动效分段控件与 theme.motion 同步', async () => {
    const { host, cleanup } = await mountAppAt('/home')
    try {
      const theme = await waitFor(() => host.querySelector<WebUiTheme>('web-ui-theme'))
      const popover = await waitFor(() =>
        host.querySelector<WebUiPopover>('[slot="header"] web-ui-popover[data-preferences-popover]')
      )
      popover.show()
      const segmented = await waitFor(() =>
        popover.querySelector<WebUiSegmented>('web-ui-segmented[aria-label="动效"]')
      )
      expect(segmented.full).toBe(false)

      const pick = async (value: string) => {
        segmented.value = value
        segmented.dispatchEvent(new Event('change', { bubbles: true }))
        await nextTick()
      }

      await pick('full')
      expect(theme.motion).toBe('full')

      await pick('reduced')
      expect(theme.motion).toBe('reduced')

      await pick('system')
      expect(theme.motion).toBe('system')
    } finally {
      cleanup()
    }
  })

  it('404 页面展示精简独立布局并通过「搜索文档」触发搜索弹窗', async () => {
    const { host, cleanup } = await mountAppAt('/js-kit/not-a-real-module')
    try {
      await waitFor(() => (host.querySelector('h1')?.textContent?.includes('页面未找到') ? true : null))
      expect(host.textContent).toContain('404')
      expect(host.textContent).not.toContain('Not Found')
      await waitFor(() => (document.title === '页面未找到 · Dev Kit' ? true : null))

      const buttons = Array.from(host.querySelectorAll<WebUiButton>('web-ui-button'))
      const searchBtn = buttons.find(btn => btn.textContent?.includes('搜索文档'))
      expect(searchBtn).toBeTruthy()
      searchBtn!.click()

      const searchInput = await waitFor(() =>
        host.querySelector<WebUiInput>('web-ui-input[aria-label="搜索页面和模块"]')
      )
      expect(searchInput).toBeTruthy()
    } finally {
      cleanup()
    }
  })

  it('路由与中英文切换同步更新 document.title，且 tracker 与 home 英文态无漏翻', async () => {
    const { loadDemoLocale } = await import('@/i18n/locale')
    const { host, router, cleanup } = await mountAppAt('/home')
    try {
      await waitFor(() => (document.title === '总览 · Dev Kit' ? true : null))

      await router.push('/browser-kit/storage')
      await waitFor(() => (document.title === '存储 · browser-kit · Dev Kit' ? true : null))

      await router.push('/js-kit/shortcut')
      await waitFor(() => (document.title === 'shortcut · js-kit · Dev Kit' ? true : null))

      await router.push('/browser-kit/tracker')
      await waitFor(() => (host.textContent?.includes('埋点上报') ? true : null))

      await loadDemoLocale('en')
      await waitFor(() =>
        host.textContent?.includes('Tracker') && !host.textContent?.includes('埋点上报') ? true : null
      )

      await router.push('/browser-kit/storage')
      await waitFor(() => (document.title === 'Storage · browser-kit · Dev Kit' ? true : null))

      await router.push('/home')
      await waitFor(() => (document.title === 'Overview · Dev Kit' ? true : null))
      await waitFor(() => (host.textContent?.includes('Sync/async safe execution wrapper (safeCall)') ? true : null))

      await router.push('/js-kit/not-a-real-module')
      await waitFor(() => (document.title === 'Page Not Found · Dev Kit' ? true : null))
      expect(document.title).toBe('Page Not Found · Dev Kit')
    } finally {
      await loadDemoLocale('zh-CN')
      cleanup()
    }
  })

  it('英文界面 1280px 首页特性行一行排开且不截断', async () => {
    const { host, cleanup } = await mountAppAt('/home')
    try {
      await setViewport(1280, 800)
      await loadDemoLocale('en', false)
      await nextTick()

      const featureRow = await waitFor(() => host.querySelector<HTMLElement>('[data-testid="home-features-grid"]'))
      const items = Array.from(featureRow.children) as HTMLElement[]
      expect(items).toHaveLength(4)

      const firstTop = items[0]!.getBoundingClientRect().top
      for (const item of items) {
        const label = item.querySelector('span')!
        expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth)
        expect(Math.abs(item.getBoundingClientRect().top - firstTop)).toBeLessThanOrEqual(2)
      }
    } finally {
      cleanup()
      await setViewport(1280, 800)
    }
  })

  it('英文界面 320px 首页全部入口卡片不越出视口且无横向溢出', async () => {
    const { host, cleanup } = await mountAppAt('/home')
    try {
      await setViewport(320, 700)
      await loadDemoLocale('en', false)
      await nextTick()

      const articles = await waitFor(() => {
        const list = Array.from(host.querySelectorAll<HTMLElement>('section article'))
        return list.length >= 4 ? list : null
      })
      for (const article of articles) {
        expect(article.getBoundingClientRect().right).toBeLessThanOrEqual(320 + 0.5)
      }
      expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth)
    } finally {
      cleanup()
      await setViewport(1280, 800)
    }
  })

  it('390px 下 /js-kit/string 文档表格由滚动容器包裹且 td > code 不断词', async () => {
    const { host, cleanup } = await mountAppAt('/js-kit/string')
    try {
      await setViewport(390, 844)
      await loadDemoLocale('en', false)
      const doc = await waitFor(() => host.querySelector('[data-example-doc="js-kit/string"]'))
      const tables = Array.from(doc.querySelectorAll('table'))
      expect(tables.length).toBeGreaterThan(0)
      for (const table of tables) {
        expect(table.closest(`.${MDM_TABLE_WRAP_CLASS}`)).not.toBeNull()
      }
      const codeCell = doc.querySelector('td > code')
      expect(codeCell).not.toBeNull()
      expect(getComputedStyle(codeCell!).whiteSpace).toBe('normal')
      const td = doc.querySelector('td')
      expect(td).not.toBeNull()
      expect(getComputedStyle(td!).verticalAlign).toBe('top')
      expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth)
    } finally {
      cleanup()
      await setViewport(1280, 800)
    }
  })

  it('移动端侧边栏 drawer 保持上下左等距小留白、右侧为拖拽区留宽并维持同心圆角', async () => {
    const { host, cleanup } = await mountAppAt('/home')
    try {
      await setViewport(390, 844)
      const layout = await waitFor(() => host.querySelector<WebUiLayout>('web-ui-layout'))
      await layout.updateComplete
      const toggle = await waitFor(() => layout.shadowRoot?.querySelector<HTMLElement>('.mobile-toggle'))
      toggle.click()

      const drawer = await waitFor(() => layout.shadowRoot?.querySelector('web-ui-drawer[open]'))
      const body = await waitFor(() => drawer.shadowRoot?.querySelector<HTMLElement>('.wui-drawer-body'))
      const content = await waitFor(() => drawer.shadowRoot?.querySelector<HTMLElement>('.wui-drawer-content'))
      const dragZone = await waitFor(() => drawer.shadowRoot?.querySelector<HTMLElement>('.wui-drawer-drag-zone'))
      const firstNavLink = await waitFor(() => host.querySelector<HTMLElement>('[slot="sidebar"] a'))

      const bodyStyle = getComputedStyle(body)
      const contentStyle = getComputedStyle(content)
      const paddingTop = parseFloat(contentStyle.paddingTop)
      const paddingRight = parseFloat(contentStyle.paddingRight)
      const paddingBottom = parseFloat(contentStyle.paddingBottom)
      const paddingLeft = parseFloat(contentStyle.paddingLeft)

      expect(paddingTop).toBeGreaterThan(0)
      expect(paddingTop).toBe(paddingLeft)
      expect(paddingBottom).toBe(paddingLeft)
      expect(paddingRight).toBeGreaterThan(paddingLeft)
      expect(paddingRight).toBeGreaterThanOrEqual(parseFloat(getComputedStyle(dragZone).width))
      expect(parseFloat(bodyStyle.borderTopLeftRadius)).toBeCloseTo(
        firstNavLink.getBoundingClientRect().height / 2 + paddingLeft,
        0
      )
    } finally {
      cleanup()
      await setViewport(1280, 800)
    }
  })

  it('侧边栏折叠时顶部 brand 水平居中', async () => {
    const { host, cleanup } = await mountAppAt('/home')
    try {
      await setViewport(1280, 800)
      const layout = await waitFor(() => host.querySelector<WebUiLayout>('web-ui-layout'))
      const sidebar = await waitFor(() => host.querySelector<HTMLElement>('[slot="sidebar"]'))
      layout.sidebarCollapsed = true
      layout.dispatchEvent(new CustomEvent('sidebar-collapsed-change', { detail: { collapsed: true } }))

      const masthead = await waitFor(() => {
        const el = sidebar.querySelector<HTMLElement>('[data-brand-masthead]')
        return el?.closest('web-ui-tooltip') ? el : null
      })
      const firstLink = await waitFor(() => {
        const el = sidebar.querySelector<HTMLAnchorElement>('a:not([data-brand-masthead])')
        return el?.closest('web-ui-tooltip') ? el : null
      })
      const logo = await waitFor(() => masthead.querySelector<HTMLImageElement>('img'))

      await waitFor(() => {
        const navRect = sidebar.getBoundingClientRect()
        const linkRect = firstLink.getBoundingClientRect()
        const navCenterX = navRect.left + navRect.width / 2
        const linkCenterX = linkRect.left + linkRect.width / 2
        return Math.abs(linkCenterX - navCenterX) <= 1 ? true : null
      })

      const navRect = sidebar.getBoundingClientRect()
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
    } finally {
      cleanup()
    }
  })

  it('侧边栏 brand 区域固定在顶部不随导航滚动，且 banner 文案使用 ghost button', async () => {
    const { host, cleanup } = await mountAppAt('/js-kit/getting-started')
    try {
      await setViewport(1280, 420)
      const sidebar = await waitFor(() => host.querySelector<HTMLElement>('[slot="sidebar"]'))
      const masthead = await waitFor(() => sidebar.querySelector<HTMLElement>('[data-brand-masthead]'))
      const viewport = await waitFor(() => sidebar.querySelector<HTMLElement>('[data-overlayscrollbars-viewport]'))

      expect(viewport.contains(masthead)).toBe(false)
      await waitFor(() => (viewport.scrollHeight > viewport.clientHeight ? viewport : null))
      const beforeTop = masthead.getBoundingClientRect().top
      viewport.scrollTop = 160
      await waitFor(() => (viewport.scrollTop > 0 ? viewport : null))
      expect(viewport.scrollTop).toBeGreaterThan(0)
      expect(Math.abs(masthead.getBoundingClientRect().top - beforeTop)).toBeLessThanOrEqual(1)

      const banner = await waitFor(() => host.querySelector<HTMLElement>('[slot="banner"]'))
      expect(banner.querySelector('a')).toBeNull()
      const actionBtn = banner.querySelector<HTMLElement>('web-ui-button:not([aria-label="关闭横幅"])')
      const closeIcon = banner.querySelector<HTMLElement>('web-ui-button[icon] web-ui-icon')
      if (!actionBtn || !closeIcon) throw new Error('banner action button or close icon not found')
      const actionInnerBtn = actionBtn.shadowRoot?.querySelector<HTMLButtonElement>('button')
      if (!actionInnerBtn) throw new Error('banner action inner button not found')
      expect(actionBtn.getAttribute('variant')).toBe('ghost')
      expect(actionBtn.textContent?.trim()).toContain('codeblock-sandbox')

      const theme = host.querySelector<HTMLElement>('web-ui-theme')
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
      const initialBg = getComputedStyle(banner).backgroundColor
      expect(initialBg).not.toBe('rgba(0, 0, 0, 0)')
      expect(initialBg).not.toBe(initialTokens.accent)
      expect(initialBg).not.toBe(initialTokens.page)
      expect(getComputedStyle(actionInnerBtn).color).toBe(initialTokens.accent)
      expect(getComputedStyle(closeIcon).color).toBe(initialTokens.accent)

      // 切换强调色后，banner 浅底与 CTA/关闭图标前景色应同步联动
      const prevAccent = theme.style.getPropertyValue('--wui-color-accent')
      try {
        theme.style.setProperty('--wui-color-accent', '#bf5af2')
        const updatedTokens = readThemeTokens()
        const updatedBg = getComputedStyle(banner).backgroundColor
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
    } finally {
      cleanup()
      await setViewport(1280, 800)
    }
  })

  it('全部五个工具包与插件的安装代码块均渲染 npm/pnpm/bun/yarn segmented 切换器', async () => {
    const packages = ['js-kit', 'browser-kit', 'deps-reload', 'unplugin-web-components', 'codeblock-sandbox']
    const { host, router, cleanup } = await mountAppAt('/js-kit/getting-started')
    try {
      for (const pkg of packages) {
        await router.push(`/${pkg}/getting-started`)
        const doc = await waitFor(() => host.querySelector(`[data-example-doc="${pkg}/README"]`))
        const installBlock = await waitFor(() => doc.querySelector('[data-codeblock]'))
        const triggers = Array.from(installBlock.querySelectorAll('web-ui-segmented-trigger')).map(el =>
          (el.textContent ?? '').trim()
        )
        expect(triggers, `${pkg} 安装代码块 segmented 项`).toEqual(['npm', 'pnpm', 'bun', 'yarn'])
      }
    } finally {
      cleanup()
    }
  })

  it('点击「重载示例」采用双缓冲无缝切换，重载期间无空白闪烁且高度零跳变', async () => {
    const { host, cleanup } = await mountAppAt('/browser-kit/history-nav')
    try {
      const codeblock = await waitFor(() => host.querySelector<HTMLElement>('[data-codeblock]'))
      const firstFrame = await waitFor(() => codeblock.querySelector<HTMLIFrameElement>('iframe'))
      await waitFor(() =>
        firstFrame.contentDocument?.querySelector('pre')?.textContent?.includes('[init]') ? true : null
      )
      await waitFor(() => (firstFrame.getBoundingClientRect().height > 0 ? true : null))
      await waitForPaintFrame()
      await waitForPaintFrame()

      const blockHeights: number[] = []
      const visibleFrameHeights: number[] = []
      let blankFrames = 0
      let running = true
      let rafId = 0

      const sample = () => {
        blockHeights.push(Math.round(codeblock.getBoundingClientRect().height))
        const frames = Array.from(codeblock.querySelectorAll<HTMLIFrameElement>('iframe'))
        const visibleFrame = frames.find(f => getComputedStyle(f).opacity !== '0')
        if (visibleFrame) {
          visibleFrameHeights.push(Math.round(visibleFrame.getBoundingClientRect().height))
          const text = visibleFrame.contentDocument?.body?.textContent?.trim() ?? ''
          if (text.length === 0) blankFrames += 1
        } else {
          blankFrames += 1
        }
        if (running) rafId = requestAnimationFrame(sample)
      }

      const ro = new ResizeObserver(() => {
        blockHeights.push(Math.round(codeblock.getBoundingClientRect().height))
      })
      let nextFrameEl: HTMLIFrameElement
      let reloadBtn: HTMLElement
      const replayLabels: (string | null)[] = []
      ro.observe(codeblock)
      rafId = requestAnimationFrame(sample)
      try {
        reloadBtn = await waitFor(() => codeblock.querySelector<HTMLElement>('[data-reload-sandbox]'))
        const reloadDrawLines = reloadBtn.querySelector<HTMLElement & { replay: () => Promise<void> }>(
          'web-ui-svg-draw-lines'
        )!
        const origReplay = reloadDrawLines.replay.bind(reloadDrawLines)
        reloadDrawLines.replay = () => {
          replayLabels.push(reloadBtn.getAttribute('aria-label'))
          return origReplay()
        }
        reloadBtn.click()

        nextFrameEl = await waitFor(() => {
          const frames = Array.from(codeblock.querySelectorAll<HTMLIFrameElement>('iframe'))
          return frames.length === 1 && frames[0] !== firstFrame ? frames[0] : null
        })
        await waitFor(() =>
          nextFrameEl.contentDocument?.querySelector('pre')?.textContent?.includes('[init]') ? true : null
        )
        await waitForPaintFrame()
        await waitForPaintFrame()
      } finally {
        running = false
        cancelAnimationFrame(rafId)
        ro.disconnect()
      }
      const nextFrame = nextFrameEl

      expect(blankFrames, '重载期间不应出现空白帧').toBe(0)
      expect(Math.max(...blockHeights) - Math.min(...blockHeights), '重载期间代码块高度不应跳变').toBeLessThanOrEqual(2)
      expect(
        Math.max(...visibleFrameHeights) - Math.min(...visibleFrameHeights),
        '重载期间可见沙箱高度不应跳变'
      ).toBeLessThanOrEqual(2)
      const surface = codeblock.querySelector<HTMLElement>('[data-codeblock-surface]')
      expect(surface?.classList.contains('wui-glass'), '代码块卡片应启用 wui-glass').toBe(true)
      const surfaceStyle = getComputedStyle(surface!)
      expect(surfaceStyle.borderTopWidth, '代码块卡片不应有实体边框').toBe('0px')
      expect(surfaceStyle.backdropFilter, '文档流代码卡关闭外层 backdrop-filter 避免过渡闪烁').toBe('none')
      expect(getComputedStyle(nextFrame).borderTopWidth, '沙箱 iframe 不应有边框').toBe('0px')
      expect(reloadBtn.querySelector('web-ui-svg-draw-lines'), '重载按钮应复用 PressDrawIcon 动效').toBeTruthy()
      await waitFor(() => (reloadBtn.getAttribute('aria-label') === '已重载' ? true : null))
      expect(
        reloadBtn.querySelector('web-ui-icon')?.classList.contains('text-(--wui-color-success)'),
        '重载成功后应展示绿色成功对勾图标'
      ).toBe(true)
      expect(replayLabels, '点击重载时不应在旧刷新图标上提前触发描边重绘，仅在切到成功对勾后重绘一次').toEqual([
        '已重载'
      ])
    } finally {
      cleanup()
    }
  })

  it('侧边栏折叠与展开时 brand 图标位置保持不变且仅隐藏文案', async () => {
    const { host, cleanup } = await mountAppAt('/home')
    try {
      await setViewport(1280, 800)
      const layout = await waitFor(() => host.querySelector<WebUiLayout>('web-ui-layout'))
      const aside = await waitFor(() => layout.shadowRoot?.querySelector<HTMLElement>('aside') ?? null)
      const sidebar = await waitFor(() => host.querySelector<HTMLElement>('[slot="sidebar"]'))
      const masthead = await waitFor(() => sidebar.querySelector<HTMLElement>('[data-brand-masthead]'))
      const logo = await waitFor(() => masthead.querySelector<HTMLImageElement>('img'))

      const expandedWidth = parseFloat(layout.sidebarWidth || '240')
      const collapsedWidth = parseFloat(layout.collapsedWidth || '60')
      await waitFor(() =>
        aside.getAnimations().length === 0 && Math.abs(aside.getBoundingClientRect().width - expandedWidth) <= 0.5
          ? true
          : null
      )
      expect(masthead.textContent?.trim()).toContain('Dev Kit')
      const expandedRect = logo.getBoundingClientRect()

      const runToggleAndAssertStable = async (collapsed: boolean) => {
        const targetWidth = collapsed ? collapsedWidth : expandedWidth
        const samples: Array<{ left: number; top: number }> = []
        let rafId = 0
        let active = true
        const sampleFrame = () => {
          if (!active) return
          const currentLogo = sidebar.querySelector<HTMLImageElement>('[data-brand-masthead] img')
          if (currentLogo) {
            const rect = currentLogo.getBoundingClientRect()
            samples.push({ left: rect.left, top: rect.top })
          }
          rafId = requestAnimationFrame(sampleFrame)
        }
        rafId = requestAnimationFrame(sampleFrame)
        try {
          layout.sidebarCollapsed = collapsed
          layout.dispatchEvent(new CustomEvent('sidebar-collapsed-change', { detail: { collapsed } }))
          await waitFor(() =>
            aside.getAnimations().length === 0 && Math.abs(aside.getBoundingClientRect().width - targetWidth) <= 0.5
              ? true
              : null
          )
        } finally {
          active = false
          cancelAnimationFrame(rafId)
        }

        const settledMasthead = await waitFor(() => sidebar.querySelector<HTMLElement>('[data-brand-masthead]'))
        const settledLogo = await waitFor(() => settledMasthead.querySelector<HTMLImageElement>('img'))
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
      expect(reExpandedMasthead.textContent?.trim()).toContain('Dev Kit')
    } finally {
      cleanup()
    }
  })

  it('全局路由进度条在浅色与深色模式下轨道色与页面底色一致', async () => {
    const { host, cleanup } = await mountAppAt('/home')
    try {
      const theme = await waitFor(() => host.querySelector<WebUiTheme>('web-ui-theme'))
      const pageSurface = await waitFor(() => theme.querySelector<HTMLElement>(':scope > div'))
      const progress = await waitFor(() => theme.querySelector<WebUiProgress>('web-ui-progress'))
      await progress.updateComplete

      const readTrackColor = () => {
        const track = progress.shadowRoot?.querySelector<HTMLElement>('.wui-progress-track')
        return track ? getComputedStyle(track).backgroundColor : null
      }

      theme.appearance = 'light'
      const lightTrackColor = await waitFor(() => {
        if (theme.resolvedAppearance !== 'light') return null
        const pageColor = getComputedStyle(pageSurface).backgroundColor
        const trackColor = readTrackColor()
        return trackColor && trackColor === pageColor ? trackColor : null
      })

      theme.appearance = 'dark'
      const darkTrackColor = await waitFor(() => {
        if (theme.resolvedAppearance !== 'dark') return null
        const pageColor = getComputedStyle(pageSurface).backgroundColor
        const trackColor = readTrackColor()
        return trackColor && trackColor === pageColor ? trackColor : null
      })

      expect(darkTrackColor).not.toBe(lightTrackColor)
    } finally {
      cleanup()
    }
  })

  it('顶栏界面偏好 Popover 使用 sliders 图标与 badge 圆点，切换强调色同步 theme 与 :root，切回默认蓝恢复内置暗色蓝', async () => {
    const { host, cleanup } = await mountAppAt('/home')
    try {
      const theme = await waitFor(() => host.querySelector<WebUiTheme>('web-ui-theme'))
      const popover = await waitFor(() =>
        host.querySelector<WebUiPopover>('[slot="header"] web-ui-popover[data-preferences-popover]')
      )
      const badge = popover.querySelector<WebUiBadge>('web-ui-badge[slot="trigger"]')!
      const trigger = badge.querySelector<WebUiButton>('web-ui-button[aria-label="界面偏好"]')!
      const slidersIcon = trigger.querySelector<WebUiIcon>('web-ui-icon')
      expect(slidersIcon?.icon).toBe(lucideSlidersHorizontal)
      await badge.updateComplete
      const badgeDot = badge.shadowRoot?.querySelector<HTMLElement>('.badge')
      expect(badgeDot).toBeTruthy()

      popover.show()
      const purple = THEME_ACCENT_PRESETS.find(preset => preset.id === 'purple')!
      const purpleRadio = await waitFor(() =>
        popover.querySelector<HTMLInputElement>(`input[type="radio"][value="${purple.value}"]`)
      )
      purpleRadio.click()

      await waitFor(() =>
        theme.style.getPropertyValue('--wui-color-accent').trim() === purple.value &&
        document.documentElement.style.getPropertyValue('--wui-color-accent').trim() === purple.value
          ? true
          : null
      )
      expect(theme.style.getPropertyValue('--wui-color-on-accent').trim()).toBe(purple.onAccent)
      expect(document.documentElement.style.getPropertyValue('--wui-color-on-accent').trim()).toBe(purple.onAccent)

      const defaultRadio = await waitFor(() =>
        popover.querySelector<HTMLInputElement>(`input[type="radio"][value="${DEFAULT_THEME_ACCENT}"]`)
      )
      defaultRadio.click()

      await waitFor(() =>
        theme.style.getPropertyValue('--wui-color-accent') === '' &&
        document.documentElement.style.getPropertyValue('--wui-color-accent') === ''
          ? true
          : null
      )
      expect(theme.style.getPropertyValue('--wui-color-on-accent')).toBe('')
      expect(document.documentElement.style.getPropertyValue('--wui-color-on-accent')).toBe('')
    } finally {
      cleanup()
    }
  })

  it('移动端顶栏在常规宽度保留间距，仅极窄（320px）时收敛间距且不溢出，展开搜索时隐藏内层控件组', async () => {
    const { host, cleanup } = await mountAppAt('/home')
    try {
      await setViewport(390, 640)
      await nextTick()
      const layout = await waitFor(() => host.querySelector<WebUiLayout>('web-ui-layout'))
      await waitFor(() => (layout.mobile ? true : null))
      await layout.updateComplete

      const headerSlot = await waitFor(() => host.querySelector<HTMLElement>('[slot="header"]'))
      const mobileToggle = await waitFor(() => layout.shadowRoot?.querySelector<HTMLElement>('.mobile-toggle'))
      const githubButton = headerSlot.querySelector<WebUiButton>('web-ui-button[aria-label="GitHub"]')!
      const selects = [...headerSlot.querySelectorAll<HTMLElement>('web-ui-select')]
      const preferencesButton = headerSlot.querySelector<WebUiButton>('web-ui-button[aria-label="界面偏好"]')!
      const searchButton = headerSlot.querySelector<WebUiButton>('web-ui-button[aria-label="搜索"]')!
      expect(selects).toHaveLength(2)

      const controls = [githubButton, ...selects, preferencesButton, searchButton]

      const measureGaps = async (width: number) => {
        await setViewport(width, 640)
        await nextTick()
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const toggleRect = mobileToggle.getBoundingClientRect()
        const rects = controls.map(el => el.getBoundingClientRect())
        for (const rect of rects) {
          expect(rect.width).toBeGreaterThan(0)
          expect(rect.left).toBeGreaterThanOrEqual(toggleRect.right - 0.5)
          expect(rect.right).toBeLessThanOrEqual(document.documentElement.clientWidth + 0.5)
        }
        return rects.slice(1).map((rect, index) => rect.left - rects[index].right)
      }

      // 常规手机宽度（390px）：恢复完整 gap-2（8px），按钮不再紧贴
      for (const gap of await measureGaps(390)) {
        expect(gap).toBeGreaterThanOrEqual(7.5)
      }
      // 较窄手机宽度（360px）：仍保持清晰间距（gap-1 / 4px 或以上）
      for (const gap of await measureGaps(360)) {
        expect(gap).toBeGreaterThanOrEqual(3.5)
      }
      // 极窄宽度（320px）：实在放不下时收敛间距，确保 6 个控件不溢出也不与侧栏按钮重叠
      for (const gap of await measureGaps(320)) {
        expect(gap).toBeGreaterThanOrEqual(-0.5)
        expect(gap).toBeLessThan(2)
      }

      searchButton.click()
      const innerControls = [githubButton, ...selects, preferencesButton]
      await waitFor(() => (innerControls.every(control => control.getBoundingClientRect().width === 0) ? true : null))
      for (const control of innerControls) {
        expect(control.getBoundingClientRect().width).toBe(0)
      }
    } finally {
      cleanup()
    }
  })

  it('header-glow 在顶部与 banner 区间保持透明，正文滚入 header 下方后渐显至 1，回顶归 0', async () => {
    const { host, cleanup } = await mountAppAt('/home')
    const spacer = document.createElement('div')
    spacer.style.height = '2400px'
    try {
      const layout = await waitFor(() => host.querySelector<WebUiLayout>('web-ui-layout'))
      await layout.updateComplete
      const mainSlotHost = layout.querySelector<HTMLElement>(':scope > div:not([slot])') ?? layout
      mainSlotHost.appendChild(spacer)

      const header = await waitFor(() => layout.shadowRoot?.querySelector<HTMLElement>('header'))
      const banner = layout.querySelector<HTMLElement>('[slot="banner"]')
      const bannerHeight = banner ? Math.round(banner.getBoundingClientRect().height) : 0
      const readOpacity = () => Number.parseFloat(getComputedStyle(header, '::before').opacity)

      expect(bannerHeight).toBeGreaterThan(12)
      window.scrollTo(0, 0)
      await waitFor(() => (readOpacity() === 0 ? true : null))
      expect(readOpacity()).toBe(0)

      window.scrollTo(0, Math.floor(bannerHeight / 2))
      await waitFor(() => (readOpacity() === 0 ? true : null))
      expect(readOpacity()).toBe(0)

      window.scrollTo(0, bannerHeight + 40)
      await waitFor(() => (readOpacity() === 1 ? true : null))
      expect(readOpacity()).toBe(1)

      window.scrollTo(0, 0)
      await waitFor(() => (readOpacity() === 0 ? true : null))
      expect(readOpacity()).toBe(0)
    } finally {
      spacer.remove()
      cleanup()
    }
  })
})
