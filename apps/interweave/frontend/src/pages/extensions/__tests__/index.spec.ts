import { toast } from '@greypan/web-ui/components/toast'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import type { ExtensionsRuntime, ExtensionState } from '@/services/extensions'
import { useExtensionsStore } from '@/stores/extensions'

const { mockCanGoBack, mockCanGoForward } = vi.hoisted(() => ({
  mockCanGoBack: { value: false },
  mockCanGoForward: { value: false }
}))

vi.mock('@/composables/use-history-nav', async () => {
  const { ref: vueRef } = await import('vue')
  const backRef = vueRef(false)
  const forwardRef = vueRef(false)
  Object.defineProperty(mockCanGoBack, 'value', {
    get: () => backRef.value,
    set: (v: boolean) => {
      backRef.value = v
    }
  })
  Object.defineProperty(mockCanGoForward, 'value', {
    get: () => forwardRef.value,
    set: (v: boolean) => {
      forwardRef.value = v
    }
  })
  return {
    canGoBack: backRef,
    canGoForward: forwardRef
  }
})

import ExtensionsPage from '@/pages/extensions/index.vue'

async function flush() {
  await Promise.resolve()
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await nextTick()
}

function makeTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/extensions', component: ExtensionsPage }
    ]
  })
}

let container: HTMLElement | null = null

afterEach(() => {
  container?.remove()
  container = null
  mockCanGoBack.value = false
  mockCanGoForward.value = false
  vi.restoreAllMocks()
})

describe('ExtensionsPage (/extensions)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    if (typeof HTMLDialogElement !== 'undefined') {
      if (!HTMLDialogElement.prototype.showModal) {
        HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
          this.setAttribute('open', '')
        }
      }
      if (!HTMLDialogElement.prototype.close) {
        HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
          this.removeAttribute('open')
        }
      }
    }
  })

  it('renders header PageHistoryNav, large title with extension icon, minimalist cards, and placeholder card', async () => {
    const items: ExtensionState[] = [
      {
        manifest: {
          schemaVersion: 1,
          id: 'builtin.document-editor',
          name: '纯文本编辑',
          version: '0.2.0',
          description: '在预览中直接编辑纯文本文件，自动保存并支持撤销重做。支持格式：.txt、.text、.log',
          logo: './logo.svg',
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

    const router = makeTestRouter()
    await router.push('/extensions')
    await router.isReady()
    const backSpy = vi.spyOn(router, 'back').mockImplementation(() => {})
    const forwardSpy = vi.spyOn(router, 'forward').mockImplementation(() => {})

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(ExtensionsPage) })
    app.use(pinia)
    app.use(router)
    app.mount(container)
    await flush()

    // 顶栏包含同级底层 data-window-drag 与页面前进/后退导航
    const header = container.querySelector('header[slot="header"]')
    expect(header).not.toBeNull()
    expect(header?.querySelector(':scope > [data-window-drag]')).not.toBeNull()
    const navGroup = header?.querySelector('web-ui-button-group[aria-label="页面导航"]')
    expect(navGroup).not.toBeNull()

    const backBtn = navGroup?.querySelector('web-ui-button[aria-label="后退"]') as HTMLElement
    const forwardBtn = navGroup?.querySelector('web-ui-button[aria-label="前进"]') as HTMLElement
    expect(backBtn.hasAttribute('disabled')).toBe(true)
    expect(forwardBtn.hasAttribute('disabled')).toBe(true)

    mockCanGoBack.value = true
    mockCanGoForward.value = true
    await flush()
    expect(backBtn.hasAttribute('disabled')).toBe(false)
    expect(forwardBtn.hasAttribute('disabled')).toBe(false)
    backBtn.click()
    forwardBtn.click()
    expect(backSpy).toHaveBeenCalledTimes(1)
    expect(forwardSpy).toHaveBeenCalledTimes(1)

    // 顶栏右侧包含「导入扩展包」按钮（带 prefix icon），点击弹出提示
    const toastSpy = vi.spyOn(toast, 'info').mockReturnValue('')
    try {
      const importBtn = header?.querySelector('[data-import-extension-button]') as HTMLElement | null
      expect(importBtn).not.toBeNull()
      expect(importBtn?.textContent?.trim()).toBe('导入扩展包')
      expect(importBtn?.querySelector('web-ui-icon[slot="prefix"]')).not.toBeNull()
      importBtn?.click()
      expect(toastSpy).toHaveBeenCalledTimes(1)
    } finally {
      toastSpy.mockRestore()
    }

    // 右键菜单项必须挂载在 slot="context-menu-hidden" 下（避免平铺在文档流中）
    const ctxMenu = container.querySelector('[data-extension-context-menu]')
    expect(ctxMenu).not.toBeNull()
    expect(ctxMenu?.querySelector(':scope > [slot="context-menu-hidden"]')).not.toBeNull()
    expect(ctxMenu?.querySelector('[data-extension-action="update"] web-ui-icon[slot="prefix"]')).not.toBeNull()
    expect(ctxMenu?.querySelector('[data-extension-action="export"] web-ui-icon[slot="prefix"]')).not.toBeNull()
    const uninstallItem = ctxMenu?.querySelector('[data-extension-action="uninstall"]') as HTMLElement | null
    expect(uninstallItem?.querySelector('web-ui-icon[slot="prefix"]')).not.toBeNull()
    expect(uninstallItem?.getAttribute('style')).toContain('--wui-color-danger')

    const cards = container.querySelectorAll('[data-extension-card]')
    cards[0]!.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 100 })
    )
    await flush()
    uninstallItem?.click()
    await flush()
    const confirmDialog = container.querySelector('web-ui-dialog')
    expect(confirmDialog?.hasAttribute('open')).toBe(true)
    expect(confirmDialog?.textContent).toContain('卸载「纯文本编辑」？')

    // 主内容区禁用浏览器原生右键菜单
    const main = container.querySelector('main')
    const mainCtxEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    main?.dispatchEvent(mainCtxEvent)
    expect(mainCtxEvent.defaultPrevented).toBe(true)

    // 主内容区顶部仅保留大字标题（已移除标题 icon）
    const heading = main?.querySelector('h1')
    expect(heading?.textContent?.trim()).toBe('扩展中心')
    expect(heading?.previousElementSibling).toBeNull()

    // 极简页面：无搜索框、无筛选控件
    expect(container.querySelector('input[type="search"]')).toBeNull()
    expect(container.querySelector('web-ui-input')).toBeNull()

    expect(cards).toHaveLength(1)
    expect(cards[0]!.textContent).toContain('纯文本编辑')
    const logoImg = cards[0]!.querySelector('[data-extension-logo]') as HTMLImageElement | null
    expect(logoImg).not.toBeNull()
    expect(logoImg?.getAttribute('src')).toBe('/extensions-assets/builtin.document-editor/logo.svg')
    expect(cards[0]!.querySelector('[data-extension-source]')?.textContent?.trim()).toBe('内置')
    expect(cards[0]!.querySelector('[data-extension-connectivity]')?.textContent?.trim()).toBe('离线')
    expect(cards[0]!.querySelector('[data-extension-status]')?.getAttribute('aria-label')).toBe('未启用')

    // 1 张虚线占位卡
    expect(container.querySelectorAll('[data-extension-placeholder-card]')).toHaveLength(1)

    // 已安装 / 未安装 小标题（真实扩展模式下不展示 mock 未安装卡片）
    expect(main?.querySelector('#extensions-installed-heading')?.textContent?.trim()).toBe('已安装')
    expect(main?.querySelector('#extensions-available-heading')?.textContent?.trim()).toBe('未安装')
    expect(container.querySelectorAll('[data-extension-available-card]')).toHaveLength(0)

    // 切换开关触发 setEnabled 并更新状态文案
    const sw = cards[0]!.querySelector('web-ui-switch') as HTMLElement & { checked: boolean }
    sw.checked = true
    sw.dispatchEvent(new Event('change'))
    await flush()

    expect(setEnabled).toHaveBeenCalledWith('builtin.document-editor', true)
    expect(cards[0]!.querySelector('[data-extension-status]')?.getAttribute('aria-label')).toBe('已启用')
    app.unmount()
  })

  it('mock 模式下从「未安装」安装后再卸载会回到「未安装」列表而不是彻底消失', async () => {
    let app: ReturnType<typeof createApp> | null = null
    let toastSpy: { mockRestore: () => void } | null = null
    try {
      vi.useFakeTimers()
      toastSpy = vi.spyOn(toast, 'info').mockReturnValue('')
      const pinia = createPinia()
      setActivePinia(pinia)
      const store = useExtensionsStore()
      store.setRuntimeForTest({
        isAvailable: true,
        list: vi.fn<(...args: any[]) => any>(async () => []),
        setEnabled: vi.fn<(...args: any[]) => any>(async () => {}),
        invoke: vi.fn<(...args: any[]) => any>(),
        readResourceText: vi.fn<(...args: any[]) => any>(),
        writeResourceText: vi.fn<(...args: any[]) => any>(),
        onEvent: () => () => {},
        loadModule: vi.fn<(...args: any[]) => any>()
      })

      const router = makeTestRouter()
      await router.push('/extensions')
      await router.isReady()

      container = document.createElement('div')
      document.body.appendChild(container)
      app = createApp({ render: () => h(ExtensionsPage) })
      app.use(pinia)
      app.use(router)
      app.mount(container)
      await nextTick()
      await vi.advanceTimersByTimeAsync(0)
      await nextTick()

      const ebookCard = container.querySelector(
        '[data-extension-available-card][data-extension-id="mock.ebook-reader"]'
      )
      expect(ebookCard).not.toBeNull()
      const installBtn = ebookCard!.querySelector('[data-extension-install-button]') as HTMLElement
      installBtn.click()
      await vi.advanceTimersByTimeAsync(2000)
      await nextTick()

      // 安装完成后进入「已安装」，「未安装」减少 1 张
      expect(container.querySelector('[data-extension-card][data-extension-id="mock.ebook-reader"]')).not.toBeNull()
      expect(
        container.querySelector('[data-extension-available-card][data-extension-id="mock.ebook-reader"]')
      ).toBeNull()

      // 右键卸载确认后回到「未安装」
      const installedEbook = container.querySelector('[data-extension-card][data-extension-id="mock.ebook-reader"]')!
      installedEbook.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 80 })
      )
      await nextTick()
      const uninstallItem = container.querySelector('[data-extension-action="uninstall"]') as HTMLElement
      uninstallItem.click()
      await nextTick()
      const confirmBtn = container.querySelector('web-ui-dialog web-ui-button[variant="danger"]') as HTMLElement
      confirmBtn.click()
      await nextTick()

      expect(container.querySelector('[data-extension-card][data-extension-id="mock.ebook-reader"]')).toBeNull()
      expect(
        container.querySelector('[data-extension-available-card][data-extension-id="mock.ebook-reader"]')
      ).not.toBeNull()
    } finally {
      app?.unmount()
      toastSpy?.mockRestore()
      vi.useRealTimers()
    }
  })
})
