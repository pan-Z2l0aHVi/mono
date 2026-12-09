import { routeExampleDocs } from '@greypan/doc-demo-kit/web-ui-catalog'
import { createRouteProgressStarter } from '@greypan/route-progress'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { defineComponent, type Component } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import * as localeMod from '@/i18n/locale'
import ComponentPage from '@/pages/components/[component]/index.vue'

import { installRouteGuards } from '../guards'

const Page = defineComponent({ template: '<div />' })

function setup(componentPage: Component = Page) {
  const progress = createRouteProgressStarter()
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/home', component: Page },
      { path: '/other', component: Page },
      { path: '/components/:component', component: componentPage }
    ]
  })
  installRouteGuards(router, progress)
  const failures: unknown[] = []
  const off = progress.onFailure(error => failures.push(error))
  return { router, progress, failures, off }
}

describe('route guards', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('文档预载就绪后才提交位置，并在成功后收口 progress', async () => {
    vi.spyOn(localeMod, 'ensureExampleDocs').mockImplementationOnce(
      () => new Promise(resolve => setTimeout(resolve, 500))
    )

    const { router, progress, failures, off } = setup()
    await router.push('/home')
    const pending = router.push('/components/button')
    await vi.advanceTimersByTimeAsync(240)
    // 250ms 阈值前不显示
    expect(progress.getSnapshot().visible).toBe(false)
    await vi.advanceTimersByTimeAsync(20)
    // 超过 250ms：仍停留旧页面，顶部条已显示。
    expect(router.currentRoute.value.path).toBe('/home')
    expect(progress.getSnapshot().visible).toBe(true)
    await vi.advanceTimersByTimeAsync(400)
    await pending
    expect(router.currentRoute.value.path).toBe('/components/button')
    expect(['done', 'idle']).toContain(progress.getSnapshot().phase)
    expect(failures).toEqual([])
    off()
  })

  it('预载失败：留在当前页，单次失败只通知一次', async () => {
    vi.spyOn(localeMod, 'ensureExampleDocs').mockRejectedValueOnce(new Error('doc chunk error'))

    const { router, progress, failures, off } = setup()
    await router.push('/home')
    const result = await router.push('/components/button')
    expect(result).toBeTruthy()
    expect(router.currentRoute.value.path).toBe('/home')
    expect(progress.getSnapshot().phase).toBe('error')
    expect(failures).toHaveLength(1)
    off()
  })

  it('并发抢占（cancelled）与重复点击（duplicated）不通知失败', async () => {
    vi.spyOn(localeMod, 'ensureExampleDocs').mockImplementationOnce(
      () => new Promise(resolve => setTimeout(resolve, 1000))
    )

    const { router, progress, failures, off } = setup()
    await router.push('/home')
    const first = router.push('/components/button')
    await vi.advanceTimersByTimeAsync(10)
    const second = router.push('/other')
    await vi.advanceTimersByTimeAsync(1500)
    await Promise.all([first, second])
    expect(router.currentRoute.value.path).toBe('/other')
    expect(['done', 'idle']).toContain(progress.getSnapshot().phase)
    await router.push('/other')
    expect(failures).toEqual([])
    off()
  })

  it('抢占后旧导航的慢预载失败不会误报', async () => {
    vi.spyOn(localeMod, 'ensureExampleDocs').mockImplementationOnce(
      () => new Promise((_resolve, reject) => setTimeout(() => reject(new Error('stale fail')), 500))
    )

    const { router, failures, off } = setup()
    await router.push('/home')
    const stale = router.push('/components/button')
    await vi.advanceTimersByTimeAsync(10)
    const fresh = router.push('/other')
    await vi.advanceTimersByTimeAsync(1000)
    await Promise.all([stale, fresh])
    expect(router.currentRoute.value.path).toBe('/other')
    expect(failures).toEqual([])
    off()
  })

  it('仅 hash 变化（页内锚点）不触发进度条', async () => {
    const { router, progress, off } = setup()
    await router.push('/home')
    await vi.advanceTimersByTimeAsync(500)
    await router.push('/home#section-1')
    await vi.advanceTimersByTimeAsync(500)
    expect(progress.getSnapshot().visible).toBe(false)
    expect(router.currentRoute.value.hash).toBe('#section-1')
    off()
  })

  it('组件文档路由在文档与示例预载完毕后才提交，失败留在当前页', async () => {
    const ensureSpy = vi.spyOn(localeMod, 'ensureExampleDocs')
    let resolveDocs!: () => void
    ensureSpy.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          resolveDocs = resolve
        })
    )

    const { router, progress, failures, off } = setup()
    await router.push('/home')

    const pending = router.push('/components/button')
    await vi.advanceTimersByTimeAsync(300)
    expect(router.currentRoute.value.path).toBe('/home')
    expect(progress.getSnapshot().visible).toBe(true)

    resolveDocs()
    await pending
    expect(ensureSpy).toHaveBeenCalledWith(['button'])
    expect(router.currentRoute.value.path).toBe('/components/button')
    expect(['done', 'idle']).toContain(progress.getSnapshot().phase)
    expect(failures).toEqual([])

    ensureSpy.mockRejectedValueOnce(new Error('doc chunk error'))
    await router.push('/home')
    await vi.advanceTimersByTimeAsync(500)
    await router.push('/components/button')
    expect(router.currentRoute.value.path).toBe('/home')
    expect(progress.getSnapshot().phase).toBe('error')
    expect(failures).toHaveLength(1)

    off()
  })

  it('未知组件 slug 不触发文档预载并在真实 [component].vue 页面渲染 404 NotFound', async () => {
    const ensureSpy = vi.spyOn(localeMod, 'ensureExampleDocs').mockResolvedValue(undefined)
    const { router, failures, off } = setup(ComponentPage)
    await router.push('/home')
    await router.isReady()

    const wrapper = mount(RouterView, { global: { plugins: [createPinia(), router] } })
    await router.push('/components/non-existent')

    expect(ensureSpy).not.toHaveBeenCalled()
    expect(failures).toEqual([])
    expect(router.currentRoute.value.path).toBe('/components/non-existent')
    expect(routeExampleDocs(router.currentRoute.value.path)).toEqual([])
    expect(wrapper.text()).toContain('404')

    wrapper.unmount()
    off()
  })
})
