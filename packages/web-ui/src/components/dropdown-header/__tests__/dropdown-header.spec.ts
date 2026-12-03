import '..'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { cleanupElement, queryA11y, waitForUpdate } from '@/shared/test-utils'

import type { WebUiDropdownHeader } from '..'

function createHeader(content = ''): WebUiDropdownHeader {
  const el = document.createElement('web-ui-dropdown-header')
  el.innerHTML = content
  document.body.appendChild(el)
  return el
}

/** 默认 slot 实际投影到的节点数——slot 投影是公开契约（ADR-0003 §5）。 */
function projectedCount(el: WebUiDropdownHeader): number {
  const slot = queryA11y<HTMLSlotElement>(el, 'slot:not([name])')
  return slot?.assignedNodes().length ?? 0
}

afterEach(() => document.body.replaceChildren())
describe('WebUiDropdownHeader 组件', () => {
  it('默认 slot 内容投影到内部容器', async () => {
    const el = createHeader('<span>分组A</span>')
    await waitForUpdate(el)

    expect(projectedCount(el)).toBe(1)

    cleanupElement(el)
  })
})
