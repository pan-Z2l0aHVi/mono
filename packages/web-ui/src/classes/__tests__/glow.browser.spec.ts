import { afterEach, describe, expect, it } from 'vite-plus/test'

import glassCSS from '../glass.css?inline'
import glowCSS from '../glow.css?inline'

function parseBlurPx(backdropFilter: string): number {
  const match = /blur\(([+-]?\d+(?:\.\d+)?)px\)/.exec(backdropFilter)
  return match ? Number.parseFloat(match[1]!) : 0
}

/** 从浏览器序列化后的 gradient 字符串中按序解析所有色标（兼容 `color(srgb ... / a)` 与 `rgba?(...)`）。 */
function parseGradientStops(gradient: string): Array<{ alpha: number; percent: number }> {
  const stops: Array<{ alpha: number; percent: number }> = []
  const re = /(?:color\([^)]*?(?:\/\s*([\d.]+))?\s*\)|rgba?\([^)]*?(?:,\s*([\d.]+))?\s*\))\s+([\d.]+)%/g
  for (const match of gradient.matchAll(re)) {
    const rawColor = match[0]
    let alpha = 1
    if (rawColor.startsWith('color(')) {
      const slash = /\/\s*([\d.]+)/.exec(rawColor)
      alpha = slash ? Number.parseFloat(slash[1]!) : 1
    } else if (rawColor.startsWith('rgba(')) {
      const parts = rawColor.slice(5, rawColor.indexOf(')')).split(',')
      alpha = parts.length >= 4 ? Number.parseFloat(parts[3]!.trim()) : 1
    }
    const percent = Number.parseFloat(match[3]!)
    stops.push({ alpha, percent })
  }
  return stops
}

/** 断言色罩从起点到终点单调递减淡出至完全透明，且起点本身保持半透明而非纯实色遮挡。 */
function expectMonotonicTranslucentFade(backgroundImage: string) {
  const stops = parseGradientStops(backgroundImage)
  expect(stops.length, `expected multi-stop gradient in ${backgroundImage}`).toBeGreaterThanOrEqual(3)
  const first = stops[0]!
  const last = stops[stops.length - 1]!
  expect(first.percent).toBe(0)
  expect(first.alpha, '起点色罩应保持半透明').toBeGreaterThan(0)
  expect(first.alpha, '起点色罩不应完全不透明').toBeLessThan(1)
  expect(last.percent).toBe(100)
  expect(last.alpha, '终点必须淡出至完全透明').toBe(0)

  for (let i = 1; i < stops.length; i++) {
    expect(stops[i]!.percent, '色标位置应严格递增').toBeGreaterThan(stops[i - 1]!.percent)
    expect(stops[i]!.alpha, '色罩透明度应沿渐变方向单调递减').toBeLessThan(stops[i - 1]!.alpha)
  }
}

/** 解析 mask-image 末端透明色标距离 100% 外缘的提前量（`calc(100% - Xpx)` 返回 X，纯 `100%` 返回 0）。 */
function parseTerminalCalcInsetPx(maskImage: string): number | null {
  const calcMatch = /rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)\s+calc\(100%\s*-\s*([\d.]+)px\)\s*\)/.exec(maskImage)
  if (calcMatch) return Number.parseFloat(calcMatch[1]!)
  if (/rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)\s+100%\s*\)/.test(maskImage)) return 0
  return null
}

function mountWith(styles: string) {
  const style = document.createElement('style')
  style.textContent = styles
  document.head.append(style)
  return () => style.remove()
}

afterEach(() => document.body.replaceChildren())

describe('classes/glow.css & glass.css', () => {
  it('默认 .wui-glow 无方向修饰类时从中心向四周均匀径向扩散，并具备双段渐进模糊', () => {
    const removeStyle = mountWith(glowCSS)
    const box = document.createElement('div')
    box.className = 'wui-glow'
    box.style.cssText = 'width: 200px; height: 60px;'
    document.body.append(box)
    try {
      const before = getComputedStyle(box, '::before')
      const after = getComputedStyle(box, '::after')

      expect(getComputedStyle(box).isolation).toBe('isolate')
      // 四边对称向外探出（负值且四边相等），前后两层伪元素边界对齐
      const beforeInset = [before.top, before.right, before.bottom, before.left].map(Number.parseFloat)
      const afterInset = [after.top, after.right, after.bottom, after.left].map(Number.parseFloat)
      expect(beforeInset[0]).toBeLessThan(0)
      expect(new Set(beforeInset).size).toBe(1)
      expect(afterInset).toEqual(beforeInset)

      // 色罩为径向多段半透明单调衰减至透明
      expect(before.backgroundImage).toContain('radial-gradient(')
      expectMonotonicTranslucentFade(before.backgroundImage)

      // 外缘轻模糊（::before）弱于主模糊（::after），且主模糊在抵达 100% 外缘前提前归零
      const beforeBlur = parseBlurPx(before.backdropFilter)
      const afterBlur = parseBlurPx(after.backdropFilter)
      expect(beforeBlur).toBeGreaterThan(0)
      expect(afterBlur).toBeGreaterThan(beforeBlur)

      expect(before.maskImage).toContain('radial-gradient(')
      expect(after.maskImage).toContain('radial-gradient(')
      const beforeMaskStops = parseGradientStops(before.maskImage)
      const afterMaskStops = parseGradientStops(after.maskImage)
      const beforeLast = beforeMaskStops[beforeMaskStops.length - 1]!
      const afterLast = afterMaskStops[afterMaskStops.length - 1]!
      expect(beforeLast.alpha).toBe(0)
      expect(afterLast.alpha).toBe(0)
      expect(afterLast.percent).toBeLessThan(beforeLast.percent)
    } finally {
      box.remove()
      removeStyle()
    }
  })

  it('方向修饰类仅沿目标单边外探，并切换双段线性渐变与遮罩', () => {
    const removeStyle = mountWith(glowCSS)
    const cases: Array<{
      modifier: string
      overhangSide: number // 0: top, 1: right, 2: bottom, 3: left
      gradientDir: string
    }> = [
      { modifier: 'wui-glow-bottom', overhangSide: 2, gradientDir: 'to bottom' },
      { modifier: 'wui-glow-top', overhangSide: 0, gradientDir: 'to top' },
      { modifier: 'wui-glow-right', overhangSide: 1, gradientDir: 'to right' },
      { modifier: 'wui-glow-left', overhangSide: 3, gradientDir: 'to left' }
    ]

    const observedOverhangs: number[] = []
    try {
      for (const item of cases) {
        const box = document.createElement('div')
        box.className = `wui-glow ${item.modifier}`
        box.style.cssText = 'width: 200px; height: 60px;'
        document.body.append(box)

        const before = getComputedStyle(box, '::before')
        const after = getComputedStyle(box, '::after')

        const beforeInset = [before.top, before.right, before.bottom, before.left].map(Number.parseFloat)
        const afterInset = [after.top, after.right, after.bottom, after.left].map(Number.parseFloat)
        expect(afterInset).toEqual(beforeInset)
        expect(beforeInset[item.overhangSide]).toBeLessThan(0)
        expect(beforeInset.filter((_, idx) => idx !== item.overhangSide)).toEqual([0, 0, 0])
        observedOverhangs.push(beforeInset[item.overhangSide]!)

        const expectedPrefix =
          item.gradientDir === 'to bottom' ? 'linear-gradient(' : `linear-gradient(${item.gradientDir},`
        expect(before.backgroundImage).toContain(expectedPrefix)
        expectMonotonicTranslucentFade(before.backgroundImage)

        const beforeBlur = parseBlurPx(before.backdropFilter)
        const afterBlur = parseBlurPx(after.backdropFilter)
        expect(beforeBlur).toBeGreaterThan(0)
        expect(afterBlur).toBeGreaterThan(beforeBlur)

        expect(before.maskImage).toContain(expectedPrefix)
        expect(after.maskImage).toContain(expectedPrefix)
        // 外缘轻模糊延续到 100% 归零，主模糊在抵达 100% 外缘前提前归零
        expect(parseTerminalCalcInsetPx(before.maskImage)).toBe(0)
        expect(parseTerminalCalcInsetPx(after.maskImage)).toBeGreaterThan(0)

        box.remove()
      }
      // 四个方向的默认外探距离保持一致
      expect(new Set(observedOverhangs).size).toBe(1)
    } finally {
      removeStyle()
    }
  })

  it('.wui-glow 支持通过 --wui-glow-inset 与 --wui-glow-direction 自定义晕染范围与方向', () => {
    const removeStyle = mountWith(glowCSS)
    const box = document.createElement('div')
    box.className = 'wui-glow wui-glow-bottom'
    box.style.cssText =
      'width: 200px; height: 60px; --wui-glow-inset: -10px -12px -20px -12px; --wui-glow-direction: to top;'
    document.body.append(box)
    try {
      const before = getComputedStyle(box, '::before')
      const after = getComputedStyle(box, '::after')
      expect([before.top, before.right, before.bottom, before.left]).toEqual(['-10px', '-12px', '-20px', '-12px'])
      expect([after.top, after.right, after.bottom, after.left]).toEqual(['-10px', '-12px', '-20px', '-12px'])
      expect(before.backgroundImage).toContain('linear-gradient(to top,')
      expect(before.maskImage).toContain('linear-gradient(to top,')
      expect(after.maskImage).toContain('linear-gradient(to top,')
    } finally {
      box.remove()
      removeStyle()
    }
  })

  it('.wui-glow 支持 --wui-glow-blur / --wui-glow-overhang / --wui-glow-fade / --wui-glow-gradient 联动覆盖', () => {
    const removeStyle = mountWith(glowCSS)
    const box = document.createElement('div')
    box.className = 'wui-glow wui-glow-bottom'
    box.style.cssText = 'width: 200px; height: 60px;'
    document.body.append(box)
    try {
      const baseBeforeBlur = parseBlurPx(getComputedStyle(box, '::before').backdropFilter)
      const baseAfterBlur = parseBlurPx(getComputedStyle(box, '::after').backdropFilter)
      const baseOverhang = Math.abs(Number.parseFloat(getComputedStyle(box, '::before').bottom))
      const baseEarlyInset = parseTerminalCalcInsetPx(getComputedStyle(box, '::after').maskImage)!

      // 放大模糊、外探与衰减长度，并关闭色罩：各层按比例联动变化
      box.style.setProperty('--wui-glow-blur', `${baseAfterBlur * 2}px`)
      box.style.setProperty('--wui-glow-overhang', `${baseOverhang * 2}px`)
      box.style.setProperty('--wui-glow-fade', '120px')
      box.style.setProperty('--wui-glow-gradient', 'none')

      const before = getComputedStyle(box, '::before')
      const after = getComputedStyle(box, '::after')
      expect(before.backgroundImage).toBe('none')
      expect(Math.abs(Number.parseFloat(before.bottom))).toBeCloseTo(baseOverhang * 2, 1)
      expect(Math.abs(Number.parseFloat(after.bottom))).toBeCloseTo(baseOverhang * 2, 1)
      expect(parseBlurPx(before.backdropFilter)).toBeCloseTo(baseBeforeBlur * 2, 2)
      expect(parseBlurPx(after.backdropFilter)).toBeCloseTo(baseAfterBlur * 2, 2)
      expect(parseTerminalCalcInsetPx(after.maskImage)!).toBeGreaterThan(baseEarlyInset)

      // 设 --wui-glow-blur: 0px 时双层模糊同步归零
      box.style.setProperty('--wui-glow-blur', '0px')
      expect(parseBlurPx(getComputedStyle(box, '::before').backdropFilter)).toBe(0)
      expect(parseBlurPx(getComputedStyle(box, '::after').backdropFilter)).toBe(0)
    } finally {
      box.remove()
      removeStyle()
    }
  })

  it('.wui-glass 默认启用背景模糊，且 --wui-glass-shadow 可局部覆盖而不向后代泄漏', () => {
    const removeStyle = mountWith(glassCSS)
    const outer = document.createElement('div')
    outer.className = 'wui-glass'
    outer.style.cssText = 'width: 120px; height: 40px; --wui-glass-shadow: 0px 12px 24px rgb(1 2 3 / 0.5);'
    const inner = document.createElement('div')
    inner.className = 'wui-glass'
    inner.style.cssText = 'width: 60px; height: 20px;'
    outer.append(inner)
    document.body.append(outer)
    try {
      expect(parseBlurPx(getComputedStyle(outer).backdropFilter)).toBeGreaterThan(0)
      expect(getComputedStyle(outer).boxShadow).toContain('rgba(1, 2, 3, 0.5)')
      expect(getComputedStyle(inner).boxShadow).not.toContain('rgba(1, 2, 3, 0.5)')
    } finally {
      outer.remove()
      removeStyle()
    }
  })
})
