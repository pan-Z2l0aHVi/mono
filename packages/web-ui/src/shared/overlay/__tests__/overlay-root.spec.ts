import '@/components/theme'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import type { WebUiTheme } from '@/components/theme'
import { waitForUpdate } from '@/shared/test-utils'

import { getFallbackOverlayRoot, getOverlayContainer, resolveOverlayRoot } from '../overlay-root'

afterEach(() => {
  document.body.replaceChildren()
  document.querySelector('[data-wui-overlay-root]')?.remove()
})

/*
 * overlay 容器的**身份**契约：多个 overlay 共用同一个 fallback 容器，且同一 shadow root 内
 * 反复请求拿到的是同一个容器元素。
 *
 * 这是状态转换（惰性创建 → 复用），判据取对象身份而非 DOM 结构或内部属性——
 * panel 全部挂进同一个容器，容器分裂会让 overlay 各自为政（样式作用域、层级顺序都随之失序）。
 * 「创建了几层 shadow root」「容器带什么 data 属性」是实现形状，不留。
 */
describe('shared/overlay overlay-root', () => {
  it('fallback root 惰性创建一次，跨调用返回同一个容器', () => {
    const first = getFallbackOverlayRoot()
    const second = getFallbackOverlayRoot()

    expect(first).toBe(second)
    expect(first.isConnected).toBe(true)
  })

  it('同一 shadow root 内重复请求返回同一个容器，不分裂', () => {
    const root = getFallbackOverlayRoot().getRootNode() as ShadowRoot

    const first = getOverlayContainer(root)
    const second = getOverlayContainer(root)

    expect(first).toBe(second)
    expect(first.isConnected).toBe(true)
    expect(root.contains(first)).toBe(true)
  })

  it('resolveOverlayRoot 按 显式容器 → 最近/根 theme → fallback root 优先级解析', async () => {
    const explicit = document.createElement('div')
    document.body.append(explicit)

    const outerTheme = document.createElement('web-ui-theme') as WebUiTheme
    outerTheme.appearance = 'light'
    const innerTheme = document.createElement('web-ui-theme') as WebUiTheme
    innerTheme.appearance = 'dark'
    const target = document.createElement('button')
    innerTheme.append(target)
    outerTheme.append(innerTheme)
    document.body.append(outerTheme)
    await Promise.all([waitForUpdate(outerTheme), waitForUpdate(innerTheme)])

    const outerRoot = outerTheme.getOverlayRoot()
    const innerRoot = innerTheme.getOverlayRoot()
    expect(outerRoot).toBeInstanceOf(HTMLElement)
    expect(innerRoot).toBeInstanceOf(HTMLElement)
    expect(innerRoot).not.toBe(outerRoot)

    // 显式 container 最高优先级
    expect(resolveOverlayRoot({ container: explicit, target })).toBe(explicit)

    // 有 target 时命中最近 theme
    expect(resolveOverlayRoot({ target })).toBe(innerRoot)

    // 无 target 时命中根 theme
    expect(resolveOverlayRoot()).toBe(outerRoot)

    // 无 theme 时回退到文档 fallback root
    outerTheme.remove()
    expect(resolveOverlayRoot()).toBe(getFallbackOverlayRoot())
  })
})
