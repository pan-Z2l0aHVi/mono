import '..'
import '@/components/button'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'

import { query, flush, flushSlotChange, queryA11y } from '@/shared/test-utils'

import type { WebUiBadge } from '..'

afterEach(() => document.body.replaceChildren())

function createBadge(content?: string): WebUiBadge {
  const el = document.createElement('web-ui-badge')
  el.count = 3
  if (content !== undefined) el.innerHTML = content
  document.body.append(el)
  return el
}

function expectBadgeOverContent(el: WebUiBadge): void {
  const status = queryA11y(el, '[role="status"]')
  if (!status) throw new Error('web-ui-badge 缺少状态角标')

  const hostBox = el.getBoundingClientRect()
  const badgeBox = status.getBoundingClientRect()
  const centerX = badgeBox.left + badgeBox.width / 2
  const centerY = badgeBox.top + badgeBox.height / 2
  // 默认向内收拢锚点（相对 50% 外挂更靠内，同时仍跨在宿主右上角上）
  expect(hostBox.right - centerX).toBeGreaterThan(1)
  expect(centerX).toBeGreaterThan(hostBox.left)
  expect(badgeBox.right).toBeGreaterThan(hostBox.right)
  expect(centerY - hostBox.top).toBeGreaterThan(1)
  expect(badgeBox.top).toBeLessThan(hostBox.top)
  expect(getComputedStyle(status).boxShadow).not.toBe('none')
}

function expectBadgeInline(el: WebUiBadge): void {
  const status = queryA11y(el, '[role="status"]')
  if (!status) throw new Error('web-ui-badge 缺少状态角标')
  expect(status.getBoundingClientRect().top).toBeGreaterThanOrEqual(el.getBoundingClientRect().top)
}

describe('web-ui-badge 尺寸（浏览器）', () => {
  it('数字与圆点尺寸可分别配置，状态播报保持可用', async () => {
    const el = createBadge('<span>消息</span>')
    el.style.setProperty('--wui-badge-size', '24px')
    el.style.setProperty('--wui-badge-dot-size', '12px')
    await el.updateComplete
    const count = query<HTMLElement>(el.shadowRoot, '[role="status"]')
    expect(count.offsetHeight).toBe(24)
    expect(count.offsetWidth).toBeGreaterThanOrEqual(24)
    el.dot = true
    await el.updateComplete
    const dot = query<HTMLElement>(el.shadowRoot, '[role="status"]')
    expect(dot.offsetHeight).toBe(12)
    expect(dot.offsetWidth).toBe(12)
    expect(dot.getAttribute('aria-label')).toBe('Unread')
    const hostBox = el.getBoundingClientRect()
    const dotBox = dot.getBoundingClientRect()
    const dotCenterX = dotBox.left + dotBox.width / 2
    const dotCenterY = dotBox.top + dotBox.height / 2
    expect(hostBox.right - dotCenterX).toBeGreaterThan(1)
    expect(dotBox.right).toBeGreaterThan(hostBox.right)
    expect(dotCenterY - hostBox.top).toBeGreaterThan(1)
    expect(dotBox.top).toBeLessThan(hostBox.top)
  })

  it('--wui-badge-size 默认 16px，--wui-badge-font-size 与 --wui-badge-font-scale 可独立覆盖数字字号与缩放，且不影响 dot 模式', async () => {
    const el = createBadge()
    await el.updateComplete
    const status = query<HTMLElement>(el.shadowRoot, '[role="status"]')
    const text = query<HTMLElement>(el.shadowRoot, '.badge-text')

    expect(status.offsetHeight).toBe(16)
    expect(status.offsetWidth).toBeGreaterThanOrEqual(16)
    expect(getComputedStyle(status).fontSize).toBe('12px')
    expect(getComputedStyle(text).transform).toBe('matrix(0.85, 0, 0, 0.85, 0, 0)')

    el.style.setProperty('--wui-font-size-caption', '14px')
    await el.updateComplete
    expect(getComputedStyle(status).fontSize).toBe('14px')

    el.style.setProperty('--wui-badge-font-size', '15px')
    el.style.setProperty('--wui-badge-font-scale', '1')
    await el.updateComplete
    expect(getComputedStyle(status).fontSize).toBe('15px')
    expect(getComputedStyle(text).transform).toBe('matrix(1, 0, 0, 1, 0, 0)')

    el.dot = true
    await el.updateComplete
    expect(getComputedStyle(status).fontSize).toBe('0px')
    expect(el.shadowRoot?.querySelector('.badge-text')).toBeNull()
  })
})

describe('web-ui-badge 的默认插槽定位（浏览器）', () => {
  it.each([
    ['纯文本', '收件箱'],
    ['元素', '<span>收件箱</span>']
  ])('%s 内容时角标叠加在宿主右上角', async (_label, content) => {
    const el = createBadge(content)
    await el.updateComplete
    await flushSlotChange(el)

    expect(queryA11y(el, '[role="status"]')).not.toBeNull()
    expectBadgeOverContent(el)
  })

  it.each([
    ['空白文本', ' \n\t '],
    ['注释', '<!-- no visible content -->']
  ])('%s 不触发角标叠加定位', async (_label, content) => {
    const el = createBadge(content)
    await el.updateComplete
    await flushSlotChange(el)

    expect(queryA11y(el, '[role="status"]')).not.toBeNull()
    expectBadgeInline(el)
  })

  it('同一文本节点变成可见文字或空白时更新定位', async () => {
    const el = createBadge(' \t ')
    await el.updateComplete
    await flushSlotChange(el)
    expectBadgeInline(el)

    const textNode = el.firstChild
    if (!textNode || textNode.nodeType !== Node.TEXT_NODE) throw new Error('默认插槽缺少文本节点')

    textNode.textContent = '收件箱'
    await flush()
    await el.updateComplete
    expect(textNode.textContent).toBe('收件箱')
    expectBadgeOverContent(el)

    textNode.textContent = ' \t '
    await flush()
    await el.updateComplete
    expect(textNode.textContent).toBe(' \t ')
    expectBadgeInline(el)
  })

  it('插入默认插槽文本后切换为叠加定位，移除后恢复行内定位', async () => {
    const el = createBadge()
    await el.updateComplete

    el.append('收件箱')
    await flushSlotChange(el)
    expectBadgeOverContent(el)

    el.replaceChildren()
    await flushSlotChange(el)

    const status = queryA11y(el, '[role="status"]')
    if (!status) throw new Error('web-ui-badge 缺少状态角标')
    expect(status.getBoundingClientRect().top).toBeGreaterThan(el.getBoundingClientRect().top)
  })
})

describe('WebUiBadge 指针命中（浏览器）', () => {
  it('点击角标与插槽控件的重叠区域时触发控件 click', async () => {
    const badge = document.createElement('web-ui-badge')
    badge.count = 5

    const button = document.createElement('web-ui-button')
    button.textContent = 'Messages'
    badge.append(button)
    document.body.append(badge)

    await badge.updateComplete

    const status = badge.shadowRoot?.querySelector<HTMLElement>('[role="status"]')
    if (!status) throw new Error('badge 应有可访问的 status 指示')

    const buttonRect = button.getBoundingClientRect()
    const statusRect = status.getBoundingClientRect()
    const overlap = {
      left: Math.max(buttonRect.left, statusRect.left),
      right: Math.min(buttonRect.right, statusRect.right),
      top: Math.max(buttonRect.top, statusRect.top),
      bottom: Math.min(buttonRect.bottom, statusRect.bottom)
    }
    expect(overlap.right).toBeGreaterThan(overlap.left)
    expect(overlap.bottom).toBeGreaterThan(overlap.top)

    let clickCount = 0
    button.addEventListener('click', () => clickCount++)

    await page.elementLocator(button).click({
      position: {
        x: (overlap.left + overlap.right) / 2 - buttonRect.left,
        y: (overlap.top + overlap.bottom) / 2 - buttonRect.top
      }
    })

    expect(clickCount).toBe(1)
  })

  it('supports custom background color via --wui-badge-bg and falls back to danger token', async () => {
    const fallbackBadge = document.createElement('web-ui-badge')
    fallbackBadge.dot = true
    document.body.append(fallbackBadge)
    await fallbackBadge.updateComplete

    const customBadge = document.createElement('web-ui-badge')
    customBadge.dot = true
    customBadge.style.setProperty('--wui-badge-bg', 'rgb(0, 136, 254)')
    document.body.append(customBadge)
    await customBadge.updateComplete

    const fallbackEl = fallbackBadge.shadowRoot?.querySelector<HTMLElement>('.badge')
    const customEl = customBadge.shadowRoot?.querySelector<HTMLElement>('.badge')
    if (!fallbackEl || !customEl) throw new Error('expected .badge elements')

    expect(getComputedStyle(customEl).backgroundColor).toBe('rgb(0, 136, 254)')
    expect(getComputedStyle(fallbackEl).backgroundColor).not.toBe('rgb(0, 136, 254)')
  })
})
