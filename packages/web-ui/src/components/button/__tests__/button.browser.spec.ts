import '..'
import '@/components/button-group'
import '@/components/theme'

import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import { resetPointerFocusState } from '@/shared/focus/pointer-focus'
import { flush, mountElement, pollUntil, query, queryA11y, waitForUpdate } from '@/shared/test-utils'

import type { WebUiButton } from '..'
import buttonStyleCss from '../style.css?raw'

function luminance(color: string): number {
  const channels = color
    .match(/[\d.]+/g)
    ?.slice(0, 3)
    .map(Number)
  if (!channels || channels.length !== 3) throw new Error(`Expected an rgb color, received ${color}`)
  const [red, green, blue] = channels.map(channel => {
    const normalized = channel / 255
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function contrastRatio(first: string, second: string): number {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

/** group-divider 的 border 色兜底（button/style.css；`--wui-color-border` 只在主题作用域声明）。 */
function dividerFallbackColor(): string {
  const match = /--wui-color-border,\s*([^)]+\))\s*\)/.exec(buttonStyleCss)
  if (!match) throw new Error('button/style.css 里找不到 group-divider 的颜色兜底')
  return match[1]!
}

/** 把颜色声明文本归一成计算色（示范：theme reduced-motion 的 resolvedColor）。 */
function resolvedColor(scope: Element, value: string): string {
  const probe = document.createElement('span')
  probe.style.color = value
  scope.append(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  if (!color) throw new Error(`无法解析颜色 ${value}`)
  return color
}

function readBackdropBrightness(el: HTMLElement): number {
  const filter = getComputedStyle(el).backdropFilter
  const match = /brightness\(([-\d.]+)\)/.exec(filter)
  if (!match) throw new Error(`backdrop-filter 应包含可解析的 brightness：${filter}`)
  return Number(match[1])
}

async function mountGlassGroup(buttonCount = 1) {
  const theme = document.createElement('web-ui-theme')
  theme.setAttribute('appearance', 'light')
  theme.setAttribute('motion', 'reduced')
  theme.style.padding = '64px'
  const group = document.createElement('web-ui-button-group')
  const buttons = Array.from({ length: buttonCount }, (_, index) => {
    const button = document.createElement('web-ui-button')
    button.textContent = `Glass ${index + 1}`
    return button
  })
  group.append(...buttons)
  const outside = document.createElement('div')
  outside.id = 'pointer-outside'
  outside.textContent = 'Outside'
  outside.style.cssText = 'width: 100px; height: 40px; margin-top: 48px'
  theme.append(group, outside)
  document.body.append(theme)
  await Promise.all([waitForUpdate(theme), waitForUpdate(group), ...buttons.map(button => waitForUpdate(button))])
  return {
    group,
    buttons,
    outside,
    track: query<HTMLElement>(group.shadowRoot, '.wui-button-group-inner')
  }
}

function dispatchSyntheticPointer(target: EventTarget, type: string, pointerId: number): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      pointerId,
      pointerType: 'touch',
      button: 0
    })
  )
}

afterEach(() => {
  document.body.replaceChildren()
  resetPointerFocusState()
})

describe('WebUiButton 组件（浏览器）', () => {
  it('指针点击后移出时恢复原有背景，悬停时仍显示悬停反馈', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    theme.style.padding = '64px'
    const button = document.createElement('web-ui-button')
    button.variant = 'secondary'
    button.textContent = 'Secondary'
    const outside = document.createElement('div')
    outside.id = 'pointer-outside'
    outside.textContent = 'Outside'
    outside.style.cssText = 'width: 100px; height: 40px; margin-top: 48px'
    theme.append(button, outside)
    document.body.append(theme)
    await Promise.all([waitForUpdate(theme), waitForUpdate(button)])
    const inner = query(button.shadowRoot, 'button')

    await userEvent.hover(outside)
    const resting = getComputedStyle(inner).backgroundColor
    await userEvent.click(button)
    expect(getComputedStyle(inner).backgroundColor).not.toBe(resting)
    await userEvent.hover(outside)
    expect(getComputedStyle(inner).backgroundColor).toBe(resting)
  })

  it.each(['primary', 'secondary', 'ghost', 'danger', 'glass'] as const)(
    '%s 按住按钮移出后松开，背景恢复且重新悬停仍可反馈',
    async variant => {
      const theme = document.createElement('web-ui-theme')
      theme.setAttribute('appearance', 'light')
      theme.setAttribute('motion', 'reduced')
      const button = document.createElement('web-ui-button')
      button.variant = variant
      button.textContent = 'Secondary'
      const outside = document.createElement('div')
      outside.id = 'pointer-outside'
      outside.textContent = 'Outside'
      outside.style.cssText = 'width: 100px; height: 40px; margin: 48px'
      theme.style.padding = '64px'
      theme.append(button, outside)
      document.body.append(theme)
      await Promise.all([waitForUpdate(theme), waitForUpdate(button)])
      const inner = query(button.shadowRoot, 'button')
      await userEvent.hover(outside)
      const resting = getComputedStyle(inner).backgroundColor
      await userEvent.pointer([
        { target: button, keys: '[MouseLeft>]' },
        { target: outside, keys: '[/MouseLeft]' }
      ])
      expect(getComputedStyle(inner).backgroundColor).toBe(resting)
      await userEvent.hover(button)
      expect(getComputedStyle(inner).backgroundColor).not.toBe(resting)
    }
  )

  it('省略 variant 属性时默认命中 glass 态 token，颜色与悬停反馈同显式 variant="glass"', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    theme.setAttribute('motion', 'reduced')
    theme.style.padding = '64px'

    const implicitGlass = document.createElement('web-ui-button')
    implicitGlass.textContent = 'Implicit'
    const explicitGlass = document.createElement('web-ui-button')
    explicitGlass.setAttribute('variant', 'glass')
    explicitGlass.textContent = 'Explicit'
    const outside = document.createElement('div')
    outside.textContent = 'Outside'
    outside.style.cssText = 'width: 100px; height: 40px; margin-top: 48px'

    theme.append(implicitGlass, explicitGlass, outside)
    document.body.append(theme)
    await Promise.all([waitForUpdate(theme), waitForUpdate(implicitGlass), waitForUpdate(explicitGlass)])

    expect(implicitGlass.variant).toBe('glass')
    // 移除属性后 :host 默认规则仍继续提供 glass 态 token（不依赖属性反射）
    implicitGlass.removeAttribute('variant')
    expect(implicitGlass.getAttribute('variant')).toBeNull()
    const implicitInner = query(implicitGlass.shadowRoot, 'button')
    const explicitInner = query(explicitGlass.shadowRoot, 'button')

    await userEvent.hover(outside)
    const implicitRestColor = getComputedStyle(implicitInner).color
    const implicitRestBg = getComputedStyle(implicitInner).backgroundColor
    expect(implicitRestColor).toBe(getComputedStyle(explicitInner).color)
    expect(implicitRestBg).toBe(getComputedStyle(explicitInner).backgroundColor)

    await userEvent.hover(implicitGlass)
    const implicitHoverBg = getComputedStyle(implicitInner).backgroundColor
    expect(implicitHoverBg).not.toBe(implicitRestBg)

    await userEvent.hover(explicitGlass)
    expect(implicitHoverBg).toBe(getComputedStyle(explicitInner).backgroundColor)
  })

  it('aria-expanded 仅表达语义，不改变静息背景，展开态悬停与按压仍有加深反馈', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    theme.setAttribute('motion', 'reduced')
    theme.style.padding = '64px'
    const collapsed = document.createElement('web-ui-button')
    collapsed.setAttribute('icon', '')
    collapsed.setAttribute('aria-expanded', 'false')
    const expanded = document.createElement('web-ui-button')
    expanded.setAttribute('icon', '')
    expanded.setAttribute('aria-expanded', 'true')
    const outside = document.createElement('div')
    outside.textContent = 'Outside'
    outside.style.cssText = 'width: 100px; height: 40px; margin-top: 48px'
    theme.append(collapsed, expanded, outside)
    document.body.append(theme)
    await Promise.all([waitForUpdate(theme), waitForUpdate(collapsed), waitForUpdate(expanded)])
    const collapsedInner = query<HTMLElement>(collapsed.shadowRoot, 'button')
    const expandedInner = query<HTMLElement>(expanded.shadowRoot, 'button')

    await userEvent.hover(outside)
    const collapsedRest = getComputedStyle(collapsedInner).backgroundColor
    const expandedRest = getComputedStyle(expandedInner).backgroundColor
    expect(expandedRest).toBe(collapsedRest)
    const restBrightness = readBackdropBrightness(expandedInner)
    expect(restBrightness).toBeCloseTo(readBackdropBrightness(collapsedInner), 3)

    await userEvent.hover(expanded)
    const hoverBg = getComputedStyle(expandedInner).backgroundColor
    expect(hoverBg).not.toBe(expandedRest)
    expect(readBackdropBrightness(expandedInner)).toBeLessThan(restBrightness)

    await userEvent.pointer([{ target: expanded, keys: '[MouseLeft>]' }])
    expect(getComputedStyle(expandedInner).backgroundColor).not.toBe(expandedRest)
    expect(readBackdropBrightness(expandedInner)).toBeLessThan(readBackdropBrightness(collapsedInner))
    await userEvent.pointer([{ target: expanded, keys: '[/MouseLeft]' }])
    await userEvent.hover(outside)
    expect(getComputedStyle(expandedInner).backgroundColor).toBe(expandedRest)
  })

  it.each([
    ['light', 1.06],
    ['dark', 1.02]
  ] as const)(
    '%s glass 的 hover/active 会按比例收回收敛的 backdrop 提亮，避免 WebKit 过曝洗白状态层',
    async (appearance, restBrightness) => {
      const theme = document.createElement('web-ui-theme')
      theme.setAttribute('appearance', appearance)
      theme.setAttribute('motion', 'reduced')
      theme.style.padding = '64px'
      const button = document.createElement('web-ui-button')
      button.textContent = 'Glass'
      const primary = document.createElement('web-ui-button')
      primary.variant = 'primary'
      primary.textContent = 'Primary'
      const outside = document.createElement('div')
      outside.textContent = 'Outside'
      outside.style.cssText = 'width: 100px; height: 40px; margin-top: 48px'
      theme.append(button, primary, outside)
      document.body.append(theme)
      await Promise.all([waitForUpdate(theme), waitForUpdate(button), waitForUpdate(primary)])

      const inner = query<HTMLButtonElement>(button.shadowRoot, 'button')
      const readBrightness = (el: HTMLElement) => {
        const filter = getComputedStyle(el).backdropFilter
        const match = /brightness\(([-\d.]+)\)/.exec(filter)
        if (!match) throw new Error(`backdrop-filter 应包含可解析的 brightness：${filter}`)
        return Number(match[1])
      }

      await userEvent.hover(outside)
      const restingBrightness = readBrightness(inner)
      expect(restingBrightness).toBeCloseTo(restBrightness, 2)
      expect(getComputedStyle(query(primary.shadowRoot, 'button')).backdropFilter).toBe('none')

      await userEvent.hover(button)
      expect(readBrightness(inner)).toBeCloseTo(restBrightness * 0.962, 3)
      expect(getComputedStyle(query(primary.shadowRoot, 'button')).backdropFilter).toBe('none')

      await userEvent.pointer([{ target: button, keys: '[MouseLeft>]' }])
      expect(readBrightness(inner)).toBeCloseTo(restBrightness * 0.943, 3)
      await userEvent.pointer([{ target: button, keys: '[/MouseLeft]' }])
      await userEvent.hover(outside)
      expect(readBrightness(inner)).toBeCloseTo(restBrightness, 2)
    }
  )

  it('button-group 仅在启用成员悬停/按压时收敛容器 backdrop 提亮，禁用成员与空白区不误触发', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    theme.setAttribute('motion', 'reduced')
    theme.style.padding = '64px'
    const group = document.createElement('web-ui-button-group')
    const button = document.createElement('web-ui-button')
    button.textContent = 'Glass'
    const disabled = document.createElement('web-ui-button')
    disabled.textContent = 'Disabled'
    disabled.disabled = true
    group.append(button, disabled)
    const outside = document.createElement('div')
    outside.textContent = 'Outside'
    outside.style.cssText = 'width: 100px; height: 40px; margin-top: 48px'
    theme.append(group, outside)
    document.body.append(theme)
    await Promise.all([waitForUpdate(theme), waitForUpdate(group), waitForUpdate(button), waitForUpdate(disabled)])

    const track = query<HTMLElement>(group.shadowRoot, '.wui-button-group-inner')
    const readBrightness = () => {
      const filter = getComputedStyle(track).backdropFilter
      const match = /brightness\(([-\d.]+)\)/.exec(filter)
      if (!match) throw new Error(`backdrop-filter 应包含可解析的 brightness：${filter}`)
      return Number(match[1])
    }

    await userEvent.hover(outside)
    const resting = readBrightness()
    expect(resting).toBeCloseTo(1.06, 2)

    await userEvent.hover(disabled)
    expect(group.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(readBrightness()).toBeCloseTo(resting, 2)

    await userEvent.hover(group)
    expect(group.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(readBrightness()).toBeCloseTo(resting, 2)

    await userEvent.pointer([{ target: group, keys: '[MouseLeft>]' }])
    expect(group.hasAttribute('data-wui-glass-active')).toBe(false)
    expect(readBrightness()).toBeCloseTo(resting, 2)
    await userEvent.pointer([{ target: group, keys: '[/MouseLeft]' }])

    await userEvent.hover(button)
    expect(group.hasAttribute('data-wui-glass-hover')).toBe(true)
    const hover = readBrightness()
    expect(hover).toBeCloseTo(resting * 0.943, 3)

    button.disabled = true
    await waitForUpdate(button)
    await pollUntil(() => !group.hasAttribute('data-wui-glass-hover'), '成员禁用后应撤销悬停收敛')
    expect(readBrightness()).toBeCloseTo(resting, 2)

    button.disabled = false
    await waitForUpdate(button)
    await pollUntil(() => group.hasAttribute('data-wui-glass-hover'), '成员恢复启用且指针停留时应恢复悬停收敛')
    expect(readBrightness()).toBeCloseTo(resting * 0.943, 3)

    await userEvent.pointer([{ target: button, keys: '[MouseLeft>]' }])
    expect(group.hasAttribute('data-wui-glass-active')).toBe(true)
    expect(readBrightness()).toBeCloseTo(resting * 0.943, 3)
    await userEvent.pointer([{ target: button, keys: '[/MouseLeft]' }])
    await userEvent.hover(outside)
    expect(group.hasAttribute('data-wui-glass-hover')).toBe(false)
    expect(group.hasAttribute('data-wui-glass-active')).toBe(false)
    expect(readBrightness()).toBeCloseTo(resting, 2)
  })

  it('button-group：<fieldset disabled> 切换时撤销并恢复悬停收敛，按压中失去资格不复活 active', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    theme.setAttribute('motion', 'reduced')
    theme.style.padding = '64px'
    const fieldset = document.createElement('fieldset')
    fieldset.style.cssText = 'border: 0; padding: 0; margin: 0;'
    const group = document.createElement('web-ui-button-group')
    const button = document.createElement('web-ui-button')
    button.textContent = 'Glass'
    group.append(button)
    fieldset.append(group)
    const outside = document.createElement('div')
    outside.id = 'pointer-outside'
    outside.textContent = 'Outside'
    outside.style.cssText = 'width: 100px; height: 40px; margin-top: 48px'
    theme.append(fieldset, outside)
    document.body.append(theme)
    await Promise.all([waitForUpdate(theme), waitForUpdate(group), waitForUpdate(button)])

    const track = query<HTMLElement>(group.shadowRoot, '.wui-button-group-inner')
    await userEvent.hover(outside)
    const resting = readBackdropBrightness(track)
    expect(resting).toBeCloseTo(1.06, 2)

    await userEvent.hover(button)
    expect(group.hasAttribute('data-wui-glass-hover')).toBe(true)
    expect(readBackdropBrightness(track)).toBeCloseTo(resting * 0.943, 3)

    fieldset.disabled = true
    await pollUntil(() => !group.hasAttribute('data-wui-glass-hover'), 'fieldset 禁用后应撤销悬停收敛')
    expect(readBackdropBrightness(track)).toBeCloseTo(resting, 2)

    fieldset.disabled = false
    await pollUntil(() => group.hasAttribute('data-wui-glass-hover'), 'fieldset 恢复启用且指针停留时应恢复悬停收敛')
    expect(readBackdropBrightness(track)).toBeCloseTo(resting * 0.943, 3)

    await userEvent.pointer([{ target: button, keys: '[MouseLeft>]' }])
    expect(group.hasAttribute('data-wui-glass-active')).toBe(true)
    fieldset.disabled = true
    await pollUntil(() => !group.hasAttribute('data-wui-glass-active'), '按压中禁用应撤销 active')
    fieldset.disabled = false
    await pollUntil(() => group.hasAttribute('data-wui-glass-hover'), '恢复启用后悬停仍有效')
    expect(group.hasAttribute('data-wui-glass-active')).toBe(false)
    await userEvent.pointer([{ target: outside, keys: '[/MouseLeft]' }])
    await userEvent.hover(outside)
    expect(group.hasAttribute('data-wui-glass-hover')).toBe(false)
  })

  it('button-group：按压中禁用再恢复且未抬指时 active 不复活', async () => {
    const { group, buttons, outside } = await mountGlassGroup()
    const button = buttons[0]!

    await userEvent.hover(button)
    await userEvent.pointer([{ target: button, keys: '[MouseLeft>]' }])
    expect(group.hasAttribute('data-wui-glass-active')).toBe(true)

    button.disabled = true
    await waitForUpdate(button)
    await pollUntil(
      () => !group.hasAttribute('data-wui-glass-active') && !group.hasAttribute('data-wui-glass-hover'),
      '成员禁用后应撤销悬停与按压收敛'
    )

    button.disabled = false
    await waitForUpdate(button)
    await pollUntil(() => group.hasAttribute('data-wui-glass-hover'), '成员恢复启用且指针停留时应恢复悬停收敛')
    expect(group.hasAttribute('data-wui-glass-active')).toBe(false)

    await userEvent.pointer([{ target: outside, keys: '[/MouseLeft]' }])
  })

  it('button-group：按压中同任务移除重插不残留 active', async () => {
    const { group, buttons, outside } = await mountGlassGroup()
    const button = buttons[0]!

    await userEvent.hover(button)
    await userEvent.pointer([{ target: button, keys: '[MouseLeft>]' }])
    expect(group.hasAttribute('data-wui-glass-active')).toBe(true)

    button.remove()
    group.append(button)
    await pollUntil(() => !group.hasAttribute('data-wui-glass-active'), '同任务移除重插后不应残留 active')

    await userEvent.pointer([{ target: group, keys: '[/MouseLeft]' }])
    await userEvent.hover(outside)
    expect(group.hasAttribute('data-wui-glass-hover')).toBe(false)
  })

  it('button-group：多指按压持续到全部抬起', async () => {
    const { group, buttons, outside } = await mountGlassGroup(2)
    const [first, second] = buttons as [WebUiButton, WebUiButton]
    await userEvent.hover(outside)

    dispatchSyntheticPointer(first, 'pointerdown', 101)
    expect(group.hasAttribute('data-wui-glass-active')).toBe(true)
    dispatchSyntheticPointer(second, 'pointerdown', 102)
    expect(group.hasAttribute('data-wui-glass-active')).toBe(true)

    dispatchSyntheticPointer(first, 'pointerup', 101)
    expect(group.hasAttribute('data-wui-glass-active')).toBe(true)
    dispatchSyntheticPointer(second, 'pointerup', 102)
    expect(group.hasAttribute('data-wui-glass-active')).toBe(false)
  })

  it('接受裸 px 数值与带单位的 CSS 长度，并保持 icon button 正方形', async () => {
    const numeric = mountElement<WebUiButton>('web-ui-button', { attrs: { size: '32' } })
    const decimal = mountElement<WebUiButton>('web-ui-button', { attrs: { size: '.5' } })
    const fractionalPixels = mountElement<WebUiButton>('web-ui-button', { attrs: { size: '.5px' } })
    const trailingDecimal = mountElement<WebUiButton>('web-ui-button', { attrs: { size: '32.' } })
    const pixels = mountElement<WebUiButton>('web-ui-button', { attrs: { size: '32px' } })
    const rem = mountElement<WebUiButton>('web-ui-button', { attrs: { size: '1.5rem' } })
    const icon = mountElement<WebUiButton>('web-ui-button', {
      attrs: { size: '32px', icon: '', 'aria-label': 'Icon button' }
    })

    await Promise.all([numeric, decimal, fractionalPixels, trailingDecimal, pixels, rem, icon].map(waitForUpdate))

    const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
    expect(rootFontSize, '前置：rem 档的期望值来自根字号').toBeGreaterThan(0)

    // 裸数值按 px 处理：与显式 px 档互等，不写死像素值。
    expect(numeric.getBoundingClientRect().height).toBe(pixels.getBoundingClientRect().height)
    expect(decimal.getBoundingClientRect().height).toBe(fractionalPixels.getBoundingClientRect().height)
    expect(trailingDecimal.getBoundingClientRect().height).toBe(pixels.getBoundingClientRect().height)
    expect(rem.getBoundingClientRect().height).toBeCloseTo(rootFontSize * 1.5, 1)
    expect(icon.getBoundingClientRect().width).toBe(pixels.getBoundingClientRect().width)
    expect(icon.getBoundingClientRect().height).toBe(pixels.getBoundingClientRect().height)
  })

  it('size 通过数字属性赋值时仍按 px 更新', async () => {
    const button = mountElement<WebUiButton>('web-ui-button')
    const pixels = mountElement<WebUiButton>('web-ui-button', { attrs: { size: '32px' } })
    fromAny<{ size: unknown }, unknown>(button).size = 32

    await Promise.all([waitForUpdate(button), waitForUpdate(pixels)])

    expect(button.getBoundingClientRect().height).toBe(pixels.getBoundingClientRect().height)
  })

  it('数字 size 为 0 时仍按 0px 处理', async () => {
    const button = mountElement<WebUiButton>('web-ui-button')
    fromAny<{ size: unknown }, unknown>(button).size = 0

    await waitForUpdate(button)

    expect(button.getBoundingClientRect().height).toBe(0)
  })

  it('移除 size 属性后恢复默认高度', async () => {
    const button = mountElement<WebUiButton>('web-ui-button', { attrs: { size: '32' } })
    const defaults = mountElement<WebUiButton>('web-ui-button')
    await Promise.all([waitForUpdate(button), waitForUpdate(defaults)])
    expect(button.getBoundingClientRect().height).not.toBe(defaults.getBoundingClientRect().height)

    button.removeAttribute('size')
    await waitForUpdate(button)

    // 默认高度是视觉常量，不写死数字：与从未设置 size 的实例互等。
    expect(button.getBoundingClientRect().height).toBe(defaults.getBoundingClientRect().height)
    expect(button.getBoundingClientRect().height).toBeGreaterThan(0)
  })

  it('dark primary 使用白色强调色文字，并保持可辨识对比度', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'dark')
    theme.setAttribute('motion', 'reduced')
    const button = document.createElement('web-ui-button')
    button.variant = 'primary'
    button.textContent = 'Primary'
    theme.append(button)
    document.body.append(theme)
    await waitForUpdate(theme)
    await waitForUpdate(button)

    const inner = button.shadowRoot?.querySelector('button')
    expect(inner).toBeTruthy()
    const styles = getComputedStyle(inner!)
    // 文字色断言读 on-accent token（primary 的 `--wui-button-color` 就是它，见 button/style.css），
    // 不写死 rgb 字面量：把「取到该 token」钉成「与主题同一份值」，token 调整不会腐化断言。
    const probe = document.createElement('div')
    probe.style.color = 'var(--wui-color-on-accent)'
    theme.append(probe)
    const onAccentColor = getComputedStyle(probe).color
    probe.remove()
    expect(styles.color).toBe(onAccentColor)
    expect(contrastRatio(styles.color, styles.backgroundColor)).toBeGreaterThanOrEqual(3)
  })

  it.each(['light', 'dark'] as const)('%s primary 的 hover 与 active 背景依次明显压暗', async appearance => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', appearance)
    theme.setAttribute('motion', 'reduced')
    theme.style.padding = '64px'
    const button = document.createElement('web-ui-button')
    button.variant = 'primary'
    button.textContent = 'Primary'
    const outside = document.createElement('div')
    outside.id = 'pointer-outside'
    outside.textContent = 'Outside'
    outside.style.cssText = 'width: 100px; height: 40px; margin-top: 48px'
    theme.append(button, outside)
    document.body.append(theme)
    await Promise.all([waitForUpdate(theme), waitForUpdate(button)])

    const inner = query(button.shadowRoot, 'button')
    const readBg = () => normalizedRgb(getComputedStyle(inner).backgroundColor)

    await userEvent.hover(outside)
    const restingBg = readBg()
    await userEvent.hover(button)
    const hoverBg = readBg()
    await userEvent.pointer([{ target: button, keys: '[MouseLeft>]' }])
    const activeBg = readBg()
    await userEvent.pointer([{ target: outside, keys: '[/MouseLeft]' }])

    expect(hoverBg).not.toBe(restingBg)
    expect(activeBg).not.toBe(hoverBg)
    expect(luminance(hoverBg)).toBeLessThan(luminance(restingBg))
    expect(luminance(activeBg)).toBeLessThan(luminance(hoverBg))
    expect(contrastRatio(restingBg, hoverBg)).toBeGreaterThanOrEqual(1.2)
    expect(contrastRatio(hoverBg, activeBg)).toBeGreaterThanOrEqual(1.2)
  })

  /** color-mix 输出 color(srgb …)，token 直读输出 rgb(…)：归一到 rgb(…) 再比。 */
  function normalizedRgb(color: string): string {
    const channels = color
      .match(/[\d.]+/g)
      ?.slice(0, 3)
      .map(Number)
    if (!channels || channels.length !== 3) throw new Error(`Expected an rgb color, received ${color}`)
    const values = color.startsWith('color(') ? channels.map(channel => Math.round(channel * 255)) : channels
    return `rgb(${values.join(', ')})`
  }

  /*
   * danger 的对比度下限是对齐 Apple destructive tint 的显式豁免，不是把 4.5:1 弄丢：
   * 浅红衬底 + 亮红 label 的观感本身就落在 ~2.8:1（浅色 rest），WCAG AA 常规文字档的
   * 4.5:1 在这套取色里不可能成立——要 4.5 就得把 label 压到 #a32d2d，那不是 macOS 的
   * destructive 按钮了。危险语义由整块红衬底承担，label 不靠对比度独立承担可读性。
   * 因此这里钉的是「不至于掉成 label == 衬底」的下限与状态加深方向，取舍理由与恢复办法
   * 见 button/style.css 的 danger 段与 docs/button.md「CSS variables」。
   *
   * 实测（label 取 --wui-color-danger-tint，衬底为其 28%）：浅色 rest/hover/active =
   * 2.77 / 2.52 / 2.32，深色 = 2.94 / 2.70 / 2.47。
   *
   * grouped 是另一档：透明底没有浅红衬底可托，label 直接坐在 --wui-color-surface 上，所以
   * 组件在 is-grouped 作用域把 tint 压向 --wui-color-text，仍按 AA 4.5:1 要求——浅色 9.06、
   * 深色 6.44。豁免只覆盖「有衬底」的那一档，不外溢到纯底色上的文字。
   */
  const TINTED_MIN_CONTRAST = 2.2
  const GROUPED_MIN_CONTRAST = 4.5

  it.each(['light', 'dark'] as const)(
    '%s danger 按钮的 label 保持 destructive tint 的对比度下限，且状态依次加深',
    async appearance => {
      const theme = document.createElement('web-ui-theme')
      theme.setAttribute('appearance', appearance)
      theme.setAttribute('motion', 'reduced')
      theme.style.padding = '64px'
      const button = document.createElement('web-ui-button') as WebUiButton
      button.variant = 'danger'
      button.textContent = 'Delete'
      const group = document.createElement('web-ui-button-group')
      const groupedDanger = document.createElement('web-ui-button') as WebUiButton
      groupedDanger.variant = 'danger'
      groupedDanger.textContent = 'Grouped Delete'
      group.append(groupedDanger)
      const outside = document.createElement('div')
      outside.id = 'danger-contrast-outside'
      outside.textContent = 'Outside'
      outside.style.cssText = 'width: 100px; height: 40px; margin-top: 48px'
      theme.append(button, group, outside)
      document.body.append(theme)
      await Promise.all([
        waitForUpdate(theme),
        waitForUpdate(button),
        waitForUpdate(group),
        waitForUpdate(groupedDanger)
      ])

      const inner = query<HTMLButtonElement>(button.shadowRoot, 'button')
      const groupedInner = query<HTMLButtonElement>(groupedDanger.shadowRoot, 'button')
      const readColor = (el: HTMLElement) => normalizedRgb(getComputedStyle(el).color)
      const readBg = (el: HTMLElement) => normalizedRgb(getComputedStyle(el).backgroundColor)
      const surfaceBg = normalizedRgb(resolvedColor(theme, 'var(--wui-color-surface)'))
      // 衬底的「加深」是两个主题里方向相反的事：浅色档越深越暗，深色档越深越亮（红比
      // surface 亮）。所以不钉亮度方向，钉「离 surface 越来越远」——那才是 tint 权重在涨。
      const tintWeight = (bg: string) => Math.abs(luminance(bg) - luminance(surfaceBg))

      await userEvent.hover(outside)
      const restingBg = readBg(inner)
      expect(contrastRatio(readColor(inner), restingBg)).toBeGreaterThanOrEqual(TINTED_MIN_CONTRAST)

      await userEvent.hover(button)
      const hoverBg = readBg(inner)
      expect(contrastRatio(readColor(inner), hoverBg)).toBeGreaterThanOrEqual(TINTED_MIN_CONTRAST)
      expect(tintWeight(hoverBg), 'hover 的衬底应比 rest 更重').toBeGreaterThan(tintWeight(restingBg))

      await userEvent.pointer([{ target: button, keys: '[MouseLeft>]' }])
      const activeBg = readBg(inner)
      expect(activeBg).not.toBe(hoverBg)
      expect(contrastRatio(readColor(inner), activeBg)).toBeGreaterThanOrEqual(TINTED_MIN_CONTRAST)
      expect(tintWeight(activeBg), 'active 的衬底应比 hover 更重').toBeGreaterThan(tintWeight(hoverBg))
      await userEvent.pointer([{ target: outside, keys: '[/MouseLeft]' }])
      await userEvent.hover(outside)

      // is-grouped 透明底叠加在 --wui-color-surface 上：label 落在页面底色上，
      // 不再被红衬底托着，按常规文字的档位单独钉一条下限。
      expect(getComputedStyle(groupedInner).backgroundColor).toBe('rgba(0, 0, 0, 0)')
      expect(contrastRatio(readColor(groupedInner), surfaceBg)).toBeGreaterThanOrEqual(GROUPED_MIN_CONTRAST)
    }
  )

  it('secondary 在浅色与深色都从当前继承的 secondary 面派生，作用域覆盖依然生效', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    theme.setAttribute('motion', 'reduced')
    const scope = document.createElement('div')
    const button = document.createElement('web-ui-button')
    button.variant = 'secondary'
    button.textContent = 'Secondary'
    scope.append(button)
    theme.append(scope)
    document.body.append(theme)
    await waitForUpdate(theme)
    await waitForUpdate(button)

    const inner = button.shadowRoot?.querySelector('button')
    expect(inner).toBeTruthy()
    const readBg = () => normalizedRgb(getComputedStyle(inner!).backgroundColor)
    const secondaryProbe = document.createElement('span')
    secondaryProbe.style.color = 'var(--wui-color-surface-secondary)'
    scope.append(secondaryProbe)
    const readSecondary = () => normalizedRgb(getComputedStyle(secondaryProbe).color)

    const lightBg = readBg()
    expect(lightBg).toBe(readSecondary())
    expect(lightBg).not.toBe('rgba(0, 0, 0, 0)')

    const override = 'rgb(12, 34, 56)'
    scope.style.setProperty('--wui-color-surface-secondary', override)
    expect(readSecondary()).toBe(override)
    expect(readBg()).toBe(override)

    theme.setAttribute('appearance', 'dark')
    await waitForUpdate(theme)
    scope.style.removeProperty('--wui-color-surface-secondary')
    expect(readBg()).toBe(readSecondary())
    secondaryProbe.remove()
  })

  it('组内分割线是取 border token 的 1px 视觉线；末位与离组后不渲染', async () => {
    const group = document.createElement('web-ui-button-group')
    group.innerHTML = '<web-ui-button>A</web-ui-button><web-ui-button>B</web-ui-button>'
    document.body.append(group)
    await waitForUpdate(group)

    const [first, second] = [...group.querySelectorAll<WebUiButton>('web-ui-button')]
    await Promise.all([first.updateComplete, second.updateComplete])

    const divider = first.shadowRoot?.querySelector<HTMLElement>('.group-divider')
    expect(divider, '非末位应渲染分割线').not.toBeNull()
    expect(divider!.getAttribute('aria-hidden')).toBe('true')
    // 视觉规则：横向组里是竖线、1px 宽、有长度。
    const rect = divider!.getBoundingClientRect()
    expect(rect.width).toBe(1)
    expect(rect.height).toBeGreaterThan(0)
    // 颜色断言与 style.css 声明的 var() 兜底对表：`--wui-color-border` 只在主题作用域
    // 声明，这里走兜底；兜底值从源码解析，不在测试里抄一份。
    const expected = dividerFallbackColor()
    expect(getComputedStyle(divider!).backgroundColor).toBe(resolvedColor(divider!, expected))

    expect(second.shadowRoot?.querySelector('.group-divider'), '末位不应渲染分割线').toBeNull()

    // 离组后不再渲染：渲染规则是 groupContext && !isLast（见 jsdom 侧结构守卫）。
    const container = document.createElement('div')
    document.body.append(container)
    container.append(first)
    await Promise.all([first.updateComplete, waitForUpdate(group)])
    expect(first.shadowRoot?.querySelector('.group-divider'), '离组后不应再渲染分割线').toBeNull()
  })

  it('将规范化后的 type 传给真实原生 button', async () => {
    const button = mountElement<WebUiButton>('web-ui-button', { attrs: { type: 'invalid' } })
    await waitForUpdate(button)

    const inner = button.shadowRoot?.querySelector<HTMLButtonElement>('button')
    expect(inner).toBeTruthy()
    expect(button.type).toBe('button')
    expect(inner?.type).toBe('button')

    button.type = 'reset'
    await waitForUpdate(button)
    expect(inner?.type).toBe('reset')
  })

  it('submit 和 reset 通过宿主 form owner 驱动 Shadow DOM 外的祖先表单', async () => {
    const form = document.createElement('form')
    const input = document.createElement('input')
    input.name = 'name'
    input.defaultValue = 'initial'
    input.value = 'changed'
    const submitButton = document.createElement('web-ui-button')
    submitButton.type = 'submit'
    const resetButton = document.createElement('web-ui-button')
    resetButton.type = 'reset'
    form.append(input, submitButton, resetButton)
    document.body.append(form)
    await Promise.all([waitForUpdate(submitButton), waitForUpdate(resetButton)])

    const submitEvents: SubmitEvent[] = []
    let resetEvents = 0
    form.addEventListener('submit', event => {
      event.preventDefault()
      submitEvents.push(event)
    })
    form.addEventListener('reset', () => {
      resetEvents += 1
    })

    const innerSubmit = submitButton.shadowRoot?.querySelector<HTMLButtonElement>('button')
    const innerReset = resetButton.shadowRoot?.querySelector<HTMLButtonElement>('button')
    expect(innerSubmit?.form).toBeNull()
    expect(innerReset?.form).toBeNull()

    expect(innerSubmit).not.toBeNull()
    innerSubmit!.click()
    await flush()
    expect(submitEvents).toHaveLength(1)
    expect(submitEvents[0]?.submitter).toBeNull()
    expect([...new FormData(form).keys()]).toEqual(['name'])
    expect(input.value).toBe('changed')

    expect(innerReset).not.toBeNull()
    innerReset!.click()
    await flush()
    expect(resetEvents).toBe(1)
    expect(input.value).toBe('initial')
  })

  it('disabled 阻止 submit 和 reset，并把原生 button 移出 tab 序列', async () => {
    const form = document.createElement('form')
    const input = document.createElement('input')
    input.defaultValue = 'initial'
    input.value = 'changed'
    const submitButton = document.createElement('web-ui-button')
    submitButton.type = 'submit'
    submitButton.disabled = true
    const resetButton = document.createElement('web-ui-button')
    resetButton.type = 'reset'
    resetButton.disabled = true
    form.append(input, submitButton, resetButton)
    document.body.append(form)
    await Promise.all([waitForUpdate(submitButton), waitForUpdate(resetButton)])

    let submitEvents = 0
    let resetEvents = 0
    form.addEventListener('submit', event => {
      event.preventDefault()
      submitEvents += 1
    })
    form.addEventListener('reset', () => {
      resetEvents += 1
    })

    const innerSubmit = submitButton.shadowRoot?.querySelector<HTMLButtonElement>('button')
    const innerReset = resetButton.shadowRoot?.querySelector<HTMLButtonElement>('button')
    expect(innerSubmit?.disabled).toBe(true)
    expect(innerReset?.disabled).toBe(true)

    expect(innerSubmit).not.toBeNull()
    expect(innerReset).not.toBeNull()
    innerSubmit!.focus()
    expect(submitButton.shadowRoot?.activeElement).not.toBe(innerSubmit)
    innerSubmit!.click()
    innerReset!.click()
    await flush()

    expect(submitEvents).toBe(0)
    expect(resetEvents).toBe(0)
    expect(input.value).toBe('changed')
  })

  it('原生 input 按 Enter 恰好通过 type=submit 宿主触发一次隐式提交', async () => {
    const form = document.createElement('form')
    const input = document.createElement('input')
    input.name = 'name'
    const submitButton = document.createElement('web-ui-button')
    submitButton.type = 'submit'
    form.append(input, submitButton)
    document.body.append(form)
    await waitForUpdate(submitButton)

    let submitEvents = 0
    form.addEventListener('submit', event => {
      event.preventDefault()
      submitEvents += 1
    })

    input.focus()
    expect(document.activeElement).toBe(input)
    await userEvent.keyboard('{Enter}')
    await flush()

    expect(submitEvents).toBe(1)
  })

  it('type=submit/reset 没有 form owner 时不产生表单动作', async () => {
    const surface = document.createElement('div')
    const submitButton = document.createElement('web-ui-button')
    submitButton.type = 'submit'
    const resetButton = document.createElement('web-ui-button')
    resetButton.type = 'reset'
    surface.append(submitButton, resetButton)
    document.body.append(surface)
    await Promise.all([waitForUpdate(submitButton), waitForUpdate(resetButton)])

    const innerSubmit = submitButton.shadowRoot?.querySelector<HTMLButtonElement>('button')
    const innerReset = resetButton.shadowRoot?.querySelector<HTMLButtonElement>('button')
    expect(innerSubmit?.form).toBeNull()
    expect(innerReset?.form).toBeNull()

    let submitEvents = 0
    let resetEvents = 0
    surface.addEventListener('submit', event => {
      event.preventDefault()
      submitEvents += 1
    })
    surface.addEventListener('reset', () => {
      resetEvents += 1
    })

    expect(innerSubmit).not.toBeNull()
    expect(innerReset).not.toBeNull()
    innerSubmit!.click()
    innerReset!.click()
    await flush()

    expect(submitEvents).toBe(0)
    expect(resetEvents).toBe(0)
  })

  it('宿主 click 被 preventDefault 时取消转发的 submit', async () => {
    const form = document.createElement('form')
    const submitButton = document.createElement('web-ui-button')
    submitButton.type = 'submit'
    form.append(submitButton)
    document.body.append(form)
    await waitForUpdate(submitButton)

    let submitEvents = 0
    form.addEventListener('submit', event => {
      event.preventDefault()
      submitEvents += 1
    })
    submitButton.addEventListener('click', event => event.preventDefault())

    query<HTMLButtonElement>(submitButton.shadowRoot, 'button').click()
    await flush()

    expect(submitEvents).toBe(0)
  })

  it('宿主 click 被 preventDefault 时取消转发的 reset', async () => {
    const form = document.createElement('form')
    const input = document.createElement('input')
    input.name = 'name'
    input.defaultValue = 'initial'
    input.value = 'changed'
    const resetButton = document.createElement('web-ui-button')
    resetButton.type = 'reset'
    form.append(input, resetButton)
    document.body.append(form)
    await waitForUpdate(resetButton)

    let resetEvents = 0
    form.addEventListener('reset', () => {
      resetEvents += 1
    })
    resetButton.addEventListener('click', event => event.preventDefault())

    query<HTMLButtonElement>(resetButton.shadowRoot, 'button').click()
    await flush()

    expect(resetEvents).toBe(0)
    expect(input.value).toBe('changed')
  })

  it('祖先 fieldset 禁用时不转发 submit，重新启用后恢复', async () => {
    const form = document.createElement('form')
    const fieldset = document.createElement('fieldset')
    fieldset.disabled = true
    const submitButton = document.createElement('web-ui-button')
    submitButton.type = 'submit'
    fieldset.append(submitButton)
    form.append(fieldset)
    document.body.append(form)
    await waitForUpdate(submitButton)

    let submitEvents = 0
    form.addEventListener('submit', event => {
      event.preventDefault()
      submitEvents += 1
    })

    const inner = query<HTMLButtonElement>(submitButton.shadowRoot, 'button')
    expect(submitButton.hasAttribute('disabled')).toBe(false)
    expect(inner.disabled).toBe(true)
    inner.click()
    await flush()
    expect(submitEvents).toBe(0)

    fieldset.disabled = false
    await waitForUpdate(submitButton)
    expect(inner.disabled).toBe(false)
    inner.click()
    await flush()
    expect(submitEvents).toBe(1)
  })

  it('宿主 disabled 解除后真实 button 立即恢复可点', async () => {
    const button = mountElement<WebUiButton>('web-ui-button', { attrs: { disabled: '' } })
    let clicks = 0
    button.addEventListener('click', () => {
      clicks += 1
    })
    await waitForUpdate(button)

    const inner = button.shadowRoot?.querySelector<HTMLButtonElement>('button')
    expect(inner?.disabled).toBe(true)

    button.disabled = false
    await waitForUpdate(button)
    await flush()

    expect(inner?.disabled).toBe(false)
    await userEvent.click(button)
    expect(clicks).toBe(1)
  })

  it('宿主 disabled 置为 true 后真实 button 立即不可点', async () => {
    const button = mountElement<WebUiButton>('web-ui-button')
    let clicks = 0
    button.addEventListener('click', () => {
      clicks += 1
    })
    await waitForUpdate(button)

    button.disabled = true
    await waitForUpdate(button)
    await flush()

    expect(button.shadowRoot?.querySelector<HTMLButtonElement>('button')?.disabled).toBe(true)
    await userEvent.click(button)
    expect(clicks).toBe(0)
  })

  it('icon + loading 只渲染 spinner，且不可点击、不可聚焦', async () => {
    const btn = mountElement<WebUiButton>('web-ui-button', {
      attrs: { icon: '', size: '32', loading: '', 'aria-label': 'test' },
      html: '<web-ui-icon data-role="mine"></web-ui-icon>'
    })
    await waitForUpdate(btn)

    const inner = query<HTMLButtonElement>(btn.shadowRoot, 'button')
    // spinner 替换 icon 内容：shadow 内唯一的 web-ui-icon 是 spinner，默认 slot 不渲染
    expect(btn.shadowRoot!.querySelectorAll('web-ui-icon')).toHaveLength(1)
    expect(queryA11y(btn, 'slot:not([name])')).toBeNull()

    expect(inner.disabled).toBe(true)
    inner.focus()
    expect(document.activeElement).not.toBe(inner)
  })

  it('键盘导航清掉指针聚焦标记，focus ring 恢复绘制', async () => {
    const btn = mountElement<WebUiButton>('web-ui-button')
    btn.textContent = 'Open'
    await waitForUpdate(btn)

    const inner = query<HTMLButtonElement>(btn.shadowRoot, 'button')
    expect(inner).toBeTruthy()

    await userEvent.click(btn)
    await waitForUpdate(btn)

    /*
     * Chromium 在指针点击后不会让 `:focus-visible` 命中（helper 正是为会命中的引擎存在的），
     * 所以「环被压掉」在这一端没有可观察面，可观察的是下一句：键盘导航清掉标记后环画出来。
     * 这句前置不是契约本身，是控制组——标记压根没写上时，第二半句也会绿。
     */
    expect(btn.hasAttribute('data-wui-pointer-focus'), '前置：真实指针点击后 helper 应已打上标记').toBe(true)

    await userEvent.keyboard('{ArrowUp}')
    await waitForUpdate(btn)

    expect(inner.matches(':focus-visible'), '前置：键盘输入后 inner 应进入 :focus-visible').toBe(true)
    const outline = getComputedStyle(inner)
    expect(outline.outlineStyle, '键盘导航后环要画出来').not.toBe('none')
    expect(outline.outlineColor, '标记没被清掉时 ring 颜色仍是透明的').not.toBe('rgba(0, 0, 0, 0)')
  })

  it('宿主宽度被约束时标签以省略号收尾，前缀与后缀保持完整', async () => {
    const container = document.createElement('div')
    container.style.width = '120px'
    container.style.display = 'flex'
    document.body.append(container)

    const btn = document.createElement('web-ui-button') as WebUiButton
    btn.style.maxWidth = '100%'
    btn.style.minWidth = '0'
    btn.innerHTML =
      '<span slot="prefix" data-role="prefix" style="width: 12px; height: 12px; flex: none"></span><span data-role="label">这是一个非常非常长的标签名称</span><span slot="suffix" data-role="suffix" style="width: 12px; height: 12px; flex: none"></span>'
    container.append(btn)
    await waitForUpdate(btn)

    const inner = query<HTMLButtonElement>(btn.shadowRoot, 'button')
    const label = query<HTMLElement>(btn.shadowRoot, '.label')
    expect(btn.getBoundingClientRect().width).toBeLessThanOrEqual(120)
    expect(inner.getBoundingClientRect().width).toBeLessThanOrEqual(120)
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth)
    expect(getComputedStyle(label).textOverflow).toBe('ellipsis')
    expect(query(btn, '[data-role="prefix"]').getBoundingClientRect().width).toBeGreaterThan(0)
    expect(query(btn, '[data-role="suffix"]').getBoundingClientRect().width).toBeGreaterThan(0)

    container.remove()
  })
})
