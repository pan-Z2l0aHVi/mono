import { describe, expect, it } from 'vite-plus/test'

import { LINE_NUMBER_CLASS, MDM_CODE_CLASS, visibleText } from '../contract'
import { highlightRuntime } from '../runtime-highlight'

describe('highlightRuntime', () => {
  it('按语言着色：双主题变量、行号槽与 .mdm-code 类名都并进输出', async () => {
    const html = await highlightRuntime('const answer = 42\n', 'ts')
    expect(html).toContain(MDM_CODE_CLASS)
    expect(html).toContain('--shiki-light')
    expect(html).toContain('--shiki-dark')
    expect(html).toContain(LINE_NUMBER_CLASS)
    // 与生成期同一条自证：可见文本必须逐字等于输入。
    expect(visibleText(html)).toBe('const answer = 42\n')
  })

  it('支持输入与白名单双向别名归一化（ts/typescript、bash/npm/shellscript、dockerfile/docker、yml/yaml）', async () => {
    const tsHtml = await highlightRuntime('const n: number = 1\n', 'typescript', { allowedLangs: ['ts'] })
    expect(tsHtml).toContain('--shiki-light')
    expect(visibleText(tsHtml)).toBe('const n: number = 1\n')

    const npmHtml = await highlightRuntime('pnpm install\n', 'npm', { allowedLangs: ['bash'] })
    expect(npmHtml).toContain('--shiki-light')
    expect(visibleText(npmHtml)).toBe('pnpm install\n')

    const dockerHtml = await highlightRuntime('FROM node:22-alpine\n', 'docker', { allowedLangs: ['dockerfile'] })
    expect(dockerHtml).toContain('--shiki-light')
    expect(visibleText(dockerHtml)).toBe('FROM node:22-alpine\n')

    const yamlHtml = await highlightRuntime('key: value\n', 'yml', { allowedLangs: ['yaml'] })
    expect(yamlHtml).toContain('--shiki-light')
    expect(visibleText(yamlHtml)).toBe('key: value\n')
  })

  it('白名单之外回退纯文本，不触发语言加载', async () => {
    const html = await highlightRuntime('SELECT 1;\n', 'sql', { allowedLangs: ['ts', 'bash'] })
    expect(html).toContain('SELECT 1;')
    expect(html).toContain(MDM_CODE_CLASS)
    expect(html).not.toContain('--shiki-light')
  })

  it('未知语言与空语言回退纯文本', async () => {
    expect(await highlightRuntime('x', 'not-a-lang')).toContain('<code>x</code>')
    expect(await highlightRuntime('x', '')).toContain('<code>x</code>')
  })
})
