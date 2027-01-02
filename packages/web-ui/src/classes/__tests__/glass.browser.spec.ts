import '@/components/button'
import '@/components/button-group'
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

import type { WebUiButton } from '@/components/button'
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
 * - segmented 凹 variant track 与 button-group 轨道（长期位于成员透明状态层下方）：常驻取
 *   hover 档 ×0.962，悬停时不再切换整轨亮度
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

function readAlpha(color: string): number {
  if (color === 'transparent') return 0
  const slash = /\/\s*([\d.]+)(%?)\s*\)/.exec(color)
  if (slash) return Number(slash[1]) / (slash[2] === '%' ? 100 : 1)
  const rgba = /rgba\([^)]*,\s*([\d.]+)\s*\)/.exec(color)
  if (rgba) return Number(rgba[1])
  if (color.startsWith('rgb(')) return 1
  throw new Error(`无法解析颜色的透明度：${color}`)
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

  it('multi-select：自身悬停/展开收敛，悬停内部 clear、token-remove、token-overflow 不加重外层容器', async () => {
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
    const restBg = getComputedStyle(control).backgroundColor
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
    const label = query<HTMLElement>(el.shadowRoot, '.token-list .token-label')

    for (const target of [clear, remove, overflow, label]) {
      await userEvent.hover(target)
      expect(readBrightness(control)).toBeCloseTo(REST_BRIGHTNESS, 2)
      expect(getComputedStyle(control).backgroundColor).toBe(restBg)
      await userEvent.unhover(target)
    }
  })

  it('combobox：悬停内部 clear、token-remove、token-overflow、token-label 均不加重外层容器', async () => {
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
    const restBg = getComputedStyle(control).backgroundColor
    const clear = query<TestableElement>(el.shadowRoot, '.clear-button')
    await waitForUpdate(clear)
    const remove = query<HTMLButtonElement>(el.shadowRoot, '.token-list .token-remove')
    const overflow = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
    const label = query<HTMLElement>(el.shadowRoot, '.token-list .token-label')

    expect(readBrightness(control)).toBeCloseTo(REST_BRIGHTNESS, 2)

    for (const target of [clear, remove, overflow, label]) {
      await userEvent.hover(target)
      expect(readBrightness(control)).toBeCloseTo(REST_BRIGHTNESS, 2)
      expect(getComputedStyle(control).backgroundColor).toBe(restBg)
      await userEvent.unhover(target)
    }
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

  it('button-group：轨道亮度恒定，悬停/按压只让当前成员按钮自身叠状态层', async () => {
    const theme = await mountTheme()
    const group = document.createElement('web-ui-button-group')
    const first = document.createElement('web-ui-button')
    first.textContent = 'One'
    const second = document.createElement('web-ui-button')
    second.textContent = 'Two'
    const disabled = document.createElement('web-ui-button')
    disabled.textContent = 'Disabled'
    disabled.disabled = true
    group.append(first, second, disabled)
    const outside = document.createElement('div')
    outside.textContent = 'Outside'
    outside.style.cssText = 'width: 100px; height: 40px; margin-top: 48px'
    theme.append(group, outside)
    document.body.append(theme)
    await Promise.all([waitForUpdate(group), waitForUpdate(first), waitForUpdate(second), waitForUpdate(disabled)])

    const track = query<HTMLElement>(group.shadowRoot, '.wui-button-group-inner')
    const surfaceOf = (button: WebUiButton): HTMLElement => query<HTMLElement>(button.shadowRoot, 'button')
    const alphaOf = (button: WebUiButton): number => readAlpha(getComputedStyle(surfaceOf(button)).backgroundColor)
    const waitForAlpha = (button: WebUiButton, expected: number, label: string) =>
      pollUntil(() => Math.abs(alphaOf(button) - expected) < 0.01, label)
    const expectedBrightness = REST_BRIGHTNESS * HOVER_SCALE

    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)
    expect(alphaOf(first)).toBe(0)
    expect(alphaOf(second)).toBe(0)

    await userEvent.hover(outside)
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)

    await userEvent.hover(group)
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)
    expect(group.hasAttribute('data-wui-glass-hover')).toBe(false)

    await userEvent.hover(first)
    await waitForAlpha(first, 0.04, '悬停成员应叠 4% hover 状态层')
    expect(alphaOf(second)).toBe(0)
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)
    expect(group.hasAttribute('data-wui-glass-hover')).toBe(false)

    await userEvent.pointer([{ target: first, keys: '[MouseLeft>]' }])
    await waitForAlpha(first, 0.1, '按压成员应切到 10% active 状态层')
    expect(alphaOf(second)).toBe(0)
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)
    await userEvent.pointer([{ target: first, keys: '[/MouseLeft]' }])
    expect(group.hasAttribute('data-wui-glass-active')).toBe(false)

    await userEvent.hover(disabled)
    await pollUntil(() => alphaOf(first) === 0 && alphaOf(disabled) === 0, '禁用成员与已离开成员均无状态层')
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)
  })

  it('segmented：凹 variant track 亮度恒定，悬停/按压只让未选中 trigger 自身显色', async () => {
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
    const expectedBrightness = REST_BRIGHTNESS * HOVER_SCALE
    const surfaceOf = (trigger: WebUiSegmentedTrigger): HTMLElement =>
      query<HTMLElement>(trigger.shadowRoot, '[role="option"]')
    const alphaOf = (trigger: WebUiSegmentedTrigger): number =>
      readAlpha(getComputedStyle(surfaceOf(trigger)).backgroundColor)
    const waitForAlpha = (trigger: WebUiSegmentedTrigger, expected: number, label: string) =>
      pollUntil(() => Math.abs(alphaOf(trigger) - expected) < 0.01, label)

    // 亮度在静止态就取校准后的 hover 档，确保 WebKit 能正确合成下方的透明状态层。
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)
    expect(alphaOf(triggers[0] as WebUiSegmentedTrigger)).toBe(0)

    // 选中项悬停不叠状态层，track 亮度不变。
    await userEvent.hover(triggers[0] as WebUiSegmentedTrigger)
    expect(alphaOf(triggers[0] as WebUiSegmentedTrigger)).toBe(0)
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)

    // 未选中项悬停：只有该项出现 hover 状态层，整条 track 亮度不动。
    const candidate = triggers[1] as WebUiSegmentedTrigger
    await userEvent.hover(candidate)
    await waitForAlpha(candidate, 0.04, '未选中 trigger 悬停应叠 4% hover 状态层')
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)

    // 按压：状态层加深到 active 档，track 亮度仍不动。
    await userEvent.pointer([{ target: candidate, keys: '[MouseLeft>]' }])
    await waitForAlpha(candidate, 0.1, '未选中 trigger 按压应切到 10% active 状态层')
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)
    await userEvent.pointer([{ target: candidate, keys: '[/MouseLeft]' }])
    expect(segmented.value).toBe('b')
    await waitForUpdate(candidate)
    await waitForAlpha(candidate, 0, '选中后状态层应撤掉')
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)

    // 禁用/恢复 trigger 时只影响该 trigger 的状态层，track 亮度仍是同一个值。
    const unselected = triggers[2] as WebUiSegmentedTrigger
    await userEvent.hover(unselected)
    await waitForAlpha(unselected, 0.04, '未选中 trigger 悬停应叠 4% hover 状态层')
    unselected.disabled = true
    await waitForUpdate(unselected)
    await waitForAlpha(unselected, 0, 'trigger 禁用后应撤掉状态层')
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)
    unselected.disabled = false
    await waitForUpdate(unselected)
    await waitForAlpha(unselected, 0.04, 'trigger 恢复启用且指针仍停留时应恢复状态层')
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)

    segmented.disabled = true
    await waitForUpdate(segmented)
    await waitForUpdate(unselected)
    await waitForAlpha(unselected, 0, '宿主禁用后应撤掉状态层')
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)
    segmented.disabled = false
    await waitForUpdate(segmented)
    await waitForUpdate(unselected)
    await waitForAlpha(unselected, 0.04, '宿主恢复启用且指针仍停留时应恢复状态层')
    expect(readBrightness(track)).toBeCloseTo(expectedBrightness, 4)
  })

  it('segmented：凸 variant 无 backdrop-filter，悬停仍由 trigger 状态层反馈', async () => {
    const theme = await mountTheme()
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
    const restingBackground = getComputedStyle(raisedTrack).backgroundColor

    const candidate = raisedTriggers[1] as WebUiSegmentedTrigger
    await userEvent.hover(candidate)
    const surface = query<HTMLElement>(candidate.shadowRoot, '[role="option"]')
    await pollUntil(
      () => Math.abs(readAlpha(getComputedStyle(surface).backgroundColor) - 0.04) < 0.01,
      '凸 variant 未选中 trigger 悬停应显示 4% 状态层'
    )
    expect(getComputedStyle(raisedTrack).backdropFilter).toBe('none')
    expect(getComputedStyle(raisedTrack).backgroundColor).toBe(restingBackground)
  })
})
