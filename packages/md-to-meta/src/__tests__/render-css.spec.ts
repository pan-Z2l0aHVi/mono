import { describe, expect, it } from 'vite-plus/test'

import { renderCss } from '../highlight/theme-css'

describe('renderCss markdown theme colors & cool blue-gray surfaces', () => {
  const css = renderCss("web-ui-theme[resolved-appearance='dark']")

  it('行内 code 恢复 Notion 默认浅色 #eb5757 与深色 #ff7369，且暴露 --mdm-code-color 覆盖点', () => {
    expect(css).toContain('color: var(--mdm-code-color, #eb5757);')
    expect(css).toContain('color: var(--mdm-code-color, #ff7369);')
  })

  it('深色 .mdm-markdown a 使用 --wui-color-accent-text 并从 --wui-color-accent 混白派生', () => {
    expect(css).toContain(
      'color: var(--wui-color-accent-text, color-mix(in srgb, var(--wui-color-accent, #0a84ff) 75%, white));'
    )
  })

  it('正文与次要文本统一复用 web-ui theme 文字 token 并提供深浅色回退值', () => {
    expect(css).toContain('color: var(--wui-color-text, #1b1b20);')
    expect(css).toContain('color: var(--wui-color-text-secondary, #6a6a70);')
    expect(css).toContain('color: var(--wui-color-text, #dcdce0);')
    expect(css).toContain('color: var(--wui-color-text-secondary, #98989f);')
  })

  it('灰底与边框统一对齐 web-ui 冷灰蓝 token 并提供深浅色回退值', () => {
    expect(css).toContain('background-color: var(--wui-color-surface-control, #eeeef3);')
    expect(css).toContain('background-color: var(--wui-color-surface-control, #3a3a3e);')
    expect(css).toContain('background-color: var(--wui-color-surface-raised, #f2f2f7);')
    expect(css).toContain('background-color: var(--wui-color-surface-raised, #303034);')
    expect(css).toContain('border: 1px solid var(--wui-color-border, rgb(27 27 48 / 0.1));')
    expect(css).toContain('border-color: var(--wui-color-border, rgb(255 255 255 / 0.11));')
    expect(css).toContain('border-top: 1px solid var(--wui-color-border, rgb(27 27 48 / 0.1));')
    expect(css).toContain('border-top-color: var(--wui-color-border, rgb(255 255 255 / 0.11));')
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
