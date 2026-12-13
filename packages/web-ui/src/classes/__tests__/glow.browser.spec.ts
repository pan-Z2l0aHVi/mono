import { afterEach, describe, expect, it } from 'vite-plus/test'

import glassCSS from '../glass.css?inline'
import glowCSS from '../glow.css?inline'

const RADIAL_VEIL_STOPS: ReadonlyArray<readonly [string, string]> = [
  ['0.78', '0%'],
  ['0.52', '32%'],
  ['0.3', '58%'],
  ['0.18', '78%'],
  ['0.12', '91%']
]

const DIRECTIONAL_VEIL_STOPS: ReadonlyArray<readonly [string, string]> = [
  ['0.8', '0%'],
  ['0.56', '30%'],
  ['0.32', '55%'],
  ['0.18', '76%'],
  ['0.1', '90%']
]

function expectVeilStops(backgroundImage: string, stops: ReadonlyArray<readonly [string, string]>) {
  let cursor = 0
  for (const [alpha, position] of stops) {
    const token = `/ ${alpha}) ${position}`
    const index = backgroundImage.indexOf(token, cursor)
    expect(index, `expected "${token}" after offset ${cursor} in ${backgroundImage}`).toBeGreaterThan(-1)
    cursor = index + token.length
  }
}

function mountWith(styles: string) {
  const style = document.createElement('style')
  style.textContent = styles
  document.head.append(style)
  return () => style.remove()
}

afterEach(() => document.body.replaceChildren())

describe('classes/glow.css & glass.css', () => {
  it('默认 .wui-glow 无方向修饰类时从中心向四周径向扩散，并具备双段渐进模糊', () => {
    const removeStyle = mountWith(glowCSS)
    const box = document.createElement('div')
    box.className = 'wui-glow'
    box.style.cssText = 'width: 200px; height: 60px;'
    document.body.append(box)
    try {
      const before = getComputedStyle(box, '::before')
      const after = getComputedStyle(box, '::after')

      expect(getComputedStyle(box).isolation).toBe('isolate')
      expect(before.top).toBe('-28px')
      expect(before.right).toBe('-28px')
      expect(before.bottom).toBe('-28px')
      expect(before.left).toBe('-28px')
      expect(before.backgroundImage).toContain('radial-gradient(')
      expectVeilStops(before.backgroundImage, RADIAL_VEIL_STOPS)
      expect(before.backdropFilter).toContain('blur(2.8px)')
      expect(before.maskImage).toContain('radial-gradient(')

      expect(after.top).toBe('-28px')
      expect(after.bottom).toBe('-28px')
      expect(after.backdropFilter).toContain('blur(8px)')
      expect(after.maskImage).toContain('radial-gradient(')
      expect(after.maskImage).toContain('92%')
    } finally {
      box.remove()
      removeStyle()
    }
  })

  it('方向修饰类按对应单边外探并切换双段线性渐变与遮罩', () => {
    const removeStyle = mountWith(glowCSS)
    const cases: Array<{
      modifier: string
      expectedInset: [string, string, string, string]
      gradientDir: string
    }> = [
      { modifier: 'wui-glow-bottom', expectedInset: ['0px', '0px', '-28px', '0px'], gradientDir: 'to bottom' },
      { modifier: 'wui-glow-top', expectedInset: ['-28px', '0px', '0px', '0px'], gradientDir: 'to top' },
      { modifier: 'wui-glow-right', expectedInset: ['0px', '-28px', '0px', '0px'], gradientDir: 'to right' },
      { modifier: 'wui-glow-left', expectedInset: ['0px', '0px', '0px', '-28px'], gradientDir: 'to left' }
    ]

    try {
      for (const item of cases) {
        const box = document.createElement('div')
        box.className = `wui-glow ${item.modifier}`
        box.style.cssText = 'width: 200px; height: 60px;'
        document.body.append(box)

        const before = getComputedStyle(box, '::before')
        const after = getComputedStyle(box, '::after')

        expect([before.top, before.right, before.bottom, before.left]).toEqual(item.expectedInset)
        expect([after.top, after.right, after.bottom, after.left]).toEqual(item.expectedInset)
        const expectedPrefix =
          item.gradientDir === 'to bottom' ? 'linear-gradient(' : `linear-gradient(${item.gradientDir},`
        expect(before.backgroundImage).toContain(expectedPrefix)
        expectVeilStops(before.backgroundImage, DIRECTIONAL_VEIL_STOPS)
        expect(before.backdropFilter).toContain('blur(2.8px)')
        expect(before.maskImage).toContain(expectedPrefix)
        expect(after.backdropFilter).toContain('blur(8px)')
        expect(after.maskImage).toContain(expectedPrefix)
        // 主模糊层应在抵达 100% 外缘前提前归零（默认 fade=56px，12% = 6.72px）
        expect(after.maskImage).toContain('calc(100% - 6.72px)')

        box.remove()
      }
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

  it('.wui-glow 支持 --wui-glow-blur / --wui-glow-overhang / --wui-glow-fade / --wui-glow-gradient 自定义覆盖', () => {
    const removeStyle = mountWith(glowCSS)
    const box = document.createElement('div')
    box.className = 'wui-glow wui-glow-bottom'
    box.style.cssText =
      'width: 200px; height: 60px; --wui-glow-blur: 10px; --wui-glow-overhang: 40px; --wui-glow-fade: 100px; --wui-glow-gradient: none;'
    document.body.append(box)
    try {
      const before = getComputedStyle(box, '::before')
      const after = getComputedStyle(box, '::after')

      expect(before.bottom).toBe('-40px')
      expect(after.bottom).toBe('-40px')
      expect(before.backgroundImage).toBe('none')
      expect(before.backdropFilter).toContain('blur(3.5px)')
      expect(after.backdropFilter).toContain('blur(10px)')
      expect(after.maskImage).toContain('calc(100% - 12px)')

      // 设 --wui-glow-blur: 0px 时双层模糊同步归零
      box.style.setProperty('--wui-glow-blur', '0px')
      expect(getComputedStyle(box, '::before').backdropFilter).toContain('blur(0px)')
      expect(getComputedStyle(box, '::after').backdropFilter).toContain('blur(0px)')
    } finally {
      box.remove()
      removeStyle()
    }
  })

  it('.wui-glass 默认 backdrop-filter 模糊半径统一为 8px，且 --wui-glass-shadow 可局部覆盖而不向后代泄漏', () => {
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
      expect(getComputedStyle(outer).backdropFilter).toContain('blur(8px)')
      expect(getComputedStyle(outer).boxShadow).toContain('rgba(1, 2, 3, 0.5)')
      expect(getComputedStyle(inner).boxShadow).not.toContain('rgba(1, 2, 3, 0.5)')
    } finally {
      outer.remove()
      removeStyle()
    }
  })
})
