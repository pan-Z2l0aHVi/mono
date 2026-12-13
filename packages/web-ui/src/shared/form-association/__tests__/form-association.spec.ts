import '@/components/button'
import '@/components/checkbox'
import '@/components/input'
import '@/components/input-number'
import '@/components/textarea'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { query, waitForUpdate } from '@/shared/test-utils'

afterEach(() => document.body.replaceChildren())

// 通过 web-ui-input 等真实控件驱动 shared/form-association 的原生表单生命周期。
// jsdom 不触发 form-associated custom element 的 FormData/reset 回调，
// 提交与 reset 语义由 __tests__/form-association.browser.spec.ts 覆盖；
// 此处聚焦 jsdom 可观察的属性/状态语义（声明式初始化/restore/disabled/WeakMap/opt-in）。
describe('shared/form-association（jsdom 契约）', () => {
  it('声明式 value 属性作为初始默认值', async () => {
    const form = document.createElement('form')
    const input = document.createElement('web-ui-input')
    input.setAttribute('value', 'initial')
    form.append(input)
    document.body.append(form)
    await waitForUpdate(input)

    expect(input.value).toBe('initial')
  })

  it('restoreState 应用外部恢复的状态', async () => {
    const form = document.createElement('form')
    const input = document.createElement('web-ui-input')
    form.append(input)
    document.body.append(form)
    await waitForUpdate(input)

    input.formStateRestoreCallback('restored')
    await waitForUpdate(input)
    expect(input.value).toBe('restored')
  })

  it('formDisabledCallback 禁用后控件反映禁用态，且不在宿主泄漏内部 provider 属性', async () => {
    const form = document.createElement('form')
    const input = document.createElement('web-ui-input')
    form.append(input)
    document.body.append(form)
    await waitForUpdate(input)

    expect('__formLifecycleProvider' in input).toBe(false)

    input.formDisabledCallback(true)
    await waitForUpdate(input)
    expect(query<HTMLInputElement>(input.shadowRoot, 'input').disabled).toBe(true)
    expect(input.hasAttribute('data-form-disabled')).toBe(true)

    input.formDisabledCallback(false)
    await waitForUpdate(input)
    expect(query<HTMLInputElement>(input.shadowRoot, 'input').disabled).toBe(false)
    expect(input.hasAttribute('data-form-disabled')).toBe(false)
  })

  it('仅文本输入类组件 opt-in data-form-disabled 反射，非文本控件不挂载该属性', async () => {
    const input = document.createElement('web-ui-input')
    const inputNumber = document.createElement('web-ui-input-number')
    const textarea = document.createElement('web-ui-textarea')
    const button = document.createElement('web-ui-button')
    const checkbox = document.createElement('web-ui-checkbox')
    document.body.append(input, inputNumber, textarea, button, checkbox)
    await Promise.all([
      waitForUpdate(input),
      waitForUpdate(inputNumber),
      waitForUpdate(textarea),
      waitForUpdate(button),
      waitForUpdate(checkbox)
    ])

    input.formDisabledCallback(true)
    inputNumber.formDisabledCallback(true)
    textarea.formDisabledCallback(true)
    button.formDisabledCallback(true)
    checkbox.formDisabledCallback(true)
    await Promise.all([
      waitForUpdate(input),
      waitForUpdate(inputNumber),
      waitForUpdate(textarea),
      waitForUpdate(button),
      waitForUpdate(checkbox)
    ])

    expect(input.hasAttribute('data-form-disabled')).toBe(true)
    expect(inputNumber.hasAttribute('data-form-disabled')).toBe(true)
    expect(textarea.hasAttribute('data-form-disabled')).toBe(true)
    expect(button.hasAttribute('data-form-disabled')).toBe(false)
    expect(checkbox.hasAttribute('data-form-disabled')).toBe(false)

    textarea.formDisabledCallback(false)
    await waitForUpdate(textarea)
    expect(textarea.hasAttribute('data-form-disabled')).toBe(false)
  })

  it('无值贡献控件（button）省略可选回调时 reset/restore/disabled 均安全运行', async () => {
    const button = document.createElement('web-ui-button')
    document.body.append(button)
    await waitForUpdate(button)

    expect(() => button.formResetCallback()).not.toThrow()
    expect(() => button.formStateRestoreCallback('ignored')).not.toThrow()

    button.formDisabledCallback(true)
    await waitForUpdate(button)
    expect(query<HTMLButtonElement>(button.shadowRoot, 'button').disabled).toBe(true)

    button.formDisabledCallback(false)
    await waitForUpdate(button)
    expect(query<HTMLButtonElement>(button.shadowRoot, 'button').disabled).toBe(false)
  })
})
