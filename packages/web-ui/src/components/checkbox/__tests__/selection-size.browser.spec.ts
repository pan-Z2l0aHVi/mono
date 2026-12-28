import '..'
import '@/components/radio'

import { afterEach, expect, it } from 'vite-plus/test'

import type { WebUiIcon } from '@/components/icon'
import type { WebUiRadio } from '@/components/radio'
import { mountElement, query, waitForUpdate } from '@/shared/test-utils'

import type { WebUiCheckbox } from '..'

afterEach(() => document.body.replaceChildren())

it('外框尺寸改变时对勾和圆点按比例变化，内部图形可以独立覆盖', async () => {
  const checkbox = mountElement<WebUiCheckbox>('web-ui-checkbox', { attrs: { checked: '' } })
  const radio = mountElement<WebUiRadio>('web-ui-radio', { attrs: { checked: '' } })
  checkbox.style.setProperty('--wui-selection-control-size', '30px')
  radio.style.setProperty('--wui-selection-control-size', '30px')
  await Promise.all([waitForUpdate(checkbox), waitForUpdate(radio)])
  const icon = query<WebUiIcon>(checkbox.shadowRoot, 'web-ui-icon')
  await icon.updateComplete
  const svg = query(icon.shadowRoot, 'svg')
  const dot = query<HTMLElement>(radio.shadowRoot, '.wui-radio-dot')
  const boxSize = query(checkbox.shadowRoot, '.wui-checkbox-box').getBoundingClientRect().width
  expect(svg.getBoundingClientRect().width).toBe(boxSize + 2)
  // 圆点默认走 radio/style.css 的 control/3 公式：按关系断言，不钉 10px（token 覆盖半边在下面）。
  const circleSize = query(radio.shadowRoot, '.wui-radio-circle').getBoundingClientRect().width
  expect(dot.offsetWidth).toBeCloseTo(circleSize / 3, 5)
  checkbox.style.setProperty('--wui-checkbox-icon-size', '20px')
  radio.style.setProperty('--wui-radio-dot-size', '8px')
  expect(svg.getBoundingClientRect().width).toBe(20)
  expect(dot.offsetWidth).toBe(8)
  expect(query(checkbox.shadowRoot, '.wui-checkbox-box').getBoundingClientRect().width).toBe(30)
  expect(query(radio.shadowRoot, '.wui-radio-circle').getBoundingClientRect().width).toBe(30)
})

it('indicator 与 label 间距默认 8px，checkbox 与 radio 同步并可通过 token 覆盖', async () => {
  const checkbox = mountElement<WebUiCheckbox>('web-ui-checkbox', { html: '选项' })
  const radio = mountElement<WebUiRadio>('web-ui-radio', { html: '选项' })
  await Promise.all([waitForUpdate(checkbox), waitForUpdate(radio)])
  const checkboxControl = query<HTMLElement>(checkbox.shadowRoot, '.wui-checkbox')
  const radioControl = query<HTMLElement>(radio.shadowRoot, '.wui-radio')

  expect(getComputedStyle(checkboxControl).columnGap).toBe('8px')
  expect(getComputedStyle(radioControl).columnGap).toBe('8px')

  checkbox.style.setProperty('--wui-selection-control-gap', '4px')
  radio.style.setProperty('--wui-selection-control-gap', '4px')
  expect(getComputedStyle(checkboxControl).columnGap).toBe('4px')
  expect(getComputedStyle(radioControl).columnGap).toBe('4px')
})
