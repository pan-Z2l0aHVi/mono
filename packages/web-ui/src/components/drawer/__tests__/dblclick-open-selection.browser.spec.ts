import '..'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { queryA11y } from '@/shared/test-utils'
import { realDoubleClick, realDragSelectText, waitForOpenTransition } from '@/shared/test-utils/real-gesture'

import type { WebUiDrawer } from '..'

afterEach(() => {
  document.getSelection()?.removeAllRanges()
  document.body.replaceChildren()
})

/** 可被双击选词的触发文本：宽度与字号都要够，否则双击落在空白处选不出词。 */
function createTrigger(text: string): HTMLElement {
  const trigger = document.createElement('div')
  trigger.textContent = text
  trigger.style.cssText = 'width:420px;padding:20px;font-size:20px'
  document.body.append(trigger)
  return trigger
}

function createDrawer(): WebUiDrawer {
  const component = document.createElement('web-ui-drawer')
  component.textContent = 'drawer 正文里的可读文本'
  document.body.append(component)
  return component
}

describe('WebUiDrawer 双击打开的选区（浏览器）', () => {
  it('双击打开后不留选区', async () => {
    const trigger = createTrigger('双击这里打开 drawer 的触发卡片文本 alpha')
    const component = createDrawer()
    trigger.addEventListener('dblclick', () => {
      component.open = true
    })

    await realDoubleClick(trigger)
    await component.updateComplete

    // 前提：overlay 真的打开了，否则「没有选区」是因为根本没开而伪通过。
    expect(component.open).toBe(true)
    expect(queryA11y<HTMLDialogElement>(component, 'dialog')?.open).toBe(true)
    // 断言 rangeCount 而不是 toString()：选区被重解析后可能塌成一条空 range，
    // 此时 toString() 已经是空串，只有 rangeCount 还留着这条 range。
    expect(document.getSelection()?.rangeCount).toBe(0)
    expect(document.getSelection()?.toString()).toBe('')
  })

  it('打开后正文仍可手动拖选', async () => {
    const trigger = createTrigger('双击这里打开 drawer 的触发卡片文本 alpha')
    const component = createDrawer()
    trigger.addEventListener('dblclick', () => {
      component.open = true
    })
    await realDoubleClick(trigger)
    await component.updateComplete
    await waitForOpenTransition(component)

    // 不用一刀切 user-select: none 换「打开没选区」：drawer 内文本照旧可选。
    // 必须是真实拖拽：程序化 addRange 绕开 user-select，drawer 被改成
    // `user-select: none` 时那种写法照样绿，守不住这里要守的东西。
    const body = component.firstChild!
    await realDragSelectText(body)
    expect(document.getSelection()?.toString()).toBe('drawer 正文里的可读文本')
  })
})
