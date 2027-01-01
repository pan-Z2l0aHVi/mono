import type { WebUiDialog, WebUiSegmented } from '@greypan/web-ui'
// @vitest-environment jsdom
import { toast } from '@greypan/web-ui/components/toast'
import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, defineComponent, nextTick } from 'vue'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import { MENU_ADD_RESOURCE_EVENT, MENU_FOCUS_SEARCH_EVENT } from '@/composables/menu-actions'
import { __resetUndoToastManagerForTest, scheduleUndoable } from '@/composables/use-undo-toast'
import { pendingWindowFileDrops } from '@/composables/window-file-drop'
import type * as I18nModule from '@/i18n'
import type * as LibraryModule from '@/services/library'
import type { UIFilterCommandDTO, UIViewStateDTO } from '@/services/library/types'
import type * as menuStateModule from '@/services/menu/state'
import { useSettingsStore } from '@/stores/settings'
import { useUiStore } from '@/stores/ui'

const fileDrop = vi.hoisted(() => ({ listener: null as ((paths: string[]) => void) | null }))
const uiFilterCommand = vi.hoisted(() => ({ listener: null as ((cmd: UIFilterCommandDTO) => void) | null }))
const reportViewState = vi.hoisted(() => vi.fn<(state: UIViewStateDTO) => Promise<void>>(async () => {}))
/** 截获壳注册的菜单命令处理函数，让测试直接驱动「命令到达」这一侧。 */
const menuHandlers = vi.hoisted(() => ({
  handlers: null as Record<string, () => void> | null
}))
const openExternal = vi.hoisted(() => vi.fn<() => Promise<void>>(async () => {}))
const writeClipboardText = vi.hoisted(() => vi.fn<(text: string) => Promise<void>>(async () => {}))
const localeReadyControl = vi.hoisted(() => ({ set: null as ((value: boolean | null) => void) | null }))

/** 壳注册的 handlers；用例里直接拿到那一份，避免再造一套映射。 */
function menuHandlers_(): Record<string, () => void> {
  const handlers = menuHandlers.handlers
  if (!handlers) throw new Error('AppLayout did not register menu command handlers')
  return handlers
}

/** 等某个断言条件成立，避免用固定次数的 nextTick 猜渲染时机。 */
async function flushUntil(predicate: () => boolean, message: string) {
  for (let attempt = 0; attempt < 50 && !predicate(); attempt += 1) {
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  if (!predicate()) throw new Error(message)
}

vi.mock('@/i18n', async importOriginal => {
  const actual = await importOriginal<typeof I18nModule>()
  const { computed, ref } = await import('vue')
  const override = ref<boolean | null>(null)
  localeReadyControl.set = value => {
    override.value = value
  }
  return {
    ...actual,
    localeReady: computed(() => (override.value !== null ? override.value : actual.localeReady.value))
  }
})

vi.mock('@/services/library', async importOriginal => {
  const actual = await importOriginal<typeof LibraryModule>()
  return {
    ...actual,
    createLibraryRuntime: () => {
      const runtime = actual.createLibraryRuntime()
      return {
        ...runtime,
        events: {
          ...runtime.events,
          onFilesDropped: (listener: (paths: string[]) => void) => {
            fileDrop.listener = listener
            return () => {
              fileDrop.listener = null
            }
          },
          onURLsDropped: () => () => {},
          onPreviewRevoked: () => () => {},
          onUIFilterCommand: (listener: (cmd: UIFilterCommandDTO) => void) => {
            uiFilterCommand.listener = listener
            return () => {
              uiFilterCommand.listener = null
            }
          }
        },
        ui: { ...runtime.ui, reportViewState },
        system: { ...runtime.system, openExternal, writeClipboardText }
      }
    }
  }
})

vi.mock('@/services/menu', () => ({
  onMenuCommand: (handlers: Record<string, () => void>) => {
    menuHandlers.handlers = handlers
    return () => {
      menuHandlers.handlers = null
    }
  }
}))

/**
 * 历史栈能力由 browser-kit 的 history-nav 提供，只有真浏览器里才会有栈；
 * jsdom 里两个 ref 恒为 false。壳与它之间的契约就是这两个 ref，这里把它们变成可控制的，
 * 才能验证「后退/前进是否可用」与菜单置灰、命令执行的关系。
 */
const history = vi.hoisted(() => ({
  canGoBack: null as null | { value: boolean },
  canGoForward: null as null | { value: boolean }
}))
vi.mock('@/composables/use-history-nav', async () => {
  const { ref } = await import('vue')
  const canGoBack = ref(false)
  const canGoForward = ref(false)
  history.canGoBack = canGoBack
  history.canGoForward = canGoForward
  return { canGoBack, canGoForward, installHistoryNav: () => undefined }
})

/**
 * 菜单可用性上报在壳里是观测不到的外部副作用（它只影响 Go 侧菜单的置灰），
 * 这里截获它，让测试能断言「上报了什么」而不必起 Wails runtime。
 */
const reportDisabled = vi.hoisted(() => vi.fn<(commands: string[]) => Promise<void>>(async () => {}))
vi.mock('@/services/menu/state', async () => {
  const actual = await vi.importActual<typeof menuStateModule>('@/services/menu/state')
  return {
    ...actual,
    createMenuStateRuntime: () => ({ isAvailable: true, reportDisabled })
  }
})

// 预加载 AppLayout 挂载期触发的两个 defineAsyncComponent，将模块图编译留在收集阶段，
// 避免首个 it 用例在并发负载下承担冷态动态导入开销而触及 5s 默认用例超时。
import '../components/replace-resource-dialog/index.vue'
import '../components/settings-dialog/index.vue'

import AppLayout from '../index.vue'

/**
 * 页面 stub 复刻生产页面的根节点形状：占 header slot 的节点 + 走默认 slot 的节点。
 * 库页是两者并存（LibraryPage 的多根 fragment），图谱页只有默认 slot。
 */
const LibraryPageStub = defineComponent({
  name: 'LibraryPageStub',
  template: '<header slot="header" data-testid="page-header">工具条</header><div data-testid="page-body">资源库</div>'
})

const MapPageStub = defineComponent({
  name: 'MapPageStub',
  template: '<div data-testid="page-body">关系图谱</div>'
})

/** jsdom 不实现 matchMedia；`web-ui-layout` 用它订阅移动端断点，没有桩就退成桌面分支。 */
function matchMediaStub() {
  return fromAny<MediaQueryList, unknown>({
    matches: false,
    media: '',
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false
  })
}

let router: Router
let host: HTMLElement
let app: ReturnType<typeof createApp>

async function mountLayout() {
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(AppLayout)
  app.use(router)
  // AppLayout 挂着设置 dialog，dialog 读 settings store；跟 main.ts 一样装 pinia。
  app.use(createPinia())
  await router.isReady()
  app.mount(host)
  await vi.dynamicImportSettled()
  await nextTick()
  await vi.dynamicImportSettled()
  await nextTick()
}

function layoutRoot() {
  const element = host.querySelector('web-ui-layout')
  if (!element) throw new Error('web-ui-layout not found')
  return element
}

function navRoot() {
  const element = host.querySelector('[aria-label="应用导航"]')
  if (!element) throw new Error('AppNav not found')
  return element
}

/**
 * jsdom 能算对 slot 分配，但不会把 slottables 渲染进 shadow DOM，
 * 所以只能读 assignedElements，不能在 <header>/<main> 内部 querySelector。
 */
function assignedTo(slotName: 'sidebar' | 'header' | 'default') {
  const selector = slotName === 'default' ? 'main > slot:not([name])' : `slot[name="${slotName}"]`
  const slot = layoutRoot().shadowRoot?.querySelector(selector)
  if (!slot) throw new Error(`slot ${slotName} not found`)
  return (slot as HTMLSlotElement).assignedElements({ flatten: true })
}

async function navigate(path: string) {
  await router.push(path)
  await nextTick()
  await nextTick()
}

// AppLayout 经 useUiStore 将侧边栏折叠态与宽度持久化到 localStorage；
// 文件级前后统一清空，避免跨用例或跨 describe 的持久化残留导致执行顺序敏感。
beforeEach(() => {
  localStorage.clear()
  if (history.canGoBack) history.canGoBack.value = false
  if (history.canGoForward) history.canGoForward.value = false
})

afterEach(() => {
  localStorage.clear()
})

describe('AppLayout：应用外壳', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', matchMediaStub)
    // store 在 setup() 里被取（useSettingsStore），没有活动 pinia 会直接抛；每个用例一份干净的。
    setActivePinia(createPinia())
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', redirect: '/library' },
        // meta.immersive 没有组件读它：留着这个 meta 做回归哨兵——按 route meta 分叉 shell 会让
        // 切路由时整个 sidebar 被销毁重建，上面两条用例因此会失败。
        { path: '/library', component: LibraryPageStub, meta: { immersive: true } },
        { path: '/map', component: MapPageStub }
      ]
    })
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    reportDisabled.mockClear()
  })

  it('macOS 侧边栏展开时贴顶容纳红绿灯，收起时才留出 40px 顶部间隙', async () => {
    vi.stubGlobal('_wails', { environment: { OS: 'darwin' } })
    await mountLayout()

    expect([...layoutRoot().classList].some(name => name.startsWith('[--wui-layout-sidebar-padding-top:'))).toBe(false)
    expect(navRoot().getAttribute('data-traffic-light-inset')).toBe('true')

    layoutRoot().dispatchEvent(new CustomEvent('sidebar-collapsed-change', { detail: { collapsed: true } }))
    await nextTick()

    expect(layoutRoot().classList.contains('[--wui-layout-sidebar-padding-top:40px]')).toBe(true)
    expect(navRoot().hasAttribute('data-traffic-light-inset')).toBe(false)
  })

  it.each(['windows', 'linux'])('非 macOS 平台无论展开还是收起都不加红绿灯顶距（%s）', async os => {
    vi.stubGlobal('_wails', { environment: { OS: os } })
    await mountLayout()

    expect([...layoutRoot().classList].some(name => name.startsWith('[--wui-layout-sidebar-padding-top:'))).toBe(false)
    expect(navRoot().hasAttribute('data-traffic-light-inset')).toBe(false)

    layoutRoot().dispatchEvent(new CustomEvent('sidebar-collapsed-change', { detail: { collapsed: true } }))
    await nextTick()

    expect([...layoutRoot().classList].some(name => name.startsWith('[--wui-layout-sidebar-padding-top:'))).toBe(false)
    expect(navRoot().hasAttribute('data-traffic-light-inset')).toBe(false)
  })

  it.each([
    ['windows', true],
    ['darwin', false],
    ['linux', false]
  ])('仅 Windows 平台渲染一体化顶栏并设置 36px sticky/视口偏移（%s）', async (os, expected) => {
    vi.stubGlobal('_wails', { environment: { OS: os } })
    await mountLayout()

    expect(host.querySelector('[data-windows-titlebar]') !== null).toBe(expected)
    expect(layoutRoot().classList.contains('[--wui-layout-sticky-top:36px]')).toBe(expected)
    expect(layoutRoot().classList.contains('[--wui-layout-viewport-height:calc(100dvh_-_36px)]')).toBe(expected)
  })

  it('切路由不重建 layout 与 AppNav 实例', async () => {
    await mountLayout()
    const layout = layoutRoot()
    const nav = navRoot()

    await navigate('/map')

    expect(layoutRoot()).toBe(layout)
    expect(navRoot()).toBe(nav)
  })

  /*
   * slot 分配矩阵（sidebar/header/default 各落到哪）不在此复测：jsdom 只能读
   * assignedElements，断言的其实是 web-ui-layout 的 slot 机制本身，组件侧已覆盖；
   * 页面与壳的接合由 LibraryPage.spec 的「根节点带 slot="header"」一条守住。
   * 这里保留它，是因为设置 dialog 的挂载位置是本组件自有的接线（见下方用例）。
   */
})

/*
 * issue #195：`sidebar-collapsed` 是桌面端的密度偏好，而 slot 内容同时服务桌面 aside
 * 与移动端 drawer。若把 collapsed state 直接透传给 AppNav，移动端 drawer 里的导航会以 collapsed state 渲染
 * （collapsed 为真时不渲染文字 label）。闸门因此必须按 viewport 收窄。
 *
 * 视口信号由应用订阅媒体查询，并将判定
 * 交给壳。所以拨一次 matchMedia 就同时移动了 layout 的树与壳的 collapse gate，无需等
 * 100ms 去抖。
 */
describe('AppLayout：collapse preference 不跨视口泄漏', () => {
  /**
   * 可控 matchMedia：所有订阅者共享一个 matches 值，翻转时统一派发 change。
   * layout 在 connected 时读一次 `matches` 并订阅，因此 setMatches 既能在挂载前设初值，
   * 也能在挂载后驱动一次真实翻转。
   */
  function installMatchMedia() {
    const listeners = new Set<(event: MediaQueryListEvent) => void>()
    let matches = false

    vi.stubGlobal('matchMedia', () => {
      const list: MediaQueryList = fromAny<MediaQueryList, unknown>({
        get matches() {
          return matches
        },
        media: '',
        onchange: null,
        addEventListener: ((type: string, callback: (event: MediaQueryListEvent) => void) => {
          if (type === 'change') listeners.add(callback)
        }) as MediaQueryList['addEventListener'],
        removeEventListener: ((type: string, callback: (event: MediaQueryListEvent) => void) => {
          if (type === 'change') listeners.delete(callback)
        }) as MediaQueryList['removeEventListener'],
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false
      })
      return list
    })

    return {
      setMatches(next: boolean) {
        matches = next
        for (const listener of listeners) listener(fromPartial<MediaQueryListEvent>({ matches: next }))
      }
    }
  }

  let viewport: ReturnType<typeof installMatchMedia>

  /** 复刻 Toggle 的请求链路：layout 只派发请求，宿主回写受控属性。 */
  function requestCollapse(collapsed: boolean) {
    layoutRoot().dispatchEvent(new CustomEvent('sidebar-collapsed-change', { detail: { collapsed } }))
  }

  function isDrawerMode() {
    return !!layoutRoot().shadowRoot?.querySelector('web-ui-drawer')
  }

  beforeEach(() => {
    viewport = installMatchMedia()
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', redirect: '/library' },
        { path: '/library', component: LibraryPageStub },
        { path: '/map', component: MapPageStub }
      ]
    })
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    vi.restoreAllMocks()
  })

  it('桌面端维持 collapsed state：导航只剩 icon', async () => {
    await mountLayout()
    requestCollapse(true)
    await nextTick()

    expect(isDrawerMode()).toBe(false)
    expect(layoutRoot().sidebarCollapsed).toBe(true)
    expect(navRoot().textContent).not.toContain('全部资源')
    expect(navRoot().querySelector('button[aria-label="全部资源"]')).toBeTruthy()
  })

  it('移动端断点下同一个 collapse preference 不把 drawer 导航压成 collapsed state', async () => {
    viewport.setMatches(true)
    await mountLayout()
    requestCollapse(true)
    await nextTick()

    expect(isDrawerMode()).toBe(true)
    expect(layoutRoot().sidebarCollapsed).toBe(true)
    expect(navRoot().textContent).toContain('全部资源')
  })

  it('跨断点往返后 collapsed state 在桌面端恢复生效', async () => {
    await mountLayout()
    requestCollapse(true)
    await nextTick()
    expect(navRoot().textContent).not.toContain('全部资源')

    // 换成移动端：layout 切到 drawer，壳的状态同步更新。
    viewport.setMatches(true)
    await nextTick()
    expect(isDrawerMode()).toBe(true)
    expect(layoutRoot().mobile).toBe(true)
    expect(layoutRoot().sidebarCollapsed).toBe(true)
    expect(navRoot().textContent).toContain('全部资源')

    // 切回桌面：collapse preference 原样恢复，不因为一次移动端往返被改写。
    viewport.setMatches(false)
    await nextTick()
    expect(isDrawerMode()).toBe(false)
    expect(layoutRoot().mobile).toBe(false)
    expect(navRoot().textContent).not.toContain('全部资源')
  })
})

describe('AppLayout：窗口文件拖放', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', matchMediaStub)
    pendingWindowFileDrops.value = []
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', redirect: '/library' },
        { path: '/library', component: LibraryPageStub },
        { path: '/map', component: MapPageStub }
      ]
    })
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    pendingWindowFileDrops.value = []
    vi.restoreAllMocks()
  })
  it('在其他页面拖入文件时转到资源库并保留路径', async () => {
    await mountLayout()
    await navigate('/map')
    fileDrop.listener?.(['/tmp/photo.png'])
    await router.isReady()
    await nextTick()
    expect(pendingWindowFileDrops.value).toEqual([['/tmp/photo.png']])
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/library'))
  })
})

describe('AppLayout：设置 dialog 接线', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', matchMediaStub)
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', redirect: '/library' },
        { path: '/library', component: LibraryPageStub },
        { path: '/map', component: MapPageStub }
      ]
    })
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    vi.restoreAllMocks()
    reportViewState.mockClear()
  })

  /** dialog 受控于宿主的 ref：等它落到期待的状态，而不是假设「一个空 tick」够用。 */
  function settingsDialog() {
    const element = host.querySelector('web-ui-dialog')
    if (!element) throw new Error('web-ui-dialog not found')
    return element as WebUiDialog
  }

  it('dialog 是 web-ui-layout 的同级节点，不落在 sidebar slot 里', async () => {
    await mountLayout()

    expect(settingsDialog().parentElement).toBe(host)
    expect(assignedTo('sidebar')).not.toContain(settingsDialog())
  })

  it('点击侧边栏设置入口打开 dialog，关闭请求回落到宿主状态', async () => {
    await mountLayout()
    expect(settingsDialog().open).toBe(false)

    const trigger = host.querySelector<HTMLElement>('button[aria-label="设置"]')
    if (!trigger) throw new Error('settings trigger not found')
    trigger.click()
    await flushUntil(() => settingsDialog().open, '点击设置入口后 dialog 没有打开')
    expect(settingsDialog().open).toBe(true)

    // 模拟 dialog 发出的受控关闭请求；组件不会自行改 open。
    settingsDialog().dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
    await flushUntil(() => !settingsDialog().open, '关闭请求没有回落到宿主状态')
    expect(settingsDialog().open).toBe(false)
  })

  it('单一真源受控导航：MCP 直达与热切换子页生效，用户切 Tab 重置子页，手动重开回到常规', async () => {
    await mountLayout()
    expect(uiFilterCommand.listener).not.toBeNull()

    // 1) 关闭态下 MCP 直达 library/sync
    uiFilterCommand.listener!({
      source: 'mcp',
      action: 'navigate',
      targetView: 'settings',
      settingsTab: 'library',
      settingsSubPage: 'sync',
      windowGeneration: 1,
      commandSeq: 1
    })
    await flushUntil(
      () => settingsDialog().open && host.querySelector('[data-settings-library-subpage]') !== null,
      'MCP 直达 library/sync 未生效'
    )
    expect(host.querySelector('[data-settings-dialog-title]')?.textContent?.trim()).toBe('自动同步文件夹')
    await flushUntil(
      () =>
        reportViewState.mock.calls.at(-1)?.[0].settings?.open === true &&
        reportViewState.mock.calls.at(-1)?.[0].settings?.tab === 'library' &&
        reportViewState.mock.calls.at(-1)?.[0].settings?.librarySubPage === 'sync',
      'reportViewState 未同步 library/sync'
    )

    // 2) 已打开态下 MCP 热切换到 library/rss
    uiFilterCommand.listener!({
      source: 'mcp',
      action: 'navigate',
      targetView: 'settings',
      settingsTab: 'library',
      settingsSubPage: 'rss',
      windowGeneration: 1,
      commandSeq: 2
    })
    await flushUntil(
      () => host.querySelector('[data-rss-subscriptions-settings]') !== null,
      'MCP 热切换 library/rss 未生效'
    )
    expect(host.querySelector('[data-settings-dialog-title]')?.textContent?.trim()).toBe('RSS 订阅')
    await flushUntil(
      () =>
        reportViewState.mock.calls.at(-1)?.[0].settings?.tab === 'library' &&
        reportViewState.mock.calls.at(-1)?.[0].settings?.librarySubPage === 'rss',
      'reportViewState 未同步 library/rss'
    )

    // 2.5) 弹窗已打开时再次点击侧边栏设置按钮：no-op，不重置当前子页
    const sidebarSettingsBtn = host.querySelector<HTMLElement>('button[aria-label="设置"]')!
    sidebarSettingsBtn.click()
    await nextTick()
    expect(host.querySelector('[data-rss-subscriptions-settings]')).not.toBeNull()
    expect(reportViewState.mock.calls.at(-1)?.[0].settings?.librarySubPage).toBe('rss')

    // 2.6) 在子页内再次点击已激活的「资源库」Tab：退回 library/root 并同步 reportViewState
    const libraryTabItem = Array.from(
      host.querySelectorAll<HTMLElement & { value?: string }>('web-ui-segmented-trigger')
    ).find(el => el.value === 'library')!
    libraryTabItem.click()
    await flushUntil(
      () =>
        host.querySelector('[data-settings-library-subpage]') === null &&
        reportViewState.mock.calls.at(-1)?.[0].settings?.tab === 'library' &&
        reportViewState.mock.calls.at(-1)?.[0].settings?.librarySubPage === 'root',
      '再次点击激活的 library Tab 未退回 library/root'
    )

    // 2.7) 重新进入 library/sync 子页以验证跨 Tab 切换重置子页
    uiFilterCommand.listener!({
      source: 'mcp',
      action: 'navigate',
      targetView: 'settings',
      settingsTab: 'library',
      settingsSubPage: 'sync',
      windowGeneration: 1,
      commandSeq: 3
    })
    await flushUntil(
      () => host.querySelector('[data-settings-library-subpage]') !== null,
      '重新进入 library/sync 未生效'
    )

    // 3) 用户在弹窗内手动切到「外观」Tab：同步重置 librarySubPage 为 root
    const segmented = host.querySelector<WebUiSegmented>('web-ui-segmented[aria-label="设置分区"]')!
    segmented.value = 'appearance'
    segmented.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
    await nextTick()
    expect(segmented.value).toBe('appearance')
    await flushUntil(
      () =>
        reportViewState.mock.calls.at(-1)?.[0].settings?.tab === 'appearance' &&
        reportViewState.mock.calls.at(-1)?.[0].settings?.librarySubPage === 'root',
      'reportViewState 未同步 appearance/root'
    )

    // 4) 关闭弹窗后通过侧边栏手动重开：回到 general/root
    settingsDialog().dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
    await flushUntil(() => !settingsDialog().open, '关闭设置弹窗未生效')
    const trigger = host.querySelector<HTMLElement>('button[aria-label="设置"]')!
    trigger.click()
    await flushUntil(() => settingsDialog().open, '手动重开设置弹窗未生效')
    expect(host.querySelector<WebUiSegmented>('web-ui-segmented[aria-label="设置分区"]')?.value).toBe('general')
    expect(host.querySelector('[data-settings-library-subpage]')).toBeNull()
    await flushUntil(
      () =>
        reportViewState.mock.calls.at(-1)?.[0].settings?.open === true &&
        reportViewState.mock.calls.at(-1)?.[0].settings?.tab === 'general' &&
        reportViewState.mock.calls.at(-1)?.[0].settings?.librarySubPage === 'root',
      'reportViewState 未同步 general/root'
    )
  })
})

describe('AppLayout：设置启动提示', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', matchMediaStub)
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', redirect: '/library' },
        { path: '/library', component: LibraryPageStub },
        { path: '/map', component: MapPageStub }
      ]
    })
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('启动警告在 settings.load 落定后提示一次', async () => {
    const warning = vi.spyOn(toast, 'warning').mockReturnValue('')
    await mountLayout()
    const store = useSettingsStore()

    // 模拟 GetSettings 返回：警告随首次快照到达，loaded 同时翻真。
    store.applySnapshot({ ...store.snapshot, warnings: ['设置文件损坏'] })
    await nextTick()

    expect(warning).toHaveBeenCalledTimes(1)
    // 首参是单行标题，逐条明细走 message 才能换行展示。
    expect(warning).toHaveBeenCalledWith('设置已回退到默认值', { message: '设置文件损坏' })
    expect(store.warnings).toEqual([])
  })

  it('设置读写失败提示一次并清空 error', async () => {
    const error = vi.spyOn(toast, 'error').mockReturnValue('')
    await mountLayout()
    const store = useSettingsStore()

    store.error = '保存设置失败'
    await nextTick()

    expect(error).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledWith('保存设置失败')
    expect(store.error).toBe('')
  })
})

/*
 * 菜单命令分发。
 *
 * 壳订阅的是 backend/menu 的单一事件，但测试里不能起 Wails runtime，所以直接驱动
 * 已注册的处理函数：壳把「命令 → 动作」的对应关系建在 onMenuCommand 的 handlers 上，
 * 这里用模块 mock 截获那份 handlers。
 */
describe('AppLayout：菜单命令', () => {
  // 这个 describe 原本继承了上一组在文件名里共享的 beforeEach；它们声明在别的 describe 里，
  // 不作用于这里，所以 mount 之前必须自己装好 router 与 pinia——否则用例会拿到上一个文件
  // 残留的 router，后退/前进的历史因而不可预期。
  beforeEach(() => {
    vi.stubGlobal('matchMedia', matchMediaStub)
    setActivePinia(createPinia())
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', redirect: '/library' },
        { path: '/library', component: LibraryPageStub, meta: { immersive: true } },
        { path: '/map', component: MapPageStub }
      ]
    })
    if (history.canGoBack) history.canGoBack.value = false
    if (history.canGoForward) history.canGoForward.value = false
    writeClipboardText.mockClear()
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    reportDisabled.mockClear()
  })

  it('「设置…」打开设置 dialog', async () => {
    await mountLayout()
    const dialog = host.querySelector<WebUiDialog>('web-ui-dialog')!
    expect(dialog.open).toBe(false)

    menuHandlers_().openSettings()
    await flushUntil(() => dialog.open, '菜单命令没有打开设置 dialog')
    expect(dialog.open).toBe(true)
  })

  it('「切换侧边栏」在桌面端翻转 collapse', async () => {
    await mountLayout()
    expect(layoutRoot().sidebarCollapsed).toBe(false)

    menuHandlers_().toggleSidebar()
    await nextTick()

    expect(layoutRoot().sidebarCollapsed).toBe(true)
    menuHandlers_().toggleSidebar()
    await nextTick()
    expect(layoutRoot().sidebarCollapsed).toBe(false)
  })

  // 「添加资源」是页面域动作：壳负责切到资源库页，再把动作交给页面。
  it('「添加资源」先切到资源库页再派发页面动作', async () => {
    await mountLayout()
    await navigate('/map')

    const received: string[] = []
    const onAdd = () => received.push('add-resource')
    document.addEventListener(MENU_ADD_RESOURCE_EVENT, onAdd)
    try {
      menuHandlers_().addResource()
      await flushUntil(() => received.length > 0, '页面动作没有派发')
      expect(router.currentRoute.value.path).toBe('/library')
      expect(received).toEqual(['add-resource'])
    } finally {
      document.removeEventListener(MENU_ADD_RESOURCE_EVENT, onAdd)
    }
  })

  it('「Interweave 文档」交给系统打开外链', async () => {
    await mountLayout()

    menuHandlers_().openDocumentation()
    await flushUntil(() => openExternal.mock.calls.length > 0, '没有调用外链打开')

    expect(openExternal).toHaveBeenCalledWith('https://github.com/pan-Z2l0aHVi/mono/tree/main/apps/interweave')
  })

  // 菜单禁用集合由壳上报：资源库页命令只在资源库页可用，后退/前进取决于历史栈。
  it('挂载时上报初始禁用集合', async () => {
    await mountLayout()
    await flushUntil(() => reportDisabled.mock.calls.length > 0, '没有上报菜单可用性')

    // 内存路由刚建好，既不能后退也不能前进；起步在 /library。
    expect(reportDisabled).toHaveBeenCalledWith([
      'navigate-back',
      'navigate-forward',
      'copy-as-plain-text',
      'paste-as-plain-text'
    ])
  })

  it('切到非资源库页后把页面命令加入禁用集合', async () => {
    await mountLayout()
    await flushUntil(() => reportDisabled.mock.calls.length > 0, '没有上报菜单可用性')
    reportDisabled.mockClear()

    await navigate('/map')
    await flushUntil(() => reportDisabled.mock.calls.length > 0, '切页后没有更新菜单可用性')

    expect(reportDisabled).toHaveBeenLastCalledWith([
      'toggle-filter-bar',
      'focus-search',
      'navigate-back',
      'navigate-forward',
      'copy-as-plain-text',
      'paste-as-plain-text'
    ])
  })

  // 后退/前进由壳直接执行，不落到页面上；能不能走由历史栈的 ref 决定。
  it('「后退」在可以后退时回到上一页', async () => {
    await mountLayout()
    await navigate('/map')
    if (!history.canGoBack) throw new Error('history-nav mock not wired')
    history.canGoBack.value = true
    await nextTick()

    menuHandlers_().navigateBack()
    await flushUntil(() => router.currentRoute.value.path === '/library', '菜单后退没有生效')
    expect(router.currentRoute.value.path).toBe('/library')
  })

  it('「前进」在可以前进时前进一页', async () => {
    await mountLayout()
    await navigate('/map')
    // 前进需要先退回去：只有后退过的历史才有 forward 项。
    router.back()
    await flushUntil(() => router.currentRoute.value.path === '/library', '准备前进历史失败')
    if (!history.canGoForward) throw new Error('history-nav mock not wired')
    history.canGoForward.value = true
    await nextTick()

    menuHandlers_().navigateForward()
    await flushUntil(() => router.currentRoute.value.path === '/map', '菜单前进没有生效')
    expect(router.currentRoute.value.path).toBe('/map')
  })

  it('「后退」在不能后退时不做任何导航', async () => {
    await mountLayout()
    // 起点没有历史，navigate-back 必须保持原地：否则会把用户踢出应用。
    menuHandlers_().navigateBack()
    await nextTick()
    expect(router.currentRoute.value.path).toBe('/library')
  })

  it('「切换筛选栏」经 useUiStore 命令式切换，「搜索」交给资源库页处理', async () => {
    await mountLayout()
    const ui = useUiStore()
    const received: string[] = []
    const onSearch = () => received.push('search')
    document.addEventListener(MENU_FOCUS_SEARCH_EVENT, onSearch)
    try {
      expect(ui.libraryFilterOpen).toBe(false)
      menuHandlers_().toggleFilterBar()
      await nextTick()
      expect(ui.libraryFilterOpen).toBe(true)

      menuHandlers_().toggleFilterBar()
      await nextTick()
      expect(ui.libraryFilterOpen).toBe(false)

      await router.push('/gallery')
      await nextTick()
      expect(ui.galleryFilterOpen).toBe(false)
      menuHandlers_().toggleFilterBar()
      await nextTick()
      expect(ui.galleryFilterOpen).toBe(true)
      expect(ui.libraryFilterOpen).toBe(false)
      expect(router.currentRoute.value.path).toBe('/gallery')
      menuHandlers_().toggleFilterBar()
      await nextTick()
      expect(ui.galleryFilterOpen).toBe(false)
      expect(router.currentRoute.value.path).toBe('/gallery')

      await router.push('/library')
      await nextTick()
      menuHandlers_().focusSearch()
      await flushUntil(() => received.length === 1, '搜索动作没有派发')
      expect(received).toEqual(['search'])
    } finally {
      document.removeEventListener(MENU_FOCUS_SEARCH_EVENT, onSearch)
    }
  })

  it('侧边栏折叠与宽度变更持久化，重新挂载壳后自动恢复', async () => {
    await mountLayout()
    layoutRoot().dispatchEvent(new CustomEvent('sidebar-collapsed-change', { detail: { collapsed: true } }))
    layoutRoot().dispatchEvent(new CustomEvent('sidebar-width-change', { detail: { width: '296px' } }))
    await nextTick()
    expect(layoutRoot().sidebarCollapsed).toBe(true)
    expect(layoutRoot().sidebarWidth).toBe('296px')

    // 卸载并用全新 Pinia 重新挂载（模拟重启），应直接恢复上次折叠态与宽度。
    app.unmount()
    host.remove()
    host = document.createElement('div')
    document.body.append(host)
    setActivePinia(createPinia())
    await mountLayout()
    expect(layoutRoot().sidebarCollapsed).toBe(true)
    expect(layoutRoot().sidebarWidth).toBe('296px')
  })

  // 「复制为纯文本」只去掉富文本格式，不改写文本：缩进与首尾空白都属于选区内容。
  it('「复制为纯文本」写入选区原文，保留首尾空白', async () => {
    await mountLayout()
    const paragraph = document.createElement('p')
    paragraph.textContent = '  缩进的片段\n'
    document.body.append(paragraph)
    const selection = window.getSelection()
    if (!selection) throw new Error('Selection API unavailable')
    const range = document.createRange()
    range.selectNodeContents(paragraph)
    selection.removeAllRanges()
    selection.addRange(range)
    try {
      menuHandlers_().copyAsPlainText()
      await flushUntil(() => writeClipboardText.mock.calls.length > 0, '没有写入剪贴板')
      expect(writeClipboardText).toHaveBeenLastCalledWith('  缩进的片段\n')
    } finally {
      selection.removeAllRanges()
      paragraph.remove()
    }
  })
})

describe('AppLayout：全局撤销快捷键与退出冲刷', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', matchMediaStub)
    __resetUndoToastManagerForTest()
    setActivePinia(createPinia())
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', redirect: '/library' },
        { path: '/library', component: LibraryPageStub },
        { path: '/map', component: MapPageStub }
      ]
    })
  })

  afterEach(() => {
    __resetUndoToastManagerForTest()
    app?.unmount()
    host?.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('Cmd+Z 按作用域隔离撤销：设置打开时只撤 settings-exclusions，关闭后可按 LIFO 撤销 global', async () => {
    vi.stubGlobal('_wails', { environment: { OS: 'darwin' } })
    vi.spyOn(toast, 'info').mockImplementation((_heading, options) => options?.id ?? 'mock-toast')
    vi.spyOn(toast, 'close').mockImplementation(() => {})
    await mountLayout()

    const events: string[] = []
    scheduleUndoable({
      heading: '删除资源',
      scope: 'global',
      onUndo: () => {
        events.push('undo-global')
      },
      onCommit: () => {
        events.push('commit-global')
      }
    })
    scheduleUndoable({
      heading: '移除排除项',
      scope: 'settings-exclusions',
      onUndo: () => {
        events.push('undo-exclusions')
      },
      onCommit: () => {
        events.push('commit-exclusions')
      }
    })

    // 打开设置弹窗时按 Cmd+Z：只撤销 settings-exclusions
    const trigger = host.querySelector<HTMLElement>('button[aria-label="设置"]')!
    trigger.click()
    await flushUntil(() => (host.querySelector('web-ui-dialog') as WebUiDialog).open, '设置弹窗未打开')

    const ev1 = new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(ev1)
    expect(ev1.defaultPrevented).toBe(true)
    expect(events).toEqual(['undo-exclusions'])

    // 设置弹窗仍打开时再按 Cmd+Z：不误触底层的 global 撤销
    const ev2 = new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(ev2)
    expect(ev2.defaultPrevented).toBe(false)
    expect(events).toEqual(['undo-exclusions'])

    // 关闭设置弹窗后再按 Cmd+Z：撤销 global
    const dialog = host.querySelector('web-ui-dialog') as WebUiDialog
    dialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
    await flushUntil(() => !dialog.open, '设置弹窗未关闭')

    const ev3 = new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(ev3)
    expect(ev3.defaultPrevented).toBe(true)
    expect(events).toEqual(['undo-exclusions', 'undo-global'])
  })

  it('焦点位于原生或 Shadow DOM 输入框时放行 Cmd/Ctrl+Z 原生文本撤销', async () => {
    vi.stubGlobal('_wails', { environment: { OS: 'darwin' } })
    vi.spyOn(toast, 'info').mockImplementation((_heading, options) => options?.id ?? 'mock-toast')
    vi.spyOn(toast, 'close').mockImplementation(() => {})
    await mountLayout()

    const onUndo = vi.fn<() => void>()
    scheduleUndoable({ heading: '删除资源', scope: 'global', onUndo, onCommit: () => {} })

    const shadowHost = document.createElement('div')
    const shadow = shadowHost.attachShadow({ mode: 'open' })
    const shadowInput = document.createElement('input')
    shadow.append(shadowInput)
    document.body.append(shadowHost)
    try {
      shadowInput.focus()
      const ev = new KeyboardEvent('keydown', {
        key: 'z',
        metaKey: true,
        bubbles: true,
        cancelable: true,
        composed: true
      })
      shadowInput.dispatchEvent(ev)
      expect(ev.defaultPrevented).toBe(false)
      expect(onUndo).not.toHaveBeenCalled()
    } finally {
      shadowHost.remove()
    }
  })

  it('beforeunload 与 pagehide 幂等冲刷所有待提交操作', async () => {
    vi.spyOn(toast, 'info').mockImplementation((_heading, options) => options?.id ?? 'mock-toast')
    vi.spyOn(toast, 'close').mockImplementation(() => {})
    await mountLayout()

    const onCommit = vi.fn<() => void>()
    scheduleUndoable({ heading: '删除资源', scope: 'global', onUndo: () => {}, onCommit })

    window.dispatchEvent(new Event('beforeunload'))
    window.dispatchEvent(new Event('pagehide'))
    expect(onCommit).toHaveBeenCalledTimes(1)
  })

  it('设置回退警告 Toast 等待 localeReady 就绪后再弹出，避免冷启动露出 i18n-404', async () => {
    localeReadyControl.set?.(false)
    const warningSpy = vi.spyOn(toast, 'warning').mockImplementation(() => 'mock-toast')
    try {
      await mountLayout()
      const settings = useSettingsStore()
      settings.applySnapshot({
        ...settings.snapshot,
        warnings: ['accent 无效，已回退到默认值']
      })
      settings.loaded = true
      await nextTick()
      expect(warningSpy).not.toHaveBeenCalled()

      localeReadyControl.set?.(true)
      await nextTick()
      expect(warningSpy).toHaveBeenCalledWith('设置已回退到默认值', {
        message: 'accent 无效，已回退到默认值'
      })
    } finally {
      localeReadyControl.set?.(null)
    }
  })
})
