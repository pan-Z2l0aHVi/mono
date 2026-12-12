// @vitest-environment jsdom
import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vite-plus/test'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import type { LibraryRuntime } from '@/services/library'

import { useWebPreviewSync } from '../useWebPreviewSync'

describe('useWebPreviewSync', () => {
  it('资源焦点切换通知后端、开抽屉与切换路由关闭未 Pin 预览窗、点击空白处不关闭', async () => {
    const notifyWebPreviewFocusedResource = vi.fn<(resourceId: string) => Promise<void>>().mockResolvedValue(undefined)
    const closeWebPreviewIfUnpinned = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)

    const runtime = fromPartial<LibraryRuntime>({
      system: {
        notifyWebPreviewFocusedResource,
        closeWebPreviewIfUnpinned
      }
    })

    const activeResourceId = ref<string | null>('res-1')
    const detailOpen = ref(false)
    const containerRef = ref<HTMLElement | null>(null)
    const attachWebPreviewSync = useWebPreviewSync

    const Page = defineComponent({
      setup() {
        attachWebPreviewSync({
          activeResourceId,
          closeTriggers: [detailOpen],
          containerRef,
          runtime
        })
        return () =>
          h('div', { ref: containerRef }, [
            h('div', { 'data-blank': 'true', tabindex: 0 }, 'blank'),
            h('button', { 'data-resource-id': 'res-2', type: 'button' }, 'row 2')
          ])
      }
    })

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: Page },
        { path: '/other', component: { render: () => h('div', 'other') } }
      ]
    })
    await router.push('/')
    await router.isReady()

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp({
      render: () => h(RouterView)
    })
    app.use(router)
    app.mount(host)
    await nextTick()

    // 1. 点击/聚焦空白处不触发任何通知
    host.querySelector<HTMLElement>('[data-blank]')?.focus()
    await nextTick()
    expect(notifyWebPreviewFocusedResource).not.toHaveBeenCalled()
    expect(closeWebPreviewIfUnpinned).not.toHaveBeenCalled()

    // 2. 聚焦到另一个带 data-resource-id 的列表项触发焦点通知
    host.querySelector<HTMLElement>('[data-resource-id="res-2"]')?.focus()
    await nextTick()
    expect(notifyWebPreviewFocusedResource).toHaveBeenCalledWith('res-2')

    // 3. activeResourceId 变更通知后端
    activeResourceId.value = 'res-3'
    await nextTick()
    expect(notifyWebPreviewFocusedResource).toHaveBeenCalledWith('res-3')

    // 4. 打开详情抽屉关闭未 Pin 预览窗
    detailOpen.value = true
    await nextTick()
    expect(closeWebPreviewIfUnpinned).toHaveBeenCalledTimes(1)

    // 5. 路由离开也关闭未 Pin 预览窗
    await router.push('/other')
    await nextTick()
    expect(closeWebPreviewIfUnpinned).toHaveBeenCalledTimes(2)

    app.unmount()
    host.remove()
  })
})
