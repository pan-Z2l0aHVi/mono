import '..'
import '@/components/theme'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { afterRenderStep, query, waitForUpdate } from '@/shared/test-utils'

import type { WebUiTextarea } from '..'

afterEach(() => document.body.replaceChildren())

function createTextarea(attrs: Record<string, string> = {}): WebUiTextarea {
  const el = document.createElement('web-ui-textarea')
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value)
  document.body.append(el)
  return el
}

function nativeTextarea(el: WebUiTextarea): HTMLTextAreaElement {
  return query(el.shadowRoot, 'textarea')
}

function resizeHandle(el: WebUiTextarea): HTMLElement {
  return query(el.shadowRoot, '.wui-textarea-resize')
}

function dragVertically(handle: HTMLElement, deltaY: number, pointerId = 1) {
  const rect = handle.getBoundingClientRect()
  const startX = rect.left + rect.width / 2
  const startY = rect.top + rect.height / 2

  handle.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      composed: true,
      cancelable: true,
      button: 0,
      pointerId,
      clientX: startX,
      clientY: startY
    })
  )
  handle.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      composed: true,
      button: 0,
      pointerId,
      clientX: startX,
      clientY: startY + deltaY
    })
  )
  handle.dispatchEvent(
    new PointerEvent('pointerup', {
      bubbles: true,
      composed: true,
      button: 0,
      pointerId,
      clientX: startX,
      clientY: startY + deltaY
    })
  )
}

function parseAlpha(color: string): number {
  const match = color.match(/rgba?\([^,]+,[^,]+,[^,]+(?:,\s*([\d.]+))?\)/)
  if (match) return match[1] ? Number.parseFloat(match[1]) : 1
  const srgb = color.match(/\/\s*([\d.]+)\)/)
  if (srgb) return Number.parseFloat(srgb[1])
  return 1
}

describe('WebUiTextarea 自绘 resize handle（浏览器）', () => {
  it('向下拖拽增高且不受 max-height 限制，向上拖拽不低于当前 rows 自然高度', async () => {
    const el = createTextarea({ rows: '3', 'max-height': '80' })
    await waitForUpdate(el)
    await afterRenderStep()

    const textarea = nativeTextarea(el)
    const handle = resizeHandle(el)
    const initialHeight = textarea.getBoundingClientRect().height

    // 向下拖高超过 max-height（80px）
    dragVertically(handle, 120)
    await afterRenderStep()
    const expandedHeight = textarea.getBoundingClientRect().height
    expect(expandedHeight).toBeGreaterThan(Math.max(initialHeight + 100, 80))

    // 向上拖超过初始高度：应钳制回当前 rows 自然高度
    dragVertically(handle, -400)
    await afterRenderStep()
    const shrunkHeight = textarea.getBoundingClientRect().height
    expect(shrunkHeight).toBeCloseTo(initialHeight, 0)
    expect(textarea.style.height).toBe('')
  })

  it('no-resizable 与 autosize 均隐藏自绘 resize handle', async () => {
    const el = createTextarea({ 'no-resizable': '' })
    await waitForUpdate(el)
    expect(el.shadowRoot?.querySelector('.wui-textarea-resize')).toBeNull()

    el.noResizable = false
    await waitForUpdate(el)
    expect(el.shadowRoot?.querySelector('.wui-textarea-resize')).not.toBeNull()

    el.autosize = true
    await waitForUpdate(el)
    expect(el.shadowRoot?.querySelector('.wui-textarea-resize')).toBeNull()
  })

  it('disabled 态保留 resize handle 且允许拖拽调高，不聚焦 textarea', async () => {
    const el = createTextarea({ disabled: '', rows: '3' })
    await waitForUpdate(el)
    await afterRenderStep()

    const textarea = nativeTextarea(el)
    const handle = resizeHandle(el)
    const before = textarea.getBoundingClientRect().height

    dragVertically(handle, 60)
    await afterRenderStep()

    expect(textarea.getBoundingClientRect().height).toBeGreaterThan(before + 40)
    expect(el.shadowRoot?.activeElement).toBeNull()
  })

  it('有/无 suffix 时 resize handle 相对容器右下角位置不变', async () => {
    const el = createTextarea({ full: '', rows: '3' })
    await waitForUpdate(el)
    await afterRenderStep()

    const inner = query<HTMLElement>(el.shadowRoot, '.wui-textarea-inner')
    const handle = resizeHandle(el)
    const innerRectBefore = inner.getBoundingClientRect()
    const handleRectBefore = handle.getBoundingClientRect()
    const rightOffsetBefore = innerRectBefore.right - handleRectBefore.right
    const bottomOffsetBefore = innerRectBefore.bottom - handleRectBefore.bottom

    const suffix = document.createElement('span')
    suffix.slot = 'suffix'
    suffix.textContent = '最多 200 字'
    el.append(suffix)
    await waitForUpdate(el)
    await afterRenderStep()

    const innerRectAfter = inner.getBoundingClientRect()
    const handleRectAfter = handle.getBoundingClientRect()
    expect(Math.abs(innerRectAfter.right - handleRectAfter.right - rightOffsetBefore)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(innerRectAfter.bottom - handleRectAfter.bottom - bottomOffsetBefore)).toBeLessThanOrEqual(0.5)
  })

  it('resize handle 颜色比 clear 按钮更浅（关系不变量）', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-textarea')
    el.clearable = true
    el.value = 'hello'
    theme.append(el)
    document.body.append(theme)

    try {
      await waitForUpdate(el)
      await afterRenderStep()

      const handleColor = getComputedStyle(resizeHandle(el)).color
      const clearBtn = query<HTMLElement>(el.shadowRoot, 'web-ui-button[variant="ghost"]')
      const clearColor = getComputedStyle(clearBtn).color

      expect(parseAlpha(handleColor)).toBeGreaterThan(0)
      expect(parseAlpha(handleColor)).toBeLessThan(parseAlpha(clearColor))
    } finally {
      theme.remove()
    }
  })

  it('动态增大 rows 后，已缩小的手动高度不会低于新的 rows 自然高度', async () => {
    const el = createTextarea({ rows: '2' })
    await waitForUpdate(el)
    await afterRenderStep()

    const textarea = nativeTextarea(el)
    const handle = resizeHandle(el)
    dragVertically(handle, 10)
    await afterRenderStep()
    const heightAfterSmallDrag = textarea.getBoundingClientRect().height

    el.rows = 6
    await waitForUpdate(el)
    await afterRenderStep()

    expect(textarea.getBoundingClientRect().height).toBeGreaterThan(heightAfterSmallDrag)
  })
})
