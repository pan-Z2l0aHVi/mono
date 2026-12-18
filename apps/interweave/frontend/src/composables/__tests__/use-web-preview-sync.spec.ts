// @vitest-environment jsdom
import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vite-plus/test'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import type { LibraryRuntime } from '@/services/library'

import { useWebPreviewSync } from '../use-web-preview-sync'

describe('useWebPreviewSync', () => {
  it('打开抽屉、进入多选或切换路由时关闭预览窗，关闭抽屉时不重复触发', async () => {
    const closeWebPreview = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)

    const runtime = fromPartial<LibraryRuntime>({
      system: {
        closeWebPreview
      }
    })

    const previewOpen = ref(false)
    const detailOpen = ref(false)
    const selectionMode = ref(false)
    const attachWebPreviewSync = useWebPreviewSync

    const Page = defineComponent({
      setup() {
        attachWebPreviewSync({
          closeTriggers: [previewOpen, detailOpen, selectionMode],
          runtime
        })
        return () => h('div', 'library')
      }
    })

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/library', component: Page },
        { path: '/settings', component: defineComponent({ render: () => h('div', 'settings') }) }
      ]
    })

    await router.push('/library')
    await router.isReady()

    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp(defineComponent({ render: () => h(RouterView) }))
    app.use(router)
    app.mount(host)

    try {
      expect(closeWebPreview).not.toHaveBeenCalled()

      previewOpen.value = true
      await nextTick()
      expect(closeWebPreview).toHaveBeenCalledTimes(1)

      previewOpen.value = false
      await nextTick()
      expect(closeWebPreview).toHaveBeenCalledTimes(1)

      detailOpen.value = true
      await nextTick()
      expect(closeWebPreview).toHaveBeenCalledTimes(2)

      selectionMode.value = true
      await nextTick()
      expect(closeWebPreview).toHaveBeenCalledTimes(3)

      await router.push('/settings')
      await nextTick()
      expect(closeWebPreview).toHaveBeenCalledTimes(4)
    } finally {
      app.unmount()
      host.remove()
    }
  })
})
