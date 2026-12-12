import { afterEach, describe, expect, it } from 'vite-plus/test'

import glassCSS from '../glass.css?inline'
import glowCSS from '../glow.css?inline'

const RADIAL_VEIL_STOPS: ReadonlyArray<readonly [string, string]> = [
  ['0.78', '0%'],
  ['0.5', '32%'],
  ['0.24', '58%'],
  ['0.08', '78%'],
  ['0.02', '91%']
]

const DIRECTIONAL_VEIL_STOPS: ReadonlyArray<readonly [string, string]> = [
  ['0.78', '0%'],
  ['0.5', '30%'],
  ['0.24', '55%'],
  ['0.08', '76%'],
  ['0.02', '90%']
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
  it('默认 .wui-glow 无方向修饰类时从中心向四周径向扩散，默认模糊 8px', () => {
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

      expect(after.top).toBe('-28px')
      expect(after.bottom).toBe('-28px')
      expect(after.backdropFilter).toContain('blur(8px)')
      expect(after.maskImage).toContain('radial-gradient(')
    } finally {
      box.remove()
      removeStyle()
    }
  })

  it('方向修饰类按对应单边外探并切换线性渐变与遮罩', () => {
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
        expect(before.backgroundImage).toContain('linear-gradient(')
        expectVeilStops(before.backgroundImage, DIRECTIONAL_VEIL_STOPS)
        expect(after.backdropFilter).toContain('blur(8px)')
        expect(after.maskImage).toContain('linear-gradient(')

        box.remove()
      }
    } finally {
      removeStyle()
    }
  })

  it('.wui-glass 默认 backdrop-filter 模糊半径统一为 8px', () => {
    const removeStyle = mountWith(glassCSS)
    const box = document.createElement('div')
    box.className = 'wui-glass'
    box.style.cssText = 'width: 120px; height: 40px;'
    document.body.append(box)
    try {
      expect(getComputedStyle(box).backdropFilter).toContain('blur(8px)')
    } finally {
      box.remove()
      removeStyle()
    }
  })
})
