import '..'
import '@/components/autocomplete'
import '@/components/combobox'
import '@/components/editable-text'
import '@/components/input'
import '@/components/input-number'
import '@/components/textarea'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { query, resolveColor } from '@/shared/test-utils'

const ACCENT_PROBE = '#d93870'
const CARET_PROBE_A = '#128a5c'
const CARET_PROBE_B = '#7b3fe4'

afterEach(() => document.body.replaceChildren())

const cases: Array<{
  name: string
  mount: () => Promise<{ host: HTMLElement; target: HTMLElement }>
}> = [
  {
    name: 'web-ui-input',
    mount: async () => {
      const el = document.createElement('web-ui-input')
      document.body.append(el)
      await el.updateComplete
      return { host: el, target: query<HTMLInputElement>(el.shadowRoot, 'input') }
    }
  },
  {
    name: 'web-ui-input-number',
    mount: async () => {
      const el = document.createElement('web-ui-input-number')
      document.body.append(el)
      await el.updateComplete
      return { host: el, target: query<HTMLInputElement>(el.shadowRoot, 'input') }
    }
  },
  {
    name: 'web-ui-textarea',
    mount: async () => {
      const el = document.createElement('web-ui-textarea')
      document.body.append(el)
      await el.updateComplete
      return { host: el, target: query<HTMLTextAreaElement>(el.shadowRoot, 'textarea') }
    }
  },
  {
    name: 'web-ui-combobox',
    mount: async () => {
      const el = document.createElement('web-ui-combobox')
      document.body.append(el)
      await el.updateComplete
      return { host: el, target: query<HTMLInputElement>(el.shadowRoot, '.combobox-input') }
    }
  },
  {
    name: 'web-ui-editable-text',
    mount: async () => {
      const el = document.createElement('web-ui-editable-text')
      el.value = 'hello'
      document.body.append(el)
      await el.updateComplete
      el.focus()
      await el.updateComplete
      return { host: el, target: query<HTMLElement>(el.shadowRoot, '.editor') }
    }
  },
  {
    name: 'web-ui-autocomplete（默认 trigger）',
    mount: async () => {
      const el = document.createElement('web-ui-autocomplete')
      document.body.append(el)
      await el.updateComplete
      const innerInput = query<HTMLElement>(el.shadowRoot, 'web-ui-input')
      return { host: el, target: query<HTMLInputElement>(innerInput.shadowRoot, 'input') }
    }
  },
  {
    name: 'web-ui-autocomplete（自定义 slot="trigger"）',
    mount: async () => {
      const el = document.createElement('web-ui-autocomplete')
      const nativeInput = document.createElement('input')
      nativeInput.setAttribute('slot', 'trigger')
      el.append(nativeInput)
      document.body.append(el)
      await el.updateComplete
      return { host: el, target: nativeInput }
    }
  }
]

describe('输入组件光标颜色契约（浏览器）', () => {
  it.each(cases)('$name 默认跟随 --wui-color-accent 且支持 --wui-color-caret 自定义', async ({ mount }) => {
    const { host, target } = await mount()

    expect(getComputedStyle(target).caretColor).not.toBe(getComputedStyle(target).color)

    host.style.setProperty('--wui-color-accent', ACCENT_PROBE)
    expect(getComputedStyle(target).caretColor).toBe(resolveColor(ACCENT_PROBE))

    host.style.setProperty('--wui-color-caret', CARET_PROBE_A)
    expect(getComputedStyle(target).caretColor).toBe(resolveColor(CARET_PROBE_A))

    host.style.setProperty('--wui-color-caret', CARET_PROBE_B)
    expect(getComputedStyle(target).caretColor).toBe(resolveColor(CARET_PROBE_B))
  })
})
