import '..'
import '../../theme'
import '@/components/option'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'

import type { WebUiOption } from '@/components/option'
import { getPortalPanel, pollUntil, query, queryA11y, waitForFrame } from '@/shared/test-utils'

afterEach(() => document.body.replaceChildren())

// 无头浏览器的静止光标位于视口左上角；关闭或展开 overlay 时，Chrome 可能在光标下
// 重算 hover 并给 option 派发 pointerover，干扰纯键盘状态断言。这个用例不验证指针，
// 因此挂载点隔离真实指针命中，同时保留程序化聚焦与键盘输入。
const mountKeyboardIsolated = () => {
  const mountPoint = document.createElement('div')
  mountPoint.style.pointerEvents = 'none'
  document.body.append(mountPoint)
  return mountPoint
}

/** 把 option 高亮用的背景 token 解析成计算后的颜色，避免在断言里抄 rgb 字面量。 */
const highlightColor = (scope: Element): string => {
  const probe = document.createElement('span')
  probe.style.backgroundColor = 'var(--wui-color-border, rgb(0 0 0 / 0.1))'
  scope.append(probe)
  const color = getComputedStyle(probe).backgroundColor
  probe.remove()
  return color
}

describe('WebUiSelect 组件（浏览器）', () => {
  it('选项迁入 portal 后保留宿主的尺寸变量', async () => {
    const select = document.createElement('web-ui-select')
    select.portal = true
    select.style.setProperty('--wui-option-height', '44px')
    select.innerHTML = '<web-ui-option value="a">Apple</web-ui-option>'
    document.body.append(select)
    await select.updateComplete
    query<HTMLElement>(select.shadowRoot, '[role="combobox"]').click()
    await pollUntil(() => Boolean(getPortalPanel('listbox')), 'portal 面板没有挂载')
    const option = query<WebUiOption>(getPortalPanel('listbox'), 'web-ui-option')
    await option.updateComplete
    expect(query<HTMLElement>(option.shadowRoot, '.option-label').offsetHeight).toBe(44)
  })

  it('默认 option 高度对齐 --wui-control-size（36px），面板圆角同心对齐（22px），并转发 --wui-control-size', async () => {
    const select = document.createElement('web-ui-select')
    select.portal = true
    select.innerHTML = '<web-ui-option value="a">Apple</web-ui-option>'
    document.body.append(select)
    await select.updateComplete
    query<HTMLElement>(select.shadowRoot, '[role="combobox"]').click()
    await pollUntil(() => Boolean(getPortalPanel('listbox')), 'portal 面板没有挂载')
    const panel = getPortalPanel('listbox')!
    const option = query<WebUiOption>(panel, 'web-ui-option')
    await option.updateComplete
    const triggerHeight = query<HTMLElement>(select.shadowRoot, '[role="combobox"]').offsetHeight
    expect(query<HTMLElement>(option.shadowRoot, '.option-label').offsetHeight).toBe(triggerHeight)
    expect(Number.parseFloat(getComputedStyle(panel).borderRadius)).toBeGreaterThan(0)

    // 关闭并改写 --wui-control-size，验证转发到 portal；--wui-menu-item-height 优先级高于 --wui-control-size
    select.remove()
    const sized = document.createElement('web-ui-select')
    sized.portal = true
    sized.style.setProperty('--wui-control-size', '40px')
    sized.innerHTML = '<web-ui-option value="a">Apple</web-ui-option>'
    document.body.append(sized)
    await sized.updateComplete
    query<HTMLElement>(sized.shadowRoot, '[role="combobox"]').click()
    await pollUntil(() => Boolean(getPortalPanel('listbox')), 'sized portal 面板没有挂载')
    const sizedOption = query<WebUiOption>(getPortalPanel('listbox'), 'web-ui-option')
    await sizedOption.updateComplete
    expect(query<HTMLElement>(sizedOption.shadowRoot, '.option-label').offsetHeight).toBe(40)

    sized.remove()
    const overridden = document.createElement('web-ui-select')
    overridden.portal = true
    overridden.style.setProperty('--wui-control-size', '40px')
    overridden.style.setProperty('--wui-menu-item-height', '44px')
    overridden.innerHTML = '<web-ui-option value="a">Apple</web-ui-option>'
    document.body.append(overridden)
    await overridden.updateComplete
    query<HTMLElement>(overridden.shadowRoot, '[role="combobox"]').click()
    await pollUntil(() => Boolean(getPortalPanel('listbox')), 'overridden portal 面板没有挂载')
    const overriddenOption = query<WebUiOption>(getPortalPanel('listbox'), 'web-ui-option')
    await overriddenOption.updateComplete
    expect(query<HTMLElement>(overriddenOption.shadowRoot, '.option-label').offsetHeight).toBe(44)
  })

  it('host aria-label gives the combobox an accessible name', async () => {
    const select = document.createElement('web-ui-select')
    select.setAttribute('aria-label', 'Global theme')
    document.body.append(select)
    await select.updateComplete

    const root = page.elementLocator(select)
    expect(root.getByRole('combobox', { name: 'Global theme' }).length).toBe(1)
  })

  it('align 控制 trigger 内容的水平对齐（left / center / right）', async () => {
    const select = document.createElement('web-ui-select')
    select.variant = 'ghost'
    select.placeholder = '短'
    select.innerHTML = '<web-ui-option value="a" label="Option A"></web-ui-option>'
    document.body.append(select)
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '.select-trigger')
    const label = query<HTMLElement>(select.shadowRoot, '.label')
    const arrow = query<HTMLElement>(select.shadowRoot, '.arrow')

    const triggerStyle = getComputedStyle(trigger)
    const paddingLeft = Number.parseFloat(triggerStyle.paddingLeft)
    const paddingRight = Number.parseFloat(triggerStyle.paddingRight)
    const rawGap = triggerStyle.columnGap === 'normal' ? triggerStyle.gap : triggerStyle.columnGap
    const gap = rawGap === 'normal' ? 0 : Number.parseFloat(rawGap)
    expect(Number.isFinite(paddingLeft)).toBe(true)
    expect(Number.isFinite(paddingRight)).toBe(true)
    expect(Number.isFinite(gap)).toBe(true)

    // 默认 left：label 占满扣除内边距、gap 与箭头后的全部可用宽度，左边界紧贴左内边距
    const triggerRectLeft = trigger.getBoundingClientRect()
    const labelRectLeft = label.getBoundingClientRect()
    const arrowWidth = arrow.getBoundingClientRect().width
    const innerWidth = triggerRectLeft.width - paddingLeft - paddingRight
    expect(getComputedStyle(label).textAlign).toBe('left')
    expect(labelRectLeft.width).toBeCloseTo(innerWidth - arrowWidth - gap, 0)
    expect(labelRectLeft.left - triggerRectLeft.left).toBeCloseTo(paddingLeft, 0)

    // right：label 收缩贴合内容并右移至紧邻右侧箭头（中间仅隔 gap，箭头贴右内边距）
    select.align = 'right'
    await select.updateComplete
    const triggerRectRight = trigger.getBoundingClientRect()
    const labelRectRight = label.getBoundingClientRect()
    const arrowRectRight = arrow.getBoundingClientRect()
    expect(labelRectRight.width).toBeLessThan(labelRectLeft.width)
    expect(arrowRectRight.left - labelRectRight.right).toBeCloseTo(gap, 0)
    expect(triggerRectRight.right - arrowRectRight.right).toBeCloseTo(paddingRight, 0)

    // center：label 收缩贴合内容，与箭头整体居中，两侧留白等于各自计算余量且大于左右内边距
    select.align = 'center'
    await select.updateComplete
    const triggerRectCenter = trigger.getBoundingClientRect()
    const labelRectCenter = label.getBoundingClientRect()
    const arrowRectCenter = arrow.getBoundingClientRect()
    const contentWidthCenter = labelRectCenter.width + gap + arrowRectCenter.width
    const expectedSideSpace = (triggerRectCenter.width - contentWidthCenter) / 2
    const leftSpace = labelRectCenter.left - triggerRectCenter.left
    const rightSpace = triggerRectCenter.right - arrowRectCenter.right
    expect(labelRectCenter.width).toBeLessThan(labelRectLeft.width)
    expect(leftSpace).toBeGreaterThan(paddingLeft)
    expect(rightSpace).toBeGreaterThan(paddingRight)
    expect(leftSpace).toBeCloseTo(expectedSideSpace, 0)
    expect(rightSpace).toBeCloseTo(expectedSideSpace, 0)
  })
  it('align 只影响默认 trigger，overlay、option 与 custom trigger slot 均忽略 align', async () => {
    // 1. 非 portal 与 portal 模式下，align=center / right 均不得污染 overlay 与 option 对齐及默认左定位
    for (const portal of [false, true] as const) {
      const select = document.createElement('web-ui-select')
      select.portal = portal
      select.style.position = 'fixed'
      select.style.left = '24px'
      select.style.top = '40px'
      select.innerHTML = `
        <web-ui-option value="a" label="选项 A"></web-ui-option>
        <web-ui-option value="b" label="Wider option label"></web-ui-option>
      `
      document.body.append(select)
      await select.updateComplete

      const trigger = query<HTMLElement>(select.shadowRoot, '.select-trigger')
      trigger.click()
      await select.updateComplete
      if (portal) await pollUntil(() => Boolean(getPortalPanel('listbox')), 'portal 面板没有挂载')

      const overlay = portal ? getPortalPanel('listbox')! : query<HTMLElement>(select.shadowRoot, '.select-overlay')
      const option = (portal ? overlay : select).querySelector('web-ui-option')!
      await option.updateComplete
      const contentWrap = query<HTMLElement>(option.shadowRoot, '.content-wrap')

      for (const alignValue of ['center', 'right'] as const) {
        select.align = alignValue
        await select.updateComplete
        await option.updateComplete
        expect(getComputedStyle(overlay).textAlign).not.toBe(alignValue)
        expect(getComputedStyle(contentWrap).textAlign).not.toBe(alignValue)
      }

      await pollUntil(() => {
        const tRect = trigger.getBoundingClientRect()
        const oRect = overlay.getBoundingClientRect()
        return Math.abs(oRect.left - tRect.left) < 1
      }, 'align 不应改变默认 bottom-start 左对齐定位')

      select.remove()
    }

    // 2. custom trigger slot（span / div）无视 align
    for (const tag of ['span', 'div'] as const) {
      const customSelect = document.createElement('web-ui-select')
      customSelect.align = 'right'
      customSelect.style.width = '220px'
      customSelect.innerHTML = `<${tag} slot="trigger">自定义触发</${tag}><web-ui-option value="a" label="A"></web-ui-option>`
      document.body.append(customSelect)
      await customSelect.updateComplete
      await pollUntil(
        () => query<HTMLElement>(customSelect.shadowRoot, '.select-trigger').hasAttribute('data-custom-trigger'),
        'custom trigger 未标记 data-custom-trigger'
      )
      await customSelect.updateComplete

      const customTrigger = query<HTMLElement>(customSelect.shadowRoot, '.select-trigger')
      const customLabel = query<HTMLElement>(customSelect.shadowRoot, '.label')
      const paddingLeft = Number.parseFloat(getComputedStyle(customTrigger).paddingLeft)
      expect(getComputedStyle(customTrigger).justifyContent).not.toBe('flex-end')
      expect(getComputedStyle(customLabel).textAlign).not.toBe('right')
      expect(customLabel.getBoundingClientRect().left - customTrigger.getBoundingClientRect().left).toBeCloseTo(
        paddingLeft,
        0
      )

      customSelect.remove()
    }

    // 3. icon 模式（本质也是 trigger slot）同样无视 align 且保持紧凑宽度
    const iconSelect = document.createElement('web-ui-select')
    iconSelect.icon = true
    iconSelect.align = 'right'
    iconSelect.innerHTML = '<span slot="trigger">T</span><web-ui-option value="a" label="A"></web-ui-option>'
    document.body.append(iconSelect)
    await iconSelect.updateComplete
    await pollUntil(
      () => query<HTMLElement>(iconSelect.shadowRoot, '.select-trigger').hasAttribute('data-custom-trigger'),
      'icon trigger 未标记 data-custom-trigger'
    )
    await iconSelect.updateComplete

    const iconTrigger = query<HTMLElement>(iconSelect.shadowRoot, '.select-trigger')
    expect(getComputedStyle(iconTrigger).justifyContent).not.toBe('flex-end')
    expect(iconTrigger.getBoundingClientRect().width).toBeLessThan(120)

    iconSelect.remove()
  })

  it('icon 属性保留右侧箭头，左侧 slot 保持图标尺寸', async () => {
    const select = document.createElement('web-ui-select')
    select.icon = true
    select.innerHTML = `
      <span slot="trigger">T</span>
      <web-ui-option value="a" label="A"></web-ui-option>
    `
    document.body.append(select)
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '.select-trigger')
    const arrow = query<HTMLElement>(select.shadowRoot, '.arrow')
    expect(trigger.getBoundingClientRect().width).toBeGreaterThan(36)
    expect(getComputedStyle(arrow).display).not.toBe('none')
    expect(select.querySelector('[slot="trigger"]')?.textContent).toContain('T')
  })

  it('placement="bottom" 把 panel 水平居中到 trigger', async () => {
    const select = document.createElement('web-ui-select')
    select.placement = 'bottom'
    select.icon = true
    // 挂到视口中部：窄 trigger 上的居中 panel 会向两侧各溢出约 72px，贴边会触发 shift 夹取。
    select.style.position = 'fixed'
    select.style.left = '50vw'
    select.style.top = '120px'
    select.innerHTML =
      '<span slot="trigger">T</span><web-ui-option value="wide" label="Wide">A much wider option label</web-ui-option>'
    document.body.append(select)
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')
    trigger.click()
    await select.updateComplete
    const panel = query<HTMLElement>(select.shadowRoot, '[role="listbox"]')

    await pollUntil(() => {
      const triggerRect = trigger.getBoundingClientRect()
      const panelRect = panel.getBoundingClientRect()
      return Math.abs((panelRect.left + panelRect.right) / 2 - (triggerRect.left + triggerRect.right) / 2) < 1
    }, 'placement=bottom 后 panel 没有水平居中到 trigger')

    const triggerRect = trigger.getBoundingClientRect()
    const panelRect = panel.getBoundingClientRect()
    expect(panelRect.width, 'panel 需要比 trigger 宽，否则居中与 left-start 没有区别').toBeGreaterThan(
      triggerRect.width
    )
    expect(panelRect.top).toBeGreaterThan(triggerRect.bottom)
  })

  it('打开后修改 placement 会重新定位 panel', async () => {
    const select = document.createElement('web-ui-select')
    select.icon = true
    // 同 placement="bottom" 用例：挂到视口中部，避免居中 panel 被视口边缘夹取。
    select.style.position = 'fixed'
    select.style.left = '50vw'
    select.style.top = '120px'
    select.innerHTML =
      '<span slot="trigger">T</span><web-ui-option value="wide" label="Wide">A much wider option label</web-ui-option>'
    document.body.append(select)
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')
    trigger.click()
    await select.updateComplete
    expect(select.open).toBe(true)
    const panel = query<HTMLElement>(select.shadowRoot, '[role="listbox"]')

    // 默认 bottom-start：先确认左对齐，再在打开态切换，居中只能是重定位的结果。
    await pollUntil(() => {
      const triggerRect = trigger.getBoundingClientRect()
      const panelRect = panel.getBoundingClientRect()
      return Math.abs(panelRect.left - triggerRect.left) < 1
    }, '默认 bottom-start 下 panel 没有左对齐到 trigger')

    select.placement = 'bottom'
    await select.updateComplete

    await pollUntil(() => {
      const triggerRect = trigger.getBoundingClientRect()
      const panelRect = panel.getBoundingClientRect()
      return Math.abs((panelRect.left + panelRect.right) / 2 - (triggerRect.left + triggerRect.right) / 2) < 1
    }, '打开后修改 placement 没有重新定位 panel')
  })

  it('真实键盘输入可打开、导航、typeahead 并提交选择', async () => {
    const mountPoint = mountKeyboardIsolated()
    const select = document.createElement('web-ui-select')
    select.value = 'svelte'
    select.innerHTML = `
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="svelte" label="Svelte"></web-ui-option>
    `
    mountPoint.append(select)
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')
    const activeValue = () => {
      const activeId = trigger.getAttribute('aria-activedescendant')
      return Array.from(select.querySelectorAll('web-ui-option'))
        .find(option => option.id === activeId)
        ?.getAttribute('value')
    }

    trigger.focus()
    await userEvent.keyboard('{Enter}')
    await select.updateComplete
    expect(select.open).toBe(true)

    await userEvent.keyboard('{Home}')
    await select.updateComplete
    expect(activeValue()).toBe('vue')

    await userEvent.keyboard('{End}')
    await select.updateComplete
    expect(activeValue()).toBe('svelte')

    await userEvent.keyboard('r')
    await select.updateComplete
    expect(activeValue()).toBe('react')
    expect(select.value).toBe('svelte')

    await userEvent.keyboard('{Enter}')
    await select.updateComplete
    expect(select.value).toBe('react')
    expect(select.open).toBe(false)

    await userEvent.keyboard(' ')
    await select.updateComplete
    expect(select.open).toBe(true)

    await userEvent.keyboard(' ')
    await select.updateComplete
    expect(select.value).toBe('react')
    expect(select.open).toBe(false)
  })

  /*
   * 键盘导航的活动项与悬停同底：只加深背景，文字颜色沿用未选中项。蓝底白字会把「当前项」
   * 读成「已选中」，也会吃掉图标与次要文字的对比度。
   */
  it('键盘导航的活动项与悬停同底，不改文字颜色', async () => {
    const mountPoint = mountKeyboardIsolated()
    const select = document.createElement('web-ui-select')
    select.innerHTML = `
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
    `
    mountPoint.append(select)
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')
    trigger.focus()
    await userEvent.keyboard('{Enter}')
    await select.updateComplete
    await userEvent.keyboard('{Home}')
    await select.updateComplete

    const options = [...select.querySelectorAll<WebUiOption>('web-ui-option')]
    const active = options.find(option => option.hasAttribute('active'))
    const idle = options.find(option => !option.hasAttribute('active'))
    if (!active || !idle) throw new Error('缺少活动项或未选中项')
    const labelOf = (option: HTMLElement) => query<HTMLElement>(option.shadowRoot, '.option-label')

    expect(getComputedStyle(labelOf(active)).backgroundColor).toBe(highlightColor(select))
    expect(getComputedStyle(labelOf(active)).color).toBe(getComputedStyle(labelOf(idle)).color)
  })

  it.each([
    { name: 'Space', key: ' ' },
    { name: 'Enter', key: 'Enter' }
  ])('按住 $name 时忽略重复 keydown，不提交未选择的首项', async ({ key }) => {
    const mountPoint = mountKeyboardIsolated()
    const select = document.createElement('web-ui-select')
    select.innerHTML = `
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
    `
    mountPoint.append(select)
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')
    const openEvents: CustomEvent<{ open: boolean }>[] = []
    const inputEvents: Event[] = []
    const changeEvents: Event[] = []
    select.addEventListener('open-change', event => openEvents.push(event as CustomEvent<{ open: boolean }>))
    select.addEventListener('input', event => inputEvents.push(event))
    select.addEventListener('change', event => changeEvents.push(event))

    trigger.focus()
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true }))
    await select.updateComplete

    expect(select.open).toBe(true)
    expect(select.value).toBe('')
    expect(openEvents.map(event => event.detail.open)).toEqual([true])

    const dispatchRepeatedKeydown = () =>
      trigger.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true, repeat: true })
      )
    dispatchRepeatedKeydown()
    await select.updateComplete

    expect(select.open).toBe(true)
    expect(select.value).toBe('')

    for (let index = 1; index < 30; index++) dispatchRepeatedKeydown()
    await select.updateComplete

    expect(select.open).toBe(true)
    expect(select.value).toBe('')
    expect(openEvents.map(event => event.detail.open)).toEqual([true])
    expect(inputEvents).toHaveLength(0)
    expect(changeEvents).toHaveLength(0)
  })

  it('Portal panel 在 theme 作用域内挂载到 theme 自己的 overlay root', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    theme.className = 'block'
    const select = document.createElement('web-ui-select')
    select.portal = true
    select.innerHTML = '<web-ui-option value="apple">Apple</web-ui-option>'
    theme.append(select)
    document.body.append(theme)
    await theme.updateComplete
    await select.updateComplete

    query<HTMLElement>(select.shadowRoot, '[role="combobox"]').click()
    await pollUntil(
      () => Boolean(theme.getOverlayRoot()?.firstElementChild?.shadowRoot?.querySelector('[role="listbox"]')),
      'portal 面板没有挂载到 theme 的 overlay root'
    )
    await select.updateComplete

    expect(select.open).toBe(true)
    const host = theme.getOverlayRoot()?.firstElementChild as HTMLElement | null | undefined
    expect(host?.shadowRoot?.querySelector('[role="listbox"]'), 'panel 应挂在 theme 拥有的 overlay root').not.toBeNull()
  })

  it('退出过渡隐藏前重新打开 Portal panel', async () => {
    const select = document.createElement('web-ui-select')
    select.portal = true
    select.innerHTML = '<web-ui-option value="apple">Apple</web-ui-option>'
    document.body.append(select)
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')
    trigger.click()
    await pollUntil(() => Boolean(getPortalPanel('listbox')), '首次打开后 portal 面板没有挂载')

    document.body.click()
    await select.updateComplete
    trigger.click()
    await pollUntil(
      () => getPortalPanel('listbox')?.hasAttribute('hidden') === false,
      '重新打开后 portal 面板仍处于隐藏态'
    )

    const panel = getPortalPanel('listbox')
    expect(select.open).toBe(true)
    expect(panel?.hasAttribute('hidden')).toBe(false)
    expect(panel?.querySelector('web-ui-option')).not.toBeNull()
  })

  it('required 且无值时 checkValidity 应为 false，选中后为 true', async () => {
    const select = document.createElement('web-ui-select')
    select.required = true
    select.name = 'fruit'
    select.innerHTML = '<web-ui-option value="apple">Apple</web-ui-option>'
    const form = document.createElement('form')
    form.append(select)
    document.body.append(form)
    await select.updateComplete

    expect(form.checkValidity()).toBe(false)

    select.value = 'apple'
    await select.updateComplete
    expect(form.checkValidity()).toBe(true)
  })

  it('disabled 时 required 不阻塞有效性', async () => {
    const select = document.createElement('web-ui-select')
    select.required = true
    select.disabled = true
    const form = document.createElement('form')
    form.append(select)
    document.body.append(form)
    await select.updateComplete

    expect(form.checkValidity()).toBe(true)
  })

  it('打开中所在 fieldset 禁用时关闭 select 并释放 scroll lock', async () => {
    const fieldset = document.createElement('fieldset')
    const select = document.createElement('web-ui-select')
    select.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    fieldset.append(select)
    document.body.append(fieldset)
    await select.updateComplete

    const combobox = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')
    combobox.click()
    await select.updateComplete
    expect(select.open).toBe(true)

    fieldset.disabled = true
    await select.updateComplete

    expect(select.open).toBe(false)
    expect(combobox.getAttribute('aria-expanded')).toBe('false')
    expect(combobox.getAttribute('aria-activedescendant')).toBeFalsy()
    expect(document.documentElement.style.overflow).toBe('')
  })

  it('Portal open 时 fieldset 禁用会关闭、restore 内容并释放 scroll lock', async () => {
    const fieldset = document.createElement('fieldset')
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const select = document.createElement('web-ui-select')
    select.portal = true
    select.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    fieldset.append(select)
    theme.append(fieldset)
    document.body.append(theme)
    await theme.updateComplete
    await select.updateComplete

    const getThemePortalPanel = () =>
      theme.getOverlayRoot()?.firstElementChild?.shadowRoot?.querySelector('[role="listbox"]') ?? null

    const combobox = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')
    combobox.click()
    await pollUntil(() => Boolean(getThemePortalPanel()), 'portal 面板没有挂载到 theme 的 overlay root')
    expect(select.open).toBe(true)

    fieldset.disabled = true
    await select.updateComplete
    await pollUntil(() => !getThemePortalPanel() && !select.open, 'Expected disabled select to close and dispose')

    expect(combobox.getAttribute('aria-expanded')).toBe('false')
    expect(combobox.getAttribute('aria-activedescendant')).toBeFalsy()
    expect(document.documentElement.style.overflow).toBe('')
    expect(select.querySelector('web-ui-option')).not.toBeNull()
  })

  it('内容清空时立即隐藏 panel，不播空盒退场过渡', async () => {
    const select = document.createElement('web-ui-select')
    select.innerHTML = '<web-ui-option value="a" label="A"></web-ui-option>'
    document.body.append(select)
    await select.updateComplete

    select.show({ instant: true })
    await select.updateComplete
    await waitForFrame()

    const panel = query<HTMLElement>(select.shadowRoot, '[role="listbox"]')
    expect(panel.hidden).toBe(false)

    query<WebUiOption>(select, 'web-ui-option').remove()
    // 一帧远短于退场过渡：此刻仍可见就说明走了动画，而不是内容已空就落隐藏态。
    await waitForFrame()

    expect(select.isOpen).toBe(false)
    expect(panel.hidden).toBe(true)
  })

  it('variant="glass" 保留毛玻璃底色，secondary/ghost 移除 .wui-glass 并切换背景', async () => {
    const select = document.createElement('web-ui-select')
    select.innerHTML = '<web-ui-option value="a" label="A"></web-ui-option>'
    document.body.append(select)
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '.select-trigger')
    expect(trigger.classList.contains('wui-glass')).toBe(true)
    expect(getComputedStyle(trigger).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')

    select.variant = 'secondary'
    await select.updateComplete
    expect(trigger.classList.contains('wui-glass')).toBe(false)
    const secondaryBg = getComputedStyle(trigger).backgroundColor
    expect(secondaryBg).not.toBe('rgba(0, 0, 0, 0)')

    select.variant = 'ghost'
    await select.updateComplete
    expect(trigger.classList.contains('wui-glass')).toBe(false)
    expect(getComputedStyle(trigger).backgroundColor).toBe('rgba(0, 0, 0, 0)')
  })

  it('icon 与 secondary/ghost 组合保持图标布局，且 hover/open 态加深触发器背景', async () => {
    const select = document.createElement('web-ui-select')
    select.icon = true
    select.variant = 'secondary'
    select.innerHTML = '<span slot="trigger">★</span><web-ui-option value="a" label="A"></web-ui-option>'
    document.body.append(select)
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '.select-trigger')
    expect(select.hasAttribute('icon')).toBe(true)
    expect(trigger.classList.contains('wui-glass')).toBe(false)
    expect(queryA11y(select, '.select-label')).toBeNull()

    const secondaryRest = getComputedStyle(trigger).backgroundColor
    expect(secondaryRest).not.toBe('rgba(0, 0, 0, 0)')

    await userEvent.hover(trigger)
    await pollUntil(
      () => getComputedStyle(trigger).backgroundColor !== secondaryRest,
      'secondary hover 态应加深触发器背景'
    )
    const secondaryHover = getComputedStyle(trigger).backgroundColor

    await userEvent.unhover(trigger)
    select.show({ instant: true })
    await select.updateComplete
    const secondaryOpen = getComputedStyle(trigger).backgroundColor
    expect(secondaryOpen).not.toBe(secondaryRest)
    expect(secondaryOpen).not.toBe(secondaryHover)

    select.hide({ instant: true })
    select.variant = 'ghost'
    await select.updateComplete
    expect(trigger.classList.contains('wui-glass')).toBe(false)
    expect(getComputedStyle(trigger).backgroundColor).toBe('rgba(0, 0, 0, 0)')

    await userEvent.hover(trigger)
    await pollUntil(
      () => getComputedStyle(trigger).backgroundColor !== 'rgba(0, 0, 0, 0)',
      'ghost hover 态应显示 state-layer 背景'
    )

    await userEvent.unhover(trigger)
    select.show({ instant: true })
    await select.updateComplete
    expect(getComputedStyle(trigger).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
  })

  it.each([false, true])('portal=%s 时滚轮到达列表顶部/底部阻止滚动穿透', async isPortal => {
    const select = document.createElement('web-ui-select')
    select.portal = isPortal
    select.noScrollLock = true
    select.innerHTML = Array.from(
      { length: 16 },
      (_, i) => `<web-ui-option value="${i}">Option ${i + 1}</web-ui-option>`
    ).join('')
    document.body.append(select)
    await select.updateComplete

    select.show({ instant: true })
    await select.updateComplete
    await pollUntil(
      () =>
        Boolean(
          isPortal ? getPortalPanel('listbox') : select.shadowRoot?.querySelector('.select-overlay:not([hidden])')
        ),
      'select 面板未挂载'
    )
    const panel = isPortal ? getPortalPanel('listbox')! : query<HTMLElement>(select.shadowRoot, '.select-overlay')
    const scroll = query<HTMLElement>(panel, '.select-scroll')
    expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight)

    const topWheel = new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true })
    scroll.dispatchEvent(topWheel)
    expect(topWheel.defaultPrevented).toBe(true)

    const midWheel = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true })
    scroll.dispatchEvent(midWheel)
    expect(midWheel.defaultPrevented).toBe(false)

    scroll.scrollTop = scroll.scrollHeight - scroll.clientHeight
    const bottomWheel = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true })
    scroll.dispatchEvent(bottomWheel)
    expect(bottomWheel.defaultPrevented).toBe(true)

    select.hide({ instant: true })
  })

  it('re-attached local select keeps wheel scroll containment', async () => {
    const select = document.createElement('web-ui-select')
    select.noScrollLock = true
    select.innerHTML = Array.from(
      { length: 16 },
      (_, i) => `<web-ui-option value="${i}">Option ${i + 1}</web-ui-option>`
    ).join('')
    document.body.append(select)
    await select.updateComplete
    select.show({ instant: true })
    await select.updateComplete
    await pollUntil(
      () => Boolean(select.shadowRoot?.querySelector('.select-overlay:not([hidden])')),
      'select 面板未挂载'
    )
    const scroll = query<HTMLElement>(select.shadowRoot!, '.select-scroll')
    const first = new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true })
    scroll.dispatchEvent(first)
    expect(first.defaultPrevented).toBe(true)

    select.hide({ instant: true })
    select.remove()
    document.body.append(select)
    await select.updateComplete
    select.show({ instant: true })
    await select.updateComplete
    await pollUntil(
      () => Boolean(select.shadowRoot?.querySelector('.select-overlay:not([hidden])')),
      '重连后 select 面板未挂载'
    )
    const reconnectedScroll = query<HTMLElement>(select.shadowRoot!, '.select-scroll')
    const second = new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true })
    reconnectedScroll.dispatchEvent(second)
    expect(second.defaultPrevented).toBe(true)
    select.hide({ instant: true })
    select.remove()
  })
})
