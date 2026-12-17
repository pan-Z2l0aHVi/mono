import { describe, expect, it } from 'vite-plus/test'

import { renderCss } from '../highlight/theme-css'

type Rgb = readonly [number, number, number]

function parseHex(hex: string): Rgb {
  const clean = hex.replace('#', '')
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16)
  ]
}

function compositeOver(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  return [fg[0] * alpha + bg[0] * (1 - alpha), fg[1] * alpha + bg[1] * (1 - alpha), fg[2] * alpha + bg[2] * (1 - alpha)]
}

function relativeLuminance(rgb: Rgb): number {
  const linear = rgb.map(channel => {
    const srgb = channel / 255
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!
}

function contrastRatio(first: Rgb, second: Rgb): number {
  const l1 = relativeLuminance(first)
  const l2 = relativeLuminance(second)
  const [lighter, darker] = l1 >= l2 ? [l1, l2] : [l2, l1]
  return (lighter + 0.05) / (darker + 0.05)
}

describe('renderCss inline code & dark link contrast', () => {
  const css = renderCss("web-ui-theme[resolved-appearance='dark']")

  it('暴露 --mdm-code-color 并分别提供浅色 #b91c1c 与深色 #ff857a 默认值', () => {
    expect(css).toContain('color: var(--mdm-code-color, #b91c1c);')
    expect(css).toContain('color: var(--mdm-code-color, #ff857a);')
  })

  it('深色 .mdm-markdown a 使用 --wui-color-accent-text 并从 --wui-color-accent 混白派生', () => {
    expect(css).toContain(
      'color: var(--wui-color-accent-text, color-mix(in srgb, var(--wui-color-accent, #0a84ff) 75%, white));'
    )
  })

  it('浅色与深色内联 code 在正文、surface 与 <th> 背景上均达到 WCAG AA (>= 4.5:1)', () => {
    const lightMatch = /color:\s*var\(--mdm-code-color,\s*(#[0-9a-fA-F]{6})\)/.exec(css)
    const darkMatch = /resolved-appearance='dark'[\s\S]*?color:\s*var\(--mdm-code-color,\s*(#[0-9a-fA-F]{6})\)/.exec(
      css
    )
    expect(lightMatch?.[1]).toBe('#b91c1c')
    expect(darkMatch?.[1]).toBe('#ff857a')

    const lightFg = parseHex(lightMatch![1]!)
    const darkFg = parseHex(darkMatch![1]!)
    const codeTint: Rgb = [135, 131, 120]
    const codeTintAlpha = 0.15

    const white: Rgb = [255, 255, 255]
    const lightBodyCodeBg = compositeOver(codeTint, codeTintAlpha, white)
    const lightThBg = compositeOver([242, 241, 238], 0.5, white)
    const lightThCodeBg = compositeOver(codeTint, codeTintAlpha, lightThBg)

    expect(contrastRatio(lightFg, lightBodyCodeBg)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(lightFg, lightThCodeBg)).toBeGreaterThanOrEqual(4.5)

    const darkBodyBg = parseHex('#1c1c1e')
    const darkBodyCodeBg = compositeOver(codeTint, codeTintAlpha, darkBodyBg)
    const darkSurfaceBg = parseHex('#2c2c2e')
    const darkSurfaceCodeBg = compositeOver(codeTint, codeTintAlpha, darkSurfaceBg)
    const darkThBg = compositeOver(white, 0.055, darkBodyBg)
    const darkThCodeBg = compositeOver(codeTint, codeTintAlpha, darkThBg)

    expect(contrastRatio(darkFg, darkBodyCodeBg)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(darkFg, darkSurfaceCodeBg)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(darkFg, darkThCodeBg)).toBeGreaterThanOrEqual(4.5)
  })

  it('为 .mdm-table-wrap 提供横向滚动容错，单元格顶部对齐且 td > code 允许自然折行不按 anywhere 词中断行', () => {
    expect(css).toContain('.mdm-markdown .mdm-table-wrap {')
    expect(css).toContain('overflow-x: auto;')
    expect(css).toContain('max-width: 100%;')
    expect(css).toContain('vertical-align: top;')
    expect(css).toContain('overflow-wrap: break-word;')
    expect(css).not.toContain('overflow-wrap: anywhere;')
    expect(css).toContain('.mdm-markdown td > code {\n  white-space: normal;\n  overflow-wrap: break-word;\n}')
  })
})
