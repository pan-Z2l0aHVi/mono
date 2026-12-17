// @vitest-environment jsdom
// cspell:ignore maximised

import type { WebUiDropdownItem } from '@greypan/web-ui'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import { createMenuTreeRuntime, formatWindowsAccelerator, type MenuTreeRuntime } from '@/services/menu/tree'

import {
  Command,
  type MenuItem
} from '../../../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/menu'
import WindowsTitleBar from '../index.vue'

const sampleMenu: MenuItem[] = [
  {
    label: 'Interweave',
    children: [
      { label: '关于 Interweave', role: 'about' },
      { label: '', separator: true },
      { label: '设置…', accelerator: 'CmdOrCtrl+,', command: Command.CommandOpenSettings },
      { label: '退出 Interweave', accelerator: 'CmdOrCtrl+Q', role: 'quit' }
    ]
  },
  {
    label: '文件',
    children: [
      { label: '导入资源', command: Command.CommandAddResource },
      { label: '导出…', disabled: true }
    ]
  }
]

function createStubRuntime(initial: MenuItem[] = sampleMenu) {
  let listener: ((items: MenuItem[]) => void) | null = null
  let maximised = false
  const invokeItem = vi.fn<(command: Command, role: string) => Promise<void>>(async () => {})
  const minimiseWindow = vi.fn<() => Promise<void>>(async () => {})
  const toggleMaximiseWindow = vi.fn<() => Promise<void>>(async () => {
    maximised = !maximised
  })
  const closeWindow = vi.fn<() => Promise<void>>(async () => {})

  const runtime: MenuTreeRuntime = {
    isAvailable: true,
    getMenu: async () => initial,
    onMenuChanged: cb => {
      listener = cb
      return () => {
        listener = null
      }
    },
    invokeItem,
    minimiseWindow,
    toggleMaximiseWindow,
    isWindowMaximised: async () => maximised,
    closeWindow
  }

  return {
    runtime,
    invokeItem,
    minimiseWindow,
    toggleMaximiseWindow,
    closeWindow,
    pushMenu: (items: MenuItem[]) => listener?.(items)
  }
}

describe('WindowsTitleBar', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('桌面端平铺顶级菜单、触发命令与窗口三键，并支持快捷键', async () => {
    const stub = createStubRuntime()
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () => h(WindowsTitleBar, { mobile: false, runtime: stub.runtime })
    })
    app.mount(host)

    try {
      await nextTick()
      await Promise.resolve()
      await nextTick()

      expect(host.querySelectorAll('[data-windows-top-menu]').length).toBe(2)
      expect(host.querySelector('[data-windows-menu-hamburger]')).toBeNull()
      expect(host.querySelector('[data-window-drag]')).toBeTruthy()

      const settingsItem = [...host.querySelectorAll<WebUiDropdownItem>('web-ui-dropdown-item')].find(item =>
        item.textContent?.includes('设置…')
      )
      settingsItem!.click()
      expect(stub.invokeItem).toHaveBeenCalledWith(Command.CommandOpenSettings, '')

      const disabledItem = [...host.querySelectorAll<WebUiDropdownItem>('web-ui-dropdown-item')].find(item =>
        item.textContent?.includes('导出…')
      )
      disabledItem!.click()
      expect(stub.invokeItem).toHaveBeenCalledTimes(1)

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', ctrlKey: true, cancelable: true }))
      expect(stub.invokeItem).toHaveBeenCalledWith(Command.$zero, 'quit')

      host.querySelector<HTMLButtonElement>('button[aria-label="最小化"]')!.click()
      expect(stub.minimiseWindow).toHaveBeenCalledOnce()

      host.querySelector<HTMLButtonElement>('button[aria-label="最大化"]')!.click()
      await nextTick()
      await Promise.resolve()
      await nextTick()
      expect(stub.toggleMaximiseWindow).toHaveBeenCalledOnce()
      expect(host.querySelector('button[aria-label="还原"]')).toBeTruthy()

      host.querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!.click()
      expect(stub.closeWindow).toHaveBeenCalledOnce()
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('移动端断点将顶级菜单折叠进单个汉堡按钮', async () => {
    const stub = createStubRuntime()
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () => h(WindowsTitleBar, { mobile: true, runtime: stub.runtime })
    })
    app.mount(host)

    try {
      await nextTick()
      await Promise.resolve()
      await nextTick()

      expect(host.querySelector('[data-windows-menu-hamburger]')).toBeTruthy()
      expect(host.querySelectorAll('[data-windows-top-menu]').length).toBe(0)
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('Wails runtime 在模块加载后晚注入时，createMenuTreeRuntime().isAvailable 仍能感知为 true', () => {
    const runtime = createMenuTreeRuntime()
    expect(runtime.isAvailable).toBe(false)

    vi.stubGlobal('_wails', { environment: { OS: 'windows', Arch: 'amd64' } })
    try {
      expect(runtime.isAvailable).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('将 Wails 快捷键文案格式化为 Windows 习惯显示', () => {
    expect(formatWindowsAccelerator('CmdOrCtrl+Shift+V')).toBe('Ctrl+Shift+V')
    expect(formatWindowsAccelerator('CmdOrCtrl+plus')).toBe('Ctrl++')
    expect(formatWindowsAccelerator('backspace')).toBe('Backspace')
  })

  it('只有最大化键声明 non-client region，拖动底不声明', async () => {
    const stub = createStubRuntime()
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () => h(WindowsTitleBar, { mobile: false, runtime: stub.runtime })
    })
    app.mount(host)

    try {
      await nextTick()
      // jsdom 不解析自定义属性的计算值，这里断言内联声明本身（运行时读的就是这个来源）。
      const declaredRegion = (element: Element) => element.getAttribute('style') ?? ''

      // Snap Layouts 只挂在最大化键上；最小化/关闭没有 hover 面板，保持普通 client 命中。
      expect(declaredRegion(host.querySelector('button[aria-label="最大化"]')!)).toContain(
        '--wails-non-client-region: maximize'
      )
      expect(declaredRegion(host.querySelector('button[aria-label="最小化"]')!)).not.toContain(
        '--wails-non-client-region'
      )
      expect(declaredRegion(host.querySelector('button[aria-label="关闭"]')!)).not.toContain(
        '--wails-non-client-region'
      )

      // 拖动底继续走 JS 拖动契约：保留 data-window-drag 钩子，且不叠 caption 命中
      // （否则同一次按下会同时进入原生移动循环与 JS 拖动）。
      const dragBase = host.querySelector('[data-window-drag]')!
      expect(dragBase.hasAttribute('data-window-drag')).toBe(true)
      expect(declaredRegion(dragBase)).not.toContain('--wails-non-client-region')
    } finally {
      app.unmount()
      host.remove()
    }
  })
})
