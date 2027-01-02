// @vitest-environment jsdom

import '@greypan/web-ui'

import type {
  WebUiCollapse,
  WebUiDialog,
  WebUiInputNumber,
  WebUiRadio,
  WebUiSegmented,
  WebUiSelect,
  WebUiSlider,
  WebUiSwitch,
  WebUiTooltip,
  WebUiButton
} from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import type {
  McpSettingsLibrarySubPage as LibrarySubPage,
  McpSettingsTab as SettingsTab
} from '@/composables/use-mcp-ui-filter-sync'
import { applyLocale } from '@/i18n'
import type { ExtensionsRuntime, ExtensionState } from '@/services/extensions'
import type * as LibraryModule from '@/services/library'
import { useExtensionsStore } from '@/stores/extensions'
import { useSettingsStore } from '@/stores/settings'

import SettingsDialog from '../index.vue'

const writeClipboardText = vi.hoisted(() => vi.fn<(text: string) => Promise<void>>(async () => {}))

vi.mock('@/services/library', async importOriginal => {
  const actual = await importOriginal<typeof LibraryModule>()
  return {
    ...actual,
    createLibraryRuntime: () => ({
      ...actual.createLibraryRuntime(),
      system: {
        ...actual.createLibraryRuntime().system,
        writeClipboardText
      }
    })
  }
})

function mountDialog(onUpdateOpen: (value: boolean) => void) {
  const host = document.createElement('div')
  document.body.append(host)
  const tab = ref<SettingsTab>('general')
  const librarySubPage = ref<LibrarySubPage>('root')
  const libraryExtensionId = ref('')
  const app = createApp({
    render: () =>
      h(SettingsDialog, {
        open: true,
        tab: tab.value,
        librarySubPage: librarySubPage.value,
        libraryExtensionId: libraryExtensionId.value,
        'onUpdate:open': onUpdateOpen,
        'onUpdate:tab': (next: SettingsTab) => {
          tab.value = next
        },
        'onUpdate:librarySubPage': (next: LibrarySubPage) => {
          librarySubPage.value = next
        },
        'onUpdate:libraryExtensionId': (next: string) => {
          libraryExtensionId.value = next
        }
      })
  })
  app.mount(host)
  return {
    host,
    tab,
    librarySubPage,
    libraryExtensionId,
    close: () => {
      app.unmount()
      host.remove()
    }
  }
}

function dialogElement(host: HTMLElement) {
  const element = host.querySelector('web-ui-dialog')
  if (!element) throw new Error('web-ui-dialog was not rendered')
  return element as WebUiDialog
}

function buttonByLabel(host: HTMLElement, label: string) {
  const button = host.querySelector<WebUiButton>(`web-ui-button[aria-label="${label}"]`)
  if (!button) throw new Error(`button ${label} was not rendered`)
  return button
}

/*
 * 关闭**接线**由后面两条覆盖——合成的受控关闭请求，以及 shadow 内 button 点击派发的
 * `open-change`（组件把两条用户关闭入口收在 `_closeFromUser` 一处，controlled 下都只派发
 * 关闭请求，宿主因此仍拿到同一条 `update:open(false)`）。button 本身点不点得动归 web-ui 自己测。
 */
function segmentedByLabel(host: HTMLElement, label: string) {
  const element = host.querySelector<WebUiSegmented>(`web-ui-segmented[aria-label="${label}"]`)
  if (!element) throw new Error(`segmented ${label} was not rendered`)
  return element
}

/*
 * value 走 property 而非 attribute：web-ui-segmented-trigger 的 value 没有 reflect，
 * 属性不会回写进 DOM，getAttribute 只会读到 null。测试和宿主读的是同一个 property。
 */
function triggerValues(segmented: WebUiSegmented) {
  return [...segmented.querySelectorAll<WebUiRadio>('web-ui-segmented-trigger')].map(trigger => trigger.value)
}

/**
 * 模拟用户点中某个 trigger。
 *
 * 真实路径是 trigger 的 click 冒泡到 segmented，由 group controller 先写 value、再派一次
 * change（segmented/index.ts 的 setItemSelected → dispatchValueChange）。宿主依赖的正是这个
 * 顺序：change 到达时 currentTarget.value 已经是新值。jsdom 里 click 不会走 controller，
 * 所以这里照组件契约把两段都做出来——组件自身的 jsdom 行为由 web-ui 自己的测试负责，
 * 这里要守的是宿主那一半：「change 到达后把新值回写」。
 */
function selectTrigger(segmented: WebUiSegmented, value: string) {
  const trigger = [...segmented.querySelectorAll<WebUiRadio>('web-ui-segmented-trigger')].find(
    item => item.value === value
  )
  if (!trigger) throw new Error(`trigger ${value} was not rendered`)
  trigger.click()
  segmented.value = value
  segmented.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
}

describe('SettingsDialog', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    writeClipboardText.mockReset()
    writeClipboardText.mockResolvedValue()
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      media: '',
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false
    }))
  })

  afterEach(async () => {
    vi.unstubAllGlobals()
    await applyLocale('zh-CN')
  })

  it('纯受控模式下由宿主驱动 tab 与 librarySubPage，用户切 Tab 时同步派发 update:tab 与重置子页', async () => {
    const open = ref(true)
    const tab = ref<SettingsTab>('library')
    const librarySubPage = ref<LibrarySubPage>('sync')
    const onUpdateTab = vi.fn<(next: SettingsTab) => void>(next => {
      tab.value = next
    })
    const onUpdateSubPage = vi.fn<(next: LibrarySubPage) => void>(next => {
      librarySubPage.value = next
    })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () =>
        h(SettingsDialog, {
          open: open.value,
          tab: tab.value,
          librarySubPage: librarySubPage.value,
          'onUpdate:tab': onUpdateTab,
          'onUpdate:librarySubPage': onUpdateSubPage
        })
    })
    app.mount(host)
    try {
      await nextTick()
      expect(segmentedByLabel(host, '设置分区').value).toBe('library')
      expect(host.querySelector('[data-settings-library-subpage]')).not.toBeNull()
      expect(onUpdateTab).not.toHaveBeenCalled()
      expect(onUpdateSubPage).not.toHaveBeenCalled()

      // 关闭并重新打开不篡改宿主传入的 tab/librarySubPage（重置职责归宿主）
      open.value = false
      await nextTick()
      open.value = true
      await nextTick()
      expect(segmentedByLabel(host, '设置分区').value).toBe('library')
      expect(host.querySelector('[data-settings-library-subpage]')).not.toBeNull()
      expect(onUpdateTab).not.toHaveBeenCalled()
      expect(onUpdateSubPage).not.toHaveBeenCalled()

      // 用户手动切换 Tab 时同时派发 update:tab 与 update:librarySubPage('root')
      selectTrigger(segmentedByLabel(host, '设置分区'), 'appearance')
      await nextTick()
      expect(onUpdateTab).toHaveBeenCalledWith('appearance')
      expect(onUpdateSubPage).toHaveBeenCalledWith('root')
      expect(segmentedByLabel(host, '设置分区').value).toBe('appearance')
      expect(librarySubPage.value).toBe('root')
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('header 关闭交给组件的 closable，宿主不另画一套关闭入口', async () => {
    const mounted = mountDialog(() => {})

    try {
      await nextTick()

      expect(dialogElement(mounted.host).ariaDialogLabel).toBe('设置')
      expect(mounted.host.querySelector('h2')?.textContent).toBe('设置')
      expect(dialogElement(mounted.host).closable).toBe(true)
      // 宿主不自绘 header 关闭 button，也没有 footer「关闭」——标题行那一枚由 web-ui-dialog
      // 自己渲染（在其 shadow 内），宿主拿不到那个节点。
      expect(() => buttonByLabel(mounted.host, '关闭设置')).toThrow('button 关闭设置 was not rendered')
      expect(mounted.host.querySelector('[slot="footer"]')).toBeNull()
    } finally {
      mounted.close()
    }
  })

  /*
   * 结构守卫：「设置分区」位于默认内容区顶部固定区，不放进 header slot（Segmented 位于弹窗主体顶部，与主滚动区同构排布。
   * 也不放进下方滚动视口内。按住时胶囊会横向越出 track 9px，保持在滚动容器之外才不会被裁切。
   */
  it('设置分区位于内容区固定顶部且独立于滚动视口，header 仅承载标题', async () => {
    const mounted = mountDialog(() => {})

    try {
      await nextTick()
      const dialog = dialogElement(mounted.host)
      const titleChrome = mounted.host.querySelector('[slot="header"]')
      const segmented = segmentedByLabel(mounted.host, '设置分区')

      expect(titleChrome, 'header slot 应渲染标题 chrome').toBeTruthy()
      expect(titleChrome?.contains(segmented), '设置分区不应混入 header slot').toBe(false)

      const body = dialog.querySelector(':scope > div:not([slot])')
      const scrollHost = body?.querySelector('.overflow-y-auto')
      expect(body, '内容区应是 dialog 的直系子节点').toBeTruthy()
      expect(body?.contains(segmented), '设置分区应落在内容区顶部').toBe(true)
      expect(scrollHost, '下方内容区应挂载独立滚动宿主').toBeTruthy()
      expect(scrollHost?.contains(segmented), '设置分区不应落在滚动宿主内').toBe(false)
    } finally {
      mounted.close()
    }
  })

  it('默认落在通用分区，MCP 详细设置折叠在 web-ui-collapse 中，仅开启开关后展开', async () => {
    const mounted = mountDialog(() => {})
    const settings = useSettingsStore()
    const setMCPEnabled = vi.spyOn(settings, 'setMCPEnabled').mockResolvedValue()

    try {
      await nextTick()

      const general = segmentedByLabel(mounted.host, '设置分区')
      expect(general.value).toBe('general')
      expect(triggerValues(general)).toEqual(['general', 'appearance', 'library'])

      const toggle = mounted.host.querySelector<WebUiSwitch>('web-ui-switch[aria-label="启用 MCP 服务"]')
      if (!toggle) throw new Error('启用 MCP 服务开关未渲染')
      expect(toggle.disabled).toBe(false)
      expect(toggle.checked).toBe(false)
      expect(mounted.host.textContent).toContain('启用 MCP 服务')
      expect(mounted.host.textContent).not.toContain('开发者选项')

      const collapse = mounted.host.querySelector<WebUiCollapse>('web-ui-collapse')
      if (!collapse) throw new Error('MCP 折叠面板未渲染')
      expect(collapse.open).toBe(false)
      expect(collapse.querySelector('web-ui-input-number[aria-label="MCP 端口"]')).toBeTruthy()

      const mcpHelpButton = buttonByLabel(mounted.host, '启用 MCP 服务说明')
      const tooltip = mcpHelpButton.closest<WebUiTooltip>('web-ui-tooltip')
      expect(tooltip?.content).toBe('允许外部 AI 客户端通过本地 MCP 协议连接本 APP。仅建议在受信任的环境开启')

      toggle.checked = true
      toggle.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      expect(setMCPEnabled).toHaveBeenCalledWith(true)

      settings.applySnapshot({ ...settings.snapshot, mcpEnabled: true })
      await nextTick()
      expect(collapse.open).toBe(true)
    } finally {
      mounted.close()
    }
  })

  it('常规分区底部提供「恢复默认」按钮，点击后调用 resetSettings 并回写默认快照', async () => {
    const mounted = mountDialog(() => {})
    const settings = useSettingsStore()
    settings.applySnapshot({
      ...settings.snapshot,
      locale: 'en',
      resolvedLocale: 'en',
      minimizeToTrayOnClose: true,
      autoLaunch: true,
      autoCheckUpdates: true,
      mcpEnabled: true,
      mcpPort: 39000
    })
    const resetSettings = vi.spyOn(settings, 'resetSettings').mockImplementation(async sections => {
      if (!sections?.includes('general')) return
      settings.applySnapshot({
        ...settings.snapshot,
        locale: 'system',
        resolvedLocale: 'zh-CN',
        minimizeToTrayOnClose: false,
        autoLaunch: false,
        autoCheckUpdates: false,
        mcpEnabled: false,
        mcpPort: 38416
      })
    })

    try {
      await nextTick()
      expect(mounted.host.querySelector('[data-settings-reset-section="appearance"]')).toBeNull()
      const panel = dialogElement(mounted.host).querySelector('.overflow-y-auto .flex.min-h-full.flex-col > div')
      const button = panel?.querySelector<HTMLElement>('web-ui-button[data-settings-reset-section="general"]')
      if (!button || !panel) throw new Error('常规分区「恢复默认」按钮未渲染')
      expect(button.getAttribute('variant')).toBe('ghost')
      expect(button.hasAttribute('full')).toBe(false)
      expect(button.textContent?.trim()).toBe('恢复默认')
      expect(button).toBe(panel.lastElementChild)
      expect(button.querySelector('web-ui-icon[slot="suffix"]')).not.toBeNull()
      expect(button.className).toContain('--wui-button-color:var(--wui-color-text-secondary)')
      expect(button.className).toContain('self-start')

      const localeSelect = mounted.host.querySelector<WebUiSelect>('web-ui-select[aria-label="语言"]')
      const autoLaunchSwitch = mounted.host.querySelector<WebUiSwitch>('web-ui-switch[aria-label="开机自启"]')
      if (!localeSelect || !autoLaunchSwitch) throw new Error('常规分区控件未渲染')
      expect(localeSelect.value).toBe('en')
      expect(autoLaunchSwitch.checked).toBe(true)

      button.click()
      await nextTick()

      expect(resetSettings).toHaveBeenCalledWith(['general'])
      expect(localeSelect.value).toBe('system')
      expect(autoLaunchSwitch.checked).toBe(false)
    } finally {
      mounted.close()
    }
  })

  it('外观分区底部提供「恢复默认」按钮，点击后调用 resetSettings 并回写默认快照', async () => {
    const mounted = mountDialog(() => {})
    const settings = useSettingsStore()
    settings.applySnapshot({
      ...settings.snapshot,
      appearance: 'dark',
      accent: '#ffbe00',
      reducedMotion: true,
      videoThumbnailRandomFrame: true,
      zoom: 120,
      uiFontSize: 18,
      codeFontSize: 16
    })
    const resetSettings = vi.spyOn(settings, 'resetSettings').mockImplementation(async sections => {
      if (!sections?.includes('appearance')) return
      settings.applySnapshot({
        ...settings.snapshot,
        appearance: 'system',
        accent: '#0088fe',
        reducedMotion: false,
        videoThumbnailRandomFrame: false,
        zoom: 100,
        uiFontSize: 14,
        codeFontSize: 12
      })
    })

    try {
      await nextTick()
      selectTrigger(segmentedByLabel(mounted.host, '设置分区'), 'appearance')
      await nextTick()

      expect(mounted.host.querySelector('[data-settings-reset-section="general"]')).toBeNull()
      const panel = dialogElement(mounted.host).querySelector('.overflow-y-auto .flex.min-h-full.flex-col > div')
      const button = panel?.querySelector<HTMLElement>('web-ui-button[data-settings-reset-section="appearance"]')
      if (!button || !panel) throw new Error('外观分区「恢复默认」按钮未渲染')
      expect(button.getAttribute('variant')).toBe('ghost')
      expect(button.hasAttribute('full')).toBe(false)
      expect(button.textContent?.trim()).toBe('恢复默认')
      expect(button).toBe(panel.lastElementChild)
      expect(button.querySelector('web-ui-icon[slot="suffix"]')).not.toBeNull()
      expect(button.className).toContain('--wui-button-color:var(--wui-color-text-secondary)')
      expect(button.className).toContain('self-start')

      const captions = [...panel.querySelectorAll(':scope > p')].map(node => node.textContent?.trim())
      expect(captions).toEqual(['显示', '资源', '无障碍'])
      const resourceCaption = [...panel.querySelectorAll(':scope > p')].find(
        node => node.textContent?.trim() === '资源'
      )
      const resourceGroup = resourceCaption?.nextElementSibling
      expect(resourceGroup?.textContent).toContain('文字大小')
      expect(resourceGroup?.textContent).toContain('代码大小')
      expect(resourceGroup?.textContent).toContain('视频缩略图随机截帧')

      const reducedMotionSwitch = mounted.host.querySelector<WebUiSwitch>('web-ui-switch[aria-label="减少动画"]')
      const zoomSlider = mounted.host.querySelector<WebUiSlider>('web-ui-slider[aria-label="界面缩放"]')
      if (!reducedMotionSwitch || !zoomSlider) throw new Error('外观分区控件未渲染')
      expect(reducedMotionSwitch.checked).toBe(true)
      expect(zoomSlider.value).toBe(120)

      button.click()
      await nextTick()

      expect(resetSettings).toHaveBeenCalledWith(['appearance'])
      expect(segmentedByLabel(mounted.host, '主题模式').value).toBe('system')
      expect(reducedMotionSwitch.checked).toBe(false)
      expect(zoomSlider.value).toBe(100)
    } finally {
      mounted.close()
    }
  })

  it('常规分区通用组内展示开机自启与自动检查更新开关（无独立网络分组），复用 HelpTooltip 并回写 store', async () => {
    const mounted = mountDialog(() => {})
    const settings = useSettingsStore()
    const setAutoLaunch = vi.spyOn(settings, 'setAutoLaunch').mockResolvedValue()
    const setAutoCheckUpdates = vi.spyOn(settings, 'setAutoCheckUpdates').mockResolvedValue()

    try {
      await nextTick()

      expect(mounted.host.textContent).toContain('开机自启')
      expect(mounted.host.textContent).not.toContain('网络')
      expect(mounted.host.textContent).toContain('自动检查更新')

      const autoLaunchHelp = buttonByLabel(mounted.host, '开机自启说明').closest<WebUiTooltip>('web-ui-tooltip')
      expect(autoLaunchHelp?.content).toContain('轻量模式')
      expect(autoLaunchHelp?.getAttribute('trigger')).toBe('hover,focus')

      const autoUpdateHelp = buttonByLabel(mounted.host, '自动检查更新说明').closest<WebUiTooltip>('web-ui-tooltip')
      expect(autoUpdateHelp?.content).toBe('仅在每次启动应用后自动检查是否存在新版本')
      expect(autoUpdateHelp?.getAttribute('trigger')).toBe('hover,focus')

      const autoLaunchSwitch = mounted.host.querySelector<WebUiSwitch>('web-ui-switch[aria-label="开机自启"]')
      if (!autoLaunchSwitch) throw new Error('开机自启开关未渲染')
      expect(autoLaunchSwitch.checked).toBe(false)
      autoLaunchSwitch.checked = true
      autoLaunchSwitch.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      expect(setAutoLaunch).toHaveBeenCalledWith(true)

      const autoUpdateSwitch = mounted.host.querySelector<WebUiSwitch>('web-ui-switch[aria-label="自动检查更新"]')
      if (!autoUpdateSwitch) throw new Error('自动检查更新开关未渲染')
      expect(autoUpdateSwitch.checked).toBe(false)
      autoUpdateSwitch.checked = true
      autoUpdateSwitch.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      expect(setAutoCheckUpdates).toHaveBeenCalledWith(true)
    } finally {
      mounted.close()
    }
  })

  it('MCP 端口使用 web-ui-input-number 经 change 提交到 store，并在校验失败时回落到持久化端口', async () => {
    const mounted = mountDialog(() => {})
    const settings = useSettingsStore()
    settings.applySnapshot({ ...settings.snapshot, mcpEnabled: true })
    const setMCPPort = vi.spyOn(settings, 'setMCPPort').mockResolvedValue()

    try {
      await nextTick()

      const input = mounted.host.querySelector<WebUiInputNumber>('web-ui-input-number[aria-label="MCP 端口"]')
      if (!input) throw new Error('MCP 端口数字输入框未渲染')
      expect(input.value).toBe(38416)
      expect(input.min).toBe(1024)
      expect(input.max).toBe(65535)
      expect(input.step).toBe(1)

      input.value = 39000
      input.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      await Promise.resolve()
      await nextTick()

      expect(setMCPPort).toHaveBeenCalledWith(39000)
      // mock 未改写 snapshot.mcpPort，提交后数字输入应回落到 store 的真实端口 38416。
      expect(input.value).toBe(38416)
    } finally {
      mounted.close()
    }
  })

  it('MCP 运行中时展示 127.0.0.1 端点地址并支持一键复制', async () => {
    const mounted = mountDialog(() => {})
    const settings = useSettingsStore()
    settings.applyMCPStatus({
      state: 'running',
      listenAddr: '127.0.0.1:38416',
      desiredPort: 38416,
      lastError: '',
      updatedAt: '2026-11-29T00:00:00Z'
    })

    try {
      await nextTick()

      expect(mounted.host.textContent).toContain('运行中')
      expect(mounted.host.textContent).toContain('http://127.0.0.1:38416/mcp')

      buttonByLabel(mounted.host, '复制 MCP 服务地址').click()
      await nextTick()
      expect(writeClipboardText).toHaveBeenCalledWith('http://127.0.0.1:38416/mcp')
    } finally {
      mounted.close()
    }
  })

  it('MCP 启动失败时展示错误信息与重试按钮', async () => {
    const mounted = mountDialog(() => {})
    const settings = useSettingsStore()
    const retryMCP = vi.spyOn(settings, 'retryMCP').mockResolvedValue()
    settings.applyMCPStatus({
      state: 'error',
      listenAddr: '',
      desiredPort: 38416,
      lastError: '端口 38416 已被占用',
      updatedAt: '2026-11-29T00:00:00Z'
    })

    try {
      await nextTick()

      expect(mounted.host.textContent).toContain('启动失败')
      expect(mounted.host.textContent).toContain('端口 38416 已被占用')

      buttonByLabel(mounted.host, '重试启动 MCP 服务').click()
      await nextTick()
      expect(retryMCP).toHaveBeenCalledTimes(1)
    } finally {
      mounted.close()
    }
  })

  it('外观页提供八种可访问的强调色', async () => {
    const mounted = mountDialog(() => {})
    try {
      await nextTick()
      selectTrigger(segmentedByLabel(mounted.host, '设置分区'), 'appearance')
      await nextTick()
      const radios = [...mounted.host.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
      expect(radios.map(radio => radio.getAttribute('aria-label'))).toEqual([
        '强调色 蓝',
        '强调色 紫',
        '强调色 粉',
        '强调色 红',
        '强调色 橙',
        '强调色 黄',
        '强调色 绿',
        '强调色 灰'
      ])
    } finally {
      mounted.close()
    }
  })

  // 持久化归 Go：这里只验证「change 到达后调了 store 的方法」，落盘与重启保持由
  // backend/settings 的 Go 测试覆盖。
  it('减少动画开关经 change 回写到 store', async () => {
    const mounted = mountDialog(() => {})
    const settings = useSettingsStore()
    const setReducedMotion = vi.spyOn(settings, 'setReducedMotion').mockResolvedValue()

    try {
      await nextTick()
      selectTrigger(segmentedByLabel(mounted.host, '设置分区'), 'appearance')
      await nextTick()
      const toggle = mounted.host.querySelector<WebUiSwitch>('web-ui-switch[aria-label="减少动画"]')
      if (!toggle) throw new Error('减少动画开关未渲染')
      expect(toggle.checked).toBe(false)
      toggle.checked = true
      toggle.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      expect(setReducedMotion).toHaveBeenCalledWith(true)
    } finally {
      mounted.close()
    }
  })

  it('关闭时最小化到托盘开关经 change 回写到 store', async () => {
    const mounted = mountDialog(() => {})
    const settings = useSettingsStore()
    const setMinimizeToTrayOnClose = vi.spyOn(settings, 'setMinimizeToTrayOnClose').mockResolvedValue()

    try {
      await nextTick()
      const toggle = mounted.host.querySelector<WebUiSwitch>('web-ui-switch[aria-label="关闭时最小化到托盘"]')
      if (!toggle) throw new Error('关闭时最小化到托盘开关未渲染')
      expect(toggle.checked).toBe(false)
      toggle.checked = true
      toggle.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      expect(setMinimizeToTrayOnClose).toHaveBeenCalledWith(true)
    } finally {
      mounted.close()
    }
  })

  it('主题三态经 change 回写到 store 与组件 value', async () => {
    const mounted = mountDialog(() => {})
    const settings = useSettingsStore()
    const setAppearance = vi.spyOn(settings, 'setAppearance').mockImplementation(async appearance => {
      settings.applySnapshot({ ...settings.snapshot, appearance: appearance as typeof settings.appearance })
    })

    try {
      await nextTick()
      selectTrigger(segmentedByLabel(mounted.host, '设置分区'), 'appearance')
      await nextTick()

      const theme = segmentedByLabel(mounted.host, '主题模式')
      expect(theme.value).toBe('system')
      expect(triggerValues(theme)).toEqual(['light', 'dark', 'system'])

      selectTrigger(theme, 'dark')
      await nextTick()

      expect(setAppearance).toHaveBeenCalledWith('dark')
      // dialog 不持有主题：主题真相在 store 与 Go，宿主 App.vue 才是把它接到 web-ui-theme 上的那一环。
      expect(segmentedByLabel(mounted.host, '主题模式').value).toBe('dark')
    } finally {
      mounted.close()
    }
  })

  it('选择强调色后更新设置', async () => {
    const mounted = mountDialog(() => {})
    const settings = useSettingsStore()
    const setAccent = vi.spyOn(settings, 'setAccent').mockResolvedValue()
    try {
      await nextTick()
      selectTrigger(segmentedByLabel(mounted.host, '设置分区'), 'appearance')
      await nextTick()
      const green = mounted.host.querySelector<HTMLInputElement>('input[aria-label="强调色 绿"]')
      if (!green) throw new Error('强调色 绿未渲染')
      green.click()
      await nextTick()
      expect(setAccent).toHaveBeenCalledWith('#61bf45')
      expect(green.checked).toBe(true)
    } finally {
      mounted.close()
    }
  })

  /*
   * 缩放档位的白名单在 Go（backend/settings）：slider 的 min / max / step 由快照里的
   * zoomPresets 推导，刻度只写档位名、不写百分比。这里守宿主的接线——change 到达后把
   * 新档位写回 store，落盘与菜单步进由 Go 测试覆盖。
   */
  it('界面缩放 slider 按快照档位渲染，change 回写到 store', async () => {
    const mounted = mountDialog(() => {})
    const settings = useSettingsStore()
    const setZoom = vi.spyOn(settings, 'setZoom').mockResolvedValue()

    try {
      await nextTick()
      selectTrigger(segmentedByLabel(mounted.host, '设置分区'), 'appearance')
      await nextTick()

      const slider = mounted.host.querySelector<WebUiSlider>('web-ui-slider[aria-label="界面缩放"]')
      if (!slider) throw new Error('界面缩放 slider 未渲染')
      expect(slider.min).toBe(90)
      expect(slider.max).toBe(120)
      expect(slider.step).toBe(10)
      expect(slider.value).toBe(100)
      expect(slider.marks).toBe(true)

      const text = mounted.host.textContent ?? ''
      for (const label of ['高效', '标准', '舒适', '关怀']) expect(text).toContain(label)
      expect(text).not.toContain('90%')

      slider.value = 110
      slider.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      expect(setZoom).toHaveBeenCalledWith(110)
    } finally {
      mounted.close()
    }
  })

  it('controlled 下收到关闭请求后透传成 update:open，不自行改 open', async () => {
    const onUpdateOpen = vi.fn<(value: boolean) => void>()
    const mounted = mountDialog(onUpdateOpen)

    try {
      await nextTick()
      const dialog = dialogElement(mounted.host)

      dialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()

      expect(onUpdateOpen).toHaveBeenCalledWith(false)
      expect(dialog.open).toBe(true)
    } finally {
      mounted.close()
    }
  })

  it('语言位于常规分区第一项，提供系统默认/简体中文/English 并在 change 时回写 store', async () => {
    const mounted = mountDialog(() => {})
    const settings = useSettingsStore()
    const setLocale = vi.spyOn(settings, 'setLocale').mockResolvedValue()

    try {
      await nextTick()
      const dialog = dialogElement(mounted.host)
      const generalTab = dialog.querySelector('.overflow-y-auto .flex.min-h-full.flex-col > div')
      expect(generalTab?.firstElementChild?.textContent?.trim()).toBe('通用')
      const firstRow = generalTab?.querySelector(':scope > div')
      expect(firstRow?.textContent).toContain('语言')

      const select = firstRow?.querySelector<WebUiSelect>('web-ui-select[aria-label="语言"]')
      if (!select) throw new Error('语言 select 未渲染')
      expect(select.value).toBe('system')

      const options = [...select.querySelectorAll('web-ui-option')].map(opt => ({
        value: opt.getAttribute('value'),
        label: opt.textContent?.trim()
      }))
      expect(options).toEqual([
        { value: 'system', label: '系统默认' },
        { value: 'zh-CN', label: '简体中文' },
        { value: 'en', label: 'English' }
      ])

      select.value = 'en'
      select.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      expect(setLocale).toHaveBeenCalledWith('en')
    } finally {
      mounted.close()
    }
  })

  it('热切换语种为英文后弹窗文案即时更新，且语言端名保持原生拼写', async () => {
    const mounted = mountDialog(() => {})

    try {
      await nextTick()
      await applyLocale('en')
      await nextTick()

      expect(dialogElement(mounted.host).ariaDialogLabel).toBe('Settings')
      expect(mounted.host.querySelector('h2')?.textContent).toBe('Settings')
      expect(mounted.host.textContent).toContain('Enable MCP Server')
      expect(mounted.host.textContent).toContain('Status')
      expect(mounted.host.textContent).toContain('Port')
      expect(mounted.host.textContent).toContain('Stopped')
      expect(mounted.host.querySelector('[data-settings-reset-section="general"]')?.textContent?.trim()).toBe(
        'Restore defaults'
      )

      const select = mounted.host.querySelector<WebUiSelect>('web-ui-select[aria-label="Language"]')
      if (!select) throw new Error('Language select 未渲染')
      const labels = [...select.querySelectorAll('web-ui-option')].map(opt => opt.textContent?.trim())
      expect(labels).toEqual(['System Default', '简体中文', 'English'])
    } finally {
      mounted.close()
    }
  })

  it('资源库分区支持两级下钻：一级展示同步文件夹与 RSS 订阅入口，点击进入二级子页且切 Tab 重置', async () => {
    const mounted = mountDialog(() => {})

    try {
      await nextTick()
      selectTrigger(segmentedByLabel(mounted.host, '设置分区'), 'library')
      await nextTick()

      const syncEntry = mounted.host.querySelector<HTMLButtonElement>('[data-settings-library-entry="sync"]')
      const rssEntry = mounted.host.querySelector<HTMLButtonElement>('[data-settings-library-entry="rss"]')
      expect(syncEntry).not.toBeNull()
      expect(rssEntry).not.toBeNull()
      expect(syncEntry!.querySelector('web-ui-icon')?.parentElement?.className).toContain('text-(--wui-color-accent)')
      expect(rssEntry!.querySelector('web-ui-icon')?.parentElement?.className).toContain('text-(--wui-color-accent)')

      syncEntry!.click()
      await nextTick()
      const backButton = buttonByLabel(mounted.host, '返回上级')
      expect(backButton.textContent?.trim()).toBe('返回上级')
      expect(mounted.host.querySelector('[data-settings-dialog-title]')?.textContent?.trim()).toBe('自动同步文件夹')
      expect(dialogElement(mounted.host).ariaDialogLabel).toBe('设置')
      const syncHelp = buttonByLabel(mounted.host, '自动同步文件夹说明').closest<WebUiTooltip>('web-ui-tooltip')
      expect(syncHelp?.content).toBe(
        '单向监听本地目录变化，不会修改本地文件；目录不可用时会自动暂停，原路径恢复后自动继续同步。'
      )
      const empty = mounted.host.querySelector('web-ui-empty')
      expect(empty?.getAttribute('title')).toBe('尚未添加同步文件夹')
      expect(empty?.getAttribute('description')).toContain('点击左下角「+」')
      expect(buttonByLabel(mounted.host, '添加同步文件夹')).toBeTruthy()

      // 返回一级目录并进入 RSS 订阅子页
      mounted.host.querySelector<HTMLElement>('[data-settings-library-back]')!.click()
      await nextTick()
      expect(mounted.host.querySelector('[data-settings-library-root]')).not.toBeNull()
      expect(mounted.host.querySelector('[data-settings-dialog-title]')?.textContent?.trim()).toBe('设置')
      mounted.host.querySelector<HTMLButtonElement>('[data-settings-library-entry="rss"]')!.click()
      await nextTick()
      expect(mounted.host.querySelector('[data-rss-subscriptions-settings]')).not.toBeNull()
      expect(mounted.host.querySelector('[data-settings-dialog-title]')?.textContent?.trim()).toBe('RSS 订阅')
      const rssHelp = buttonByLabel(mounted.host, 'RSS 订阅说明').closest<WebUiTooltip>('web-ui-tooltip')
      expect(rssHelp?.content).toBe('定时拉取 RSS / Atom / JSON Feed 中的文章与媒体，自动打上受保护标签并入库。')
      expect(mounted.host.querySelector('[data-rss-empty-state] web-ui-empty')?.getAttribute('title')).toBe(
        '尚未添加 RSS 订阅'
      )
      expect(mounted.host.querySelector('[data-rss-empty-state] [slot="icon"]')).not.toBeNull()
      const rssAddButton = buttonByLabel(mounted.host, '添加 RSS 订阅')
      expect(rssAddButton.closest('web-ui-button-group')?.getAttribute('aria-label')).toBe('RSS 订阅操作')
      expect(mounted.host.querySelector('[data-rss-subscriptions-settings]')?.textContent).not.toContain('添加订阅')

      // 再次点击已激活的「资源库」Tab 回到一级目录
      const libraryTrigger = [
        ...segmentedByLabel(mounted.host, '设置分区').querySelectorAll<HTMLElement>('web-ui-segmented-trigger')
      ].find(item => (item as HTMLElement & { value?: string }).value === 'library')
      expect(libraryTrigger).toBeTruthy()
      libraryTrigger!.click()
      await nextTick()
      expect(mounted.host.querySelector('[data-settings-library-root]')).not.toBeNull()
      expect(mounted.host.querySelector('[data-settings-dialog-title]')?.textContent?.trim()).toBe('设置')

      // 键盘再次激活已选中的「资源库」Tab 同样回到一级目录
      mounted.host.querySelector<HTMLButtonElement>('[data-settings-library-entry="rss"]')!.click()
      await nextTick()
      expect(mounted.host.querySelector('[data-rss-subscriptions-settings]')).not.toBeNull()
      libraryTrigger!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
      await nextTick()
      expect(mounted.host.querySelector('[data-settings-library-root]')).not.toBeNull()

      // 切换 Tab 再切回时回到一级目录
      mounted.host.querySelector<HTMLButtonElement>('[data-settings-library-entry="sync"]')!.click()
      await nextTick()
      expect(mounted.host.querySelector('[data-settings-library-subpage]')).not.toBeNull()
      selectTrigger(segmentedByLabel(mounted.host, '设置分区'), 'general')
      await nextTick()
      selectTrigger(segmentedByLabel(mounted.host, '设置分区'), 'library')
      await nextTick()
      expect(mounted.host.querySelector('[data-settings-library-root]')).not.toBeNull()
    } finally {
      mounted.close()
    }
  })

  // 高度契约（--wui-dialog-max-height 语义）不在 jsdom 里钉 CSS 值：具体高度由浏览器
  // 验证与 packages/web-ui 的 dialog-content-height.browser.spec.ts 覆盖（test-authoring §4）。

  it('英文模式下复制 MCP 服务地址失败时弹出英文 Toast 而非中文', async () => {
    await applyLocale('en')
    const warningSpy = vi.spyOn(toast, 'warning').mockImplementation(() => 'mock-toast')
    writeClipboardText.mockRejectedValueOnce(new Error('clipboard unavailable'))
    const store = useSettingsStore()
    store.snapshot = { ...store.snapshot, mcpEnabled: true }
    store.mcpStatus = {
      state: 'running',
      listenAddr: '127.0.0.1:52384',
      desiredPort: 52384,
      lastError: '',
      updatedAt: ''
    }
    const mounted = mountDialog(() => {})
    try {
      await nextTick()
      const copyBtn = buttonByLabel(mounted.host, 'Copy MCP server address')
      copyBtn.click()
      await vi.waitFor(() => {
        expect(warningSpy).toHaveBeenCalledWith('Unable to write to clipboard. Please try again.')
      })
    } finally {
      mounted.close()
      await applyLocale('zh-CN')
    }
  })

  it('资源库分区无 frontend.settings(section: library) 扩展时不渲染额外入口，有启用扩展时动态挂载并在禁用后退回 root', async () => {
    const extensionsStore = useExtensionsStore()
    const makeSettingsExt = (id: string, name: string, installed: boolean, enabled: boolean): ExtensionState => ({
      manifest: {
        schemaVersion: 1,
        id,
        version: '0.1.0',
        locales: {
          'zh-CN': {
            name,
            summary: `${name} 副标题`,
            description: `${name} 描述`
          }
        },
        connectivity: 'online',
        frontend: {
          settings: {
            entry: 'dist/settings.mjs',
            section: 'library'
          }
        }
      },
      source: 'builtin',
      installed,
      enabled
    })

    const rt = {
      isAvailable: true,
      list: async () => [],
      setEnabled: async () => {},
      installBuiltin: async () => {
        throw new Error('unused')
      },
      checkUpdates: async () => [],
      updateBuiltin: async () => {
        throw new Error('unused')
      },
      uninstall: async () => {},
      chooseExtensionPackages: async () => [],
      importPackage: async () => {
        throw new Error('unused')
      },
      invoke: async <T = unknown>() => undefined as T,
      readResourceText: async () => {
        throw new Error('unused')
      },
      writeResourceText: async () => {
        throw new Error('unused')
      },
      onEvent: () => () => {},
      onCustomEvent: () => () => {},
      loadModule: async () => ({
        mount(el) {
          el.textContent = 'settings-slot-mounted'
          return () => {}
        }
      })
    } satisfies ExtensionsRuntime

    extensionsStore.setRuntimeForTest(rt)
    const mounted = mountDialog(() => {})
    try {
      mounted.tab.value = 'library'
      await nextTick()

      // 无符合条件扩展时零打扰
      expect(mounted.host.querySelectorAll('[data-settings-library-entry="extension"]')).toHaveLength(0)

      // 写入已启用、已禁用、未安装 3 个扩展：仅已安装且已启用的渲染入口
      extensionsStore.items = [
        makeSettingsExt('builtin.rss-ext', 'RSS 扩展', true, true),
        makeSettingsExt('builtin.disabled-ext', '已禁用扩展', true, false),
        makeSettingsExt('builtin.uninstalled-ext', '未安装扩展', false, false)
      ]
      await nextTick()

      const entries = mounted.host.querySelectorAll<HTMLButtonElement>('[data-settings-library-entry="extension"]')
      expect(entries).toHaveLength(1)
      expect(entries[0]!.dataset.settingsLibraryExtensionId).toBe('builtin.rss-ext')
      expect(entries[0]!.textContent).toContain('RSS 扩展')
      expect(entries[0]!.textContent).toContain('RSS 扩展 副标题')

      // 点击进入扩展设置子页
      entries[0]!.click()
      await nextTick()
      expect(mounted.librarySubPage.value).toBe('extension')
      expect(mounted.libraryExtensionId.value).toBe('builtin.rss-ext')
      expect(mounted.host.querySelector('[data-settings-dialog-title]')?.textContent?.trim()).toBe('RSS 扩展')
      expect(
        mounted.host.querySelector('[data-extension-slot="settings"][data-extension-id="builtin.rss-ext"]')
      ).not.toBeNull()

      // 扩展被禁用后自动退回 root
      extensionsStore.items = [makeSettingsExt('builtin.rss-ext', 'RSS 扩展', true, false)]
      await nextTick()
      expect(mounted.librarySubPage.value).toBe('root')
      expect(mounted.libraryExtensionId.value).toBe('')
    } finally {
      mounted.close()
    }
  })
})
