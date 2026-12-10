import { transformerRenderLineNumber } from '@shikijs/transformers'
import type { HighlighterCore } from 'shiki/core'

import { LINE_NUMBER_CLASS, MDM_CODE_CLASS } from './contract'
import { fail } from './errors'

export type ThemePair = {
  readonly light: string
  readonly dark: string
}

export const THEMES: ThemePair = { light: 'github-light', dark: 'github-dark' }

export const TRANSFORMERS = [transformerRenderLineNumber({ classLineNumber: LINE_NUMBER_CLASS })]

/** 未注册的语言退回纯文本：引擎不维护语言白名单，也不因为未知语言中断整次生成。 */
export function plain(code: string): string {
  return `<pre class="shiki ${MDM_CODE_CLASS}"><code>${escapeHtml(code)}</code></pre>`
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

/**
 * 双主题输出：`defaultColor: false` 让 shiki 把颜色写成 `--shiki-light` / `--shiki-dark` 变量，
 * 由生成的 CSS 按宿主的外观源选用，深浅色切换不需要重新生成。行号由 `TRANSFORMERS` 写进 HTML。
 * 生成期与 `./runtime` 共用这一条管线，只分叉失败策略（见 `highlight` 与 `highlightRuntime`）。
 */
export function codeToHtmlWithLineNumbers(
  hl: Pick<HighlighterCore, 'codeToHtml'>,
  code: string,
  highlightLang: string,
  themes: ThemePair = THEMES
): string {
  return hl.codeToHtml(code, {
    lang: highlightLang,
    themes,
    defaultColor: false,
    tokenizeTimeLimit: 0,
    transformers: TRANSFORMERS
  })
}

/** 外框（圆角、底色、滚动）归宿主自己的样式管，这里只把类名并到 shiki 的 <pre> 上。 */
export function framePre(html: string, file: string): string {
  const framed = html.replace(/^<pre class="([^"]*)"/, `<pre class="$1 ${MDM_CODE_CLASS}"`)
  if (framed === html) fail(`${file}：shiki 输出的 <pre> 形状变了，类名并不上：${html.slice(0, 80)}`)
  return framed
}
