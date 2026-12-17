// @vitest-environment jsdom
import { OverlayScrollbars } from 'overlayscrollbars'
import { describe, expect, it } from 'vite-plus/test'

import { createTableScrollBinder, MDM_TABLE_SHELL_CLASS, syncTableOverflowAttrs } from '../app-shell/table-scroll'

function mockScrollMetrics(el: HTMLElement, metrics: { scrollWidth: number; clientWidth: number; scrollLeft: number }) {
  Object.defineProperty(el, 'scrollWidth', { configurable: true, value: metrics.scrollWidth })
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: metrics.clientWidth })
  Object.defineProperty(el, 'scrollLeft', { configurable: true, writable: true, value: metrics.scrollLeft })
}

describe('syncTableOverflowAttrs', () => {
  it('无横向溢出时清除左右溢出属性与 tabindex', () => {
    const shell = document.createElement('div')
    shell.className = MDM_TABLE_SHELL_CLASS
    const viewport = document.createElement('div')
    shell.append(viewport)

    mockScrollMetrics(viewport, { scrollWidth: 600, clientWidth: 600, scrollLeft: 0 })
    syncTableOverflowAttrs(shell, viewport)

    expect(shell.hasAttribute('data-overflow-left')).toBe(false)
    expect(shell.hasAttribute('data-overflow-right')).toBe(false)
    expect(viewport.hasAttribute('tabindex')).toBe(false)
  })

  it('横向溢出时按 scrollLeft 动态切换左/右晕染标记并同步 tabindex', () => {
    const shell = document.createElement('div')
    shell.className = MDM_TABLE_SHELL_CLASS
    const viewport = document.createElement('div')
    shell.append(viewport)

    // 起点：仅右侧溢出
    mockScrollMetrics(viewport, { scrollWidth: 900, clientWidth: 400, scrollLeft: 0 })
    syncTableOverflowAttrs(shell, viewport)
    expect(shell.hasAttribute('data-overflow-left')).toBe(false)
    expect(shell.hasAttribute('data-overflow-right')).toBe(true)
    expect(viewport.getAttribute('tabindex')).toBe('0')
    expect(viewport.getAttribute('role')).toBe('region')

    // 中间位置：左右均有溢出
    viewport.scrollLeft = 200
    syncTableOverflowAttrs(shell, viewport)
    expect(shell.hasAttribute('data-overflow-left')).toBe(true)
    expect(shell.hasAttribute('data-overflow-right')).toBe(true)

    // 滚到最右端：仅左侧溢出
    viewport.scrollLeft = 500
    syncTableOverflowAttrs(shell, viewport)
    expect(shell.hasAttribute('data-overflow-left')).toBe(true)
    expect(shell.hasAttribute('data-overflow-right')).toBe(false)
  })
})

describe('createTableScrollBinder', () => {
  it('React ref 清理函数与 Vue null 卸载路径均会销毁 OverlayScrollbars 实例', async () => {
    const bind = createTableScrollBinder({})

    const shellA = document.createElement('div')
    shellA.className = MDM_TABLE_SHELL_CLASS
    const wrapA = document.createElement('div')
    shellA.append(wrapA)
    document.body.append(shellA)

    const cleanupA = bind(wrapA)
    expect(typeof cleanupA).toBe('function')
    expect(OverlayScrollbars(wrapA)).toBeDefined()

    cleanupA?.()
    expect(OverlayScrollbars(wrapA)).toBeUndefined()
    shellA.remove()

    const shellB = document.createElement('div')
    shellB.className = MDM_TABLE_SHELL_CLASS
    const wrapB = document.createElement('div')
    shellB.append(wrapB)
    document.body.append(shellB)

    bind(wrapB)
    expect(OverlayScrollbars(wrapB)).toBeDefined()

    // 模拟 Vue 卸载先调用 ref(null) 再移除节点
    bind(null)
    shellB.remove()
    await Promise.resolve()
    expect(OverlayScrollbars(wrapB)).toBeUndefined()
  })
})
