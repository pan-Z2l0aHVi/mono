import '@/components/progress-circle'
import '@/components/theme'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import type {
  ProgressCircleValuePlacement,
  ProgressCircleVariant,
  WebUiProgressCircle
} from '@/components/progress-circle'
import { query, waitForUpdate } from '@/shared/test-utils'

function mountCircle(options?: {
  value?: number
  max?: number
  variant?: ProgressCircleVariant
  showValue?: boolean
  valuePlacement?: ProgressCircleValuePlacement
  slotText?: string
}): WebUiProgressCircle {
  const el = document.createElement('web-ui-progress-circle')
  if (options?.value !== undefined) el.value = options.value
  if (options?.max !== undefined) el.max = options.max
  if (options?.variant !== undefined) el.variant = options.variant
  if (options?.showValue !== undefined) el.showValue = options.showValue
  if (options?.valuePlacement !== undefined) el.valuePlacement = options.valuePlacement
  if (options?.slotText !== undefined) el.textContent = options.slotText
  el.style.setProperty('--wui-duration-trigger', '0ms')
  document.body.append(el)
  return el
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('web-ui-progress-circle（浏览器）', () => {
  describe('SVG 几何与单调性', () => {
    it.each<ProgressCircleVariant>(['ring', 'pie'])(
      '%s 下 svg 等宽等高，stroke-dashoffset 随 value 单调递减至 0，0%% 隐藏残点',
      async variant => {
        const el = mountCircle({ value: 0, variant })
        await waitForUpdate(el)

        const svg = query<SVGSVGElement>(el.shadowRoot, '[part="svg"]')
        const indicator = query<SVGCircleElement>(el.shadowRoot, '[part="indicator"]')
        const svgRect = svg.getBoundingClientRect()
        expect(svgRect.width).toBeGreaterThan(0)
        expect(svgRect.width).toBeCloseTo(svgRect.height, 1)

        // 0% 隐藏 indicator，避免 round 端点露出残点
        expect(getComputedStyle(indicator).opacity).toBe('0')

        const samples = [25, 75, 100]
        const offsets: number[] = []
        for (const value of samples) {
          el.value = value
          await waitForUpdate(el)
          const style = getComputedStyle(indicator)
          expect(Number.parseFloat(style.opacity)).toBeGreaterThan(0)
          offsets.push(Number.parseFloat(style.strokeDashoffset))
        }

        expect(offsets[0]).toBeGreaterThan(offsets[1])
        expect(offsets[1]).toBeGreaterThan(offsets[2])
        expect(offsets[2]).toBeCloseTo(0, 1)

        // 回到 0% 时再次隐藏
        el.value = 0
        await waitForUpdate(el)
        expect(getComputedStyle(indicator).opacity).toBe('0')
      }
    )

    it('ring 自定义无单位 --wui-progress-circle-stroke-width 时半径合理内缩且大于 0；pie 描边覆盖满半径', async () => {
      const ring = mountCircle({ value: 50, variant: 'ring' })
      await waitForUpdate(ring)
      const ringIndicator = query<SVGCircleElement>(ring.shadowRoot, '[part="indicator"]')
      const defaultRadius = Number.parseFloat(getComputedStyle(ringIndicator).r)

      ring.style.setProperty('--wui-progress-circle-stroke-width', '20')
      await waitForUpdate(ring)
      const thickerRadius = Number.parseFloat(getComputedStyle(ringIndicator).r)
      expect(thickerRadius).toBeGreaterThan(0)
      expect(thickerRadius).toBeLessThan(defaultRadius)

      // 极端过大无单位宽度夹紧在 50，半径仍不退化为 0
      ring.style.setProperty('--wui-progress-circle-stroke-width', '120')
      await waitForUpdate(ring)
      expect(Number.parseFloat(getComputedStyle(ringIndicator).r)).toBeGreaterThan(0)

      const pie = mountCircle({ value: 50, variant: 'pie' })
      await waitForUpdate(pie)
      const pieTrack = query<SVGCircleElement>(pie.shadowRoot, '[part="track"]')
      const pieIndicator = query<SVGCircleElement>(pie.shadowRoot, '[part="indicator"]')
      const trackStyle = getComputedStyle(pieTrack)
      const pieStyle = getComputedStyle(pieIndicator)
      const trackRadius = Number.parseFloat(trackStyle.r)
      const trackStroke = Number.parseFloat(trackStyle.strokeWidth)
      const indicatorRadius = Number.parseFloat(pieStyle.r)
      const indicatorStroke = Number.parseFloat(pieStyle.strokeWidth)
      expect(indicatorStroke).toBeGreaterThanOrEqual(indicatorRadius * 2)
      expect(trackStroke).toBeGreaterThan(0)
      // iOS 风格内缩间隙：扇形外缘小于外细环内缘
      expect(indicatorRadius + indicatorStroke / 2).toBeLessThan(trackRadius - trackStroke / 2)
      expect(pieStyle.strokeLinecap).toBe('butt')
    })
  })

  describe('五向正交布局（value-placement）', () => {
    it.each<ProgressCircleVariant>(['ring', 'pie'])('%s 下五向定位几何关系正确', async variant => {
      const el = mountCircle({ value: 65, variant, showValue: true, valuePlacement: 'center' })
      await waitForUpdate(el)

      const svg = query<SVGSVGElement>(el.shadowRoot, '[part="svg"]')
      const value = query<HTMLElement>(el.shadowRoot, '[part="value"]')

      // center: value 中心与 svg 中心对齐
      let svgRect = svg.getBoundingClientRect()
      let valRect = value.getBoundingClientRect()
      expect(Math.abs(valRect.left + valRect.width / 2 - (svgRect.left + svgRect.width / 2))).toBeLessThan(2)
      expect(Math.abs(valRect.top + valRect.height / 2 - (svgRect.top + svgRect.height / 2))).toBeLessThan(2)

      // right: value 在 svg 右侧
      el.valuePlacement = 'right'
      await waitForUpdate(el)
      svgRect = svg.getBoundingClientRect()
      valRect = value.getBoundingClientRect()
      expect(valRect.left).toBeGreaterThan(svgRect.right)

      // left: value 在 svg 左侧
      el.valuePlacement = 'left'
      await waitForUpdate(el)
      svgRect = svg.getBoundingClientRect()
      valRect = value.getBoundingClientRect()
      expect(valRect.right).toBeLessThan(svgRect.left)

      // top: value 在 svg 上方
      el.valuePlacement = 'top'
      await waitForUpdate(el)
      svgRect = svg.getBoundingClientRect()
      valRect = value.getBoundingClientRect()
      expect(valRect.bottom).toBeLessThan(svgRect.top)

      // bottom: value 在 svg 下方
      el.valuePlacement = 'bottom'
      await waitForUpdate(el)
      svgRect = svg.getBoundingClientRect()
      valRect = value.getBoundingClientRect()
      expect(valRect.top).toBeGreaterThan(svgRect.bottom)
    })

    it('仅传默认插槽时保留间距，无值无槽时隐藏且不占额外宽度', async () => {
      const slotted = mountCircle({ value: 40, valuePlacement: 'right', slotText: '2/5' })
      await waitForUpdate(slotted)
      await waitForUpdate(slotted)

      const slottedSvg = query<SVGSVGElement>(slotted.shadowRoot, '[part="svg"]').getBoundingClientRect()
      const slottedVal = query<HTMLElement>(slotted.shadowRoot, '[part="value"]').getBoundingClientRect()
      expect(slottedVal.left - slottedSvg.right).toBeGreaterThan(0)

      const empty = mountCircle({ value: 40, valuePlacement: 'right' })
      await waitForUpdate(empty)
      const emptyHost = empty.getBoundingClientRect()
      const emptySvg = query<SVGSVGElement>(empty.shadowRoot, '[part="svg"]').getBoundingClientRect()
      expect(emptyHost.width).toBeCloseTo(emptySvg.width, 1)
    })
  })

  describe('主题动效响应', () => {
    it('web-ui-theme 切至 motion="reduced" 时 indicator transitionDuration 归零', async () => {
      const theme = document.createElement('web-ui-theme')
      theme.appearance = 'light'
      theme.motion = 'full'
      const el = document.createElement('web-ui-progress-circle')
      el.value = 40
      theme.append(el)
      document.body.append(theme)

      await waitForUpdate(theme)
      await waitForUpdate(el)
      const indicator = query<SVGCircleElement>(el.shadowRoot, '[part="indicator"]')
      const fullDuration = Number.parseFloat(getComputedStyle(indicator).transitionDuration)
      expect(fullDuration).toBeGreaterThan(0)

      theme.motion = 'reduced'
      await waitForUpdate(theme)
      await waitForUpdate(el)
      const reducedDuration = Number.parseFloat(getComputedStyle(indicator).transitionDuration)
      expect(reducedDuration).toBe(0)
    })
  })

  describe('组件级字号 token', () => {
    it('--wui-progress-circle-font-size 可独立覆盖内置数值与默认插槽字号，未设置时回退到 --wui-font-size-caption', async () => {
      const el = mountCircle({ value: 65, showValue: true })
      await waitForUpdate(el)

      const valueEl = query<HTMLElement>(el.shadowRoot, '[part="value"]')
      const defaultSize = Number.parseFloat(getComputedStyle(valueEl).fontSize)

      // 未设置组件级 token 时响应 --wui-font-size-caption 回退
      el.style.setProperty('--wui-font-size-caption', '15px')
      await waitForUpdate(el)
      const captionSize = Number.parseFloat(getComputedStyle(valueEl).fontSize)
      expect(captionSize).toBeGreaterThan(defaultSize)
      expect(captionSize).toBeCloseTo(15, 1)

      // 设置 --wui-progress-circle-font-size 时优先覆盖
      el.style.setProperty('--wui-progress-circle-font-size', '18px')
      await waitForUpdate(el)
      const updatedSize = Number.parseFloat(getComputedStyle(valueEl).fontSize)
      expect(updatedSize).toBeGreaterThan(captionSize)
      expect(updatedSize).toBeCloseTo(18, 1)

      // 默认插槽同样受 --wui-progress-circle-font-size 控制
      const slotted = mountCircle({ value: 40, slotText: '2/5' })
      slotted.style.setProperty('--wui-progress-circle-font-size', '17px')
      await waitForUpdate(slotted)
      const slottedValueEl = query<HTMLElement>(slotted.shadowRoot, '[part="value"]')
      expect(Number.parseFloat(getComputedStyle(slottedValueEl).fontSize)).toBeCloseTo(17, 1)
    })
  })
})
