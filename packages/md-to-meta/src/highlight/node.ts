import { createHighlighter, type Highlighter } from 'shiki'

import { fail, visibleText } from '../contract'

import { codeToHtmlWithLineNumbers, framePre, plain, THEMES } from './shared'

export { codeToHtmlWithLineNumbers, framePre, plain } from './shared'

let ready: Promise<Highlighter> | undefined
const loadedLanguages = new Map<string, Promise<boolean>>()

function highlighter(): Promise<Highlighter> {
  return (ready ??= createHighlighter({ themes: Object.values(THEMES), langs: [] }))
}

function ensureLanguageLoaded(hl: Highlighter, lang: string): Promise<boolean> {
  const existing = loadedLanguages.get(lang)
  if (existing) return existing
  const pending = (async () => {
    try {
      await hl.loadLanguage(lang as never)
      return true
    } catch {
      return false
    }
  })()
  loadedLanguages.set(lang, pending)
  return pending
}

/**
 * 生成期高亮：完整、可重建、自证失败即报错——示例代码块同时是「被执行的那份源码」，
 * 这条不能松，所以失败策略是 `fail` 而不是降级。浏览器侧的失败策略在 `./runtime`。
 */
export async function highlight(code: string, lang: string, file: string): Promise<string> {
  if (!lang) return plain(code)
  const highlightLang = ['npm', 'pnpm', 'bun', 'yarn'].includes(lang) ? 'bash' : lang
  const hl = await highlighter()
  if (!(await ensureLanguageLoaded(hl, highlightLang))) return plain(code)
  // 仓库文档的生成结果必须完整、可重建；分词不按机器负载截断着色。
  const framed = framePre(codeToHtmlWithLineNumbers(hl, code, highlightLang), file)
  assertHtmlPreservesSource(code, framed, file)
  return framed
}

/**
 * 自证：发出去的 HTML 剥掉标记、解掉实体之后必须逐字等于输入。着色器吞掉一个空白或字符，
 * 页面上显示的就不是 markdown 里那一份，而示例代码块同时是「被执行的那份源码」，这条不能松。
 * 唯一的例外是行号槽：它是我们自己注入的、代码之外的文本，所以先整段摘掉再比。
 */
function assertHtmlPreservesSource(code: string, html: string, file: string): void {
  const restored = visibleText(html)
  if (restored !== code) fail(`${file}：shiki 改变了代码块原文。\n--- 输入 ---\n${code}\n--- 还原后 ---\n${restored}`)
}
