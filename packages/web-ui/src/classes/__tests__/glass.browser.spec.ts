import '@/components/button'
import '@/components/checkbox'
import '@/components/combobox'
import '@/components/input'
import '@/components/input-number'
import '@/components/multi-select'
import '@/components/option'
import '@/components/radio'
import '@/components/segmented'
import '@/components/segmented-trigger'
import '@/components/select'
import '@/components/textarea'
import '@/components/theme'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import type { WebUiCombobox } from '@/components/combobox'
import type { WebUiMultiSelect } from '@/components/multi-select'
import type { WebUiSegmentedTrigger } from '@/components/segmented-trigger'
import type { WebUiSelect } from '@/components/select'
import { pollUntil, query, queryA11y, type TestableElement, waitForUpdate } from '@/shared/test-utils'

/*
 * `.wui-glass` 的 backdrop-filter 在 WebKit 实时合成时不会把 brightness(1.06) 的
 * 输出剪裁回 1.0，浅色纯白页面上会把 0.34 透明度玻璃表面上的透明状态层洗白。
 * 组件在状态态按比例回收 brightness，让状态层重新显色：
 * - 自身玻璃底色混合的状态态（glass button / select / multi-select）：hover ×0.962，active ×0.943
 * - 内部透明状态层（子控件 hover/active）：×0.943
 * 下面守护各组件的具体命中范围与反向边界。
 */

const REST_BRIGHTNESS = 1.06
const HOVER_SCALE = 0.962
const STATE_SCALE = 0.943

function readBrightness(el: HTMLElement): number {
  const filter = getComputedStyle(el).backdropFilter
  const match = /brightness\(([-\d.]+)\)/.exec(filter)
  if (!match) throw new Error(`backdrop-filter 应包含可解析的 brightness：${filter}`)
  return Number(match[1])
}

async function mountTheme(): Promise<HTMLElement> {
  const theme = document.createElement('web-ui-theme')
  theme.setAttribute('appearance', 'light')
  theme.setAttribute('motion', 'reduced')
  theme.style.padding = '64px'
  document.body.append(theme)
  await waitForUpdate(theme)
  return theme
}

function dispatchTimedPointer(target: EventTarget, type: string, init: PointerEventInit & { timeStamp: number }): void {
  const { timeStamp, ...rest } = init
  const event = new PointerEvent(type, {
    bubbles: true,
    composed: true,
    cancelable: true,
    isPrimary: true,
    pointerId: 1,
    ...rest
  })
  Object.defineProperty(event, 'timeStamp', { value: timeStamp })
  target.dispatchEvent(event)
}

afterEach(() => document.body.replaceChildren())

describe('.wui-glass 状态态 backdrop 提亮收敛（浏览器）', () => {
  it.each(['web-ui-input', 'web-ui-textarea'] as const)(
    '%s：glass 内清除按钮悬停/按压时收敛，secondary/ghost 不参与',
    async tag => {
      const theme = await mountTheme()
      const field = document.createElement(tag) as TestableElement & {
        clearable: boolean
        value: string
        variant: string
      }
      field.clearable = true
      field.value = 'abc'
      theme.append(field)
      await waitForUpdate(field)

      const inner = query<HTMLElement>(field.shadowRoot, '.wui-input-inner, .wui-textarea-inner')
      const clear = query<TestableElement>(field.shadowRoot, 'web-ui-button[variant="ghost"]')
      await waitForUpdate(clear)

      expect(readBrightness(inner)).toBeCloseTo(REST_BRIGHTNESS, 2)

      await userEvent.hover(clear)
      expect(readBrightness(inner)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)

      await userEvent.pointer([{ target: clear, keys: '[MouseLeft>]' }])
      expect(readBrightness(inner)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)
      await userEvent.pointer([{ target: field, keys: '[/MouseLeft]' }])
      await userEvent.unhover(field)
      expect(readBrightness(inner)).toBeCloseTo(REST_BRIGHTNESS, 2)

      for (const variant of ['secondary', 'ghost']) {
        field.variant = variant
        await waitForUpdate(field)
        expect(inner.classList.contains('wui-glass')).toBe(false)
        expect(getComputedStyle(inner).backdropFilter).toBe('none')
      }
    }
  )

  it('input-number：步进按钮交互时收敛，自定义 --wui-glass-brightness 按比例缩放', async () => {
    const theme = await mountTheme()
    const field = document.createElement('web-ui-input-number')
    field.style.setProperty('--wui-glass-brightness', '1.1')
    theme.append(field)
    await waitForUpdate(field)

    const inner = query<HTMLElement>(field.shadowRoot, '.wui-input-inner')
    const buttons = field.shadowRoot?.querySelectorAll<HTMLButtonElement>('.num-btn')
    const plus = buttons?.[1]
    if (!plus) throw new Error('未找到 input-number 步进按钮')

    expect(readBrightness(inner)).toBeCloseTo(1.1, 2)

    await userEvent.hover(plus)
    expect(readBrightness(inner)).toBeCloseTo(1.1 * STATE_SCALE, 3)

    await userEvent.pointer([{ target: plus, keys: '[MouseLeft>]' }])
    expect(readBrightness(inner)).toBeCloseTo(1.1 * STATE_SCALE, 3)
    await userEvent.pointer([{ target: plus, keys: '[/MouseLeft]' }])
    await userEvent.unhover(plus)
    expect(readBrightness(inner)).toBeCloseTo(1.1, 2)
  })

  it('select：默认 glass trigger 悬停/展开收敛，secondary/ghost 无 backdrop', async () => {
    const theme = await mountTheme()
    const select = document.createElement('web-ui-select') as WebUiSelect
    select.innerHTML = '<web-ui-option value="a">Apple</web-ui-option>'
    theme.append(select)
    await waitForUpdate(select)

    const trigger = query<HTMLElement>(select.shadowRoot, '.select-trigger')
    expect(readBrightness(trigger)).toBeCloseTo(REST_BRIGHTNESS, 2)

    await userEvent.hover(trigger)
    expect(readBrightness(trigger)).toBeCloseTo(REST_BRIGHTNESS * HOVER_SCALE, 3)
    await userEvent.unhover(trigger)
    expect(readBrightness(trigger)).toBeCloseTo(REST_BRIGHTNESS, 2)

    select.show({ instant: true })
    await waitForUpdate(select)
    expect(readBrightness(trigger)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)
    select.hide({ instant: true })
    await waitForUpdate(select)
    expect(readBrightness(trigger)).toBeCloseTo(REST_BRIGHTNESS, 2)

    for (const variant of ['secondary', 'ghost']) {
      select.variant = variant
      await waitForUpdate(select)
      expect(trigger.classList.contains('wui-glass')).toBe(false)
      expect(getComputedStyle(trigger).backdropFilter).toBe('none')
    }
  })

  it('multi-select：自身悬停/展开与内部 clear、token-remove、token-overflow 交互均收敛', async () => {
    const theme = await mountTheme()
    const el = document.createElement('web-ui-multi-select') as WebUiMultiSelect
    el.clearable = true
    el.maxTags = 1
    el.style.setProperty('--wui-input-width', '220px')
    el.innerHTML = `
      <web-ui-option value="a" label="Alpha"></web-ui-option>
      <web-ui-option value="b" label="Beta"></web-ui-option>
    `
    theme.append(el)
    await waitForUpdate(el)
    const control = query<HTMLElement>(el.shadowRoot, '.multi-select-control')
    expect(readBrightness(control)).toBeCloseTo(REST_BRIGHTNESS, 2)

    await userEvent.hover(control)
    expect(readBrightness(control)).toBeCloseTo(REST_BRIGHTNESS * HOVER_SCALE, 3)
    await userEvent.unhover(control)
    expect(readBrightness(control)).toBeCloseTo(REST_BRIGHTNESS, 2)

    el.show({ instant: true })
    await waitForUpdate(el)
    expect(readBrightness(control)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)
    el.hide({ instant: true })
    await waitForUpdate(el)

    el.value = ['a', 'b']
    await waitForUpdate(el)
    await pollUntil(() => Boolean(queryA11y(el, '.token-overflow')), '+N 折叠胶囊未出现')

    const clear = query<TestableElement>(el.shadowRoot, '.clear-button')
    await waitForUpdate(clear)
    const remove = query<HTMLButtonElement>(el.shadowRoot, '.token-list .token-remove')
    const overflow = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')

    for (const target of [clear, remove, overflow]) {
      await userEvent.hover(target)
      expect(readBrightness(control)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)
      await userEvent.unhover(target)
      expect(readBrightness(control)).toBeCloseTo(REST_BRIGHTNESS, 2)
    }
  })

  it('combobox：内部 clear、token-remove、token-overflow 交互收敛，disabled 不误触发', async () => {
    const theme = await mountTheme()
    const el = document.createElement('web-ui-combobox') as WebUiCombobox
    el.clearable = true
    el.maxTags = 1
    el.style.setProperty('--wui-input-width', '220px')
    el.innerHTML = `
      <web-ui-option value="a" label="Alpha"></web-ui-option>
      <web-ui-option value="b" label="Beta"></web-ui-option>
    `
    theme.append(el)
    await waitForUpdate(el)
    el.value = ['a', 'b']
    await waitForUpdate(el)
    await pollUntil(() => Boolean(queryA11y(el, '.token-overflow')), '+N 折叠胶囊未出现')

    const control = query<HTMLElement>(el.shadowRoot, '.combobox-control')
    const clear = query<TestableElement>(el.shadowRoot, '.clear-button')
    await waitForUpdate(clear)
    const remove = query<HTMLButtonElement>(el.shadowRoot, '.token-list .token-remove')
    const overflow = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')

    expect(readBrightness(control)).toBeCloseTo(REST_BRIGHTNESS, 2)

    for (const target of [clear, remove, overflow]) {
      await userEvent.hover(target)
      expect(readBrightness(control)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)
      await userEvent.unhover(target)
      expect(readBrightness(control)).toBeCloseTo(REST_BRIGHTNESS, 2)
    }

    el.disabled = true
    await waitForUpdate(el)
    await userEvent.hover(remove)
    expect(readBrightness(control)).toBeCloseTo(REST_BRIGHTNESS, 2)
  })

  it.each([
    ['web-ui-checkbox', '.wui-checkbox-box'],
    ['web-ui-radio', '.wui-radio-circle']
  ] as const)('%s：未选中玻璃 indicator 悬停收敛，选中实心态不受影响', async (tag, indicatorSelector) => {
    const theme = await mountTheme()
    const control = document.createElement(tag)
    theme.append(control)
    await waitForUpdate(control)

    const indicator = query<HTMLElement>(control.shadowRoot, indicatorSelector)
    expect(indicator.classList.contains('wui-glass')).toBe(true)
    expect(readBrightness(indicator)).toBeCloseTo(REST_BRIGHTNESS, 2)

    await userEvent.hover(control)
    expect(readBrightness(indicator)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)
    await userEvent.unhover(control)
    expect(readBrightness(indicator)).toBeCloseTo(REST_BRIGHTNESS, 2)

    control.checked = true
    await waitForUpdate(control)
    expect(indicator.classList.contains('wui-glass')).toBe(false)
    expect(getComputedStyle(indicator).backdropFilter).toBe('none')
    await userEvent.hover(control)
    expect(getComputedStyle(indicator).backdropFilter).toBe('none')
  })

  it('segmented：凹 variant 未选中 trigger 悬停/按压收敛，选中项/凸 variant/禁用与移除不归属', async () => {
    const theme = await mountTheme()
    const segmented = document.createElement('web-ui-segmented')
    segmented.value = 'a'
    const triggers = (['a', 'b', 'c'] as const).map(value => {
      const trigger = document.createElement('web-ui-segmented-trigger')
      trigger.value = value
      trigger.textContent = value
      return trigger
    })
    segmented.append(...triggers)
    theme.append(segmented)
    await waitForUpdate(segmented)
    await Promise.all(triggers.map(trigger => trigger.updateComplete))

    const track = query<HTMLElement>(segmented.shadowRoot, '.wui-segmented')
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS, 2)

    await userEvent.hover(triggers[0] as WebUiSegmentedTrigger)
    expect(segmented.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS, 2)
    await userEvent.unhover(triggers[0] as WebUiSegmentedTrigger)

    const candidate = triggers[1] as WebUiSegmentedTrigger
    await userEvent.hover(candidate)
    expect(segmented.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)

    await userEvent.pointer([{ target: candidate, keys: '[MouseLeft>]' }])
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)
    await userEvent.pointer([{ target: candidate, keys: '[/MouseLeft]' }])
    expect(segmented.value).toBe('b')
    expect(segmented.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS, 2)

    const unselected = triggers[2] as WebUiSegmentedTrigger
    await userEvent.hover(unselected)
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)

    unselected.disabled = true
    await waitForUpdate(unselected)
    await pollUntil(() => !segmented.hasAttribute('data-wui-glass-hover'), 'trigger 禁用后应撤销玻璃悬停属性')
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS, 2)

    unselected.disabled = false
    await waitForUpdate(unselected)
    await pollUntil(() => segmented.hasAttribute('data-wui-glass-hover'), 'trigger 恢复启用且指针停留时应恢复悬停属性')
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)

    segmented.disabled = true
    await waitForUpdate(segmented)
    await pollUntil(() => !segmented.hasAttribute('data-wui-glass-hover'), '宿主禁用后应撤销玻璃悬停属性')
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS, 2)

    segmented.disabled = false
    await waitForUpdate(segmented)
    await pollUntil(() => segmented.hasAttribute('data-wui-glass-hover'), '宿主恢复启用且指针停留时应恢复悬停属性')
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)

    unselected.remove()
    await pollUntil(() => !segmented.hasAttribute('data-wui-glass-hover'), '悬停 trigger 移除后应撤销玻璃悬停属性')
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS, 2)

    const raised = document.createElement('web-ui-segmented')
    raised.variant = 'raised'
    raised.value = 'a'
    const raisedTriggers = (['a', 'b'] as const).map(value => {
      const trigger = document.createElement('web-ui-segmented-trigger')
      trigger.value = value
      trigger.textContent = value
      return trigger
    })
    raised.append(...raisedTriggers)
    theme.append(raised)
    await waitForUpdate(raised)
    await Promise.all(raisedTriggers.map(trigger => trigger.updateComplete))
    const raisedTrack = query<HTMLElement>(raised.shadowRoot, '.wui-segmented')
    expect(getComputedStyle(raisedTrack).backdropFilter).toBe('none')

    await userEvent.hover(raisedTriggers[1] as WebUiSegmentedTrigger)
    expect(getComputedStyle(raisedTrack).backdropFilter).toBe('none')
  })

  it('segmented：指针停留期间程序化改值使目标选中/取消选中，悬停收敛跟随重算', async () => {
    const theme = await mountTheme()
    const segmented = document.createElement('web-ui-segmented')
    segmented.value = 'a'
    const triggers = (['a', 'b', 'c'] as const).map(value => {
      const trigger = document.createElement('web-ui-segmented-trigger')
      trigger.value = value
      trigger.textContent = value
      return trigger
    })
    segmented.append(...triggers)
    theme.append(segmented)
    await waitForUpdate(segmented)
    await Promise.all(triggers.map(trigger => trigger.updateComplete))

    const track = query<HTMLElement>(segmented.shadowRoot, '.wui-segmented')
    const candidate = triggers[1] as WebUiSegmentedTrigger
    await userEvent.hover(candidate)
    expect(segmented.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)

    segmented.value = 'b'
    await waitForUpdate(segmented)
    await pollUntil(() => !segmented.hasAttribute('data-wui-glass-hover'), '悬停项被程序化选中后应撤销玻璃悬停属性')
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS, 2)

    segmented.value = 'a'
    await waitForUpdate(segmented)
    await pollUntil(() => segmented.hasAttribute('data-wui-glass-hover'), '悬停项取消选中后应恢复玻璃悬停属性')
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)
  })

  it('segmented：直接变更 trigger 的 checked 状态时，悬停收敛经属性观察即时重算', async () => {
    const theme = await mountTheme()
    const segmented = document.createElement('web-ui-segmented')
    segmented.value = 'a'
    const triggers = (['a', 'b'] as const).map(value => {
      const trigger = document.createElement('web-ui-segmented-trigger')
      trigger.value = value
      trigger.textContent = value
      return trigger
    })
    segmented.append(...triggers)
    theme.append(segmented)
    await waitForUpdate(segmented)
    await Promise.all(triggers.map(trigger => trigger.updateComplete))

    const candidate = triggers[1] as WebUiSegmentedTrigger
    await userEvent.hover(candidate)
    expect(segmented.hasAttribute('data-wui-glass-hover')).toBe(true)

    candidate.checked = true
    await waitForUpdate(candidate)
    await pollUntil(() => !segmented.hasAttribute('data-wui-glass-hover'), 'trigger 选中后应撤销玻璃悬停属性')

    candidate.checked = false
    await waitForUpdate(candidate)
    await pollUntil(() => segmented.hasAttribute('data-wui-glass-hover'), 'trigger 取消选中后应恢复玻璃悬停属性')
  })

  it('segmented：拖拽捕获后在未选中 trigger 上松手，hover 按真实释放坐标收敛', async () => {
    const theme = await mountTheme()
    const segmented = document.createElement('web-ui-segmented')
    segmented.value = 'a'
    const first = document.createElement('web-ui-segmented-trigger')
    first.value = 'a'
    first.textContent = 'A'
    first.style.width = '88px'
    const second = document.createElement('web-ui-segmented-trigger')
    second.value = 'b'
    second.textContent = 'B'
    second.style.width = '88px'
    segmented.append(first, second)
    theme.append(segmented)
    await waitForUpdate(segmented)
    await Promise.all([waitForUpdate(first), waitForUpdate(second)])

    const track = query<HTMLElement>(segmented.shadowRoot, '.wui-segmented')
    const surface = queryA11y(segmented, '[role="listbox"]')
    if (!(surface instanceof HTMLElement)) throw new Error('未找到 role="listbox" 的手势面')

    const firstRect = first.getBoundingClientRect()
    const secondRect = second.getBoundingClientRect()
    const y = firstRect.top + firstRect.height / 2
    const startX = firstRect.left + firstRect.width / 2
    const moveX = secondRect.left + secondRect.width * 0.7
    const releaseX = moveX - 10

    dispatchTimedPointer(first, 'pointerdown', { clientX: startX, clientY: y, button: 0, timeStamp: 0 })
    await segmented.updateComplete
    // 注入确定时间线，使释放速度回拨到起始项，值停留在 'a'，只考察释放坐标上的 hover 收敛。
    dispatchTimedPointer(window, 'pointermove', { clientX: moveX, clientY: y, timeStamp: 200 })
    dispatchTimedPointer(window, 'pointermove', { clientX: releaseX, clientY: y, timeStamp: 215 })
    await segmented.updateComplete
    expect(segmented.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(getComputedStyle(track).cursor).toBe('grabbing')
    dispatchTimedPointer(surface, 'pointerup', { clientX: releaseX, clientY: y, timeStamp: 220 })

    expect(segmented.value).toBe('a')
    await pollUntil(
      () => segmented.hasAttribute('data-wui-glass-hover'),
      '松手坐标位于未选中 trigger 上时应恢复玻璃悬停属性'
    )
    expect(readBrightness(track)).toBeCloseTo(REST_BRIGHTNESS * STATE_SCALE, 3)
  })
})
