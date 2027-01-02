import { toast } from '@greypan/web-ui/components/toast'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { applyLocale } from '@/i18n'
import type { ExtensionEvent, ExtensionsRuntime, ExtensionState } from '@/services/extensions'
import { useExtensionsStore } from '@/stores/extensions'

import codeEditorManifest from '../../../../../extensions/code-editor/manifest.json'
import richTextEditorManifest from '../../../../../extensions/rich-text-editor/manifest.json'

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

function makeRuntime(overrides: Partial<ExtensionsRuntime> = {}): ExtensionsRuntime {
  return {
    isAvailable: true,
    list: vi.fn<(...args: any[]) => any>(async () => []),
    setEnabled: vi.fn<(...args: any[]) => any>(async () => {}),
    installBuiltin: vi.fn<(...args: any[]) => any>(),
    checkUpdates: vi.fn<(...args: any[]) => any>(async () => []),
    updateBuiltin: vi.fn<(...args: any[]) => any>(),
    uninstall: vi.fn<(...args: any[]) => any>(async () => {}),
    chooseExtensionPackages: vi.fn<(...args: any[]) => any>(async () => []),
    importPackage: vi.fn<(...args: any[]) => any>(),
    invoke: vi.fn<(...args: any[]) => any>(),
    readResourceText: vi.fn<(...args: any[]) => any>(),
    writeResourceText: vi.fn<(...args: any[]) => any>(),
    onEvent: () => () => {},
    loadModule: vi.fn<(...args: any[]) => any>(),
    ...overrides
  }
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

  it('renders two-state installed/uninstalled cards with borderless logos, full descriptions, no placeholder card, and no switch', async () => {
    const items: ExtensionState[] = [
      {
        manifest: {
          schemaVersion: 1,
          id: 'builtin.text-editor',
          version: '0.2.0',
          locales: {
            'zh-CN': {
              name: '纯文本编辑',
              description: '在预览中直接编辑纯文本文件，自动保存并支持撤销重做。支持格式：.txt、.text、.log'
            }
          },
          logo: './logo.svg',
          connectivity: 'offline'
        },
        source: 'builtin',
        installed: true,
        enabled: true
      },
      {
        manifest: {
          schemaVersion: 1,
          id: 'builtin.code-editor',
          version: '0.1.0',
          locales: {
            'zh-CN': {
              name: '代码编辑',
              description: '支持语法高亮、行号显示与多种编程语言的在线预览与直接编辑，提供完整的自动保存与撤销体验。'
            }
          },
          logo: './logo.svg',
          connectivity: 'offline'
        },
        source: 'builtin',
        installed: false,
        enabled: false
      }
    ]
    const chooseExtensionPackages = vi.fn<() => Promise<string[]>>(async () => [])
    const importPackage = vi.fn<ExtensionsRuntime['importPackage']>()
    const rt = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => items),
      chooseExtensionPackages,
      importPackage
    })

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

    // 顶栏右侧包含「导入扩展包」按钮（带 prefix icon），取消选择时静默返回
    const successSpy = vi.spyOn(toast, 'success').mockReturnValue('')
    const errorSpy = vi.spyOn(toast, 'error').mockReturnValue('')
    const importBtn = header?.querySelector('[data-import-extension-button]') as HTMLElement | null
    expect(importBtn).not.toBeNull()
    expect(importBtn?.textContent?.trim()).toBe('导入扩展')
    expect(importBtn?.querySelector('web-ui-icon[slot="prefix"]')).not.toBeNull()
    importBtn?.click()
    await flush()
    expect(chooseExtensionPackages).toHaveBeenCalledTimes(1)
    expect(importPackage).not.toHaveBeenCalled()
    expect(successSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()

    // 主内容区禁用浏览器原生右键菜单
    const main = container.querySelector('main')
    const mainCtxEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    main?.dispatchEvent(mainCtxEvent)
    expect(mainCtxEvent.defaultPrevented).toBe(true)

    // 标题与极简约束
    const heading = main?.querySelector('h1')
    expect(heading?.textContent?.trim()).toBe('扩展中心')
    expect(heading?.previousElementSibling).toBeNull()
    expect(container.querySelector('input[type="search"]')).toBeNull()
    expect(container.querySelector('web-ui-input')).toBeNull()

    // 负向断言：无虚线占位卡、无开关、无状态圆点、无图标 ring 边框、无 line-clamp-3 截断
    expect(container.querySelectorAll('[data-extension-placeholder-card]')).toHaveLength(0)
    expect(container.querySelectorAll('web-ui-switch')).toHaveLength(0)
    expect(container.querySelectorAll('[data-extension-status]')).toHaveLength(0)

    const logoWraps = container.querySelectorAll('[data-extension-logo-wrap]')
    expect(logoWraps).toHaveLength(2)
    for (const wrap of logoWraps) {
      expect(wrap.className).not.toContain('ring-1')
    }

    // 已安装区紧凑卡片：仅展示 icon + 名称 + 单行简介 + 右侧操作按钮，移除左下角来源/网络标签
    expect(main?.querySelector('#extensions-installed-heading')?.textContent?.trim()).toBe('已安装')
    const installedCards = container.querySelectorAll('[data-extension-card]')
    expect(installedCards).toHaveLength(1)
    const installedCard = installedCards[0]!
    expect(installedCard.textContent).toContain('纯文本编辑')
    expect(installedCard.className).not.toContain('min-h-[168px]')
    const installedSummary = installedCard.querySelector('[data-extension-summary]')!
    expect(installedSummary.className).toContain('truncate')
    expect(installedCard.querySelector('[data-extension-logo]')?.getAttribute('src')).toBe(
      '/extensions-assets/builtin.text-editor/logo.svg'
    )
    expect(installedCard.querySelector('[data-extension-source]')).toBeNull()
    expect(installedCard.querySelector('[data-extension-connectivity]')).toBeNull()

    const uninstallBtn = installedCard.querySelector('[data-extension-uninstall-button]') as HTMLElement
    expect(uninstallBtn).not.toBeNull()
    expect(uninstallBtn.textContent?.trim()).toBe('卸载')
    expect(uninstallBtn.getAttribute('variant')).toBe('secondary')
    expect(uninstallBtn.className).toContain('--wui-color-danger')

    // 未安装区紧凑卡片
    expect(main?.querySelector('#extensions-available-heading')?.textContent?.trim()).toBe('未安装')
    const availableCards = container.querySelectorAll('[data-extension-available-card]')
    expect(availableCards).toHaveLength(1)
    const availableCard = availableCards[0]!
    expect(availableCard.textContent).toContain('代码编辑')
    expect(availableCard.querySelector('[data-extension-source]')).toBeNull()
    expect(availableCard.querySelector('[data-extension-connectivity]')).toBeNull()
    const availableSummary = availableCard.querySelector('[data-extension-summary]')!
    expect(availableSummary.className).toContain('truncate')
    const installBtn = availableCard.querySelector('[data-extension-install-button]') as HTMLElement
    expect(installBtn).not.toBeNull()
    expect(installBtn.textContent?.trim()).toBe('安装')
    expect(installBtn.getAttribute('variant')).toBe('secondary')
    expect(installBtn.className).toContain('--wui-color-accent')

    // 右键菜单项必须挂载在 slot="context-menu-hidden" 下；仅内置已安装扩展显示「更新」
    installedCard.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    await flush()
    const ctxMenu = container.querySelector('[data-extension-context-menu]')
    expect(ctxMenu?.querySelector(':scope > [slot="context-menu-hidden"]')).not.toBeNull()
    expect(ctxMenu?.querySelector('[data-extension-action="update"] web-ui-icon[slot="prefix"]')).not.toBeNull()
    expect(ctxMenu?.querySelector('[data-extension-action="export"] web-ui-icon[slot="prefix"]')).not.toBeNull()
    const uninstallItem = ctxMenu?.querySelector('[data-extension-action="uninstall"]') as HTMLElement | null
    expect(uninstallItem?.querySelector('web-ui-icon[slot="prefix"]')).not.toBeNull()
    expect(uninstallItem?.getAttribute('style')).toContain('--wui-color-danger')

    app.unmount()
  })

  it('installs builtin extension with live progress, moves to installed section, and recovers cleanly on error', async () => {
    const listenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
    const uninstalledExt: ExtensionState = {
      manifest: {
        schemaVersion: 1,
        id: 'builtin.text-editor',
        version: '0.2.0',
        locales: { 'zh-CN': { name: '纯文本编辑', description: '纯文本编辑扩展' } },
        logo: './logo.svg',
        connectivity: 'offline'
      },
      source: 'builtin',
      installed: false,
      enabled: false
    }
    const installedExt: ExtensionState = {
      ...uninstalledExt,
      installed: true,
      enabled: true
    }

    let resolveInstall: ((ext: ExtensionState) => void) | null = null
    const installBuiltin = vi
      .fn<ExtensionsRuntime['installBuiltin']>()
      .mockRejectedValueOnce(new Error('EXTENSION_INSTALL_RATE_LIMITED: github api rate limit'))
      .mockImplementationOnce(
        () =>
          new Promise<ExtensionState>(resolve => {
            resolveInstall = resolve
          })
      )

    const rt = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => [uninstalledExt]),
      installBuiltin,
      onEvent: listener => {
        listenerBox.current = listener
        return () => {
          listenerBox.current = null
        }
      }
    })

    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)
    const unbind = store.bindEvents()

    const router = makeTestRouter()
    await router.push('/extensions')
    await router.isReady()

    const successSpy = vi.spyOn(toast, 'success').mockReturnValue('')
    const errorSpy = vi.spyOn(toast, 'error').mockReturnValue('')

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(ExtensionsPage) })
    app.use(pinia)
    app.use(router)
    app.mount(container)
    await flush()

    // 1. 首次安装失败：弹友好错误提示并恢复安装按钮
    const firstBtn = container.querySelector('[data-extension-install-button]') as HTMLElement
    firstBtn.click()
    await flush()
    expect(errorSpy).toHaveBeenCalledWith('安装失败：GitHub Releases 访问频率受限，请稍后重试')
    expect(container.querySelector('[data-extension-install-button]')).not.toBeNull()
    expect(container.querySelector('[data-extension-install-progress]')).toBeNull()

    // 2. 重试安装：显示实时进度条，完成后移入「已安装」并变为「卸载」按钮
    const retryBtn = container.querySelector('[data-extension-install-button]') as HTMLElement
    retryBtn.click()
    await nextTick()
    expect(container.querySelector('[data-extension-install-progress]')).not.toBeNull()

    listenerBox.current?.({
      action: 'install_progress',
      revision: 0,
      payload: { id: 'builtin.text-editor', downloaded: 512 * 1024, total: 1024 * 1024, percent: 50 }
    })
    await nextTick()
    expect(container.querySelector('[data-extension-install-progress]')?.textContent).toContain('0.5 / 1.0 MB')

    resolveInstall!(installedExt)
    await flush()

    expect(successSpy).toHaveBeenCalledWith('已安装「纯文本编辑」')
    expect(container.querySelector('[data-extension-available-card]')).toBeNull()
    const installedCard = container.querySelector('[data-extension-card][data-extension-id="builtin.text-editor"]')
    expect(installedCard).not.toBeNull()
    expect(installedCard?.querySelector('[data-extension-uninstall-button]')?.textContent?.trim()).toBe('卸载')

    unbind()
    app.unmount()
  })

  it('uninstalls builtin and third-party extensions directly without confirmation dialog', async () => {
    const builtinInstalled: ExtensionState = {
      manifest: {
        schemaVersion: 1,
        id: 'builtin.text-editor',
        version: '0.2.0',
        locales: { 'zh-CN': { name: '纯文本编辑', description: '纯文本编辑' } },
        connectivity: 'offline'
      },
      source: 'builtin',
      installed: true,
      enabled: true
    }
    const thirdInstalled: ExtensionState = {
      manifest: {
        schemaVersion: 1,
        id: 'third.demo',
        version: '1.0.0',
        locales: { 'zh-CN': { name: 'Demo 工具', description: '第三方工具' } },
        connectivity: 'offline'
      },
      source: 'third-party',
      installed: true,
      enabled: true
    }
    let backendList: ExtensionState[] = [builtinInstalled, thirdInstalled]

    const uninstallMock = vi.fn<ExtensionsRuntime['uninstall']>(async id => {
      if (id === 'builtin.text-editor') {
        backendList = backendList.map(item =>
          item.manifest.id === id ? { ...item, installed: false, enabled: false } : item
        )
      } else {
        backendList = backendList.filter(item => item.manifest.id !== id)
      }
    })

    const rt = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => backendList.map(i => ({ ...i }))),
      uninstall: uninstallMock
    })

    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)

    const router = makeTestRouter()
    await router.push('/extensions')
    await router.isReady()

    const infoSpy = vi.spyOn(toast, 'info').mockReturnValue('')

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(ExtensionsPage) })
    app.use(pinia)
    app.use(router)
    app.mount(container)
    await flush()

    // 1. 点击卡片「卸载」按钮卸载内置扩展：无确认弹窗，直接回到「未安装」
    const builtinCard = container.querySelector('[data-extension-card][data-extension-id="builtin.text-editor"]')!
    const builtinUninstallBtn = builtinCard.querySelector('[data-extension-uninstall-button]') as HTMLElement
    builtinUninstallBtn.click()
    await flush()

    expect(uninstallMock).toHaveBeenCalledWith('builtin.text-editor')
    expect(container.querySelector('web-ui-dialog[open]')).toBeNull()
    expect(infoSpy).toHaveBeenCalledWith('已卸载「纯文本编辑」')
    expect(container.querySelector('[data-extension-card][data-extension-id="builtin.text-editor"]')).toBeNull()
    expect(
      container.querySelector('[data-extension-available-card][data-extension-id="builtin.text-editor"]')
    ).not.toBeNull()

    // 2. 通过右键菜单「卸载」卸载第三方扩展：无确认弹窗，直接从列表移除
    const thirdCard = container.querySelector('[data-extension-card][data-extension-id="third.demo"]')!
    thirdCard.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 80 })
    )
    await flush()
    const ctxUninstall = container.querySelector('[data-extension-action="uninstall"]') as HTMLElement
    ctxUninstall.click()
    await flush()

    expect(uninstallMock).toHaveBeenCalledWith('third.demo')
    expect(container.querySelector('web-ui-dialog[open]')).toBeNull()
    expect(container.querySelector('[data-extension-id="third.demo"]')).toBeNull()
    const emptyInstalled = container.querySelector('[data-extensions-empty-installed]')
    expect(emptyInstalled?.getAttribute('title')).toBe('暂未安装任何扩展')
    expect(emptyInstalled?.getAttribute('description')).toBe('从下方列表选择安装，或点击右上角「导入扩展」。')

    app.unmount()
  })

  it('shows import-only empty description when neither installed nor available extensions exist', async () => {
    const rt = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => [])
    })
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)

    const router = makeTestRouter()
    await router.push('/extensions')
    await router.isReady()

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(ExtensionsPage) })
    app.use(pinia)
    app.use(router)
    app.mount(container)
    await flush()

    const emptyInstalled = container.querySelector('[data-extensions-empty-installed]')
    expect(emptyInstalled?.getAttribute('title')).toBe('暂未安装任何扩展')
    expect(emptyInstalled?.getAttribute('description')).toBe('点击右上角「导入扩展」。')
    app.unmount()
  })

  it('imports a new third-party zip package, installs it by default, refreshes logo cache, and shows success toast', async () => {
    const newExt: ExtensionState = {
      manifest: {
        schemaVersion: 1,
        id: 'third.markdown-pro',
        version: '1.2.0',
        locales: { 'zh-CN': { name: 'Markdown Pro', description: '第三方增强预览扩展' } },
        logo: './logo.svg',
        connectivity: 'offline'
      },
      source: 'third-party',
      installed: true,
      enabled: true
    }
    const importPackage = vi.fn<ExtensionsRuntime['importPackage']>(async () => ({
      status: 'imported',
      extension: newExt,
      overwritten: false
    }))
    const rt = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => []),
      chooseExtensionPackages: vi.fn<() => Promise<string[]>>(async () => ['/tmp/markdown-pro.zip']),
      importPackage
    })

    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)

    const router = makeTestRouter()
    await router.push('/extensions')
    await router.isReady()

    const successSpy = vi.spyOn(toast, 'success').mockReturnValue('')
    const errorSpy = vi.spyOn(toast, 'error').mockReturnValue('')

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(ExtensionsPage) })
    app.use(pinia)
    app.use(router)
    app.mount(container)
    await flush()

    const importBtn = container.querySelector('[data-import-extension-button]') as HTMLElement
    importBtn.click()
    await flush()

    expect(importPackage).toHaveBeenCalledWith('/tmp/markdown-pro.zip', false, '')
    expect(successSpy).toHaveBeenCalledWith('已导入并安装「Markdown Pro」')
    expect(errorSpy).not.toHaveBeenCalled()

    const importedCard = container.querySelector('[data-extension-card][data-extension-id="third.markdown-pro"]')
    expect(importedCard).not.toBeNull()
    expect(importedCard?.querySelector('[data-extension-source]')).toBeNull()
    expect(importedCard?.querySelector('[data-extension-uninstall-button]')?.textContent?.trim()).toBe('卸载')
    const logoImg = importedCard?.querySelector('[data-extension-logo]') as HTMLImageElement | null
    expect(logoImg?.getAttribute('src')).toMatch(/^\/extensions-assets\/third\.markdown-pro\/logo\.svg\?v=r\d+$/)

    app.unmount()
  })

  it('prompts confirmation dialog on third-party conflict, respects cancel, and overwrites with expectedId on confirm', async () => {
    const existingExt: ExtensionState = {
      manifest: {
        schemaVersion: 1,
        id: 'third.demo',
        version: '1.0.0',
        locales: { 'zh-CN': { name: 'Demo 工具', description: '旧版描述' } },
        connectivity: 'offline'
      },
      source: 'third-party',
      installed: true,
      enabled: true
    }
    const updatedExt: ExtensionState = {
      manifest: {
        schemaVersion: 1,
        id: 'third.demo',
        version: '2.0.0',
        locales: { 'zh-CN': { name: 'Demo 工具', description: '新版描述' } },
        connectivity: 'offline'
      },
      source: 'third-party',
      installed: true,
      enabled: true
    }

    const importPackage = vi
      .fn<ExtensionsRuntime['importPackage']>()
      .mockResolvedValueOnce({
        status: 'conflict',
        existing: existingExt,
        incoming: updatedExt.manifest
      })
      .mockResolvedValueOnce({
        status: 'conflict',
        existing: existingExt,
        incoming: updatedExt.manifest
      })
      .mockResolvedValueOnce({
        status: 'imported',
        extension: updatedExt,
        overwritten: true
      })

    const rt = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => [existingExt]),
      chooseExtensionPackages: vi.fn<() => Promise<string[]>>(async () => ['/tmp/demo-v2.zip']),
      importPackage
    })

    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)
    store.markExtensionDirty('third.demo', true)

    const router = makeTestRouter()
    await router.push('/extensions')
    await router.isReady()

    const successSpy = vi.spyOn(toast, 'success').mockReturnValue('')

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(ExtensionsPage) })
    app.use(pinia)
    app.use(router)
    app.mount(container)
    await flush()

    const importBtn = container.querySelector('[data-import-extension-button]') as HTMLElement

    // 1. 首次导入冲突 -> 弹确认框（含版本与未保存编辑提示） -> 点击取消不覆盖
    importBtn.click()
    await flush()
    const overwriteDialog = container.querySelector('[data-overwrite-extension-dialog]')!
    expect(overwriteDialog.hasAttribute('open')).toBe(true)
    expect(overwriteDialog.textContent).toContain('覆盖已安装的「Demo 工具」？')
    expect(overwriteDialog.textContent).toContain('v1.0.0')
    expect(overwriteDialog.textContent).toContain('v2.0.0')
    expect(overwriteDialog.textContent).toContain('未保存的编辑内容')

    const cancelBtn = overwriteDialog.querySelector('web-ui-button[variant="secondary"]') as HTMLElement
    cancelBtn.click()
    await flush()
    expect(overwriteDialog.hasAttribute('open')).toBe(false)
    expect(importPackage).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-extension-id="third.demo"]')?.textContent).toContain('旧版描述')

    // 2. 再次导入冲突 -> 点击「覆盖并安装」-> 携带 expectedId 覆盖并安装，弹成功 toast
    importBtn.click()
    await flush()
    expect(overwriteDialog.hasAttribute('open')).toBe(true)
    const confirmBtn = overwriteDialog.querySelector('web-ui-button[variant="primary"]') as HTMLElement
    confirmBtn.click()
    await flush()

    expect(importPackage).toHaveBeenLastCalledWith('/tmp/demo-v2.zip', true, 'third.demo')
    expect(overwriteDialog.hasAttribute('open')).toBe(false)
    expect(successSpy).toHaveBeenCalledWith('已覆盖并安装「Demo 工具」')
    const card = container.querySelector('[data-extension-card][data-extension-id="third.demo"]')
    expect(card?.textContent).toContain('新版描述')
    expect(card?.querySelector('[data-extension-uninstall-button]')?.textContent?.trim()).toBe('卸载')

    // 3. 覆盖确认期间 zip 内容变化导致后端返回 TARGET_MISMATCH -> 关闭弹窗并弹友好错误 toast
    const errorSpy = vi.spyOn(toast, 'error').mockReturnValue('')
    importPackage
      .mockResolvedValueOnce({
        status: 'conflict',
        existing: updatedExt,
        incoming: updatedExt.manifest
      })
      .mockRejectedValueOnce(
        new Error('EXTENSION_IMPORT_TARGET_MISMATCH: extension package id changed before overwrite')
      )

    importBtn.click()
    await flush()
    expect(overwriteDialog.hasAttribute('open')).toBe(true)
    confirmBtn.click()
    await flush()
    expect(overwriteDialog.hasAttribute('open')).toBe(false)
    expect(errorSpy).toHaveBeenLastCalledWith('导入失败：待覆盖的扩展包内容已变化，请重新选择导入')

    app.unmount()
  })

  it('shows friendly error toast on builtin collision, invalid package, or unavailable runtime', async () => {
    const importPackage = vi
      .fn<ExtensionsRuntime['importPackage']>()
      .mockRejectedValueOnce(new Error('EXTENSION_IMPORT_BUILTIN_CONFLICT: cannot overwrite builtin extension'))
      .mockRejectedValueOnce(new Error('EXTENSION_IMPORT_INVALID_ZIP: invalid zip'))

    const rt = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => []),
      chooseExtensionPackages: vi.fn<() => Promise<string[]>>(async () => ['/tmp/bad.zip']),
      importPackage
    })

    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)

    const router = makeTestRouter()
    await router.push('/extensions')
    await router.isReady()

    const errorSpy = vi.spyOn(toast, 'error').mockReturnValue('')

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(ExtensionsPage) })
    app.use(pinia)
    app.use(router)
    app.mount(container)
    await flush()

    const importBtn = container.querySelector('[data-import-extension-button]') as HTMLElement

    importBtn.click()
    await flush()
    expect(errorSpy).toHaveBeenLastCalledWith('导入失败：扩展 ID 与内置扩展冲突，无法导入')
    expect(container.querySelector('[data-overwrite-extension-dialog]')?.hasAttribute('open')).toBe(false)

    importBtn.click()
    await flush()
    expect(errorSpy).toHaveBeenLastCalledWith('导入失败：所选文件不是有效的 .zip 扩展包')

    // 非 Wails 环境拦截
    const unavailableChoose = vi.fn<() => Promise<string[]>>()
    store.setRuntimeForTest(
      makeRuntime({
        isAvailable: false,
        chooseExtensionPackages: unavailableChoose
      })
    )
    importBtn.click()
    await flush()
    expect(unavailableChoose).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenLastCalledWith('当前运行环境不支持导入本地扩展包')

    app.unmount()
  })

  it('mock 模式下从「未安装」安装后再直接卸载会回到「未安装」列表而不是彻底消失', async () => {
    let app: ReturnType<typeof createApp> | null = null
    let infoSpy: { mockRestore: () => void } | null = null
    let successSpy: { mockRestore: () => void } | null = null
    try {
      vi.useFakeTimers()
      infoSpy = vi.spyOn(toast, 'info').mockReturnValue('')
      successSpy = vi.spyOn(toast, 'success').mockReturnValue('')
      const pinia = createPinia()
      setActivePinia(pinia)
      const store = useExtensionsStore()
      store.setRuntimeForTest(makeRuntime({ isAvailable: false }))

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
      const installedEbook = container.querySelector('[data-extension-card][data-extension-id="mock.ebook-reader"]')
      expect(installedEbook).not.toBeNull()
      expect(
        container.querySelector('[data-extension-available-card][data-extension-id="mock.ebook-reader"]')
      ).toBeNull()

      // 点击卡片「卸载」按钮直接卸载（无确认弹窗）后回到「未安装」
      const uninstallBtn = installedEbook!.querySelector('[data-extension-uninstall-button]') as HTMLElement
      uninstallBtn.click()
      await nextTick()

      expect(container.querySelector('web-ui-dialog[open]')).toBeNull()
      expect(container.querySelector('[data-extension-card][data-extension-id="mock.ebook-reader"]')).toBeNull()
      expect(
        container.querySelector('[data-extension-available-card][data-extension-id="mock.ebook-reader"]')
      ).not.toBeNull()
    } finally {
      app?.unmount()
      infoSpy?.mockRestore()
      successSpy?.mockRestore()
      vi.useRealTimers()
    }
  })

  it('opens ExtensionDetailDrawer on card click, renders localized manifest text and capabilities, and does not open when clicking action button', async () => {
    const manyFormats = Array.from({ length: 15 }, (_, idx) => `.ext${idx + 1}`)
    const items: ExtensionState[] = [
      {
        manifest: {
          schemaVersion: 1,
          id: 'builtin.code-editor',
          version: '0.1.0',
          locales: {
            'zh-CN': {
              name: '代码编辑',
              summary: '基于 CodeMirror 6 的多语言代码编辑器',
              description: '完整的代码编辑器说明，包含语法高亮、行号与自动保存。'
            },
            en: {
              name: 'Code Editor',
              summary: 'Multi-language code editor powered by CodeMirror 6',
              description: 'Full code editor description with syntax highlighting and auto-save.'
            }
          },
          logo: './logo.svg',
          connectivity: 'offline',
          frontend: {
            preview: {
              entry: 'dist/index.mjs',
              fileExtensions: manyFormats
            }
          }
        },
        source: 'builtin',
        installed: false,
        enabled: false
      }
    ]
    const installBuiltin = vi.fn<ExtensionsRuntime['installBuiltin']>(async () => ({
      ...items[0]!,
      installed: true,
      enabled: true
    }))
    const rt = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => items),
      installBuiltin
    })

    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)

    const router = makeTestRouter()
    await router.push('/extensions')
    await router.isReady()

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(ExtensionsPage) })
    app.use(pinia)
    app.use(router)
    app.mount(container)
    await flush()

    const drawer = container.querySelector('[data-extension-detail-drawer]') as HTMLElement
    expect(drawer).not.toBeNull()
    expect(drawer.hasAttribute('open')).toBe(false)

    // 点击卡片打开详情抽屉
    const card = container.querySelector('[data-extension-available-card]') as HTMLElement
    card.click()
    await flush()

    expect(drawer.hasAttribute('open')).toBe(true)
    expect(drawer.querySelector('[data-extension-detail-name]')?.textContent?.trim()).toBe('代码编辑')
    expect(drawer.querySelector('[data-extension-detail-description]')?.textContent?.trim()).toBe(
      '完整的代码编辑器说明，包含语法高亮、行号与自动保存。'
    )
    expect(drawer.querySelector('[data-extension-detail-row="source"]')?.textContent).toContain('内置')
    expect(drawer.querySelector('[data-extension-detail-row="connectivity"]')?.textContent).toContain('离线')
    expect(drawer.querySelector('[data-extension-detail-row="id"]')?.textContent).toContain('builtin.code-editor')
    expect(drawer.querySelector('.pb-4')).toBeNull()
    expect((drawer.querySelector('[data-extension-detail-info]') as HTMLElement).className).not.toContain('mb-3')

    // 超过 12 种格式默认折叠，点击展开全部可展开
    const formatsWrap = drawer.querySelector('[data-extension-detail-formats]')!
    expect(formatsWrap.querySelectorAll('span')).toHaveLength(12)
    const toggleBtn = drawer.querySelector('[data-extension-detail-toggle-formats]') as HTMLElement
    expect(toggleBtn).not.toBeNull()
    toggleBtn.click()
    await flush()
    expect(formatsWrap.querySelectorAll('span')).toHaveLength(15)

    // 切换宿主语种至 en 后，卡片与抽屉文案实时切换为英文
    await applyLocale('en')
    await flush()
    expect(card.textContent).toContain('Code Editor')
    expect(card.querySelector('[data-extension-summary]')?.textContent?.trim()).toBe(
      'Multi-language code editor powered by CodeMirror 6'
    )
    expect(drawer.querySelector('[data-extension-detail-name]')?.textContent?.trim()).toBe('Code Editor')
    expect(drawer.querySelector('[data-extension-detail-description]')?.textContent?.trim()).toBe(
      'Full code editor description with syntax highlighting and auto-save.'
    )

    // 恢复默认中文语种并关闭抽屉，再验证点击操作按钮不会误打开抽屉
    await applyLocale('zh-CN')
    drawer.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
    await flush()
    expect(drawer.hasAttribute('open')).toBe(false)

    const installBtn = card.querySelector('[data-extension-install-button]') as HTMLElement
    installBtn.click()
    await flush()
    expect(installBuiltin).toHaveBeenCalledWith('builtin.code-editor')
    expect(drawer.hasAttribute('open')).toBe(false)

    app.unmount()
  })

  it('auto-checks updates silently, shows update button on builtin card/drawer only when available, and hides all update entries for third-party', async () => {
    const builtinExt: ExtensionState = {
      manifest: {
        schemaVersion: 1,
        id: 'builtin.text-editor',
        version: '0.1.0',
        locales: { 'zh-CN': { name: '纯文本编辑', summary: '编辑文本', description: '完整说明' } },
        connectivity: 'offline'
      },
      source: 'builtin',
      installed: true,
      enabled: true
    }
    const thirdPartyExt: ExtensionState = {
      manifest: {
        schemaVersion: 1,
        id: 'third.demo',
        version: '1.0.0',
        locales: { 'zh-CN': { name: '三方演示', summary: '三方扩展', description: '本地安装的三方扩展' } },
        connectivity: 'offline'
      },
      source: 'third-party',
      installed: true,
      enabled: true
    }

    const checkUpdates = vi.fn<() => Promise<any[]>>(async () => [
      {
        id: 'builtin.text-editor',
        currentVersion: '0.1.0',
        latestVersion: '0.2.0',
        hasUpdate: true,
        source: 'r2'
      }
    ])
    const updateBuiltin = vi.fn<() => Promise<any>>(async () => ({
      extension: { ...builtinExt, manifest: { ...builtinExt.manifest, version: '0.2.0' } },
      updated: true,
      previousVersion: '0.1.0'
    }))

    const store = useExtensionsStore()
    store.setRuntimeForTest(
      makeRuntime({
        list: vi.fn<() => Promise<ExtensionState[]>>(async () => [builtinExt, thirdPartyExt]),
        checkUpdates,
        updateBuiltin
      })
    )

    const router = makeTestRouter()
    await router.push('/extensions')
    await router.isReady()

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(ExtensionsPage) })
    app.use(router)
    app.mount(container)
    await flush()
    await flush()

    // 挂载时自动静默检查一次
    expect(checkUpdates).toHaveBeenCalledTimes(1)

    const builtinCard = container.querySelector('[data-extension-id="builtin.text-editor"]')!
    const thirdPartyCard = container.querySelector('[data-extension-id="third.demo"]')!

    // 内置扩展有新版本时卡片显示「更新」按钮；三方扩展绝对不显示
    expect(builtinCard.querySelector('[data-extension-update-button]')).not.toBeNull()
    expect(thirdPartyCard.querySelector('[data-extension-update-button]')).toBeNull()

    // 打开内置扩展详情抽屉：显示「更新」按钮
    ;(builtinCard as HTMLElement).click()
    await flush()
    const drawer = container.querySelector('[data-extension-detail-drawer]')!
    expect(drawer.querySelector('[data-extension-detail-update-button]')).not.toBeNull()

    // 打开三方扩展详情抽屉：隐藏「更新」按钮
    ;(thirdPartyCard as HTMLElement).click()
    await flush()
    expect(drawer.querySelector('[data-extension-detail-update-button]')).toBeNull()

    // 右键三方扩展卡片：隐藏「更新」菜单项
    thirdPartyCard.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    await flush()
    expect(container.querySelector('[data-extension-context-menu] [data-extension-action="update"]')).toBeNull()

    // 脏编辑保护：点击「更新」先弹确认框，取消不调用 updateBuiltin
    store.markExtensionDirty('builtin.text-editor', true)
    const updateBtn = builtinCard.querySelector('[data-extension-update-button]') as HTMLElement
    updateBtn.click()
    await flush()
    expect(updateBuiltin).not.toHaveBeenCalled()
    expect(container.querySelector('[data-dirty-update-extension-dialog]')?.hasAttribute('open')).toBe(true)

    // 点击「更新全部」跳过脏扩展并提示汇总
    const infoSpy = vi.spyOn(toast, 'info')
    const updateAllBtn = container.querySelector('[data-update-all-extensions-button]') as HTMLElement
    updateAllBtn.click()
    await flush()
    expect(checkUpdates).toHaveBeenCalledTimes(2)
    expect(updateBuiltin).not.toHaveBeenCalled()
    expect(infoSpy).toHaveBeenCalledWith(expect.stringContaining('1 个因有未保存编辑已跳过'))

    app.unmount()
  })

  it('未安装任何扩展或仅安装第三方扩展时禁用「更新全部」按钮且点击不触发检查更新', async () => {
    const checkUpdates = vi.fn<() => Promise<[]>>(async () => [])
    const store = useExtensionsStore()
    store.setRuntimeForTest(
      makeRuntime({
        list: async () => [
          {
            manifest: {
              schemaVersion: 1,
              id: 'builtin.document-editor',
              version: '0.2.0',
              locales: {
                'zh-CN': {
                  name: '纯文本编辑',
                  summary: '纯文本快速编辑与自动保存',
                  description: '在预览中直接编辑纯文本文件。'
                }
              },
              connectivity: 'offline'
            },
            source: 'builtin',
            installed: false,
            enabled: false
          }
        ],
        checkUpdates
      })
    )

    const router = makeTestRouter()
    await router.push('/extensions')
    await router.isReady()

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(ExtensionsPage) })
    app.use(router)
    app.mount(container)
    await flush()
    try {
      const updateAllBtn = container.querySelector('[data-update-all-extensions-button]') as HTMLButtonElement
      expect(updateAllBtn).not.toBeNull()
      expect(updateAllBtn.disabled || updateAllBtn.hasAttribute('disabled')).toBe(true)

      updateAllBtn.click()
      await flush()
      expect(checkUpdates).not.toHaveBeenCalled()

      // 仅安装第三方扩展时同样禁用
      store.items = [
        {
          manifest: {
            schemaVersion: 1,
            id: 'third.sample',
            version: '1.0.0',
            locales: { en: { name: 'Third Sample', summary: 'Sample summary', description: 'Sample description' } },
            connectivity: 'offline'
          },
          source: 'third-party',
          installed: true,
          enabled: true
        }
      ]
      await flush()
      expect(updateAllBtn.disabled || updateAllBtn.hasAttribute('disabled')).toBe(true)

      // 安装内置扩展后恢复可用
      store.items = [
        {
          ...store.items[0]!,
          manifest: { ...store.items[0]!.manifest, id: 'builtin.document-editor' },
          source: 'builtin',
          installed: true
        }
      ]
      await flush()
      expect(updateAllBtn.disabled || updateAllBtn.hasAttribute('disabled')).toBe(false)
    } finally {
      app.unmount()
    }
  })

  it('shows extension size on card and detail drawer, does not inject local focus-ring override class, and imports multiple zips', async () => {
    const extA: ExtensionState = {
      manifest: {
        schemaVersion: 1,
        id: 'builtin.code-editor',
        version: '0.1.0',
        locales: { 'zh-CN': { name: '代码编辑', summary: '代码编辑器', description: '代码编辑器说明' } },
        connectivity: 'offline'
      },
      source: 'builtin',
      installed: false,
      enabled: false,
      sizeBytes: 405 * 1024
    }
    const importPackage = vi.fn<ExtensionsRuntime['importPackage']>(async zipPath => ({
      status: 'imported',
      overwritten: false,
      extension: {
        manifest: {
          schemaVersion: 1,
          id: zipPath.includes('a.zip') ? 'test.a' : 'test.b',
          version: '0.1.0',
          locales: { 'zh-CN': { name: zipPath.includes('a.zip') ? '测试 A' : '测试 B', description: 'desc' } },
          connectivity: 'offline'
        },
        source: 'third-party',
        installed: true,
        enabled: true,
        sizeBytes: 12 * 1024
      }
    }))
    const chooseExtensionPackages = vi.fn<() => Promise<string[]>>(async () => ['/tmp/a.zip', '/tmp/b.zip'])

    const store = useExtensionsStore()
    store.setRuntimeForTest(
      makeRuntime({
        list: vi.fn<() => Promise<ExtensionState[]>>(async () => [extA]),
        chooseExtensionPackages,
        importPackage
      })
    )

    const router = makeTestRouter()
    await router.push('/extensions')
    await router.isReady()

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(ExtensionsPage) })
    app.use(router)
    app.mount(container)
    await flush()

    const card = container.querySelector('[data-extension-id="builtin.code-editor"]') as HTMLElement
    const sizeEl = card.querySelector('[data-extension-size]') as HTMLElement
    expect(sizeEl).not.toBeNull()
    expect(sizeEl.className).toContain('text-[12px]')
    expect(sizeEl.textContent?.trim()).toBe('405 KB')

    // 鼠标点击打开抽屉并关闭：焦点环抑制交由 @greypan/web-ui 全局 pointer-focus 统一处理，页面不注入私有覆盖类
    card.click()
    await flush()
    expect(card.className).not.toContain('focus-visible:outline-none!')
    const drawer = container.querySelector('[data-extension-detail-drawer]')!
    expect(drawer.querySelector('[data-extension-detail-row="size"]')?.textContent).toContain('405 KB')
    drawer.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
    await flush()
    expect(drawer.getAttribute('open')).toBeNull()

    // 键盘 Enter 仍可正常打开抽屉
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flush()
    expect(drawer.querySelector('[data-extension-detail-row="size"]')?.textContent).toContain('405 KB')

    // 多选导入两个 zip
    const successSpy = vi.spyOn(toast, 'success')
    const importBtn = container.querySelector('[data-import-extension-button]') as HTMLElement
    importBtn.click()
    await flush()
    await flush()
    expect(chooseExtensionPackages).toHaveBeenCalledTimes(1)
    expect(importPackage).toHaveBeenCalledTimes(2)
    expect(successSpy).toHaveBeenCalledWith(expect.stringContaining('已导入 2 个'))

    app.unmount()
  })

  it('内置扩展清单文案不含底层框架实现细节且中英文简介精炼', () => {
    const forbidden = /lexical|codemirror|web component|gfm/i
    for (const manifest of [codeEditorManifest, richTextEditorManifest]) {
      for (const text of [
        manifest.locales['zh-CN'].summary,
        manifest.locales['zh-CN'].description,
        manifest.locales.en.summary,
        manifest.locales.en.description
      ]) {
        expect(text.trim().length).toBeGreaterThan(0)
        expect(text).not.toMatch(forbidden)
      }
    }
  })
})
