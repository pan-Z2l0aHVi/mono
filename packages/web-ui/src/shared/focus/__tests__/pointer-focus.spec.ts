import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test'

import {
  getCurrentFocusModality,
  installPointerFocusSuppression,
  resetPointerFocusState,
  runWithPointerFocusSuppressed,
  runWithRestoredFocusModality,
  syncPointerFocusForActiveElement
} from '../pointer-focus'

/**
 * 指针输入后的 focus ring 抑制（政策第 3 条「可访问性契约」）。
 *
 * Safari 等引擎在指针点击后仍让 `:focus-visible` 命中新聚焦元素，于是点击打开/关闭
 * drawer/dialog/context-menu/dropdown/popover 时会冒出 focus ring；键盘导航则必须看得见。
 * 断言全部落在 `data-wui-pointer-focus` 这一公开标记与模态契约上。
 */
let dispose = () => {}

beforeAll(() => {
  dispose = installPointerFocusSuppression()
})

afterAll(() => dispose())

afterEach(() => {
  vi.useRealTimers()
  resetPointerFocusState()
  document.body.replaceChildren()
})

function mountFocusTarget(): HTMLButtonElement {
  const host = document.createElement('div')
  const button = document.createElement('button')
  button.textContent = 'open'
  host.append(button)
  document.body.append(host)
  return button
}

describe('pointer focus suppression', () => {
  it('指针按下后聚焦的元素被标记，组件样式据此透明化 focus ring', () => {
    const button = mountFocusTarget()

    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, isPrimary: true }))
    expect(getCurrentFocusModality()).toBe('pointer')
    button.focus()

    expect(button.dataset.wuiPointerFocus).toBe('true')
  })

  it('键盘导航后聚焦的元素不再带标记，focus ring 恢复可见', () => {
    const button = mountFocusTarget()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, composed: true }))
    expect(getCurrentFocusModality()).toBe('keyboard')
    button.focus()

    expect(button.hasAttribute('data-wui-pointer-focus')).toBe(false)
  })

  it('排除纯修饰键、锁键、Escape、Ctrl/Meta/Alt 组合键、媒体键与空 key，不切回 keyboard 模态', () => {
    vi.useFakeTimers()
    const button = mountFocusTarget()

    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, isPrimary: true }))
    button.focus()
    expect(getCurrentFocusModality()).toBe('pointer')
    expect(button.dataset.wuiPointerFocus).toBe('true')

    const excludedEvents: KeyboardEventInit[] = [
      // 空 key
      { key: '' },
      // 纯修饰键
      { key: 'Shift', shiftKey: true },
      { key: 'Control', ctrlKey: true },
      { key: 'Alt', altKey: true },
      { key: 'Meta', metaKey: true },
      { key: 'AltGraph' },
      { key: 'OS' },
      { key: 'Super' },
      { key: 'Hyper' },
      { key: 'Fn' },
      { key: 'Symbol' },
      // 锁键
      { key: 'CapsLock' },
      { key: 'NumLock' },
      { key: 'ScrollLock' },
      { key: 'FnLock' },
      { key: 'SymbolLock' },
      // Escape（含 Shift+Escape）
      { key: 'Escape' },
      { key: 'Escape', shiftKey: true },
      // Ctrl / Meta / Alt 组合键
      { key: 'c', ctrlKey: true },
      { key: 'k', metaKey: true },
      { key: 'Tab', altKey: true },
      { key: 'F4', altKey: true },
      { key: 'p', ctrlKey: true, shiftKey: true },
      { key: 'F10', ctrlKey: true, shiftKey: true },
      // 媒体键与兼容音量键名
      { key: 'MediaPlayPause' },
      { key: 'MediaTrackNext' },
      { key: 'MediaStop' },
      { key: 'AudioVolumeUp' },
      { key: 'AudioVolumeDown' },
      { key: 'AudioVolumeMute' },
      { key: 'VolumeUp' },
      { key: 'VolumeDown' },
      { key: 'VolumeMute' }
    ]

    for (const init of excludedEvents) {
      document.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, composed: true }))
      expect(getCurrentFocusModality()).toBe('pointer')
      expect(button.dataset.wuiPointerFocus).toBe('true')
    }

    // 模拟运行时 key 缺失的合成事件（如 Chromium autofill 伪 KeyboardEvent）
    const missingKeyEvent = new KeyboardEvent('keydown', { bubbles: true, composed: true })
    Object.defineProperty(missingKeyEvent, 'key', { value: undefined })
    document.dispatchEvent(missingKeyEvent)
    expect(getCurrentFocusModality()).toBe('pointer')
    expect(button.dataset.wuiPointerFocus).toBe('true')

    // 超过 1000ms 时间窗后，此前排除键未破坏 pointerActive，归还焦点仍可抑制焦点环
    vi.advanceTimersByTime(5000)
    button.blur()
    runWithRestoredFocusModality('pointer', () => button.focus())
    expect(button.dataset.wuiPointerFocus).toBe('true')
  })

  it('保留 Shift+F10 与所有普通字符、编辑、导航及功能键，立即切回 keyboard 模态并清除标记', () => {
    const button = mountFocusTarget()

    const keyboardSwitchingEvents: KeyboardEventInit[] = [
      // 上下文与功能键
      { key: 'F10', shiftKey: true },
      { key: 'F10' },
      { key: 'F1' },
      { key: 'F12' },
      { key: 'ContextMenu' },
      // 普通字符与输入法键
      { key: 'a' },
      { key: 'A', shiftKey: true },
      { key: '1' },
      { key: ' ' },
      { key: '/' },
      { key: 'Process' },
      { key: 'Dead' },
      { key: 'Unidentified' },
      // 编辑键
      { key: 'Backspace' },
      { key: 'Delete' },
      { key: 'Insert' },
      // 导航与激活键
      { key: 'Tab' },
      { key: 'Tab', shiftKey: true },
      { key: 'ArrowDown' },
      { key: 'ArrowUp', shiftKey: true },
      { key: 'Enter' },
      { key: 'Home' },
      { key: 'End' },
      { key: 'PageUp' },
      { key: 'PageDown' }
    ]

    for (const init of keyboardSwitchingEvents) {
      button.blur()
      document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, isPrimary: true }))
      button.focus()
      expect(getCurrentFocusModality()).toBe('pointer')
      expect(button.dataset.wuiPointerFocus).toBe('true')

      document.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, composed: true }))
      expect(document.activeElement).toBe(button)
      expect(getCurrentFocusModality()).toBe('keyboard')
      expect(button.hasAttribute('data-wui-pointer-focus')).toBe(false)
    }
  })

  it('runWithPointerFocusSuppressed 绕过 1000ms 时间窗并支持嵌套与异常安全释放', () => {
    vi.useFakeTimers()
    const first = mountFocusTarget()
    const second = mountFocusTarget()

    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, isPrimary: true }))
    vi.advanceTimersByTime(5000)
    expect(getCurrentFocusModality()).toBe('keyboard')

    runWithPointerFocusSuppressed(() => {
      runWithPointerFocusSuppressed(() => {
        first.focus()
      })
      // 内层退出后外层仍处于抑制深度
      second.focus()
    })
    expect(second.dataset.wuiPointerFocus).toBe('true')

    // 异常退出时深度计数必须安全归零，不污染后续键盘聚焦
    expect(() =>
      runWithPointerFocusSuppressed(() => {
        throw new Error('boom')
      })
    ).toThrow('boom')

    first.focus()
    expect(first.hasAttribute('data-wui-pointer-focus')).toBe(false)
  })

  it('嵌套 Shadow DOM 内指针聚焦会穿透标记深层宿主，并在键盘导航后一并清除', () => {
    const outer = document.createElement('div')
    const outerShadow = outer.attachShadow({ mode: 'open' })
    const innerHost = document.createElement('div')
    const innerShadow = innerHost.attachShadow({ mode: 'open' })
    const button = document.createElement('button')
    button.textContent = 'close'

    innerShadow.append(button)
    outerShadow.append(innerHost)
    document.body.append(outer)

    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true, isPrimary: true }))
    button.focus()
    syncPointerFocusForActiveElement()

    expect(button.dataset.wuiPointerFocus).toBe('true')
    expect(innerHost.dataset.wuiPointerFocus).toBe('true')
    expect(outer.dataset.wuiPointerFocus).toBe('true')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, composed: true }))

    expect(button.hasAttribute('data-wui-pointer-focus')).toBe(false)
    expect(innerHost.hasAttribute('data-wui-pointer-focus')).toBe(false)
    expect(outer.hasAttribute('data-wui-pointer-focus')).toBe(false)
  })

  it('runWithRestoredFocusModality 在指针打开超窗后仍抑制，但有效键盘输入切回键盘态后保留焦点环', () => {
    vi.useFakeTimers()
    const target = mountFocusTarget()

    // 1. 指针打开后停留 >1000ms，未切回键盘态（如按 Escape）：仍抑制焦点环
    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, isPrimary: true }))
    vi.advanceTimersByTime(5000)
    runWithRestoredFocusModality('pointer', () => target.focus())
    expect(target.dataset.wuiPointerFocus).toBe('true')

    // 2. 指针打开后用户按 Enter 切回键盘态：归还焦点时不再抑制
    target.blur()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
    runWithRestoredFocusModality('pointer', () => target.focus())
    expect(target.hasAttribute('data-wui-pointer-focus')).toBe(false)

    // 3. 键盘打开（modality='keyboard'）：即使 pointerActive 仍为 true（超窗后）也不强制抑制
    target.blur()
    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, isPrimary: true }))
    vi.advanceTimersByTime(5000)
    runWithRestoredFocusModality('keyboard', () => target.focus())
    expect(target.hasAttribute('data-wui-pointer-focus')).toBe(false)
  })
})
