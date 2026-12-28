import '..'
import '@/components/checkbox'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { waitForUpdate } from '@/shared/test-utils'

afterEach(() => document.body.replaceChildren())

async function createGroup(direction: 'horizontal' | 'vertical') {
  const group = document.createElement('web-ui-checkbox-group')
  group.setAttribute('direction', direction)
  for (const [value, label] of [
    ['a', 'A'],
    ['b', 'B']
  ] as const) {
    const checkbox = document.createElement('web-ui-checkbox')
    checkbox.setAttribute('value', value)
    checkbox.textContent = label
    group.append(checkbox)
  }
  document.body.append(group)
  await waitForUpdate(group)
  await Promise.all(
    [...group.querySelectorAll<HTMLElement & { updateComplete: Promise<unknown> }>('web-ui-checkbox')].map(
      checkbox => checkbox.updateComplete
    )
  )
  return group
}

describe('CheckboxGroup 成员间距（浏览器）', () => {
  it('横向默认 16px、纵向默认 8px，并支持通过 CSS token 覆盖', async () => {
    const horizontal = await createGroup('horizontal')
    const vertical = await createGroup('vertical')

    expect(getComputedStyle(horizontal).columnGap).toBe('16px')
    expect(getComputedStyle(vertical).rowGap).toBe('8px')

    horizontal.style.setProperty('--wui-checkbox-group-horizontal-gap', '24px')
    expect(getComputedStyle(horizontal).columnGap).toBe('24px')

    vertical.style.setProperty('--wui-checkbox-group-vertical-gap', '12px')
    expect(getComputedStyle(vertical).rowGap).toBe('12px')
  })
})
