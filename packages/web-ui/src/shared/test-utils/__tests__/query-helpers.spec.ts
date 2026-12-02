import { afterEach, describe, expect, it } from 'vite-plus/test'

import { getDialog, query, queryA11y } from '@/shared/test-utils'

afterEach(() => document.body.replaceChildren())

function shadowHost(html: string): HTMLElement {
  const el = document.createElement('div')
  el.attachShadow({ mode: 'open' }).innerHTML = html
  document.body.append(el)
  return el
}

/*
 * 失败点必须在查询处：`query` 缺失即抛错并带上选择器，而不是把 `null` 交给下游，
 * 让报错落在几行之后的属性访问上。
 *
 * 反事实：把 `query` 的 `if (!el) throw` 去掉改成 `return el as T`，下面两条抛错用例都会红。
 */
describe('query：取 shadow root 里的元素', () => {
  it('查到时返回带类型的元素', () => {
    const el = shadowHost('<dialog class="target"></dialog>')

    const found = query<HTMLDialogElement>(el.shadowRoot, 'dialog')

    expect(found).toBeInstanceOf(HTMLDialogElement)
    expect(found.classList.contains('target')).toBe(true)
  })

  it('元素缺失时抛错，且错误里带选择器', () => {
    const el = shadowHost('<span></span>')

    expect(() => query(el.shadowRoot, 'dialog')).toThrowError('query("dialog")')
  })

  it('root 为 null 时抛错，而不是把 undefined 交给下游', () => {
    expect(() => query(null, 'dialog')).toThrowError('query("dialog")')
  })
})

describe('queryA11y：允许缺失的 shadow 查询', () => {
  it('查到时返回带类型的元素', () => {
    const el = shadowHost('<dialog class="target"></dialog>')

    const found = queryA11y<HTMLDialogElement>(el, 'dialog')

    expect(found).toBeInstanceOf(HTMLDialogElement)
    expect(found?.classList.contains('target')).toBe(true)
  })

  it('元素缺失时返回 null，不抛错', () => {
    const el = shadowHost('<span></span>')

    expect(queryA11y(el, 'dialog')).toBeNull()
  })

  it('宿主没有 shadow root 时返回 null', () => {
    const el = document.createElement('div')
    document.body.append(el)

    expect(queryA11y(el, 'dialog')).toBeNull()
  })
})

describe('getDialog：shadow root 里的原生 dialog', () => {
  it('返回 dialog 本身，可直接读它的状态', () => {
    const el = shadowHost('<dialog open></dialog>')

    expect(getDialog(el).open).toBe(true)
  })

  it('没有 dialog 时抛错', () => {
    const el = shadowHost('<span></span>')

    expect(() => getDialog(el)).toThrowError('query("dialog")')
  })
})
