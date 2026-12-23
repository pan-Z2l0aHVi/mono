import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import ExtensionsPage from '@/pages/extensions/index.vue'
import type { ExtensionsRuntime, ExtensionState } from '@/services/extensions'
import { useExtensionsStore } from '@/stores/extensions'

async function flush() {
  await Promise.resolve()
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await nextTick()
}

let container: HTMLElement | null = null

afterEach(() => {
  container?.remove()
  container = null
})

describe('ExtensionsPage (/extensions)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('renders minimalist extension cards and one placeholder card without search or filters', async () => {
    const items: ExtensionState[] = [
      {
        manifest: {
          schemaVersion: 1,
          id: 'builtin.document-editor',
          name: '文档编辑',
          version: '0.1.0',
          description: '在预览中直接编辑纯文本与 Markdown 文档',
          connectivity: 'offline'
        },
        source: 'builtin',
        enabled: false
      }
    ]
    const setEnabled = vi.fn<(...args: any[]) => any>(async () => {})
    const rt: ExtensionsRuntime = {
      isAvailable: true,
      list: vi.fn<(...args: any[]) => any>(async () => items),
      setEnabled,
      invoke: vi.fn<(...args: any[]) => any>(),
      readResourceText: vi.fn<(...args: any[]) => any>(),
      writeResourceText: vi.fn<(...args: any[]) => any>(),
      onEvent: () => () => {},
      loadModule: vi.fn<(...args: any[]) => any>()
    }

    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(ExtensionsPage) })
    app.use(pinia)
    app.mount(container)
    await flush()

    // 极简页面：无搜索框、无筛选控件
    expect(container.querySelector('input[type="search"]')).toBeNull()
    expect(container.querySelector('web-ui-input')).toBeNull()

    const cards = container.querySelectorAll('[data-extension-card]')
    expect(cards).toHaveLength(1)
    expect(cards[0]!.textContent).toContain('文档编辑')
    expect(cards[0]!.querySelector('[data-extension-source]')?.textContent?.trim()).toBe('内置')
    expect(cards[0]!.querySelector('[data-extension-connectivity]')?.textContent?.trim()).toBe('离线')
    expect(cards[0]!.querySelector('[data-extension-status]')?.textContent?.trim()).toBe('未启用')

    // 1 张虚线占位卡
    expect(container.querySelectorAll('[data-extension-placeholder-card]')).toHaveLength(1)

    // 切换开关触发 setEnabled 并更新状态文案
    const sw = cards[0]!.querySelector('web-ui-switch') as HTMLElement & { checked: boolean }
    sw.checked = true
    sw.dispatchEvent(new Event('change'))
    await flush()

    expect(setEnabled).toHaveBeenCalledWith('builtin.document-editor', true)
    expect(cards[0]!.querySelector('[data-extension-status]')?.textContent?.trim()).toBe('已启用')
    app.unmount()
  })
})
