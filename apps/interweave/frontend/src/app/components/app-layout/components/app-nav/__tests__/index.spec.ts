// @vitest-environment jsdom

import { lucideShapes } from '@greypan/icons/lucide'
import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, nextTick, ref } from 'vue'

import AppNav from '../index.vue'

/** vue-router 的 useRoute/useRouter 需要注入；导航只读 path 与 push。 */
const route = ref({ path: '/library' })
const router = {
  push: vi.fn<() => Promise<void>>(async () => {})
}

vi.mock('vue-router', () => ({
  useRoute: () => route.value,
  useRouter: () => router
}))

/** jsdom 不实现 matchMedia；导航在 reduced-motion 未命中时读一次 matches。 */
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

/** jsdom 不实现 Web Animations API；导航点击会对 icon 调用 Element.animate。 */
if (typeof Element.prototype.animate !== 'function') {
  Element.prototype.animate = fromAny<Element['animate'], unknown>(
    vi.fn<() => { cancel: () => void }>(() => ({
      cancel: () => {}
    }))
  )
}

async function mountNav(
  options: {
    collapsed?: boolean
    onNavigate?: (key: string) => void
    onOpenSettings?: () => void
  } = {}
) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(AppNav, {
    collapsed: options.collapsed ?? false,
    onNavigate: options.onNavigate,
    onOpenSettings: options.onOpenSettings
  })
  app.mount(host)
  await nextTick()
  return {
    host,
    async close() {
      app.unmount()
      host.remove()
    }
  }
}

function navItem(host: HTMLElement, label: string) {
  const element = host.querySelector<HTMLElement>(`button[aria-label="${label}"]`)
  if (!element) throw new Error(`nav item ${label} not found`)
  return element
}

describe('AppNav：主导航', () => {
  beforeEach(() => {
    route.value = { path: '/library' }
    router.push.mockClear()
    vi.stubGlobal('matchMedia', matchMediaStub)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    // 断言失败时用例末尾的 close() 不会执行，宿主会留在 body 里。
    document.body.replaceChildren()
  })

  it('当前路由的导航项标记为 page，非当前项不带 aria-current', async () => {
    const mounted = await mountNav()

    expect(navItem(mounted.host, '全部资源').getAttribute('aria-current')).toBe('page')
    expect(navItem(mounted.host, '星图').hasAttribute('aria-current')).toBe(false)

    await mounted.close()
  })

  it('点击其他导航项时派发 navigate 并跳转对应路由', async () => {
    const onNavigate = vi.fn<(key: string) => void>()
    const mounted = await mountNav({ onNavigate })

    navItem(mounted.host, '星图').click()
    await nextTick()

    expect(onNavigate).toHaveBeenCalledWith('map')
    expect(router.push).toHaveBeenCalledWith('/map')

    await mounted.close()
  })

  it('点击当前路由项不重复跳转，但仍派发 navigate 供宿主收起侧边栏', async () => {
    const onNavigate = vi.fn<(key: string) => void>()
    const mounted = await mountNav({ onNavigate })

    navItem(mounted.host, '全部资源').click()
    await nextTick()

    expect(onNavigate).toHaveBeenCalledWith('library')
    expect(router.push).not.toHaveBeenCalled()

    await mounted.close()
  })

  /*
   * 画线动画的重放机制（replay 的触发与时机）由 web-ui 的 svg-draw-lines 组件测试覆盖；
   * 这里不 spy 组件原型方法复测一遍。导航自身的职责——aria-current、navigate 分支、
   * 设置入口——由其余用例守住。
   */
  it('collapse 时不渲染文字 label，只保留 aria-label', async () => {
    const mounted = await mountNav({ collapsed: true })

    expect(mounted.host.textContent).not.toContain('全部资源')
    // 收起态只剩图标：命中项仍在，但它不渲染文字 label。
    expect(navItem(mounted.host, '全部资源').textContent?.trim()).toBe('')

    await mounted.close()
  })

  it('全部资源导航使用多图形拼接的 lucide 图标并保留标签文字', async () => {
    const mounted = await mountNav()
    const item = navItem(mounted.host, '全部资源')
    const icon = item.querySelector('web-ui-icon') as (HTMLElement & { icon?: unknown }) | null
    expect(icon?.icon).toEqual(lucideShapes)
    expect(item.textContent).toContain('全部资源')
    await mounted.close()
  })
})

describe('AppNav：设置入口', () => {
  beforeEach(() => {
    route.value = { path: '/library' }
    router.push.mockClear()
    vi.stubGlobal('matchMedia', matchMediaStub)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    // 断言失败时用例末尾的 close() 不会执行，宿主会留在 body 里。
    document.body.replaceChildren()
  })

  it('点击入口派发 openSettings，不当作导航', async () => {
    const onNavigate = vi.fn<(key: string) => void>()
    const onOpenSettings = vi.fn<() => void>()
    const mounted = await mountNav({ onNavigate, onOpenSettings })

    navItem(mounted.host, '设置').click()
    await nextTick()

    expect(onOpenSettings).toHaveBeenCalledOnce()
    expect(onNavigate).not.toHaveBeenCalled()
    expect(router.push).not.toHaveBeenCalled()

    await mounted.close()
  })

  it('collapse 时入口同样只剩 icon，文字 label 不渲染', async () => {
    const mounted = await mountNav({ collapsed: true })

    expect(mounted.host.textContent).not.toContain('设置')
    expect(navItem(mounted.host, '设置').textContent?.trim()).toBe('')

    await mounted.close()
  })
})
