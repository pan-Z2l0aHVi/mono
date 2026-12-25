import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'

import { afterRenderStep, pollUntil, query, queryA11y } from '@/shared/test-utils'

import { WebUiSpinner } from '..'

function parseAlpha(color: string): number {
  const rgbaMatch = color.match(/rgba?\(([^)]+)\)/)
  if (!rgbaMatch) throw new Error(`Unexpected color serialization: ${color}`)
  const parts = rgbaMatch[1]!.split(/[\s,/]+/).filter(Boolean)
  if (parts.length < 4) return 1
  return Number.parseFloat(parts[3]!)
}

afterEach(() => {
  WebUiSpinner.hide()
  for (const dialog of document.querySelectorAll('dialog')) {
    if (dialog.open) dialog.close()
  }
  document.body.replaceChildren()
  window.scrollTo(0, 0)
})

describe('WebUiSpinner 命令式 overlay（浏览器）', () => {
  it('show() 用非模态 dialog 展示且不抢焦点，hide() 移除 host', async () => {
    const trigger = document.createElement('button')
    trigger.textContent = 'Open loading overlay'
    document.body.append(trigger)
    trigger.focus()

    const spinner = WebUiSpinner.show()
    await spinner.updateComplete

    const dialog = queryA11y<HTMLDialogElement>(spinner, 'dialog')
    await pollUntil(() => dialog?.open === true, 'spinner dialog 没有打开')
    expect(dialog?.matches(':modal')).toBe(false)
    expect(document.activeElement).toBe(trigger)

    WebUiSpinner.hide()

    expect(spinner.isConnected).toBe(false)
    expect(document.activeElement).toBe(trigger)
  })

  it('host 的 aria-label 更新后同步 dialog accessible name', async () => {
    const spinner = WebUiSpinner.show()
    await spinner.updateComplete

    const dialog = queryA11y<HTMLDialogElement>(spinner, 'dialog')
    const status = dialog?.querySelector('[role="status"]')
    expect(dialog?.getAttribute('aria-label')).toBe('Loading')
    expect(status?.getAttribute('aria-label')).toBe('Loading')

    spinner.setAttribute('aria-label', 'Synchronizing data')
    await spinner.updateComplete

    expect(dialog?.getAttribute('aria-label')).toBe('Synchronizing data')
    expect(status?.getAttribute('aria-label')).toBe('Synchronizing data')
  })

  it('不拦截底层控件的指针命中，也不锁定页面滚动', async () => {
    window.scrollTo(0, 0)
    const spacer = document.createElement('div')
    spacer.style.height = '2000px'
    const button = document.createElement('button')
    button.textContent = 'Underlying action'
    button.style.cssText = 'position:fixed;left:24px;top:24px;z-index:1'
    let underlyingClicks = 0
    button.addEventListener('click', () => underlyingClicks++)
    document.body.append(spacer, button)

    const spinner = WebUiSpinner.show()
    await spinner.updateComplete

    const rect = button.getBoundingClientRect()
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    expect(document.elementFromPoint(x, y)).toBe(button)
    await page.elementLocator(button).click()
    expect(underlyingClicks).toBe(1)

    await userEvent.wheel(document.body, { delta: { y: 300 } })
    // 滚轮的效果要到后续渲染步进才可见。
    await afterRenderStep()
    await afterRenderStep()
    expect(window.scrollY).toBeGreaterThan(0)
  })

  it('在已有原生模态层上方显示，但仍是不可交互的非模态状态', async () => {
    const underlyingDialog = document.createElement('dialog')
    const button = document.createElement('button')
    button.textContent = 'Underlying dialog action'
    underlyingDialog.append(button)
    document.body.append(underlyingDialog)
    underlyingDialog.showModal()

    const spinner = WebUiSpinner.show()
    await spinner.updateComplete

    const spinnerDialog = queryA11y<HTMLDialogElement>(spinner, 'dialog')
    await pollUntil(() => spinnerDialog?.open === true, 'spinner dialog 没有进入 top layer')
    expect(spinnerDialog?.matches(':modal')).toBe(false)
    expect(spinnerDialog?.getAttribute('aria-label')).toBe('Loading')
    expect(spinnerDialog?.hasAttribute('aria-modal')).toBe(false)
    expect(spinnerDialog?.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe('Loading')
    const rect = button.getBoundingClientRect()
    expect(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)).toBe(button)

    await userEvent.keyboard('{Escape}')

    expect(spinnerDialog?.open).toBe(true)
    expect(underlyingDialog.open).toBe(true)
  })

  it('行内带 description 时在旋转器与文本之间保留可见间距', async () => {
    const spinner = document.createElement('web-ui-spinner')
    spinner.description = 'Loading data'
    document.body.append(spinner)
    await spinner.updateComplete
    await afterRenderStep()

    const indicator = query<HTMLElement>(spinner.shadowRoot, '.wui-spinner')
    const desc = query<HTMLElement>(spinner.shadowRoot, '.spinner-description')
    const gap = desc.getBoundingClientRect().left - indicator.getBoundingClientRect().right
    expect(gap).toBeGreaterThanOrEqual(7)
  })
})

describe('WebUiSpinner variant="box"（浏览器）', () => {
  it('声明式 box 渲染半透明圆角背景盒且包裹 indicator，带 description 时垂直居中排列', async () => {
    const spinner = document.createElement('web-ui-spinner')
    spinner.variant = 'box'
    spinner.description = 'Loading image'
    document.body.append(spinner)
    await spinner.updateComplete
    await afterRenderStep()

    // 模拟外部全局 reset（如 Tailwind preflight `* { padding: 0; }`），验证内部盒模型不受宿主层 reset 覆盖
    const resetStyle = document.createElement('style')
    resetStyle.textContent = '* { padding: 0; margin: 0; }'
    document.body.append(resetStyle)
    await afterRenderStep()

    const surface = query<HTMLElement>(spinner.shadowRoot, '.wui-spinner-content')
    const surfaceStyle = getComputedStyle(surface)
    const bgAlpha = parseAlpha(surfaceStyle.backgroundColor)
    expect(bgAlpha).toBeGreaterThan(0)
    expect(bgAlpha).toBeLessThan(1)
    expect(Number.parseFloat(surfaceStyle.borderTopLeftRadius)).toBeGreaterThan(0)
    expect(Number.parseFloat(surfaceStyle.paddingTop)).toBeGreaterThan(0)

    const surfaceRect = surface.getBoundingClientRect()
    const indicator = query<HTMLElement>(spinner.shadowRoot, '.wui-spinner')
    const desc = query<HTMLElement>(spinner.shadowRoot, '.spinner-description')
    const indicatorRect = indicator.getBoundingClientRect()
    const descRect = desc.getBoundingClientRect()

    expect(surfaceRect.width).toBeGreaterThan(indicatorRect.width)
    expect(surfaceRect.height).toBeGreaterThan(indicatorRect.height + descRect.height)
    expect(descRect.top).toBeGreaterThan(indicatorRect.bottom)

    // 切回 icon 后恢复水平排列且背景清除
    spinner.variant = 'icon'
    await spinner.updateComplete
    await afterRenderStep()

    expect(parseAlpha(getComputedStyle(surface).backgroundColor)).toBe(0)
    const iconIndicatorRect = indicator.getBoundingClientRect()
    const iconDescRect = desc.getBoundingClientRect()
    expect(iconDescRect.left).toBeGreaterThan(iconIndicatorRect.right)
  })

  it('声明式 box 搭配 description slot 时同样垂直居中排列', async () => {
    const spinner = document.createElement('web-ui-spinner')
    spinner.variant = 'box'
    const slotText = document.createElement('span')
    slotText.slot = 'description'
    slotText.textContent = 'Syncing media'
    spinner.append(slotText)
    document.body.append(spinner)
    await spinner.updateComplete
    await afterRenderStep()

    const indicator = query<HTMLElement>(spinner.shadowRoot, '.wui-spinner')
    const indicatorRect = indicator.getBoundingClientRect()
    const slotRect = slotText.getBoundingClientRect()

    expect(slotRect.top).toBeGreaterThan(indicatorRect.bottom)
  })

  it('命令式 show({ variant: "box" }) 将背景绘在 overlay-content 且不拦截底层点击', async () => {
    const button = document.createElement('button')
    button.textContent = 'Underlying button'
    button.style.cssText = 'position:fixed;left:24px;top:24px;z-index:1'
    let clicks = 0
    button.addEventListener('click', () => clicks++)
    document.body.append(button)

    const spinner = WebUiSpinner.show({ variant: 'box', description: 'Processing' })
    await spinner.updateComplete
    await afterRenderStep()

    expect(getComputedStyle(spinner).display).toBe('contents')
    const content = query<HTMLElement>(spinner.shadowRoot, '.wui-spinner-overlay-content')
    const contentStyle = getComputedStyle(content)
    const bgAlpha = parseAlpha(contentStyle.backgroundColor)
    expect(bgAlpha).toBeGreaterThan(0)
    expect(bgAlpha).toBeLessThan(1)
    expect(Number.parseFloat(contentStyle.borderTopLeftRadius)).toBeGreaterThan(0)

    const indicator = query<HTMLElement>(spinner.shadowRoot, '.wui-spinner')
    const desc = query<HTMLElement>(spinner.shadowRoot, '.spinner-description')
    expect(desc.getBoundingClientRect().top).toBeGreaterThan(indicator.getBoundingClientRect().bottom)

    await page.elementLocator(button).click()
    expect(clicks).toBe(1)
  })
})
