import '@/components/autocomplete'
import '@/components/button'
import '@/components/checkbox'
import '@/components/dialog'
import '@/components/drawer'
import '@/components/editable-text'
import '@/components/input'
import '@/components/layout'
import '@/components/popover'
import '@/components/progress'
import '@/components/progress-circle'
import '@/components/radio'
import '@/components/segmented'
import '@/components/select'
import '@/components/slider'
import '@/components/switch'
import '@/components/theme'
import '@/components/toast'
import '@/components/tooltip'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import type { WebUiButton } from '@/components/button'
import type { WebUiCheckbox } from '@/components/checkbox'
import type { WebUiEditableText } from '@/components/editable-text'
import type { WebUiInput } from '@/components/input'
import type { WebUiLayout } from '@/components/layout'
import type { WebUiPopover } from '@/components/popover'
import type { WebUiRadio } from '@/components/radio'
import type { WebUiSlider } from '@/components/slider'
import { WebUiSpinner } from '@/components/spinner'
import type { WebUiSwitch } from '@/components/switch'
import type { WebUiTheme } from '@/components/theme'
import { createMenuPortalOverlay } from '@/shared/menu-session/menu-portal'
import { getThemedPortalPanel, pollUntil, query } from '@/shared/test-utils'

/**
 * 强制色回退的结构性守卫。
 *
 * 断言的是「作者规则接管了系统色」这个关系：组件读到的颜色必须等于同页系统色探针的
 * computed 值，轮廓必须是实线且带宽度。这里不写 HCM 调色板、不截图、不锁像素；
 * macOS Chromium 的仿真也不等于 Windows 真 HCM。
 */
afterEach(() => {
  WebUiSpinner.hide()
  document.body.replaceChildren()
})

interface SystemColors {
  buttonText: string
  canvas: string
  highlight: string
  highlightText: string
}

function readSystemColors(): SystemColors {
  const probe = document.createElement('div')
  probe.style.color = 'HighlightText'
  probe.style.backgroundColor = 'Highlight'
  probe.style.borderTopColor = 'ButtonText'

  const canvasProbe = document.createElement('div')
  canvasProbe.style.backgroundColor = 'Canvas'

  document.body.append(probe, canvasProbe)
  const style = getComputedStyle(probe)
  const colors = {
    buttonText: style.borderTopColor,
    canvas: getComputedStyle(canvasProbe).backgroundColor,
    highlight: style.backgroundColor,
    highlightText: style.color
  }
  probe.remove()
  canvasProbe.remove()
  return colors
}

async function mountTheme(): Promise<WebUiTheme> {
  const theme = document.createElement('web-ui-theme')
  theme.appearance = 'light'
  document.body.append(theme)
  await theme.updateComplete
  return theme
}

function expectOutline(element: Element): void {
  const style = getComputedStyle(element)
  expect(style.outlineStyle, '强制色下轮廓不能消失').not.toBe('none')
  expect(Number.parseFloat(style.outlineWidth), '强制色下轮廓宽度必须大于 0').toBeGreaterThan(0)
}

describe('强制色回退（浏览器）', () => {
  it('仿真媒体查询确实处于 active', () => {
    expect(matchMedia('(forced-colors: active)').matches).toBe(true)
  })

  it('选中态选择控件与进度条使用 Highlight/HighlightText', async () => {
    const [colors, theme] = [readSystemColors(), await mountTheme()]

    const checkbox = document.createElement('web-ui-checkbox') as WebUiCheckbox
    checkbox.checked = true
    const radio = document.createElement('web-ui-radio') as WebUiRadio
    radio.checked = true
    const progress = document.createElement('web-ui-progress')
    theme.append(checkbox, radio, progress)
    await Promise.all([checkbox.updateComplete, radio.updateComplete, progress.updateComplete])

    const checkboxBox = query<HTMLElement>(checkbox.shadowRoot, '.wui-checkbox-box')
    const radioCircle = query<HTMLElement>(radio.shadowRoot, '.wui-radio-circle')
    const radioDot = query<HTMLElement>(radio.shadowRoot, '.wui-radio-dot')
    const progressIndicator = query<HTMLElement>(progress.shadowRoot, '.wui-progress-indicator')

    expect(getComputedStyle(checkboxBox).backgroundColor).toBe(colors.highlight)
    expect(getComputedStyle(radioCircle).backgroundColor).toBe(colors.highlight)
    expect(getComputedStyle(radioDot).backgroundColor).toBe(colors.highlightText)
    expect(getComputedStyle(progressIndicator).backgroundColor).toBe(colors.highlight)
    expectOutline(checkboxBox)
    expectOutline(radioCircle)
  })

  it('progress-circle 的 ring 与 pie 模式保留系统色轨道、进度与外轮廓', async () => {
    const [colors, theme] = [readSystemColors(), await mountTheme()]

    const ring = document.createElement('web-ui-progress-circle')
    ring.value = 60
    const pie = document.createElement('web-ui-progress-circle')
    pie.variant = 'pie'
    pie.value = 60
    theme.append(ring, pie)
    await Promise.all([ring.updateComplete, pie.updateComplete])

    const ringTrack = query<SVGCircleElement>(ring.shadowRoot, '.wui-progress-circle-track')
    const ringIndicator = query<SVGCircleElement>(ring.shadowRoot, '.wui-progress-circle-indicator')
    expect(getComputedStyle(ringTrack).stroke).toBe(colors.buttonText)
    expect(getComputedStyle(ringIndicator).stroke).toBe(colors.highlight)

    const pieSvg = query<SVGSVGElement>(pie.shadowRoot, '.wui-progress-circle-svg')
    const pieTrack = query<SVGCircleElement>(pie.shadowRoot, '.wui-progress-circle-track')
    const pieIndicator = query<SVGCircleElement>(pie.shadowRoot, '.wui-progress-circle-indicator')
    expect(getComputedStyle(pieTrack).fill).toBe(colors.canvas)
    expect(getComputedStyle(pieIndicator).stroke).toBe(colors.highlight)
    expectOutline(pieSvg)
    expect(getComputedStyle(pieSvg).outlineColor).toBe(colors.buttonText)
  })

  it('switch 与 slider 的轨道、进度和滑块保留系统色边界', async () => {
    const colors = readSystemColors()
    const theme = await mountTheme()

    const toggle = document.createElement('web-ui-switch') as WebUiSwitch
    toggle.checked = true
    const slider = document.createElement('web-ui-slider') as WebUiSlider
    slider.value = 50
    theme.append(toggle, slider)
    await Promise.all([toggle.updateComplete, slider.updateComplete])

    const track = query<HTMLElement>(toggle.shadowRoot, '.wui-switch-track')
    const thumb = query<HTMLElement>(toggle.shadowRoot, '.wui-switch-thumb')
    const sliderTrack = query<HTMLElement>(slider.shadowRoot, '.wui-slider-track')
    const sliderProgress = query<HTMLElement>(slider.shadowRoot, '.wui-slider-progress')
    const sliderThumb = query<HTMLElement>(slider.shadowRoot, '.wui-slider-thumb')

    expect(getComputedStyle(track).backgroundColor).toBe(colors.highlight)
    expect(getComputedStyle(thumb).backgroundColor).toBe(colors.canvas)
    expect(getComputedStyle(sliderProgress).backgroundColor).toBe(colors.highlight)
    expect(getComputedStyle(sliderThumb).backgroundColor).toBe(colors.canvas)
    expectOutline(track)
    expectOutline(thumb)
    expectOutline(sliderTrack)
    expectOutline(sliderThumb)
  })

  it('主按钮、聚焦输入框与分段选中指示器使用系统焦点色', async () => {
    const colors = readSystemColors()
    const theme = await mountTheme()

    const button = document.createElement('web-ui-button') as WebUiButton
    button.variant = 'primary'
    const input = document.createElement('web-ui-input') as WebUiInput
    const segmented = document.createElement('web-ui-segmented')
    theme.append(button, input, segmented)
    await Promise.all([button.updateComplete, input.updateComplete, segmented.updateComplete])
    input.setAttribute('focused', '')

    const buttonInner = query<HTMLElement>(button.shadowRoot, 'button')
    const inputInner = query<HTMLElement>(input.shadowRoot, '.wui-input-inner')
    const indicator = query<HTMLElement>(segmented.shadowRoot, '.wui-segmented-indicator')

    expect(getComputedStyle(buttonInner).backgroundColor).toBe(colors.highlight)
    expect(getComputedStyle(buttonInner).color).toBe(colors.highlightText)
    expect(getComputedStyle(inputInner).outlineStyle).toBe('solid')
    expect(getComputedStyle(indicator).outlineStyle).toBe('solid')
    expectOutline(buttonInner)
    expectOutline(inputInner)
    expectOutline(indicator)
    expect(Number.parseFloat(getComputedStyle(inputInner).outlineWidth)).toBeGreaterThanOrEqual(
      Number.parseFloat(getComputedStyle(buttonInner).outlineWidth)
    )
    expect(Number.parseFloat(getComputedStyle(indicator).outlineWidth)).toBeGreaterThanOrEqual(
      Number.parseFloat(getComputedStyle(buttonInner).outlineWidth)
    )
  })

  it('浮层主体都有可见轮廓', async () => {
    const theme = await mountTheme()
    const dialog = document.createElement('web-ui-dialog')
    const drawer = document.createElement('web-ui-drawer')
    const toast = document.createElement('web-ui-toast')
    const popover = document.createElement('web-ui-popover')
    const tooltip = document.createElement('web-ui-tooltip')
    const select = document.createElement('web-ui-select')
    const autocomplete = document.createElement('web-ui-autocomplete')
    theme.append(dialog, drawer, toast, popover, tooltip, select, autocomplete)
    await Promise.all([
      dialog.updateComplete,
      drawer.updateComplete,
      toast.updateComplete,
      popover.updateComplete,
      tooltip.updateComplete,
      select.updateComplete,
      autocomplete.updateComplete
    ])
    const { panel } = createMenuPortalOverlay('context-menu')

    expectOutline(query<HTMLElement>(dialog.shadowRoot, '.wui-dialog-body'))
    expectOutline(query<HTMLElement>(drawer.shadowRoot, '.wui-drawer-body'))
    expectOutline(query<HTMLElement>(toast.shadowRoot, '.toast'))
    expectOutline(query<HTMLElement>(popover.shadowRoot, '.popover-panel'))
    expectOutline(query<HTMLElement>(tooltip.shadowRoot, '.tooltip-panel'))
    expectOutline(query<HTMLElement>(select.shadowRoot, '.select-overlay'))
    expectOutline(query<HTMLElement>(autocomplete.shadowRoot, '.autocomplete-overlay'))
    expectOutline(panel)
    expect(getComputedStyle(panel).outlineColor, 'menu panel 轮廓应取系统前景色').toBe(readSystemColors().buttonText)
  })

  it('portal 渲染的浮层面板同样有可见轮廓', async () => {
    const theme = await mountTheme()
    const popover = document.createElement('web-ui-popover') as WebUiPopover
    popover.innerHTML = '<button slot="trigger">Trigger</button><div>Content</div>'
    popover.portal = true
    theme.append(popover)
    await popover.updateComplete

    popover.show()
    await pollUntil(() => getThemedPortalPanel(theme) !== null, 'portal panel 未挂载')

    const panel = getThemedPortalPanel(theme)!
    expectOutline(panel)
    expect(getComputedStyle(panel).outlineColor, 'portal 面板轮廓应取系统前景色').toBe(readSystemColors().buttonText)
  })

  it('editable-text 在编辑态与非编辑态宿主聚焦间互斥显示 Highlight 轮廓', async () => {
    const colors = readSystemColors()
    const theme = await mountTheme()

    const editable = document.createElement('web-ui-editable-text') as WebUiEditableText
    editable.value = 'hello'
    theme.append(editable)
    await editable.updateComplete

    const layers = query<HTMLElement>(editable.shadowRoot, '.layers')
    const editor = query<HTMLTextAreaElement>(editable.shadowRoot, '.editor')

    editable.focus()
    await editable.updateComplete
    expect(editable.hasAttribute('editing')).toBe(true)
    expectOutline(editor)
    expect(getComputedStyle(editor).outlineColor).toBe(colors.highlight)
    expect(getComputedStyle(layers).outlineStyle, '编辑态 .layers 不重复画轮廓').toBe('none')

    await userEvent.keyboard('{Escape}')
    await editable.updateComplete
    expect(editable.hasAttribute('editing')).toBe(false)
    expect(editable.matches(':focus-visible')).toBe(true)
    expectOutline(layers)
    expect(getComputedStyle(layers).outlineColor).toBe(colors.highlight)
    expect(getComputedStyle(editor).outlineStyle, '非编辑态 .editor 不重复画轮廓').toBe('none')
  })

  it('switch 与 slider 键盘聚焦切换为更粗的 Highlight 环，指针点击保留 ButtonText 轨道轮廓', async () => {
    const colors = readSystemColors()
    const theme = await mountTheme()

    const before = document.createElement('button')
    before.textContent = 'Before'
    const toggle = document.createElement('web-ui-switch') as WebUiSwitch
    const slider = document.createElement('web-ui-slider') as WebUiSlider
    slider.value = 50
    theme.append(before, toggle, slider)
    await Promise.all([toggle.updateComplete, slider.updateComplete])

    const switchTrack = query<HTMLElement>(toggle.shadowRoot, '.wui-switch-track')
    const sliderTrack = query<HTMLElement>(slider.shadowRoot, '.wui-slider-track')
    const switchIdleWidth = parseFloat(getComputedStyle(switchTrack).outlineWidth)
    const sliderIdleWidth = parseFloat(getComputedStyle(sliderTrack).outlineWidth)

    before.focus()
    await userEvent.keyboard('{Tab}')
    expect(toggle.matches(':focus-visible')).toBe(true)
    expect(getComputedStyle(switchTrack).outlineColor).toBe(colors.highlight)
    expect(parseFloat(getComputedStyle(switchTrack).outlineWidth)).toBeGreaterThan(switchIdleWidth)

    await userEvent.keyboard('{Tab}')
    expect(sliderTrack.matches(':focus-visible')).toBe(true)
    expect(getComputedStyle(sliderTrack).outlineColor).toBe(colors.highlight)
    expect(parseFloat(getComputedStyle(sliderTrack).outlineWidth)).toBeGreaterThan(sliderIdleWidth)

    await userEvent.click(switchTrack)
    expect(getComputedStyle(switchTrack).outlineStyle).toBe('solid')
    expect(getComputedStyle(switchTrack).outlineColor).toBe(colors.buttonText)
    expect(parseFloat(getComputedStyle(switchTrack).outlineWidth)).toBe(switchIdleWidth)

    await userEvent.click(sliderTrack)
    expect(getComputedStyle(sliderTrack).outlineStyle).toBe('solid')
    expect(getComputedStyle(sliderTrack).outlineColor).toBe(colors.buttonText)
    expect(parseFloat(getComputedStyle(sliderTrack).outlineWidth)).toBe(sliderIdleWidth)
  })

  it('layout 拖拽分隔条在强制色下保留系统 Highlight 焦点指示', async () => {
    const colors = readSystemColors()
    const theme = await mountTheme()

    const layout = document.createElement('web-ui-layout') as WebUiLayout
    layout.sidebarResizable = true
    layout.innerHTML = '<div slot="sidebar"><a href="#nav">Nav</a></div><div>Content</div>'
    theme.append(layout)
    await layout.updateComplete

    const handle = query<HTMLElement>(layout.shadowRoot, '.sidebar-resize-handle')
    expect(getComputedStyle(handle, '::before').backgroundColor).toBe(colors.highlight)

    const navLink = query<HTMLAnchorElement>(layout, 'a')
    navLink.focus()
    await userEvent.keyboard('{Tab}')
    expect(handle.matches(':focus-visible')).toBe(true)
    await pollUntil(
      () => Number(getComputedStyle(handle, '::before').opacity) === 1,
      '拖拽分隔条聚焦后 ::before 未显现'
    )
  })

  it('spinner 的 variant="box" 在强制色下保留可见轮廓，默认 icon 无多余轮廓', async () => {
    const theme = await mountTheme()

    const iconSpinner = document.createElement('web-ui-spinner')
    const boxSpinner = document.createElement('web-ui-spinner')
    boxSpinner.variant = 'box'
    theme.append(iconSpinner, boxSpinner)
    await iconSpinner.updateComplete
    await boxSpinner.updateComplete

    const iconSurface = query<HTMLElement>(iconSpinner.shadowRoot, '.wui-spinner-content')
    const boxSurface = query<HTMLElement>(boxSpinner.shadowRoot, '.wui-spinner-content')
    expect(getComputedStyle(iconSurface).outlineStyle).toBe('none')
    expectOutline(boxSurface)

    const imperativeBox = WebUiSpinner.show({ variant: 'box', description: 'Loading' })
    await imperativeBox.updateComplete
    const content = query<HTMLElement>(imperativeBox.shadowRoot, '.wui-spinner-overlay-content')
    expectOutline(content)
    WebUiSpinner.hide()
  })
})
