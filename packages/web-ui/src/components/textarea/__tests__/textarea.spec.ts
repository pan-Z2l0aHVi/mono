import '..'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { query, cleanupElement, mountElement, queryA11y, waitForUpdate } from '@/shared/test-utils'

import type { WebUiTextarea } from '..'

afterEach(() => document.body.replaceChildren())

/**
 * 共有契约（value/disabled 默认值、属性反射、input・change・focus・blur 事件、
 * value 双向同步、formAssociated）见
 * `src/shared/form-association/__tests__/text-control-contract.spec.ts`；
 * 命名 slot 的分配数量见同目录 `named-slot-presence.spec.ts`。
 * 本文件只保留 textarea 特有的公开契约。
 */
const createTextarea = (attrs?: Record<string, string>): WebUiTextarea =>
  mountElement<WebUiTextarea>('web-ui-textarea', { attrs })

const nativeTextarea = (el: WebUiTextarea): HTMLTextAreaElement => query<HTMLTextAreaElement>(el.shadowRoot, 'textarea')

describe('WebUiTextarea 组件特有契约', () => {
  it('rows 默认 3', async () => {
    const el = createTextarea()
    await waitForUpdate(el)
    expect(nativeTextarea(el).rows).toBe(3)
    cleanupElement(el)
  })

  it('disabled 时点击容器不聚焦原生 textarea', async () => {
    const el = createTextarea()
    el.disabled = true
    await waitForUpdate(el)

    const textarea = nativeTextarea(el)
    // 原生 textarea 的直接父容器即点击区域，用结构关系而非内部 class 定位
    textarea.parentElement!.click()

    expect(el.shadowRoot?.activeElement, 'disabled 组件不得把焦点交给原生控件').toBeNull()
    cleanupElement(el)
  })

  it('focus() 聚焦原生 textarea', async () => {
    const el = createTextarea()
    await waitForUpdate(el)

    const native = nativeTextarea(el)
    el.focus()
    expect(el.shadowRoot?.activeElement).toBe(native)
    cleanupElement(el)
  })

  it('blur() 移焦原生 textarea', async () => {
    const el = createTextarea()
    await waitForUpdate(el)

    el.focus()
    el.blur()
    expect(el.shadowRoot?.activeElement).toBeNull()
    cleanupElement(el)
  })

  it('select() 委托原生 textarea 全选当前值', async () => {
    const el = createTextarea({ value: 'hello' })
    await waitForUpdate(el)

    const native = nativeTextarea(el)
    el.select()

    expect(native.selectionStart).toBe(0)
    expect(native.selectionEnd).toBe(native.value.length)
    cleanupElement(el)
  })

  it('disabled 时 select() 与 focus() 一样安全 no-op', async () => {
    const el = createTextarea({ value: 'hello' })
    el.disabled = true
    await waitForUpdate(el)

    const native = nativeTextarea(el)
    native.setSelectionRange(1, 1)
    el.select()
    el.focus()

    expect(native.selectionStart, 'disabled 时 select() 不得改动选区').toBe(1)
    expect(native.selectionEnd).toBe(1)
    expect(el.shadowRoot?.activeElement).toBeNull()
    cleanupElement(el)
  })

  it('原生 textarea 未渲染时 select() 不抛错', () => {
    const el = document.createElement('web-ui-textarea')
    expect(() => el.select()).not.toThrow()
  })

  it('将 aria-label 转发给原生 textarea', async () => {
    const el = createTextarea({ 'aria-label': '个人简介' })
    await waitForUpdate(el)
    expect(nativeTextarea(el).getAttribute('aria-label')).toBe('个人简介')
    cleanupElement(el)
  })

  it('将 aria-labelledby 转发给原生 textarea', async () => {
    const el = createTextarea({ 'aria-labelledby': 'bio-label' })
    await waitForUpdate(el)
    expect(nativeTextarea(el).getAttribute('aria-labelledby')).toBe('bio-label')
    cleanupElement(el)
  })

  it('clearable 有值时清除 button 派发一次 input 并把 value 置空', async () => {
    const el = createTextarea()
    el.clearable = true
    el.value = 'hello'
    await waitForUpdate(el)

    const events: Event[] = []
    el.addEventListener('input', e => events.push(e))

    const clear = queryA11y(el, '[aria-label="Clear"]')
    if (!clear) throw new Error('clearable textarea 有值时应渲染清除 button')
    ;(clear as HTMLElement).click()

    expect(events).toHaveLength(1)
    expect(el.value).toBe('')
    cleanupElement(el)
  })

  it('aria-clear-label 覆盖清除 button 的无障碍名称', async () => {
    const el = createTextarea({ 'aria-clear-label': '清空内容' })
    el.clearable = true
    el.value = 'hello'
    await waitForUpdate(el)

    expect(queryA11y(el, '[aria-label="清空内容"]')).toBeTruthy()
    cleanupElement(el)
  })

  it('readonly 时不渲染清除 button', async () => {
    const el = createTextarea()
    el.clearable = true
    el.readonly = true
    el.value = 'hello'
    await waitForUpdate(el)
    expect(queryA11y(el, '[aria-label="Clear"]')).toBeNull()
    cleanupElement(el)
  })

  it('disabled 时不渲染清除 button', async () => {
    const el = createTextarea()
    el.clearable = true
    el.disabled = true
    el.value = 'hello'
    await waitForUpdate(el)

    expect(queryA11y(el, '[aria-label="Clear"]')).toBeNull()
    cleanupElement(el)
  })

  it('clearable 无值时也不渲染清除 button', async () => {
    const el = createTextarea()
    el.clearable = true
    await waitForUpdate(el)
    expect(queryA11y(el, '[aria-label="Clear"]')).toBeNull()
    cleanupElement(el)
  })

  it('通过 labelledby-bridge 跨 Shadow DOM 桥接外部 aria-labelledby 文本', async () => {
    const label = document.createElement('span')
    label.id = 'ext-textarea-label'
    label.textContent = '备注信息'
    document.body.appendChild(label)

    const el = createTextarea()
    el.setAttribute('aria-labelledby', 'ext-textarea-label')
    await waitForUpdate(el)

    const native = el.shadowRoot?.querySelector('textarea')
    expect(native?.getAttribute('aria-label')).toBe('备注信息')

    cleanupElement(el)
    label.remove()
  })

  it('formDisabledCallback 向宿主反射 data-form-disabled 属性', async () => {
    const el = createTextarea()
    await waitForUpdate(el)

    el.formDisabledCallback(true)
    expect(el.hasAttribute('data-form-disabled')).toBe(true)

    el.formDisabledCallback(false)
    expect(el.hasAttribute('data-form-disabled')).toBe(false)

    cleanupElement(el)
  })
})
