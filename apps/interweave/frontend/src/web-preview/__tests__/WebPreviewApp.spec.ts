// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import { NoticeKind, TabStatus, WindowAction, type BrowserSnapshot, type WebPreviewBridge } from '../types'
import WebPreviewApp from '../WebPreviewApp.vue'

function makeSnapshot(overrides: Partial<BrowserSnapshot> = {}): BrowserSnapshot {
  return {
    visible: true,
    pinned: false,
    sourceResourceId: 'res-1',
    activeTabId: 'tab-1',
    maxTabs: 12,
    notice: null,
    tabs: [
      {
        id: 'tab-1',
        url: 'https://example.com/docs/guide?ref=1',
        displayHost: 'example.com',
        title: 'Example Guide',
        status: TabStatus.TabStatusReady,
        progress: 1,
        canGoBack: true,
        canGoForward: false,
        isSecure: true,
        error: null
      },
      {
        id: 'tab-2',
        url: 'https://golang.org/doc',
        displayHost: 'golang.org',
        title: 'Go Docs',
        status: TabStatus.TabStatusLoading,
        progress: 0.45,
        canGoBack: false,
        canGoForward: false,
        isSecure: true,
        error: null
      }
    ],
    ...overrides
  }
}

function patchSnapshot(base: BrowserSnapshot, patch: Partial<BrowserSnapshot>): BrowserSnapshot {
  return {
    visible: patch.visible ?? base.visible,
    pinned: patch.pinned ?? base.pinned,
    sourceResourceId: patch.sourceResourceId ?? base.sourceResourceId,
    activeTabId: patch.activeTabId ?? base.activeTabId,
    tabs: patch.tabs ?? base.tabs,
    maxTabs: patch.maxTabs ?? base.maxTabs,
    notice: patch.notice === undefined ? base.notice : patch.notice
  }
}

function createStubBridge(initial: BrowserSnapshot) {
  let stateHandler: ((snap: BrowserSnapshot) => void) | null = null
  const bridge: WebPreviewBridge = {
    getState: vi.fn<WebPreviewBridge['getState']>().mockResolvedValue(initial),
    subscribeState: vi.fn<WebPreviewBridge['subscribeState']>(handler => {
      stateHandler = handler
      return () => {
        stateHandler = null
      }
    }),
    setPinned: vi.fn<WebPreviewBridge['setPinned']>(async pinned => patchSnapshot(initial, { pinned })),
    activateTab: vi.fn<WebPreviewBridge['activateTab']>(async tabId => patchSnapshot(initial, { activeTabId: tabId })),
    closeTab: vi.fn<WebPreviewBridge['closeTab']>(async tabId =>
      patchSnapshot(initial, { tabs: initial.tabs.filter(t => t.id !== tabId) })
    ),
    closeOtherTabs: vi.fn<WebPreviewBridge['closeOtherTabs']>(async tabId =>
      patchSnapshot(initial, {
        activeTabId: tabId,
        tabs: initial.tabs.filter(t => t.id === tabId)
      })
    ),
    goBack: vi.fn<WebPreviewBridge['goBack']>().mockResolvedValue(undefined),
    goForward: vi.fn<WebPreviewBridge['goForward']>().mockResolvedValue(undefined),
    reload: vi.fn<WebPreviewBridge['reload']>().mockResolvedValue(undefined),
    stop: vi.fn<WebPreviewBridge['stop']>().mockResolvedValue(undefined),
    retryTab: vi.fn<WebPreviewBridge['retryTab']>().mockResolvedValue(undefined),
    openTabExternal: vi.fn<WebPreviewBridge['openTabExternal']>().mockResolvedValue(undefined),
    openExternalUrl: vi.fn<WebPreviewBridge['openExternalUrl']>().mockResolvedValue(undefined),
    copyText: vi.fn<WebPreviewBridge['copyText']>().mockResolvedValue(undefined),
    dismissNotice: vi.fn<WebPreviewBridge['dismissNotice']>(async () => patchSnapshot(initial, { notice: null })),
    setTheme: vi.fn<WebPreviewBridge['setTheme']>().mockResolvedValue(undefined),
    windowAction: vi.fn<WebPreviewBridge['windowAction']>().mockResolvedValue(undefined),
    isWindowMaximized: vi.fn<NonNullable<WebPreviewBridge['isWindowMaximized']>>().mockResolvedValue(false)
  }
  return {
    bridge,
    pushState(next: BrowserSnapshot) {
      stateHandler?.(next)
    }
  }
}

async function flushUi() {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

async function mountPreview(initial: BrowserSnapshot, platformMac = true) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const stub = createStubBridge(initial)
  const app = createApp({
    render: () => h(WebPreviewApp, { bridge: stub.bridge, platformMac })
  })
  app.mount(host)
  await flushUi()
  return {
    host,
    ...stub,
    unmount() {
      app.unmount()
      host.remove()
    }
  }
}

describe('WebPreviewApp', () => {
  it('渲染 70px 合并顶栏、只读地址胶囊、Pin 切换与多标签操作', async () => {
    const mounted = await mountPreview(makeSnapshot(), true)
    try {
      const chrome = mounted.host.querySelector('[data-web-preview-chrome]')
      expect(chrome?.className).toContain('h-[70px]')
      // macOS 不显示 Windows/Linux 三键
      expect(mounted.host.querySelector('[data-web-preview-window-controls]')).toBeNull()

      const tabs = mounted.host.querySelectorAll('[role="tab"]')
      expect(tabs).toHaveLength(2)

      // 点击只读地址胶囊复制当前 URL
      const address = mounted.host.querySelector<HTMLButtonElement>('[data-web-preview-address]')
      expect(address?.textContent).toContain('example.com')
      address?.click()
      await flushUi()
      expect(mounted.bridge.copyText).toHaveBeenCalledWith('https://example.com/docs/guide?ref=1')
      expect(mounted.host.querySelector('[data-copied-badge]')).not.toBeNull()

      // 点击 Pin 切换固定状态
      const pinBtn = mounted.host.querySelector<HTMLButtonElement>('[data-web-preview-pin]')
      pinBtn?.click()
      await flushUi()
      expect(mounted.bridge.setPinned).toHaveBeenCalledWith(true)

      // 切换第二个标签页并显示 2px 进度条
      ;(tabs[1] as HTMLElement).click()
      await flushUi()
      expect(mounted.bridge.activateTab).toHaveBeenCalledWith('tab-2')
      expect(mounted.host.querySelector('[data-web-preview-progress]')).not.toBeNull()
    } finally {
      mounted.unmount()
    }
  })

  it('Windows/Linux 显示系统风格三键且下载拦截提示留在 70px 顶栏内', async () => {
    const snap = makeSnapshot({
      notice: {
        kind: NoticeKind.NoticeKindDownloadBlocked,
        message: 'report.pdf',
        url: 'https://example.com/report.pdf',
        timestamp: 123
      }
    })
    const mounted = await mountPreview(snap, false)
    try {
      expect(mounted.host.querySelector('[data-web-preview-window-controls]')).not.toBeNull()
      const notice = mounted.host.querySelector('[data-web-preview-notice]')
      expect(notice?.textContent).toContain('report.pdf')

      mounted.host.querySelector<HTMLButtonElement>('[data-notice-open-external]')?.click()
      await flushUi()
      expect(mounted.bridge.openExternalUrl).toHaveBeenCalledWith('https://example.com/report.pdf')
      expect(mounted.bridge.dismissNotice).toHaveBeenCalled()
    } finally {
      mounted.unmount()
    }
  })

  it('错误态显示可恢复错误底板并支持重试与系统浏览器打开', async () => {
    const snap = makeSnapshot({
      activeTabId: 'tab-err',
      tabs: [
        {
          id: 'tab-err',
          url: 'https://broken.example.com',
          displayHost: 'broken.example.com',
          title: 'Broken',
          status: TabStatus.TabStatusError,
          progress: 0,
          canGoBack: false,
          canGoForward: false,
          isSecure: true,
          error: {
            code: -1009,
            message: 'The Internet connection appears to be offline.',
            failedUrl: 'https://broken.example.com',
            recoverable: true
          }
        }
      ]
    })
    const mounted = await mountPreview(snap, true)
    try {
      const errPanel = mounted.host.querySelector('[data-web-preview-error]')
      expect(errPanel?.textContent).toContain('offline')

      mounted.host.querySelector<HTMLButtonElement>('[data-error-retry]')?.click()
      await flushUi()
      expect(mounted.bridge.retryTab).toHaveBeenCalledWith('tab-err')

      mounted.host.querySelector<HTMLButtonElement>('[data-error-external]')?.click()
      await flushUi()
      expect(mounted.bridge.openTabExternal).toHaveBeenCalledWith('tab-err')
    } finally {
      mounted.unmount()
    }
  })

  it('标签数达上限淘汰提示在 70px 顶栏内渲染并可关闭，窗口控制按钮传递强类型枚举', async () => {
    const snap = makeSnapshot({
      notice: {
        kind: NoticeKind.NoticeKindTabEvicted,
        message: 'Old Tab',
        timestamp: 456
      }
    })
    const mounted = await mountPreview(snap, false)
    try {
      const notice = mounted.host.querySelector('[data-web-preview-notice]')
      expect(notice?.textContent).toContain('Old Tab')
      expect(mounted.host.querySelector('[data-notice-open-external]')).toBeNull()

      mounted.host.querySelector<HTMLButtonElement>('[data-notice-dismiss]')?.click()
      await flushUi()
      expect(mounted.bridge.dismissNotice).toHaveBeenCalled()

      const controls = mounted.host.querySelectorAll<HTMLButtonElement>('[data-web-preview-window-controls] button')
      expect(controls).toHaveLength(3)
      expect(controls[1]?.getAttribute('aria-label')).toBe('最大化')
      vi.mocked(mounted.bridge.isWindowMaximized!).mockResolvedValueOnce(true)
      controls[0]?.click()
      controls[1]?.click()
      controls[2]?.click()
      await flushUi()
      expect(mounted.bridge.windowAction).toHaveBeenNthCalledWith(1, WindowAction.WindowActionMinimize)
      expect(mounted.bridge.windowAction).toHaveBeenNthCalledWith(2, WindowAction.WindowActionToggleMaximize)
      expect(mounted.bridge.windowAction).toHaveBeenNthCalledWith(3, WindowAction.WindowActionClose)
      expect(controls[1]?.getAttribute('aria-label')).toBe('还原')
    } finally {
      mounted.unmount()
    }
  })
})
