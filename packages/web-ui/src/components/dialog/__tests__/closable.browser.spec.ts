import '..'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { pollUntil, query } from '@/shared/test-utils'

import type { WebUiDialog } from '..'

afterEach(() => document.body.replaceChildren())

type Upgradable = HTMLElement & { updateComplete?: Promise<unknown> }

function createDialog(innerHTML = ''): WebUiDialog {
  const el = document.createElement('web-ui-dialog')
  el.innerHTML = innerHTML
  document.body.append(el)
  return el
}

/**
 * 关闭 button 是嵌套自定义元素（dialog > web-ui-button > web-ui-icon）。只等 dialog 的
 * updateComplete 时 button 尚未 upgrade，宿主没有 shadow 内容，量到的宽度是 0。
 */
async function openDialog(el: WebUiDialog) {
  el.open = true
  await el.updateComplete
  const button = el.shadowRoot?.querySelector<Upgradable>('web-ui-button') ?? null
  await button?.updateComplete
  const icon = button?.shadowRoot?.querySelector<Upgradable>('web-ui-icon') ?? null
  await icon?.updateComplete
  await settleEnterTransform(el)
  await new Promise(resolve => requestAnimationFrame(resolve))
}

/**
 * dialog 进场有 `transform: scale(1.1 → 1)`，未落定时 getBoundingClientRect 会带上
 * 缩放。`is-visible` 由 presence 在 showModal 之后才补上，所以这里按「变换已收敛」
 * 这个条件轮询，而不是等一个固定时长、也不靠 getAnimations 的条数。
 */
async function settleEnterTransform(el: WebUiDialog) {
  const dialog = query<HTMLElement>(el.shadowRoot, 'dialog')
  await pollUntil(() => {
    const transform = getComputedStyle(dialog.querySelector<HTMLElement>('.wui-dialog-body')!).transform
    return transform === 'none' || transform === 'matrix(1, 0, 0, 1, 0, 0)'
  }, 'Expected the dialog enter transform to settle at scale(1)')
}

/**
 * 按「有可访问名」定位关闭 button，不依赖内部 class，也不钉名字的字面量。
 * 具体叫什么属于本地化内容，改语言不该让这批几何测试集体变红。
 */
function closeButtonOf(el: WebUiDialog): HTMLElement | null {
  return (
    [...(el.shadowRoot?.querySelectorAll<HTMLElement>('[aria-label]') ?? [])].find(
      button => button.getAttribute('aria-label')?.trim() !== ''
    ) ?? null
  )
}

function closeRectOf(el: WebUiDialog): DOMRect {
  const button = closeButtonOf(el)
  if (!button) throw new Error('Expected the close button to exist')
  return button.getBoundingClientRect()
}

function cardRectOf(el: WebUiDialog): DOMRect {
  const dialog = query<HTMLElement>(el.shadowRoot, 'dialog')
  return dialog.getBoundingClientRect()
}

describe('WebUiDialog closable（浏览器几何）', () => {
  // button 的位置契约只钉**用户可感知的边界关系**（在卡片内、与标题同行），不钉偏移像素：
  // 日后调主题 spacing 令牌不该变成改测试。
  it('headless 模式下 button 浮在卡片内，不压出卡片边界', async () => {
    const el = createDialog('<section>自定义主体</section>')
    el.headless = true
    el.closable = true
    await openDialog(el)

    const close = closeRectOf(el)
    const card = cardRectOf(el)

    expect(close.width).toBeGreaterThan(0)
    expect(close.top).toBeGreaterThan(card.top)
    expect(close.right).toBeLessThanOrEqual(card.right)
    expect(close.bottom).toBeLessThanOrEqual(card.bottom)
  })

  it('header 带里 button 与标题同行，且在标题右侧', async () => {
    const el = createDialog('<span slot="header">标题</span>')
    el.closable = true
    await openDialog(el)

    const title = el.querySelector<HTMLElement>('[slot="header"]')!
    const titleRect = title.getBoundingClientRect()
    const close = closeRectOf(el)

    expect(close.left).toBeGreaterThanOrEqual(titleRect.right)
    // 同行：button 纵向落在标题行范围内，而不是被推到标题下方。
    expect(close.top).toBeLessThan(titleRect.bottom)
    expect(close.bottom).toBeGreaterThan(titleRect.top)
  })

  it('点击 button 在真实浏览器里关闭原生 dialog', async () => {
    const el = createDialog()
    el.closable = true
    await openDialog(el)

    const dialog = query<HTMLDialogElement>(el.shadowRoot, 'dialog')
    expect(dialog.open).toBe(true)

    const closeBtn = closeButtonOf(el)
    expect(closeBtn).not.toBeNull()
    closeBtn!.click()
    await el.updateComplete

    expect(el.open).toBe(false)
  })

  it('不启用 closable 时不产生关闭 button', async () => {
    const el = createDialog('<span slot="header">标题</span>')
    await openDialog(el)

    expect(closeButtonOf(el)).toBeNull()
  })
})
