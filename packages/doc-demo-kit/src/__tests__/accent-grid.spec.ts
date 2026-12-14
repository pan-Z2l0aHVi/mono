// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vite-plus/test'

import { findDropdownItemFromEvent, navigateDropdownGridKeydown } from '../app-shell/accent-grid'

function createGrid(count: number) {
  const grid = document.createElement('div')
  const focusSpies: Array<ReturnType<typeof vi.fn<() => void>>> = []
  const items = Array.from({ length: count }, (_, index) => {
    const item = document.createElement('web-ui-dropdown-item')
    const focusSpy = vi.fn<() => void>()
    item.dataset.index = String(index)
    item.setAttribute('data-wui-menu-focus-suppressed', '')
    item.focusItem = focusSpy
    focusSpies.push(focusSpy)
    grid.append(item)
    return item
  })
  return { grid, items, focusSpies }
}

describe('accent-grid', () => {
  it('优先从 composedPath 中解析 web-ui-dropdown-item', () => {
    const { items } = createGrid(2)
    const inner = document.createElement('span')
    items[1]!.append(inner)

    const event = new Event('click')
    Object.defineProperty(event, 'composedPath', {
      value: () => [inner, items[1]!]
    })
    expect(findDropdownItemFromEvent(event)).toBe(items[1])
  })

  it('按四列网格循环导航并清除 focus-suppressed', () => {
    const { grid, items, focusSpies } = createGrid(8)

    const press = (key: string, fromItem: HTMLElement) => {
      const event = new KeyboardEvent('keydown', { key, cancelable: true })
      Object.defineProperty(event, 'composedPath', { value: () => [fromItem, grid] })
      const handled = navigateDropdownGridKeydown(event, grid, 4)
      return { event, handled }
    }

    const right = press('ArrowRight', items[0]!)
    expect(right.handled).toBe(true)
    expect(right.event.defaultPrevented).toBe(true)
    expect(items[1]!.hasAttribute('data-wui-menu-focus-suppressed')).toBe(false)
    expect(focusSpies[1]).toHaveBeenCalledTimes(1)

    const down = press('ArrowDown', items[1]!)
    expect(down.handled).toBe(true)
    expect(focusSpies[5]).toHaveBeenCalledTimes(1)

    const wrapLeft = press('ArrowLeft', items[0]!)
    expect(wrapLeft.handled).toBe(true)
    expect(focusSpies[7]).toHaveBeenCalledTimes(1)

    const wrapUp = press('ArrowUp', items[1]!)
    expect(wrapUp.handled).toBe(true)
    expect(focusSpies[5]).toHaveBeenCalledTimes(2)
  })

  it('忽略修饰键与非方向键', () => {
    const { grid, items } = createGrid(8)
    const metaRight = new KeyboardEvent('keydown', { key: 'ArrowRight', metaKey: true, cancelable: true })
    Object.defineProperty(metaRight, 'composedPath', { value: () => [items[0]!, grid] })
    expect(navigateDropdownGridKeydown(metaRight, grid, 4)).toBe(false)
    expect(metaRight.defaultPrevented).toBe(false)

    const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true })
    Object.defineProperty(enter, 'composedPath', { value: () => [items[0]!, grid] })
    expect(navigateDropdownGridKeydown(enter, grid, 4)).toBe(false)
  })
})
