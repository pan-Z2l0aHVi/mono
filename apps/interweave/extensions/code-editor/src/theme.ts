import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { ExtensionTheme } from '@greypan/interweave-extension-sdk'
import { tags as t } from '@lezer/highlight'

export function resolveSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function resolveIsDark(theme: ExtensionTheme, systemPrefersDark: boolean): boolean {
  if (theme.appearance === 'dark') return true
  if (theme.appearance === 'light') return false
  return systemPrefersDark
}

export function watchSystemColorScheme(onChange: (prefersDark: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const mql = window.matchMedia('(prefers-color-scheme: dark)')
  const listener = (event: MediaQueryListEvent) => {
    onChange(event.matches)
  }
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', listener)
    return () => mql.removeEventListener('change', listener)
  }
  mql.addListener(listener)
  return () => mql.removeListener(listener)
}

export const LIGHT_HIGHLIGHT_STYLE = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: '#cf222e', fontWeight: '500' },
  { tag: [t.operatorKeyword, t.modifier], color: '#a40e26' },
  { tag: [t.typeName, t.className, t.namespace], color: '#953800' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: '#6f42c1' },
  { tag: [t.definition(t.variableName), t.variableName], color: '#24292f' },
  { tag: [t.propertyName, t.attributeName], color: '#0550ae' },
  { tag: [t.string, t.special(t.string), t.attributeValue, t.docString], color: '#0a3069' },
  { tag: [t.regexp, t.escape, t.special(t.brace)], color: '#116329' },
  { tag: [t.number, t.integer, t.float, t.bool, t.null, t.atom, t.constant(t.variableName)], color: '#0550ae' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: '#6e7781', fontStyle: 'italic' },
  { tag: [t.meta, t.annotation, t.processingInstruction], color: '#8250df' },
  { tag: [t.tagName], color: '#116329' },
  { tag: [t.operator, t.punctuation, t.bracket, t.brace, t.separator], color: '#57606a' },
  { tag: [t.heading, t.strong], color: '#0550ae', fontWeight: '600' },
  { tag: [t.inserted], color: '#116329', backgroundColor: 'rgba(46, 160, 67, 0.14)' },
  { tag: [t.deleted], color: '#82071e', backgroundColor: 'rgba(248, 81, 73, 0.14)' },
  { tag: [t.changed], color: '#953800', backgroundColor: 'rgba(212, 167, 44, 0.16)' },
  { tag: [t.invalid], color: '#cf222e', textDecoration: 'underline wavy' }
])

export const DARK_HIGHLIGHT_STYLE = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: '#ff7b72', fontWeight: '500' },
  { tag: [t.operatorKeyword, t.modifier], color: '#ffa198' },
  { tag: [t.typeName, t.className, t.namespace], color: '#ffa657' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: '#d2a8ff' },
  { tag: [t.definition(t.variableName), t.variableName], color: '#e6edf3' },
  { tag: [t.propertyName, t.attributeName], color: '#79c0ff' },
  { tag: [t.string, t.special(t.string), t.attributeValue, t.docString], color: '#a5d6ff' },
  { tag: [t.regexp, t.escape, t.special(t.brace)], color: '#7ee787' },
  { tag: [t.number, t.integer, t.float, t.bool, t.null, t.atom, t.constant(t.variableName)], color: '#79c0ff' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: '#8b949e', fontStyle: 'italic' },
  { tag: [t.meta, t.annotation, t.processingInstruction], color: '#d2a8ff' },
  { tag: [t.tagName], color: '#7ee787' },
  { tag: [t.operator, t.punctuation, t.bracket, t.brace, t.separator], color: '#c9d1d9' },
  { tag: [t.heading, t.strong], color: '#79c0ff', fontWeight: '600' },
  { tag: [t.inserted], color: '#7ee787', backgroundColor: 'rgba(46, 160, 67, 0.22)' },
  { tag: [t.deleted], color: '#ffa198', backgroundColor: 'rgba(248, 81, 73, 0.22)' },
  { tag: [t.changed], color: '#f2cc60', backgroundColor: 'rgba(210, 153, 34, 0.22)' },
  { tag: [t.invalid], color: '#ff7b72', textDecoration: 'underline wavy' }
])

/**
 * 构建基于宿主 `ExtensionHost.ui.theme.tokens` 的 CodeMirror 6 编辑器主题与语法高亮组合。
 * 不耦合宿主私有选择器；`gutter` 使用 `position: sticky` 与单滚动容器实现横纵滚动精准对齐。
 */
export function createEditorThemeExtension(theme: ExtensionTheme, isDark: boolean): Extension {
  const { tokens } = theme
  const lineInlinePadding = '4px'
  const activeLineBg = isDark
    ? `color-mix(in srgb, ${tokens.text} 6%, transparent)`
    : `color-mix(in srgb, ${tokens.text} 4%, transparent)`
  const selectionBg = `color-mix(in srgb, ${tokens.accent} ${isDark ? 32 : 22}%, transparent)`
  const matchingBracketBg = `color-mix(in srgb, ${tokens.accent} ${isDark ? 28 : 18}%, transparent)`
  const gutterBg = isDark
    ? `color-mix(in srgb, ${tokens.surface} 94%, black)`
    : `color-mix(in srgb, ${tokens.surface} 96%, white)`

  const editorTheme = EditorView.theme(
    {
      '&': {
        height: '100%',
        minHeight: '0',
        backgroundColor: 'transparent',
        color: tokens.text,
        fontSize: 'var(--interweave-code-font-size, 12px)',
        '--app-scrollbar-padding-axis': '20px'
      },
      '&.cm-focused': {
        outline: 'none'
      },
      '.cm-scroller': {
        height: '100%',
        // 让 OverlayScrollbars 的 overflow 选项真正生效：其 viewport 规则特异性低于
        // EditorView.theme 生成的选择器，直接写 overflow: auto 会覆盖 overflow.x/y 配置。
        overflowX: 'var(--os-viewport-overflow-x, auto)',
        overflowY: 'var(--os-viewport-overflow-y, auto)',
        fontFamily:
          'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
        lineHeight: '1.7',
        tabSize: '2'
      },
      '.cm-content': {
        padding: '16px 24px 64px 16px',
        minHeight: '100%',
        caretColor: tokens.accent
      },
      '.cm-line': {
        padding: `0 ${lineInlinePadding}`
      },
      // 插件把参考线伪元素固定为 left: 2px + 0.5ch 背景偏移；本主题的 .cm-line 左 padding 为 4px，
      // 抵消 0.5ch 偏移后让第 0 列参考线正好对齐文本内容起点。
      '.cm-line.cm-indent-markers::before': {
        left: `calc(${lineInlinePadding} - 0.5ch)`
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: tokens.accent,
        borderLeftWidth: '2px'
      },
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
        {
          backgroundColor: selectionBg
        },
      '.cm-activeLine': {
        backgroundColor: activeLineBg
      },
      '.cm-gutters': {
        position: 'sticky',
        insetInlineStart: '0',
        zIndex: '200',
        backgroundColor: gutterBg,
        color: tokens.textSecondary,
        borderRight: `1px solid ${tokens.divider}`,
        userSelect: 'none'
      },
      '.cm-lineNumbers .cm-gutterElement': {
        padding: '0 12px 0 16px',
        minWidth: 'calc(4ch + 28px)',
        textAlign: 'right',
        fontVariantNumeric: 'tabular-nums',
        color: `color-mix(in srgb, ${tokens.textSecondary} 80%, transparent)`
      },
      '.cm-activeLineGutter': {
        backgroundColor: activeLineBg,
        color: tokens.text
      },
      '.cm-matchingBracket, .cm-nonmatchingBracket': {
        backgroundColor: matchingBracketBg,
        outline: `1px solid color-mix(in srgb, ${tokens.accent} 45%, transparent)`,
        borderRadius: '2px'
      },
      '.cm-placeholder': {
        color: `color-mix(in srgb, ${tokens.textSecondary} 72%, transparent)`
      },
      '.cm-panels': {
        backgroundColor: tokens.surface,
        color: tokens.text,
        borderColor: tokens.divider
      }
    },
    { dark: isDark }
  )

  const highlightStyle = isDark ? DARK_HIGHLIGHT_STYLE : LIGHT_HIGHLIGHT_STYLE

  return [editorTheme, syntaxHighlighting(highlightStyle)]
}
