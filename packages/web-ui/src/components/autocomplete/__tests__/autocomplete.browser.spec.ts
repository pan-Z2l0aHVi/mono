import '..'
import '../../theme'
import '@/components/option'
import '@/components/popover'
import '@/components/textarea'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'

import type { WebUiButton } from '@/components/button'
import type { WebUiInput } from '@/components/input'
import type { WebUiOption } from '@/components/option'
import { pollUntil, query, queryA11y, waitForFrame } from '@/shared/test-utils'

import type { WebUiAutocomplete } from '..'

afterEach(() => document.body.replaceChildren())

// 视觉 overlay（.autocomplete-overlay）是 aria-hidden 的，公开的无障碍面是 shadow 内的
// role="listbox" 镜像，因此 panel 本身没有可用 role 定位，只能按 class 取定位目标。
function getPortalPanel(theme: HTMLElement): HTMLElement | null {
  const overlayContainer = theme.shadowRoot?.querySelector<HTMLElement>('[data-wui-overlay-container]')
  const portalHost = overlayContainer?.firstElementChild as HTMLElement | null
  return portalHost?.shadowRoot?.querySelector<HTMLElement>('.autocomplete-overlay') ?? null
}

/*
 * 等到 portal panel 真的出现再取。
 *
 * panel 不是同一步渲染出来的：`updated()` 里 `requestAnimationFrame(() => this._reconfigureOverlay())`
 * 才把 `.autocomplete-overlay` 建进 theme 的 overlay root，而同一轮渲染里的无障碍镜像
 * （shadow 内的 role=listbox）是同步的。于是同一个场景里 `page.getByRole('listbox')` 会重试、
 * 裸取 `getPortalPanel()` 不会 —— CI run 37726205609 上就报
 * `TypeError: Cannot read properties of null (reading 'querySelectorAll')`。
 *
 * 判据不变（panel 存在且内容逐项相等），panel 始终不出现时
 * 仍然在 pollUntil 的预算内抛错 —— 只是不会因为晚一帧而假红。
 */
async function waitForPortalPanel(theme: HTMLElement): Promise<HTMLElement> {
  await pollUntil(() => getPortalPanel(theme) !== null, 'Expected the autocomplete portal panel to be created')
  return getPortalPanel(theme)!
}

function getAllPortalPanels(selector: string): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-wui-overlay-root]'))
    .flatMap(root =>
      Array.from(root.shadowRoot?.querySelectorAll<HTMLElement>('[data-wui-overlay-container] > div') ?? [])
    )
    .map(host => host?.shadowRoot?.querySelector<HTMLElement>(selector))
    .filter((panel): panel is HTMLElement => panel instanceof HTMLElement)
}

// combobox ARIA 承载在 trigger 包装 div 上（跟随 select 的 wrapper div 模式）
function comboboxTrigger(el: WebUiAutocomplete): HTMLElement {
  return query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
}

// 默认 trigger 是 web-ui-input（README 契约）：原生 input 事件从内部 input 冒泡到
// 包装 div 时 target 会 retarget 成这个 host，键入模拟因此落在它上面
function defaultTrigger(el: WebUiAutocomplete): WebUiInput {
  return query<WebUiInput>(el.shadowRoot, 'web-ui-input')
}

function triggerInput(el: WebUiAutocomplete): HTMLInputElement {
  return query<HTMLInputElement>(defaultTrigger(el).shadowRoot, 'input')
}

function typeText(el: WebUiAutocomplete, text: string) {
  const trigger = defaultTrigger(el)
  trigger.value = text
  trigger.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
}

function focusTrigger(el: WebUiAutocomplete) {
  triggerInput(el).focus()
}

function clickTrigger(el: WebUiAutocomplete) {
  defaultTrigger(el).click()
}

function dispatchKeydown(el: WebUiAutocomplete, key: string) {
  triggerInput(el).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }))
}

// 自定义 trigger 位于 light DOM：slot="trigger" 的 assigned 元素即当前生效的 trigger
function customTrigger(el: WebUiAutocomplete): HTMLElement {
  return el.querySelector<HTMLElement>('[slot="trigger"]')!
}

function triggerTextarea(el: WebUiAutocomplete): HTMLTextAreaElement {
  return query<HTMLTextAreaElement>(customTrigger(el).shadowRoot, 'textarea')
}

/**
 * 键盘/ARIA 用例的挂载点：无头浏览器的静止光标固定 (0,0)，panel 开合时 Chrome 会在光标下
 * 重算 hover，向 option 派发 pointerover 并改写 aria-activedescendant。这些用例只验证键盘面，
 * 关掉真实指针命中；仍用程序化 focus/click 驱动。
 */
function appendIsolated(node: HTMLElement): void {
  const mountPoint = document.createElement('div')
  mountPoint.style.pointerEvents = 'none'
  mountPoint.append(node)
  document.body.append(mountPoint)
}

describe('WebUiAutocomplete 组件（浏览器）', () => {
  it('默认 option 高度对齐 --wui-control-size（36px），面板圆角同心对齐（22px），并转发 --wui-control-size 与覆写优先级', async () => {
    const openPortalOption = async (vars: Record<string, string>) => {
      const theme = document.createElement('web-ui-theme')
      theme.setAttribute('appearance', 'light')
      const el = document.createElement('web-ui-autocomplete')
      el.portal = true
      for (const [key, value] of Object.entries(vars)) el.style.setProperty(key, value)
      el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
      theme.append(el)
      appendIsolated(theme)
      await theme.updateComplete
      await el.updateComplete
      clickTrigger(el)
      const panel = await waitForPortalPanel(theme)
      const option = query<WebUiOption>(panel, 'web-ui-option')
      await option.updateComplete
      return { theme, panel, option }
    }

    const base = await openPortalOption({})
    const probe = document.createElement('div')
    probe.style.cssText = 'height: var(--wui-control-size); border-radius: var(--wui-radius-menu);'
    base.theme.append(probe)
    const expectedControlHeight = probe.offsetHeight
    const expectedMenuRadius = getComputedStyle(probe).borderRadius
    probe.remove()
    expect(expectedControlHeight).toBeGreaterThan(0)
    expect(query<HTMLElement>(base.option.shadowRoot, '.option-label').offsetHeight).toBe(expectedControlHeight)
    expect(getComputedStyle(base.panel).borderRadius).toBe(expectedMenuRadius)
    base.theme.remove()

    const sized = await openPortalOption({ '--wui-control-size': '40px' })
    expect(query<HTMLElement>(sized.option.shadowRoot, '.option-label').offsetHeight).toBe(40)
    sized.theme.remove()

    const overridden = await openPortalOption({ '--wui-control-size': '40px', '--wui-menu-item-height': '44px' })
    expect(query<HTMLElement>(overridden.option.shadowRoot, '.option-label').offsetHeight).toBe(44)
    overridden.theme.remove()
  })

  it('full 让默认输入框撑满容器', async () => {
    const container = document.createElement('div')
    container.style.width = '420px'
    const el = document.createElement('web-ui-autocomplete')
    el.full = true
    container.append(el)
    document.body.append(container)
    await el.updateComplete
    await defaultTrigger(el).updateComplete
    expect(defaultTrigger(el).getBoundingClientRect().width).toBeCloseTo(container.getBoundingClientRect().width)
  })

  it('清除按钮提交空值并按顺序通知输入与变更', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.clearable = true
    el.value = 'Apple'
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete
    await defaultTrigger(el).updateComplete
    const events: string[] = []
    el.addEventListener('input', () => events.push(`input:${el.value}`))
    el.addEventListener('change', () => events.push(`change:${el.value}:${el.selectedValue}`))
    const button = query<WebUiButton>(defaultTrigger(el).shadowRoot, 'web-ui-button')
    button.click()
    await pollUntil(() => events.length === 2, 'Expected clear events')
    expect(events).toEqual(['input:', 'change::'])
  })

  it('前后缀随默认输入框展示，portal 打开期间留在 trigger', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.portal = true
    el.innerHTML =
      '<span slot="prefix">前缀</span><span slot="suffix">后缀</span><web-ui-option value="a" label="Apple"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete
    const input = defaultTrigger(el)
    await input.updateComplete
    const prefix = query<HTMLSlotElement>(input.shadowRoot, 'slot[name="prefix"]')
    const suffix = query<HTMLSlotElement>(input.shadowRoot, 'slot[name="suffix"]')
    await pollUntil(() => prefix.assignedElements({ flatten: true }).length === 1, 'Expected prefix to be slotted')
    expect(prefix.assignedElements({ flatten: true })[0]?.textContent).toBe('前缀')
    expect(suffix.assignedElements({ flatten: true })[0]?.textContent).toBe('后缀')
    // 空态的用户可见后果是「槽被隐藏」（input/style.css 的 `slot.empty { display: none }`）：
    // 断言 computed display；内部 class 只作定位器（上面按 slot name 定位），不进断言。
    expect(getComputedStyle(prefix).display).not.toBe('none')
    clickTrigger(el)
    await pollUntil(() => el.open, 'Expected autocomplete to open')
    expect(el.querySelector('[slot="prefix"]')?.textContent).toBe('前缀')
    expect(el.querySelector('[slot="suffix"]')?.textContent).toBe('后缀')
    el.querySelector('[slot="prefix"]')!.remove()
    await pollUntil(() => getComputedStyle(prefix).display === 'none', 'Expected removed prefix slot to be hidden')
  })

  it('Portal 打开后 option 移入 theme-owned overlay root 并可点击选择', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    theme.className = 'block'
    const el = document.createElement('web-ui-autocomplete')
    el.portal = true
    el.innerHTML =
      '<web-ui-option value="apple" label="Apple"></web-ui-option><web-ui-option value="banana" label="Banana"></web-ui-option>'
    theme.append(el)
    appendIsolated(theme)
    await theme.updateComplete
    await el.updateComplete

    focusTrigger(el)
    clickTrigger(el)
    await new Promise(resolve => requestAnimationFrame(resolve))
    await el.updateComplete

    const panel = await waitForPortalPanel(theme)
    expect(el.open).toBe(true)
    expect(panel.getAttribute('aria-hidden')).toBe('true')
    expect(panel.querySelector(':scope web-ui-option')).not.toBeNull()

    const option = panel.querySelector<WebUiOption>('web-ui-option')!
    option.click()
    await el.updateComplete

    expect(el.value).toBe('Apple')
    expect(el.selectedValue).toBe('apple')
    expect(el.open).toBe(false)
  })

  it('Portal 中 active option 通过同根 ARIA 镜像可被 combobox 获取', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-autocomplete')
    el.portal = true
    el.value = 'Apple'
    el.innerHTML =
      '<web-ui-option value="apple" label="Apple"></web-ui-option><web-ui-option value="banana" label="Banana"></web-ui-option>'
    theme.append(el)
    appendIsolated(theme)
    await theme.updateComplete
    await el.updateComplete

    const input = triggerInput(el)
    input.focus()
    input.click()
    await new Promise(resolve => requestAnimationFrame(resolve))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))
    await el.updateComplete

    const activeId = comboboxTrigger(el).getAttribute('aria-activedescendant')
    const activeLabel = el.shadowRoot?.querySelector(`#${activeId}`)?.textContent?.trim()
    expect(activeLabel).toBe('Apple')

    // 激活项只通过公开通道（aria-activedescendant → shadow 内 role=option 镜像）暴露，
    // 据此在 panel 里找到同 label 的那一项并移除，验证激活态被清理。
    // 断言候选唯一：避免 label 重名时静默选到错误的节点（fixture 的 label 本就唯一）。
    const panel = await waitForPortalPanel(theme)
    const active = [...panel.querySelectorAll<WebUiOption>('web-ui-option')].filter(
      option => option.label === activeLabel
    )
    expect(active).toHaveLength(1)
    active[0]!.remove()
    await new Promise(resolve => requestAnimationFrame(resolve))
    await el.updateComplete

    expect(el.selectedValue).toBe('')
    expect(comboboxTrigger(el).getAttribute('aria-activedescendant')).toBeFalsy()
  })

  it('Portal panel 空白区域点击不会触发 outside close', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-autocomplete')
    el.portal = true
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    theme.append(el)
    appendIsolated(theme)
    await theme.updateComplete
    await el.updateComplete

    focusTrigger(el)
    clickTrigger(el)
    await new Promise(resolve => requestAnimationFrame(resolve))
    const panel = await waitForPortalPanel(theme)
    panel.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await el.updateComplete

    expect(el.open).toBe(true)
  })

  it('popover panel 内嵌套 autocomplete 不被父 popover outside 关闭', async () => {
    const parent = document.createElement('web-ui-popover')
    parent.portal = true
    parent.innerHTML = `
      <button slot="trigger">Parent</button>
      <web-ui-autocomplete portal>
        <web-ui-option value="apple" label="Apple"></web-ui-option>
      </web-ui-autocomplete>
    `
    document.body.append(parent)
    await parent.updateComplete

    parent.open = true
    await parent.updateComplete
    await waitForFrame()

    const autocomplete = getAllPortalPanels('[role="dialog"]')
      .map(panel => panel.querySelector('web-ui-autocomplete'))
      .find((element): element is WebUiAutocomplete => element?.localName === 'web-ui-autocomplete')!
    expect(autocomplete).not.toBeNull()
    focusTrigger(autocomplete)
    clickTrigger(autocomplete)
    await autocomplete.updateComplete
    await waitForFrame()

    const childPanel = getAllPortalPanels('.autocomplete-overlay')
    expect(autocomplete.open).toBe(true)
    expect(childPanel.length).toBeGreaterThan(0)
    const focusTarget = childPanel[0]!
    focusTarget.tabIndex = -1
    focusTarget.focus()
    parent.dispatchEvent(new FocusEvent('focusout'))
    await waitForFrame()
    await parent.updateComplete
    expect(parent.open).toBe(true)

    expect(childPanel[0]).toBeTruthy()
    childPanel[0]!.click()
    await parent.updateComplete
    await autocomplete.updateComplete

    expect(parent.open).toBe(true)
    expect(autocomplete.open).toBe(true)
  })

  it('键入过滤后键盘选择匹配项', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML =
      '<web-ui-option value="apple" label="Apple"></web-ui-option><web-ui-option value="banana" label="Banana"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    const input = triggerInput(el)
    input.focus()
    input.click()
    await el.updateComplete

    typeText(el, 'app')
    await el.updateComplete

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))
    await el.updateComplete

    const activeId = comboboxTrigger(el).getAttribute('aria-activedescendant')
    expect(el.shadowRoot?.querySelector(`#${activeId}`)?.textContent?.trim()).toBe('Apple')

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
    await el.updateComplete

    expect(el.value).toBe('Apple')
    expect(el.open).toBe(false)
  })

  it('无匹配候选时不创建 panel，删除字符恢复匹配后重新打开', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    const input = triggerInput(el)
    input.focus()
    await el.updateComplete

    typeText(el, 'zzz')
    await new Promise(resolve => requestAnimationFrame(resolve))
    await el.updateComplete

    expect(el.open).toBe(false)
    expect(page.getByRole('listbox').length).toBe(0)

    typeText(el, 'app')
    await el.updateComplete
    await waitForFrame()

    expect(el.open).toBe(true)
    expect(page.getByRole('listbox').length).toBe(1)
  })

  /*
   * 退场过渡只属于「还看得见的内容」：候选被全部过滤掉时 panel 已塌成空盒，淡出的会是
   * 空盒的玻璃底与投影（trigger 下方闪一下再残留）。jsdom 不计算 CSS transition，两条路径
   * 在 jsdom 里同形，因此这组判据只能跑浏览器。
   */
  it('键入到零匹配时 panel 立即隐藏，不播空盒退场过渡', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML =
      '<web-ui-option value="apple" label="Apple"></web-ui-option><web-ui-option value="banana" label="Banana"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    const input = triggerInput(el)
    input.focus()
    input.click()
    await el.updateComplete

    const panel = query<HTMLElement>(el.shadowRoot, '.autocomplete-overlay')
    expect(panel.hidden).toBe(false)

    // typeText 的 input 事件同步走到 _close()：断言取的就是那次关闭之后的同一帧。
    typeText(el, 'zzz')

    expect(el.open).toBe(false)
    expect(panel.hidden).toBe(true)
    // panel 没有可见内容时不落退场：淡出一个塌成 padding 的空盒，会在输入框下方留下玻璃底与投影。
    expect(panel.getBoundingClientRect().height).toBe(0)
  })

  it('选中候选时 panel 仍播退场过渡', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML =
      '<web-ui-option value="apple" label="Apple"></web-ui-option><web-ui-option value="banana" label="Banana"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    const input = triggerInput(el)
    input.focus()
    input.click()
    await el.updateComplete

    const panel = query<HTMLElement>(el.shadowRoot, '.autocomplete-overlay')
    // 非 portal 模式下 option 留在 light DOM，经 panel 内的 slot 投影，不是 panel 的子节点
    el.querySelector<WebUiOption>('web-ui-option')!.click()

    // 关闭由这一次 click 同步触发：此刻退场刚开始，panel 还在场。
    expect(el.open).toBe(false)
    expect(panel.dataset.wuiPresence).toBe('closing')
    expect(panel.hidden).toBe(false)

    await pollUntil(() => panel.hidden === true, '退场过渡播完后 panel 应隐藏')
  })

  it('allow-custom-value 时 Enter 提交未匹配 custom value', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.allowCustomValue = true
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    const changes: Event[] = []
    el.addEventListener('change', event => changes.push(event))
    const input = triggerInput(el)
    input.focus()
    typeText(el, '  Custom Tag  ')
    await new Promise(resolve => requestAnimationFrame(resolve))
    await el.updateComplete
    expect(el.open).toBe(false)

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
    await new Promise(resolve => requestAnimationFrame(resolve))
    await el.updateComplete

    expect(el.value).toBe('  Custom Tag  ')
    expect(el.selectedValue).toBe('')
    expect(el.open).toBe(false)
    expect(changes).toHaveLength(1)
  })

  it('Enter 时启用大小写和空格兼容的 exact option fallback', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML =
      '<web-ui-option value="apple" label="Apple"></web-ui-option><web-ui-option value="banana" label="Banana"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    const changes: Event[] = []
    el.addEventListener('change', event => changes.push(event))
    const input = triggerInput(el)
    input.focus()
    typeText(el, '  apple  ')
    await new Promise(resolve => requestAnimationFrame(resolve))
    await el.updateComplete
    expect(el.open).toBe(true)

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
    await new Promise(resolve => requestAnimationFrame(resolve))
    await el.updateComplete

    expect(el.value).toBe('Apple')
    expect(el.selectedValue).toBe('apple')
    expect(el.open).toBe(false)
    expect(changes).toHaveLength(1)
  })

  it('未开启 allow-custom-value 且唯一候选项时 Enter 立即选中该项', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML =
      '<web-ui-option value="apple" label="Apple"></web-ui-option><web-ui-option value="banana" label="Banana"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    const changes: Event[] = []
    el.addEventListener('change', event => changes.push(event))
    const input = triggerInput(el)
    input.focus()
    typeText(el, 'ap')
    await new Promise(resolve => requestAnimationFrame(resolve))
    await el.updateComplete
    expect(el.open).toBe(true)

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
    await new Promise(resolve => requestAnimationFrame(resolve))
    await el.updateComplete

    expect(el.value).toBe('Apple')
    expect(el.selectedValue).toBe('apple')
    expect(el.open).toBe(false)
    expect(changes).toHaveLength(1)
  })

  it('exact 命中 disabled option 时阻断 custom value bypass', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.allowCustomValue = true
    el.innerHTML =
      '<web-ui-option value="apple" label="Apple" disabled></web-ui-option><web-ui-option value="banana" label="Banana"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    const changes: Event[] = []
    el.addEventListener('change', event => changes.push(event))
    const input = triggerInput(el)
    input.focus()
    typeText(el, 'apple')
    await new Promise(resolve => requestAnimationFrame(resolve))
    await el.updateComplete
    expect(el.open).toBe(true)

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
    await new Promise(resolve => requestAnimationFrame(resolve))
    await el.updateComplete

    expect(el.value).toBe('apple')
    expect(el.selectedValue).toBe('')
    expect(el.open).toBe(true)
    expect(changes).toHaveLength(0)
  })

  it('表单提交与重置', async () => {
    const form = document.createElement('form')
    form.innerHTML = '<web-ui-autocomplete name="city" value="Beijing"></web-ui-autocomplete>'
    document.body.append(form)
    const el = form.querySelector('web-ui-autocomplete')!
    await el.updateComplete

    expect(new FormData(form).get('city')).toBe('Beijing')
    // 默认 trigger 是 shadow 内的 web-ui-input（自身 form-associated）：它不得与外层
    // 表单关联，否则同一字段会被提交两次
    expect(new FormData(form).getAll('city')).toEqual(['Beijing'])

    el.value = 'Shanghai'
    await el.updateComplete
    expect(new FormData(form).get('city')).toBe('Shanghai')

    form.reset()
    await el.updateComplete
    expect(el.value).toBe('Beijing')
  })

  it('required 无值时阻塞提交，输入后通过', async () => {
    const form = document.createElement('form')
    form.innerHTML = '<web-ui-autocomplete name="city" required></web-ui-autocomplete>'
    document.body.append(form)
    const el = form.querySelector('web-ui-autocomplete')!
    await el.updateComplete

    expect(form.checkValidity()).toBe(false)

    typeText(el, 'Shanghai')
    await el.updateComplete

    expect(form.checkValidity()).toBe(true)
    expect(new FormData(form).get('city')).toBe('Shanghai')
  })

  it('readonly 空值不阻塞提交（barred from validation）', async () => {
    const form = document.createElement('form')
    form.innerHTML = '<web-ui-autocomplete name="city" required readonly></web-ui-autocomplete>'
    document.body.append(form)
    const el = form.querySelector('web-ui-autocomplete')!
    await el.updateComplete

    expect(form.checkValidity()).toBe(true)
  })

  it('打开时锁定页面滚动，外部点击关闭后恢复', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    focusTrigger(el)
    clickTrigger(el)
    await el.updateComplete
    expect(document.documentElement.style.overflow).toBe('hidden')

    document.body.click()
    await el.updateComplete
    expect(document.documentElement.style.overflow).toBe('')
  })

  it('关闭和打开状态同步 accessibility tree 中的 listbox/options', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML =
      '<web-ui-option value="apple" label="Apple"></web-ui-option><web-ui-option value="banana" label="Banana"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    const host = page.elementLocator(el)
    const input = host.getByRole('combobox')

    expect(host.getByRole('listbox').length).toBe(0)

    input.element().focus()
    ;(input.element() as HTMLElement).click()
    await waitForFrame()
    await waitForFrame()
    await el.updateComplete
    expect(host.getByRole('listbox').length).toBe(1)
    expect(host.getByRole('option', { name: 'Apple' }).length).toBe(1)

    await userEvent.keyboard('{ArrowDown}')
    expect(host.getByRole('option', { name: 'Apple' }).length).toBe(1)
    const activeId = input.element().getAttribute('aria-activedescendant')
    expect(activeId).toBeTruthy()
    expect(el.shadowRoot?.querySelector(`#${activeId}`)?.getAttribute('role')).toBe('option')

    await userEvent.keyboard('{Escape}')
    expect(host.getByRole('listbox').length).toBe(0)

    await userEvent.keyboard('{ArrowDown}')
    expect(host.getByRole('listbox').length).toBe(1)
  })

  it('Portal 模式下 mirror 只在 open 状态进入 accessibility tree', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-autocomplete')
    el.portal = true
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    theme.append(el)
    appendIsolated(theme)
    await theme.updateComplete
    await el.updateComplete

    const input = page.getByRole('combobox')
    expect(page.getByRole('listbox').length).toBe(0)

    input.element().focus()
    ;(input.element() as HTMLElement).click()
    await waitForFrame()
    await waitForFrame()
    await el.updateComplete
    expect(page.getByRole('listbox').length).toBe(1)
    await userEvent.keyboard('{ArrowDown}')
    expect(page.getByRole('option', { name: 'Apple' }).length).toBe(1)

    const activeId = input.element().getAttribute('aria-activedescendant')
    expect(activeId).toBeTruthy()
    expect(el.shadowRoot?.querySelector(`#${activeId}`)?.textContent?.trim()).toBe('Apple')
    expect(page.getByRole('option', { name: 'Apple' }).length).toBe(1)

    await userEvent.keyboard('{Escape}')
    expect(page.getByRole('listbox').length).toBe(0)
    await userEvent.keyboard('{ArrowDown}')
    expect(page.getByRole('listbox').length).toBe(1)
  })

  it.each([false, true])('键盘导航时将激活项保持在可视区（portal=%s）', async portal => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-autocomplete')
    el.portal = portal
    el.style.setProperty('--wui-autocomplete-max-height', '200px')
    el.innerHTML = Array.from(
      { length: 10 },
      (_, index) => `<web-ui-option value="option-${index + 1}" label="Option ${index + 1}"></web-ui-option>`
    ).join('')
    theme.append(el)
    appendIsolated(theme)
    await theme.updateComplete
    await el.updateComplete

    focusTrigger(el)
    clickTrigger(el)
    await waitForFrame()
    await el.updateComplete

    const panel = portal ? await waitForPortalPanel(theme) : query<HTMLElement>(el.shadowRoot, '.autocomplete-overlay')
    const scroll = panel.querySelector<HTMLElement>('.autocomplete-scroll')!
    const options = portal
      ? [...panel.querySelectorAll<WebUiOption>('web-ui-option')]
      : [...el.querySelectorAll<WebUiOption>('web-ui-option')]
    const pageScrollY = window.scrollY

    for (let index = 0; index < 9; index++) dispatchKeydown(el, 'ArrowDown')
    await el.updateComplete
    await waitForFrame()

    options[0]!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true, pointerType: 'mouse' }))

    const activeId = comboboxTrigger(el).getAttribute('aria-activedescendant')
    expect(activeId).toBeTruthy()
    const activeLabel = el.shadowRoot!.getElementById(activeId!)!.textContent!.trim()
    const active = options.find(option => option.label === activeLabel)!
    const activeRect = active.getBoundingClientRect()
    const scrollRect = scroll.getBoundingClientRect()

    expect(active.label).toBe('Option 9')
    expect(activeRect.top).toBeGreaterThanOrEqual(scrollRect.top)
    expect(activeRect.bottom).toBeLessThanOrEqual(scrollRect.bottom)
    expect(window.scrollY).toBe(pageScrollY)

    dispatchKeydown(el, 'Enter')
    await el.updateComplete
    expect(el.value).toBe('Option 9')
    expect(el.selectedValue).toBe('option-9')
  })

  it.each([false, true])('键盘打开时将已选中的末项滚入可视区（portal=%s）', async portal => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-autocomplete')
    el.portal = portal
    el.filter = 'none'
    el.value = 'Option 10'
    el.style.setProperty('--wui-autocomplete-max-height', '200px')
    el.innerHTML = Array.from(
      { length: 10 },
      (_, index) =>
        `<web-ui-option value="Option ${index + 1}" label="Option ${index + 1}"${index < 9 ? ' disabled' : ''}></web-ui-option>`
    ).join('')
    theme.append(el)
    appendIsolated(theme)
    await theme.updateComplete
    await el.updateComplete

    focusTrigger(el)
    const pageScrollY = window.scrollY
    dispatchKeydown(el, 'ArrowDown')
    await waitForFrame()
    await el.updateComplete

    const panel = portal ? await waitForPortalPanel(theme) : query<HTMLElement>(el.shadowRoot, '.autocomplete-overlay')
    const scroll = panel.querySelector<HTMLElement>('.autocomplete-scroll')!
    const options = portal
      ? [...panel.querySelectorAll<WebUiOption>('web-ui-option')]
      : [...el.querySelectorAll<WebUiOption>('web-ui-option')]
    expect(page.getByRole('option').length).toBe(10)
    expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight)
    const activeId = comboboxTrigger(el).getAttribute('aria-activedescendant')
    expect(activeId).toBeTruthy()
    const activeLabel = el.shadowRoot!.getElementById(activeId!)!.textContent!.trim()
    const active = options.find(option => option.label === activeLabel)
    expect(active?.label).toBe('Option 10')

    const activeRect = active!.getBoundingClientRect()
    const scrollRect = scroll.getBoundingClientRect()
    expect(activeRect.top).toBeGreaterThanOrEqual(scrollRect.top)
    expect(activeRect.bottom).toBeLessThanOrEqual(scrollRect.bottom)
    expect(window.scrollY).toBe(pageScrollY)
  })

  it.each([
    [false, 'wheel'],
    [true, 'wheel'],
    [false, 'touch'],
    [true, 'touch']
  ] as const)('滚动接管后不再用 Enter 提交旧的键盘激活项（portal=%s，input=%s）', async (portal, input) => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-autocomplete')
    el.portal = portal
    el.style.setProperty('--wui-autocomplete-max-height', '200px')
    el.innerHTML = Array.from(
      { length: 10 },
      (_, index) => `<web-ui-option value="option-${index + 1}" label="Option ${index + 1}"></web-ui-option>`
    ).join('')
    theme.append(el)
    appendIsolated(theme)
    await theme.updateComplete
    await el.updateComplete

    focusTrigger(el)
    dispatchKeydown(el, 'ArrowDown')
    await waitForFrame()
    await el.updateComplete

    const panel = portal ? await waitForPortalPanel(theme) : query<HTMLElement>(el.shadowRoot, '.autocomplete-overlay')
    const scroll = panel.querySelector<HTMLElement>('.autocomplete-scroll')!
    expect(comboboxTrigger(el).getAttribute('aria-activedescendant')).toBeTruthy()

    if (input === 'wheel') {
      scroll.dispatchEvent(new WheelEvent('wheel', { bubbles: true, composed: true, deltaY: 120 }))
    } else {
      scroll.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, composed: true, pointerType: 'touch' }))
    }
    scroll.scrollTop = 128
    await el.updateComplete

    expect(comboboxTrigger(el).getAttribute('aria-activedescendant')).toBeNull()
    dispatchKeydown(el, 'Enter')
    await el.updateComplete
    expect(el.value).toBe('')
    expect(el.open).toBe(true)
  })

  it('Portal 打开后动态插入、删除、reorder 的 option 保持 visual/mirror/registry 一致', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-autocomplete')
    el.portal = true
    el.innerHTML =
      '<web-ui-option value="apple" label="Apple"></web-ui-option><web-ui-option value="banana" label="Banana"></web-ui-option>'
    theme.append(el)
    appendIsolated(theme)
    await theme.updateComplete
    await el.updateComplete

    const input = page.getByRole('combobox')
    input.element().focus()
    ;(input.element() as HTMLElement).click()
    await waitForFrame()
    await waitForFrame()
    await el.updateComplete
    expect(page.getByRole('listbox').length).toBe(1)

    const appended = document.createElement('web-ui-option')
    appended.value = 'cherry'
    appended.label = 'Cherry'
    el.append(appended)
    await waitForFrame()
    await el.updateComplete

    const panel = await waitForPortalPanel(theme)
    expect(panel.querySelector('web-ui-option[value="cherry"]')).toBe(appended)
    expect(page.getByRole('option', { name: 'Cherry' }).length).toBe(1)

    await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('{ArrowDown}')
    await el.updateComplete
    const activeId = input.element().getAttribute('aria-activedescendant')
    expect(activeId).toBeTruthy()
    expect(el.shadowRoot?.querySelector(`#${activeId}`)?.textContent?.trim()).toBe('Cherry')
    expect(page.getByRole('option', { name: 'Cherry' }).length).toBe(1)

    const banana = panel.querySelector<WebUiOption>('web-ui-option[value="banana"]')!
    banana.remove()
    const apple = panel.querySelector<WebUiOption>('web-ui-option[value="apple"]')!
    el.append(apple)
    await waitForFrame()
    await el.updateComplete

    const visualValues = [...panel.querySelectorAll<WebUiOption>('web-ui-option')].map(option => option.value)
    expect(visualValues).toEqual(['cherry', 'apple'])
    expect(page.getByRole('option', { name: 'Banana' }).length).toBe(0)
    expect(page.getByRole('option', { name: 'Cherry' }).length).toBe(1)

    el.value = 'Cherry'
    await el.updateComplete
    expect(el.selectedValue).toBe('cherry')
    expect(page.getByRole('option', { name: 'Cherry' }).element().getAttribute('aria-selected')).toBe('true')

    const idsBeforeClose = [...panel.querySelectorAll<WebUiOption>('web-ui-option')].map(option => [
      option.value,
      option.id
    ])
    await userEvent.keyboard('{Escape}')
    expect(page.getByRole('listbox').length).toBe(0)
    await pollUntil(() => !getPortalPanel(theme), 'Expected autocomplete portal to dispose after Escape')
    expect([...el.querySelectorAll<WebUiOption>('web-ui-option')].map(option => option.value)).toEqual([
      'cherry',
      'apple'
    ])

    await userEvent.keyboard('{ArrowDown}')
    expect(page.getByRole('listbox').length).toBe(1)
    const reopenedPanel = await waitForPortalPanel(theme)
    expect([...reopenedPanel.querySelectorAll<WebUiOption>('web-ui-option')].map(option => option.value)).toEqual([
      'cherry',
      'apple'
    ])
    expect(
      [...reopenedPanel.querySelectorAll<WebUiOption>('web-ui-option')].map(option => [option.value, option.id])
    ).toEqual(idsBeforeClose)

    const late = document.createElement('web-ui-option')
    late.value = 'date'
    late.label = 'Date'
    el.append(late)
    await userEvent.keyboard('{Escape}')
    await pollUntil(() => !getPortalPanel(theme), 'Expected autocomplete portal to dispose after Escape')
    expect([...el.querySelectorAll<WebUiOption>('web-ui-option')].map(option => option.value)).toEqual([
      'cherry',
      'apple',
      'date'
    ])
  })

  it('Portal 零匹配时不创建 panel，匹配恢复后重新打开', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-autocomplete')
    el.portal = true
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    theme.append(el)
    appendIsolated(theme)
    await theme.updateComplete
    await el.updateComplete

    const combobox = page.getByRole('combobox')
    combobox.element().focus()
    ;(combobox.element() as HTMLElement).click()
    await waitForFrame()
    await waitForFrame()
    await el.updateComplete
    expect(page.getByRole('listbox').length).toBe(1)
    await page.getByRole('textbox').fill('zzz')
    await el.updateComplete
    await pollUntil(() => !el.open && !getPortalPanel(theme), 'Expected zero-match autocomplete to close and dispose')
    expect(page.getByRole('listbox').length).toBe(0)
    expect(el.open).toBe(false)
    expect(getPortalPanel(theme)).toBeNull()

    combobox.element().focus()
    await page.getByRole('textbox').fill('app')
    await el.updateComplete
    await waitForFrame()
    await waitForFrame()
    await el.updateComplete
    expect(el.open).toBe(true)
    expect(getPortalPanel(theme)).not.toBeNull()
  })

  it('Portal 键入到零匹配时 panel 立即隐藏，随后释放 overlay 容器', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-autocomplete')
    el.portal = true
    el.innerHTML =
      '<web-ui-option value="apple" label="Apple"></web-ui-option><web-ui-option value="banana" label="Banana"></web-ui-option>'
    theme.append(el)
    appendIsolated(theme)
    await theme.updateComplete
    await el.updateComplete

    const combobox = page.getByRole('combobox')
    combobox.element().focus()
    ;(combobox.element() as HTMLElement).click()
    await waitForFrame()
    await el.updateComplete

    const panel = await waitForPortalPanel(theme)
    expect(panel.hidden).toBe(false)

    await page.getByRole('textbox').fill('zzz')
    expect(el.open).toBe(false)
    expect(panel.hidden).toBe(true)
    await pollUntil(() => !getPortalPanel(theme), 'Expected the zero-match portal panel to be removed')
  })

  it('Portal 不迁移既有 empty slot 节点', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-autocomplete')
    el.portal = true
    el.innerHTML =
      '<web-ui-option value="apple" label="Apple"></web-ui-option><div slot="empty">legacy empty content</div>'
    theme.append(el)
    appendIsolated(theme)
    await theme.updateComplete
    await el.updateComplete

    const combobox = page.getByRole('combobox')
    combobox.element().focus()
    ;(combobox.element() as HTMLElement).click()
    await waitForFrame()
    await waitForFrame()
    await el.updateComplete

    const panel = await waitForPortalPanel(theme)
    expect(panel.textContent).not.toContain('legacy empty content')
    expect(panel.querySelector('[slot="empty"]')).toBeNull()
    expect(el.querySelector('[slot="empty"]')?.textContent).toBe('legacy empty content')
  })

  it('浏览器中的 focus/blur 事件在宿主 retarget 且保持 composed contract', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    const events: Array<{
      type: string
      focusEvent: boolean
      composed: boolean
      target: EventTarget | null
      currentTarget: EventTarget | null
    }> = []
    el.addEventListener('focus', event =>
      events.push({
        type: event.type,
        focusEvent: event instanceof FocusEvent,
        composed: event.composed,
        target: event.target,
        currentTarget: event.currentTarget
      })
    )
    el.addEventListener('blur', event =>
      events.push({
        type: event.type,
        focusEvent: event instanceof FocusEvent,
        composed: event.composed,
        target: event.target,
        currentTarget: event.currentTarget
      })
    )

    const input = triggerInput(el)
    input.focus()
    input.blur()

    expect(events.map(event => event.type)).toEqual(['focus', 'blur'])
    expect(events.every(event => event.focusEvent && event.composed)).toBe(true)
    expect(events.every(event => event.target === el && event.currentTarget === el)).toBe(true)
  })

  it('form state restore 同步 input、selected-value、FormData 与 required validity', async () => {
    const form = document.createElement('form')
    const el = document.createElement('web-ui-autocomplete')
    el.name = 'city'
    el.required = true
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    form.append(el)
    document.body.append(form)
    await el.updateComplete

    el.formStateRestoreCallback('Apple')
    await el.updateComplete

    expect(el.value).toBe('Apple')
    expect(defaultTrigger(el).value).toBe('Apple')
    expect(el.selectedValue).toBe('apple')
    expect(el.getAttribute('selected-value')).toBe('apple')
    expect(new FormData(form).get('city')).toBe('Apple')
    expect(form.checkValidity()).toBe(true)
  })

  it('focused input 所在 fieldset 禁用时关闭 autocomplete 并释放 scroll lock', async () => {
    const fieldset = document.createElement('fieldset')
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    fieldset.append(el)
    document.body.append(fieldset)
    await el.updateComplete

    const input = triggerInput(el)
    input.focus()
    input.click()
    await el.updateComplete
    fieldset.disabled = true
    await el.updateComplete

    expect(el.open).toBe(false)
    expect(comboboxTrigger(el).getAttribute('aria-expanded')).toBe('false')
    expect(comboboxTrigger(el).getAttribute('aria-activedescendant')).toBeFalsy()
    expect(document.documentElement.style.overflow).toBe('')
  })

  it('非 focused 但 open 的 autocomplete 在 fieldset 禁用时也关闭', async () => {
    const fieldset = document.createElement('fieldset')
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    fieldset.append(el)
    document.body.append(fieldset)
    await el.updateComplete

    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))
    await el.updateComplete
    expect(el.open).toBe(true)

    fieldset.disabled = true
    await el.updateComplete
    expect(el.open).toBe(false)
    expect(comboboxTrigger(el).getAttribute('aria-expanded')).toBe('false')
  })

  it('Portal open 时 fieldset 禁用会关闭、restore 内容并释放 scroll lock', async () => {
    const fieldset = document.createElement('fieldset')
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-autocomplete')
    el.portal = true
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    fieldset.append(el)
    theme.append(fieldset)
    appendIsolated(theme)
    await theme.updateComplete
    await el.updateComplete

    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))
    await waitForFrame()
    expect(el.open).toBe(true)

    fieldset.disabled = true
    await el.updateComplete
    await pollUntil(() => !getPortalPanel(theme) && !el.open, 'Expected disabled autocomplete to close and dispose')
    const combobox = comboboxTrigger(el)
    expect(combobox.getAttribute('aria-expanded')).toBe('false')
    expect(combobox.getAttribute('aria-activedescendant')).toBeFalsy()
    expect(document.documentElement.style.overflow).toBe('')
    expect(el.querySelector('web-ui-option')).not.toBeNull()
  })

  it('非 portal：位于 shadow root 内水平偏移的定位祖先时，panel 仍与 input 对齐', async () => {
    // 回归：autocomplete 缺少本地 position:relative 包裹层（对比 select 的 .wui-select-inner）时，
    // 绝对定位 panel 的包含块会落到远端定位祖先（如 web-ui-layout 的 sticky header），
    // 而 Floating UI 按 offsetParent（BODY）计算坐标，导致水平偏移。
    // 复刻 web-ui-layout：组件作为 light DOM 内容 slot 进 shadow root 内一个
    // 水平偏移的定位祖先。offsetParent 计算不会跨 shadow 边界取到该祖先（落到 BODY），
    // 而绝对定位 panel 的实际包含块却是它——两者不一致时 panel 就会水平偏移。
    const host = document.createElement('div')
    host.style.marginTop = '40px'
    const shadow = host.attachShadow({ mode: 'open' })
    shadow.innerHTML =
      '<div style="position: absolute; left: 120px; top: 0; isolation: isolate; padding: 12px; display: inline-block;"><slot></slot></div>'
    document.body.append(host)

    const el = document.createElement('web-ui-autocomplete')
    // 本用例验证的是对齐机制，固定 bottom-start 以隔离默认 placement 变化的影响。
    el.placement = 'bottom-start'
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    host.append(el)
    await el.updateComplete

    const input = triggerInput(el)
    input.focus()
    input.click()
    await el.updateComplete
    await waitForFrame()
    await el.updateComplete

    const panel = query<HTMLElement>(el.shadowRoot, '.autocomplete-overlay')
    const wrapper = defaultTrigger(el)
    const panelRect = panel.getBoundingClientRect()
    const wrapperRect = wrapper.getBoundingClientRect()

    expect(el.open).toBe(true)
    // bottom-start：panel 左边缘应与锚点（默认 trigger）左边缘对齐（offset 4 只影响纵向）
    expect(Math.abs(panelRect.left - wrapperRect.left)).toBeLessThan(2)
    expect(panelRect.top).toBeGreaterThanOrEqual(wrapperRect.bottom - 1)
  })

  it('placement="bottom" 把 panel 水平居中到 trigger', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.placement = 'bottom'
    // 挂到视口中部：窄 trigger 上的居中 panel 会向两侧各溢出，贴边会触发 shift 夹取。
    el.style.position = 'fixed'
    el.style.left = '50vw'
    el.style.top = '120px'
    el.innerHTML = `
      <span slot="trigger">T</span>
      <web-ui-option value="wide" label="Wide">A much wider option label</web-ui-option>
    `
    document.body.append(el)
    await el.updateComplete

    const anchor = customTrigger(el)
    anchor.click()
    await el.updateComplete

    const panel = query<HTMLElement>(el.shadowRoot, '.autocomplete-overlay')
    await pollUntil(() => {
      const anchorRect = anchor.getBoundingClientRect()
      const panelRect = panel.getBoundingClientRect()
      return Math.abs((panelRect.left + panelRect.right) / 2 - (anchorRect.left + anchorRect.right) / 2) < 1
    }, 'placement=bottom 后 panel 没有水平居中到 trigger')

    const anchorRect = anchor.getBoundingClientRect()
    const panelRect = panel.getBoundingClientRect()
    expect(panelRect.width, 'panel 需要比 trigger 宽，否则居中与 left-start 没有区别').toBeGreaterThan(anchorRect.width)
    expect(panelRect.top).toBeGreaterThan(anchorRect.bottom)
  })

  it('打开后修改 placement 会重新定位 panel', async () => {
    const el = document.createElement('web-ui-autocomplete')
    // 默认已是 bottom；先显式落到 bottom-start，打开态切换到 bottom 才能证明重定位。
    el.placement = 'bottom-start'
    // 同 placement="bottom" 用例：挂到视口中部，避免居中 panel 被视口边缘夹取。
    el.style.position = 'fixed'
    el.style.left = '50vw'
    el.style.top = '120px'
    el.innerHTML = `
      <span slot="trigger">T</span>
      <web-ui-option value="wide" label="Wide">A much wider option label</web-ui-option>
    `
    document.body.append(el)
    await el.updateComplete

    const anchor = customTrigger(el)
    anchor.click()
    await el.updateComplete
    expect(el.open).toBe(true)
    const panel = query<HTMLElement>(el.shadowRoot, '.autocomplete-overlay')

    // bottom-start（显式设置）：先确认左边缘对齐，再在打开态切换，居中只能是重定位的结果。
    await pollUntil(() => {
      const anchorRect = anchor.getBoundingClientRect()
      const panelRect = panel.getBoundingClientRect()
      return Math.abs(panelRect.left - anchorRect.left) < 2
    }, 'bottom-start 下 panel 左边缘没有对齐 trigger')

    el.placement = 'bottom'
    await el.updateComplete

    await pollUntil(() => {
      const anchorRect = anchor.getBoundingClientRect()
      const panelRect = panel.getBoundingClientRect()
      return Math.abs((panelRect.left + panelRect.right) / 2 - (anchorRect.left + anchorRect.right) / 2) < 1
    }, '打开后修改 placement 没有重新定位 panel')
  })

  // D5：原用例主题是 focus ring 的视觉呈现（box-shadow / ::before 描边 / padding 度量），
  // 按 §5 不在契约 spec 断言（同口径先例：input/__tests__/focus.browser.spec.ts 文件头注释）。
  // 保留其中真正的公开面：焦点归宿 + 宿主 `focused` 反射（ghost 组合下同样成立）。
  it('variant 切换：默认输入框在 glass/secondary/ghost 间同步切换 .wui-glass 与背景', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete
    const innerInput = defaultTrigger(el)
    await innerInput.updateComplete
    const inner = query<HTMLElement>(innerInput.shadowRoot, '.wui-input-inner')

    expect(inner.classList.contains('wui-glass')).toBe(true)
    expect(getComputedStyle(inner).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')

    el.variant = 'secondary'
    await el.updateComplete
    await innerInput.updateComplete
    expect(inner.classList.contains('wui-glass')).toBe(false)
    expect(getComputedStyle(inner).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')

    el.variant = 'ghost'
    await el.updateComplete
    await innerInput.updateComplete
    expect(inner.classList.contains('wui-glass')).toBe(false)
    expect(getComputedStyle(inner).backgroundColor).toBe('rgba(0, 0, 0, 0)')
  })

  it('ghost input 聚焦时反射 focused，失焦后移除', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.setAttribute('variant', 'ghost')
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    const input = triggerInput(el)
    input.focus()
    await el.updateComplete
    expect(document.activeElement).toBe(el)
    expect(el.hasAttribute('focused')).toBe(true)

    input.blur()
    await el.updateComplete
    expect(el.hasAttribute('focused')).toBe(false)
  })

  // 默认 trigger 是 web-ui-input：玻璃胶囊的度量（--wui-control-size / --wui-input-width）
  // 必须与独立使用 web-ui-input 完全一致，否则默认用法外观就等于变了。
  it('默认 trigger 与独立 web-ui-input 的控件度量一致', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    document.body.append(el)

    const standalone = document.createElement('web-ui-input')
    document.body.append(standalone)
    await el.updateComplete
    await standalone.updateComplete

    const triggerRect = defaultTrigger(el).getBoundingClientRect()
    const standaloneRect = standalone.getBoundingClientRect()

    // 两边量到的是同一套盒模型，允许亚像素取整差，但不允许跨档（4px 级）漂移。
    expect(triggerRect.width).toBeCloseTo(standaloneRect.width, 0)
    expect(triggerRect.height).toBeCloseTo(standaloneRect.height, 0)
  })

  it('首次渲染即按自定义 trigger 渲染，不出现默认 input 闪现', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = `
      <web-ui-textarea slot="trigger"></web-ui-textarea>
      <web-ui-option value="apple" label="Apple"></web-ui-option>
    `
    document.body.append(el)
    await el.updateComplete

    // slotchange 是异步的：默认 trigger 若等它才让位，第一帧会渲染出 web-ui-input
    expect(queryA11y(el, 'web-ui-input')).toBeNull()
  })

  it('web-ui-textarea 自定义 trigger 可打开、过滤并用 option 回填', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = `
      <web-ui-textarea slot="trigger"></web-ui-textarea>
      <web-ui-option value="apple" label="Apple"></web-ui-option>
      <web-ui-option value="banana" label="Banana"></web-ui-option>
    `
    document.body.append(el)
    await el.updateComplete
    const host = page.elementLocator(el)
    const textbox = host.getByRole('textbox')
    textbox.element().focus()
    await userEvent.keyboard('ban')
    await el.updateComplete

    expect(el.value).toBe('ban')
    expect(el.open).toBe(true)

    const options = [...el.querySelectorAll('web-ui-option')]
    expect(options[0]?.hasAttribute('data-filtered')).toBe(true)
    expect(options[1]?.hasAttribute('data-filtered')).toBe(false)
    // 公开无障碍面（shadow 内 mirror）只暴露可见候选
    const mirrorOptions = [...el.shadowRoot!.querySelectorAll('.autocomplete-a11y-listbox [role="option"]')]
    expect(mirrorOptions.map(option => option.textContent?.trim())).toEqual(['Banana'])

    // 多行 trigger 保留 Enter 换行，选择改由真实指针点击完成
    await page.elementLocator(options[1]!).click()
    await el.updateComplete

    expect(el.value).toBe('Banana')
    expect(el.selectedValue).toBe('banana')
    expect(el.open).toBe(false)
    // 回写落到驱动器本身，而不是被丢弃
    expect(triggerTextarea(el).value).toBe('Banana')
  })

  it('web-ui-input 自定义 trigger 可打开并过滤（可编辑控件在 trigger 自己的 shadow 内）', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = `
      <web-ui-input slot="trigger" placeholder="label/无 label"></web-ui-input>
      <web-ui-option value="apple" label="Apple"></web-ui-option>
      <web-ui-option value="banana" label="Banana"></web-ui-option>
    `
    document.body.append(el)
    await el.updateComplete
    const host = page.elementLocator(el)
    const textbox = host.getByRole('textbox')
    textbox.element().focus()
    await userEvent.keyboard('ban')
    await el.updateComplete

    expect(el.value).toBe('ban')
    expect(el.open).toBe(true)

    const options = [...el.querySelectorAll('web-ui-option')]
    expect(options[0]?.hasAttribute('data-filtered')).toBe(true)
    expect(options[1]?.hasAttribute('data-filtered')).toBe(false)
  })

  it('web-ui-textarea 自定义 trigger Enter 插入换行不选中高亮项，Escape/blur 关闭', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.trigger = 'click focus'
    el.innerHTML = `
      <web-ui-textarea slot="trigger"></web-ui-textarea>
      <web-ui-option value="apple" label="Apple"></web-ui-option>
      <web-ui-option value="banana" label="Banana"></web-ui-option>
    `
    document.body.append(el)
    await el.updateComplete
    const host = page.elementLocator(el)
    const textbox = host.getByRole('textbox')
    textbox.element().focus()
    await userEvent.keyboard('Ap')
    await el.updateComplete
    expect(el.open).toBe(true)

    // panel 打开时方向键归 textarea 光标移动：不导航列表、不设 activedescendant
    await userEvent.keyboard('{ArrowDown}')
    await el.updateComplete
    expect(comboboxTrigger(el).getAttribute('aria-activedescendant')).toBeFalsy()
    expect(el.open).toBe(true)
    expect(el.value).toBe('Ap')

    await userEvent.keyboard('{Enter}')
    await el.updateComplete

    // 换行被当作文本提交给组件：value 跟随文本变化，但高亮项没有被选中
    expect(el.value).toBe('Ap\n')
    expect(el.selectedValue).toBe('')
    expect(el.open).toBe(true)
    expect(triggerTextarea(el).value).toContain('\n')

    // 方向键确实在移动光标：两行文本中从行首按 ArrowDown，光标落到第二行行首
    const textarea = triggerTextarea(el)
    textarea.value = 'line1\nline2'
    textarea.setSelectionRange(0, 0)
    await userEvent.keyboard('{ArrowDown}')
    expect(textarea.selectionStart).toBe(6)

    await userEvent.keyboard('{Escape}')
    await el.updateComplete
    expect(el.open).toBe(false)

    // 失焦路径：焦点移出宿主（含 light DOM trigger）后经 rAF 复核关闭
    triggerTextarea(el).focus()
    await userEvent.keyboard('{ArrowDown}')
    await el.updateComplete
    expect(el.open).toBe(true)

    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    await waitForFrame()
    await el.updateComplete
    expect(el.open).toBe(false)
  })

  // 公共 focus()/blur()（README Methods）：焦点必须落到当前生效 trigger 内部的原生控件，
  // 而不是停在宿主或包装 div。真实浏览器聚焦 shadow 内元素后 document.activeElement
  // retarget 成宿主，因此同时校验内部控件真的拿到焦点。
  it('公共 focus()/blur() 委托到默认 trigger', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    el.focus()
    await el.updateComplete

    expect(document.activeElement).toBe(el)
    expect(defaultTrigger(el).shadowRoot?.activeElement).toBe(triggerInput(el))
    expect(el.hasAttribute('focused')).toBe(true)

    el.blur()
    await el.updateComplete

    expect(document.activeElement).not.toBe(el)
    expect(defaultTrigger(el).shadowRoot?.activeElement).toBeNull()
    expect(el.hasAttribute('focused')).toBe(false)
  })

  it('公共 focus()/blur() 委托到 textarea 自定义 trigger', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = `
      <web-ui-textarea slot="trigger"></web-ui-textarea>
      <web-ui-option value="apple" label="Apple"></web-ui-option>
    `
    document.body.append(el)
    await el.updateComplete

    el.focus()
    await el.updateComplete

    // light DOM trigger 自身即 activeElement（其 shadow 内 textarea 承接焦点）
    expect(document.activeElement).toBe(customTrigger(el))
    expect(customTrigger(el).shadowRoot?.activeElement).toBe(triggerTextarea(el))
    expect(el.hasAttribute('focused')).toBe(true)

    el.blur()
    await el.updateComplete

    expect(document.activeElement).not.toBe(customTrigger(el))
    expect(customTrigger(el).shadowRoot?.activeElement).toBeNull()
    expect(el.hasAttribute('focused')).toBe(false)
  })

  it('disabled 时公共 focus() 不移动焦点', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.setAttribute('disabled', '')
    el.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    document.body.append(el)
    await el.updateComplete

    el.focus()
    await el.updateComplete

    expect(document.activeElement).not.toBe(el)
    expect(defaultTrigger(el).shadowRoot?.activeElement).toBeNull()
    expect(el.hasAttribute('focused')).toBe(false)
  })
})
