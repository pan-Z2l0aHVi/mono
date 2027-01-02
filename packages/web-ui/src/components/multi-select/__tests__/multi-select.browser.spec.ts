import '..'
import '../../theme'
import '@/components/option'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import type { WebUiPopover } from '@/components/popover'
import { getPortalPanel, getThemedPortalPanel, pollUntil, query, queryA11y } from '@/shared/test-utils'

afterEach(() => document.body.replaceChildren())

describe('WebUiMultiSelect 组件（浏览器）', () => {
  it('保持严格单行并在宽度不足时自动折叠为 +N，下拉打开后仍可操作 +N popover 且双浮层互不冲突', async () => {
    const el = document.createElement('web-ui-multi-select')
    el.style.setProperty('--wui-input-width', '220px')
    el.innerHTML = `
      <web-ui-option value="a" label="Alpha Engineering"></web-ui-option>
      <web-ui-option value="b" label="Beta Design"></web-ui-option>
      <web-ui-option value="c" label="Gamma Product"></web-ui-option>
      <web-ui-option value="d" label="Delta Research"></web-ui-option>
    `
    document.body.append(el)
    await el.updateComplete
    const control = query<HTMLElement>(el.shadowRoot, '.multi-select-control')
    const singleLineHeight = control.offsetHeight
    expect(singleLineHeight).toBeGreaterThan(0)

    el.value = ['a', 'b', 'c', 'd']
    await el.updateComplete

    await pollUntil(() => Boolean(queryA11y(el, '.token-overflow')), '+N 折叠胶囊未出现')

    expect(control.offsetHeight).toBe(singleLineHeight)
    expect(getComputedStyle(control).overflow).not.toBe('clip')

    const overflow = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
    expect(overflow.textContent?.trim()).toMatch(/^\+\d+$/)

    const visiblePills = el.shadowRoot!.querySelectorAll('.token-list .token-pill')
    expect(visiblePills.length).toBeGreaterThanOrEqual(1)
    expect(visiblePills.length).toBeLessThan(4)

    const popover = query<WebUiPopover>(el.shadowRoot, '.token-overflow-popover')
    expect(popover.disabled).toBe(false)

    // 打开下拉后 +N popover 保持可用，且可与下拉共存
    el.show({ instant: true })
    await el.updateComplete
    expect(el.isOpen).toBe(true)
    expect(popover.disabled).toBe(false)

    overflow.click()
    await pollUntil(() => popover.isOpen && getPortalPanel('dialog') !== null, '下拉打开时点击 +N 未弹出 popover')
    expect(el.isOpen).toBe(true)

    // 点击 Portal popover 外围 padding 区不触发下拉 outside-click 关闭
    const dialogPanel = getPortalPanel('dialog')!
    dialogPanel.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await el.updateComplete
    expect(el.isOpen).toBe(true)

    // Escape 分层关闭：第一次只关 +N popover，第二次再关下拉
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }))
    await pollUntil(() => !popover.isOpen, '第一次 Escape 未关闭 +N popover')
    expect(el.isOpen).toBe(true)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }))
    await pollUntil(() => !el.isOpen, '第二次 Escape 未关闭下拉面板')
  })

  it('焦点环与 select 统一：键盘聚焦显示 3px outline 且不裁剪，焦点离开 +N 按钮时自动收起 popover', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-multi-select')
    el.style.setProperty('--wui-input-width', '220px')
    el.maxTags = 1
    el.innerHTML = `
      <web-ui-option value="a" label="Alpha"></web-ui-option>
      <web-ui-option value="b" label="Beta"></web-ui-option>
      <web-ui-option value="c" label="Gamma"></web-ui-option>
    `
    el.value = ['a', 'b', 'c']
    const outsideBtn = document.createElement('button')
    outsideBtn.textContent = 'Outside'
    theme.append(el, outsideBtn)
    document.body.append(theme)
    await el.updateComplete

    await pollUntil(() => Boolean(queryA11y(el, '.token-overflow')), '+N 折叠胶囊未出现')

    const control = query<HTMLElement>(el.shadowRoot, '.multi-select-control')
    const tokenArea = query<HTMLElement>(el.shadowRoot, '.token-area')
    expect(getComputedStyle(control).overflow).not.toBe('clip')
    const tokenStyle = getComputedStyle(tokenArea)
    expect(Number.parseFloat(tokenStyle.paddingLeft)).toBeGreaterThan(0)
    expect(tokenStyle.paddingLeft).toBe(tokenStyle.paddingRight)

    // 键盘聚焦 trigger 触发 :focus-visible 可见外轮廓与正偏移
    el.focus()
    await el.updateComplete
    const cs = getComputedStyle(control)
    expect(cs.outlineStyle).not.toBe('none')
    expect(Number.parseFloat(cs.outlineWidth)).toBeGreaterThan(0)
    expect(Number.parseFloat(cs.outlineOffset)).toBeGreaterThan(0)

    // 聚焦 +N 不自动弹出（trigger="hover,click"），按 Enter 打开后移焦到外部按钮自动收起
    const overflowBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
    const popover = query<WebUiPopover>(el.shadowRoot, '.token-overflow-popover')
    overflowBtn.focus()
    await el.updateComplete
    expect(popover.isOpen).toBe(false)

    overflowBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
    await pollUntil(() => popover.isOpen && getThemedPortalPanel(theme, 'dialog') !== null, 'Enter 未打开 +N popover')

    // 先回到 +N 再离开到外部按钮，应通过 +N 上的 @focusout 自动收起 popover
    overflowBtn.focus()
    outsideBtn.focus()
    await pollUntil(() => !popover.isOpen, '焦点离开 +N 后 popover 未自动收起')
  })

  it('max-tags 硬上限生效，且极窄容器下仍保留至少 1 个截断 Token', async () => {
    const el = document.createElement('web-ui-multi-select')
    el.style.setProperty('--wui-input-width', '130px')
    el.maxTags = 1
    el.innerHTML = `
      <web-ui-option value="long" label="Extremely Long Label Name"></web-ui-option>
      <web-ui-option value="b" label="Second"></web-ui-option>
    `
    el.value = ['long', 'b']
    document.body.append(el)
    await el.updateComplete

    await pollUntil(() => queryA11y(el, '.token-overflow')?.textContent?.trim() === '+1', '+1 折叠胶囊未稳定')

    const pills = el.shadowRoot!.querySelectorAll('.token-list .token-pill')
    expect(pills.length).toBe(1)
    expect(query<HTMLElement>(el.shadowRoot, '.token-overflow').textContent?.trim()).toBe('+1')
  })

  it('纯键盘闭环：+N 按钮 ArrowDown 进入 Portal 胶囊弹窗、方向键漫游、删除并恢复焦点', async () => {
    const el = document.createElement('web-ui-multi-select')
    el.style.setProperty('--wui-input-width', '220px')
    el.maxTags = 1
    el.innerHTML = `
      <web-ui-option value="a" label="Alpha"></web-ui-option>
      <web-ui-option value="b" label="Beta"></web-ui-option>
      <web-ui-option value="c" label="Gamma"></web-ui-option>
    `
    el.value = ['a', 'b', 'c']
    document.body.append(el)
    await el.updateComplete

    await pollUntil(() => Boolean(queryA11y(el, '.token-overflow')), '+N 溢出按钮未出现')

    const overflowBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
    expect(overflowBtn.getAttribute('aria-label')).toBe('2 more selected')
    overflowBtn.focus()
    overflowBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))

    const popover = query<WebUiPopover>(el.shadowRoot, '.token-overflow-popover')
    await pollUntil(() => popover.isOpen && getPortalPanel('dialog') !== null, 'portal popover 未挂载')

    const panel = getPortalPanel('dialog')!
    const portalRoot = panel.getRootNode() as ShadowRoot
    const list = query<HTMLElement>(panel, '.token-overflow-list')
    const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>('.token-remove'))
    expect(buttons.length).toBe(3)
    await pollUntil(() => portalRoot.activeElement === buttons[0], '首项删除按钮未获得焦点')

    // ArrowRight 漫游到第 2 个删除按钮
    buttons[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }))
    expect(portalRoot.activeElement).toBe(buttons[1])

    // 键盘触发删除第 2 项（Beta），剩余 2 项仍折叠（+1），焦点保持在弹窗下一项（Gamma）
    buttons[1].dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 0 }))
    await pollUntil(() => list.querySelectorAll('.token-remove').length === 2, '弹窗列表未更新为 2 项')
    expect(el.value).toEqual(['a', 'c'])
    const remainingButtons = Array.from(list.querySelectorAll<HTMLButtonElement>('.token-remove'))
    expect(portalRoot.activeElement).toBe(remainingButtons[1])

    // 再删 1 项（Gamma），剩余 1 项不再溢出（+N 卸载），焦点安全回到主触发区
    remainingButtons[1].dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 0 }))
    await pollUntil(() => queryA11y(el, '.token-overflow') === null, '+N 折叠胶囊未卸载')
    expect(el.value).toEqual(['a'])
    expect(queryA11y(el, '.token-overflow')).toBeNull()
    expect(el.shadowRoot!.activeElement).toBe(query(el.shadowRoot, '.multi-select-trigger'))
  })

  it('原生 form 集成：支持 required 校验、FormData 同名多条提交与 form.reset()', async () => {
    const form = document.createElement('form')
    const el = document.createElement('web-ui-multi-select')
    el.setAttribute('name', 'fruits')
    el.setAttribute('required', '')
    el.innerHTML = `
      <web-ui-option value="apple" label="Apple"></web-ui-option>
      <web-ui-option value="banana" label="Banana"></web-ui-option>
    `
    form.append(el)
    document.body.append(form)
    await el.updateComplete

    expect(form.checkValidity()).toBe(false)

    el.value = ['apple', 'banana']
    await el.updateComplete
    expect(form.checkValidity()).toBe(true)
    expect(new FormData(form).getAll('fruits')).toEqual(['apple', 'banana'])

    form.reset()
    await el.updateComplete
    expect(el.value).toEqual([])
    expect(form.checkValidity()).toBe(false)
  })

  it('内联 <svg slot="prefix"> 在 +N 折叠时行内胶囊与溢出弹窗各自持有独立 DOM 节点', async () => {
    const el = document.createElement('web-ui-multi-select')
    el.style.setProperty('--wui-input-width', '220px')
    el.maxTags = 1
    el.innerHTML = `
      <web-ui-option value="a" label="Alpha">
        <svg slot="prefix" data-test-svg="alpha" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"></circle></svg>
      </web-ui-option>
      <web-ui-option value="b" label="Beta">
        <svg slot="prefix" data-test-svg="beta" viewBox="0 0 16 16"><rect width="12" height="12"></rect></svg>
      </web-ui-option>
    `
    el.value = ['a', 'b']
    document.body.append(el)
    await el.updateComplete

    await pollUntil(() => Boolean(queryA11y(el, '.token-overflow')), '+N 折叠胶囊未出现')

    const inlineSvg = query<SVGElement>(el.shadowRoot, '.token-list .token-pill .token-prefix-custom svg')
    expect(inlineSvg.getAttribute('data-test-svg')).toBe('beta')

    const overflowBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
    overflowBtn.click()
    const popover = query<WebUiPopover>(el.shadowRoot, '.token-overflow-popover')
    await pollUntil(() => popover.isOpen && getPortalPanel('dialog') !== null, '+N 弹窗未打开')

    const panel = getPortalPanel('dialog')!
    const portalSvgs = Array.from(panel.querySelectorAll<SVGElement>('.token-prefix-custom svg'))
    expect(portalSvgs.map(svg => svg.getAttribute('data-test-svg'))).toEqual(['alpha', 'beta'])
    // 行内胶囊的前缀 SVG 未被 Lit 搬走，且与弹窗内节点为独立实例
    const inlineSvgAfter = query<SVGElement>(el.shadowRoot, '.token-list .token-pill .token-prefix-custom svg')
    expect(inlineSvgAfter.getAttribute('data-test-svg')).toBe('beta')
    expect(inlineSvgAfter).not.toBe(portalSvgs[1])
  })

  it('胶囊与 +N 按钮使用 default 光标、禁用态保持 not-allowed，且西文下伸部不被截断', async () => {
    const el = document.createElement('web-ui-multi-select')
    el.style.setProperty('--wui-input-width', '240px')
    el.maxTags = 2
    el.innerHTML = `
      <web-ui-option value="jpeg" label="jpeg">jpeg</web-ui-option>
      <web-ui-option value="jpg" label="jpg">jpg</web-ui-option>
      <web-ui-option value="webp" label="webp">webp</web-ui-option>
    `
    el.value = ['jpeg', 'jpg', 'webp']
    document.body.append(el)
    await el.updateComplete
    await pollUntil(() => Boolean(queryA11y(el, '.token-overflow')), '+N 折叠胶囊未出现')

    const control = query<HTMLElement>(el.shadowRoot, '.multi-select-control')
    const pill = query<HTMLElement>(el.shadowRoot, '.token-pill')
    const label = query<HTMLElement>(el.shadowRoot, '.token-label')
    const removeBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-remove')
    const overflowBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')

    // 高度与下伸部不裁切契约：胶囊严格嵌在控件行内，且文字不纵向裁切
    const controlRect = control.getBoundingClientRect()
    const pillRect = pill.getBoundingClientRect()
    expect(pillRect.height).toBeGreaterThan(0)
    expect(pillRect.height).toBeLessThan(controlRect.height)
    expect(pillRect.top).toBeGreaterThanOrEqual(controlRect.top)
    expect(pillRect.bottom).toBeLessThanOrEqual(controlRect.bottom)
    expect(label.scrollHeight).toBeLessThanOrEqual(label.clientHeight)

    // 正常态光标：胶囊 / 删除 / +N 均为 default
    expect(getComputedStyle(control).cursor).toBe('default')
    expect(getComputedStyle(pill).cursor).toBe('default')
    expect(getComputedStyle(removeBtn).cursor).toBe('default')
    expect(getComputedStyle(overflowBtn).cursor).toBe('default')

    // disabled 态光标保持 not-allowed
    el.disabled = true
    await el.updateComplete
    expect(getComputedStyle(pill).cursor).toBe('not-allowed')
    expect(getComputedStyle(removeBtn).cursor).toBe('not-allowed')
    expect(getComputedStyle(overflowBtn).cursor).toBe('not-allowed')

    // data-form-disabled 态光标保持 not-allowed
    el.disabled = false
    el.setAttribute('data-form-disabled', '')
    await el.updateComplete
    expect(getComputedStyle(pill).cursor).toBe('not-allowed')
    expect(getComputedStyle(removeBtn).cursor).toBe('not-allowed')
    expect(getComputedStyle(overflowBtn).cursor).toBe('not-allowed')
  })

  it('溢出时 +N 位于左侧、最新选中项紧邻触发区，新增推旧进 +N，删新补旧', async () => {
    const el = document.createElement('web-ui-multi-select')
    el.style.setProperty('--wui-input-width', '260px')
    el.maxTags = 2
    el.innerHTML = `
      <web-ui-option value="a" label="Alpha">Alpha</web-ui-option>
      <web-ui-option value="b" label="Beta">Beta</web-ui-option>
      <web-ui-option value="c" label="Gamma">Gamma</web-ui-option>
      <web-ui-option value="d" label="Delta">Delta</web-ui-option>
    `
    el.value = ['a', 'b', 'c']
    document.body.append(el)
    await el.updateComplete
    await pollUntil(() => queryA11y(el, '.token-overflow')?.textContent?.trim() === '+1', '+1 折叠胶囊未出现')

    const overflowBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
    const tokenList = query<HTMLElement>(el.shadowRoot, '.token-list')
    const trigger = query<HTMLElement>(el.shadowRoot, '.multi-select-trigger')

    // 视觉顺序：[+N] -> [.token-list] -> [.multi-select-trigger]
    expect(overflowBtn.getBoundingClientRect().right).toBeLessThanOrEqual(tokenList.getBoundingClientRect().left + 0.5)
    expect(tokenList.getBoundingClientRect().right).toBeLessThanOrEqual(trigger.getBoundingClientRect().left + 0.5)

    const getVisibleLabels = () =>
      Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('.token-list .token-label')).map(n =>
        n.textContent?.trim()
      )

    expect(getVisibleLabels()).toEqual(['Beta', 'Gamma'])

    // 新增 Delta：最旧项 Beta 推入 +N，最新项 Delta 立刻可见
    el.value = ['a', 'b', 'c', 'd']
    await el.updateComplete
    await pollUntil(() => queryA11y(el, '.token-overflow')?.textContent?.trim() === '+2', '+2 未更新')
    expect(getVisibleLabels()).toEqual(['Gamma', 'Delta'])

    // 聚焦触发区并连按两次 Backspace：删除最新项 Delta，Beta 从 +N 补回
    el.focus()
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
    await el.updateComplete
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
    await el.updateComplete
    await pollUntil(() => queryA11y(el, '.token-overflow')?.textContent?.trim() === '+1', '删除后 +1 未回落')
    expect(el.value).toEqual(['a', 'b', 'c'])
    expect(getVisibleLabels()).toEqual(['Beta', 'Gamma'])
  })

  it('多选 .token-label 支持 user-select，选中主控件与溢出弹窗文案时不误弹下拉或误关弹窗', async () => {
    const el = document.createElement('web-ui-multi-select')
    el.maxTags = 1
    el.innerHTML = `
      <web-ui-option value="a" label="Alpha">Alpha</web-ui-option>
      <web-ui-option value="b" label="Beta">Beta</web-ui-option>
    `
    el.value = ['a', 'b']
    document.body.append(el)
    await el.updateComplete
    await pollUntil(() => queryA11y(el, '.token-overflow')?.textContent?.trim() === '+1', '+1 折叠胶囊未出现')

    const label = query<HTMLElement>(el.shadowRoot, '.token-list .token-label')
    expect(getComputedStyle(label).userSelect).toBe('text')

    const control = query<HTMLElement>(el.shadowRoot, '.multi-select-control')

    // 点击主控件 .token-label 不应误开下拉
    label.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    label.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await el.updateComplete
    expect(queryA11y(el, '[aria-expanded]')?.getAttribute('aria-expanded')).toBe('false')

    // 在 .token-label 上按下拖选并在控件空白区抬起（click 落在控件空白区）时，选区非空不应误开下拉
    const selection = window.getSelection()!
    const range = document.createRange()
    range.selectNodeContents(label)
    selection.removeAllRanges()
    selection.addRange(range)
    label.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    control.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await el.updateComplete
    expect(queryA11y(el, '[aria-expanded]')?.getAttribute('aria-expanded')).toBe('false')
    selection.removeAllRanges()

    // 键盘打开 +N 溢出弹窗后，按下弹窗内 .token-label 导致真实失焦时不应误关弹窗
    const overflowBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
    overflowBtn.focus()
    overflowBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
    await pollUntil(() => Boolean(getPortalPanel('dialog')), '溢出弹窗未打开')
    const panel = getPortalPanel('dialog')!
    const overflowLabel = query<HTMLElement>(panel, '.token-label')
    expect(getComputedStyle(overflowLabel).userSelect).toBe('text')

    const overflowRemove = query<HTMLButtonElement>(panel, '.token-remove')
    overflowRemove.focus()
    expect(panel.matches(':focus-within')).toBe(true)
    overflowLabel.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    overflowRemove.blur()
    expect(panel.matches(':focus-within')).toBe(false)
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    const overflowPopover = query<HTMLElement & { isOpen: boolean }>(el.shadowRoot, '.token-overflow-popover')
    expect(overflowPopover.isOpen).toBe(true)
    expect(getPortalPanel('dialog')).not.toBeNull()

    // 点击控件空白区仍可正常打开下拉
    control.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    control.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await pollUntil(
      () => queryA11y(el, '[aria-expanded]')?.getAttribute('aria-expanded') === 'true',
      '点击空白区应打开下拉'
    )
  })

  it('多选 hover 内部 +N、label、label close、clear 时均不加重外层容器，hover 控件其余区域仍正常响应', async () => {
    for (const variant of ['glass', 'secondary'] as const) {
      document.body.replaceChildren()
      const el = document.createElement('web-ui-multi-select')
      el.variant = variant
      el.clearable = true
      el.maxTags = 1
      el.style.setProperty('--wui-input-width', '220px')
      el.innerHTML = `
        <web-ui-option value="a" label="Alpha">Alpha</web-ui-option>
        <web-ui-option value="b" label="Beta">Beta</web-ui-option>
      `
      el.value = ['a', 'b']
      document.body.append(el)
      await el.updateComplete
      await pollUntil(() => Boolean(queryA11y(el, '.token-overflow')), '+N 折叠胶囊未出现')

      const control = query<HTMLElement>(el.shadowRoot, '.multi-select-control')
      const pill = query<HTMLElement>(el.shadowRoot, '.token-pill')
      const label = query<HTMLElement>(el.shadowRoot, '.token-list .token-label')
      const remove = query<HTMLButtonElement>(el.shadowRoot, '.token-list .token-remove')
      const overflow = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
      const clear = query<HTMLElement>(el.shadowRoot, '.clear-button')
      const arrow = query<HTMLElement>(el.shadowRoot, '.arrow')

      const readControlStyles = () => ({
        controlBg: getComputedStyle(control).backgroundColor,
        controlBackdrop: getComputedStyle(control).backdropFilter
      })
      const readLabelStyles = () => ({
        pillBg: getComputedStyle(pill).backgroundColor,
        labelColor: getComputedStyle(label).color,
        labelBg: getComputedStyle(label).backgroundColor,
        labelOpacity: getComputedStyle(label).opacity
      })

      const baselineControl = readControlStyles()
      const baselineLabel = readLabelStyles()

      await userEvent.hover(label)
      expect(readControlStyles()).toEqual(baselineControl)
      expect(readLabelStyles()).toEqual(baselineLabel)
      await userEvent.unhover(label)

      for (const target of [remove, overflow, clear]) {
        await userEvent.hover(target)
        expect(readControlStyles()).toEqual(baselineControl)
        await userEvent.unhover(target)
      }

      await userEvent.hover(arrow)
      expect(getComputedStyle(control).backgroundColor).not.toBe(baselineControl.controlBg)
      await userEvent.unhover(arrow)
    }
  })
})
