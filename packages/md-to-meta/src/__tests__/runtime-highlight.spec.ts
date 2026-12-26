import { describe, expect, it } from 'vite-plus/test'

import { LINE_NUMBER_CLASS, MDM_CODE_CLASS, visibleText } from '../contract'
import { highlightRuntime, RUNTIME_LANG_IDS, type RuntimeLangId } from '../highlight/runtime'

const SMOKE_SAMPLES: Record<RuntimeLangId, string> = {
  c: 'int main(void) { return 0; }\n',
  cpp: 'int main() { return 0; }\n',
  csharp: 'public class App { public static void Main() {} }\n',
  css: '.card { color: #08f; }\n',
  diff: '--- a.txt\n+++ b.txt\n@@ -1 +1 @@\n-old\n+new\n',
  docker: 'FROM node:22-alpine\nRUN echo ok\n',
  go: 'package main\nfunc main() {}\n',
  html: '<div class="box">ok</div>\n',
  ini: '[section]\nkey=value\n',
  java: 'class Main { public static void main(String[] args) {} }\n',
  javascript: 'export const x = 1\n',
  json: '{"ok": true}\n',
  jsx: 'export const App = () => <div />\n',
  kotlin: 'fun main() { println("ok") }\n',
  less: '@color: #08f;\n.box { color: @color; }\n',
  lua: 'local x = 1\nreturn x\n',
  php: '<?php echo "ok"; ?>\n',
  python: 'def add(a, b):\n    return a + b\n',
  ruby: 'def greet(name)\n  puts name\nend\n',
  rust: 'fn main() { let x = 1; }\n',
  scss: '$color: #08f;\n.box { color: $color; }\n',
  shellscript: 'echo "hello"\n',
  sql: 'SELECT id FROM items WHERE id = 1;\n',
  swift: 'let answer = 42\n',
  toml: '[package]\nname = "demo"\n',
  tsx: 'export const App = (): JSX.Element => <div />\n',
  typescript: 'export const answer: number = 42\n',
  vue: '<template><div>ok</div></template>\n',
  xml: '<root><item id="1" /></root>\n',
  yaml: 'name: demo\nversion: 1\n'
}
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

  it('内置语言表固定包含 30 种语言', () => {
    expect(RUNTIME_LANG_IDS).toHaveLength(30)
  })

  it.each(RUNTIME_LANG_IDS)('内置语言 %s 高亮冒烟且逐字保留源码文本', async lang => {
    const sample = SMOKE_SAMPLES[lang]
    const html = await highlightRuntime(sample, lang)
    expect(html, `lang=${lang} should highlight`).toContain('--shiki-light')
    expect(visibleText(html), `lang=${lang} should preserve text`).toBe(sample)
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

  it('支持通过 langLoaders 与 themeLoaders 扩展自定义语言和自定义主题名', async () => {
    const html = await highlightRuntime('{"custom": 1}\n', 'custom-json', {
      langLoaders: {
        'custom-json': async () => {
          const mod = await import('shiki/langs/json.mjs')
          const [grammar] = mod.default
          return [{ ...grammar, name: 'custom-json' }]
        }
      },
      themeLoaders: [
        async () => {
          const mod = await import('shiki/themes/github-light.mjs')
          return { ...mod.default, name: 'custom-light' }
        },
        async () => {
          const mod = await import('shiki/themes/github-dark.mjs')
          return { ...mod.default, name: 'custom-dark' }
        }
      ]
    })
    expect(html).toContain('--shiki-light')
    expect(html).toContain('--shiki-dark')
    expect(visibleText(html)).toBe('{"custom": 1}\n')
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
