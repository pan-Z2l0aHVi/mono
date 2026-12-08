import type { DerivedFence, FenceDeriveInput } from '@greypan/md-to-meta'
import ts from 'typescript'

const BLANK_LINE_MARKER = '// __MDM_BLANK_LINE__'
const NO_DERIVE_RE = /(?:^|\s)no-derive(?:\s|$)/

const ASI_HAZARD_TOKENS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.OpenBracketToken,
  ts.SyntaxKind.OpenParenToken,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.TemplateHead,
  ts.SyntaxKind.PlusToken,
  ts.SyntaxKind.PlusPlusToken,
  ts.SyntaxKind.MinusToken,
  ts.SyntaxKind.MinusMinusToken,
  ts.SyntaxKind.SlashToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.RegularExpressionLiteral
])

/** 计算源码每一行的起止偏移（含 0-based 行号）。 */
function lineRangesOf(source: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = []
  let start = 0
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10) {
      ranges.push({ start, end: i })
      start = i + 1
    }
  }
  ranges.push({ start, end: source.length })
  return ranges
}

function lineIndexAt(ranges: readonly { start: number; end: number }[], offset: number): number {
  let lo = 0
  let hi = ranges.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const r = ranges[mid]!
    if (offset < r.start) hi = mid - 1
    else if (offset > r.end) lo = mid + 1
    else return mid
  }
  return ranges.length - 1
}

interface TokenInfo {
  kind: ts.SyntaxKind
  start: number
  end: number
}

/**
 * 统一扫描源码 token，正确处理多插值多行模板字面量（`TemplateHead` / `TemplateMiddle` / `TemplateTail`）的嵌套大括号深度。
 */
function scanTokensWithTemplates(source: string): TokenInfo[] {
  const scanner = ts.createScanner(ts.ScriptTarget.ESNext, false, ts.LanguageVariant.Standard, source)
  const tokens: TokenInfo[] = []
  let braceDepth = 0
  const templateBraceDepths: number[] = []

  while (true) {
    const kind = scanner.scan()
    if (kind === ts.SyntaxKind.EndOfFileToken) break

    if (kind === ts.SyntaxKind.OpenBraceToken) {
      braceDepth += 1
    } else if (kind === ts.SyntaxKind.CloseBraceToken) {
      if (templateBraceDepths.length > 0 && templateBraceDepths.at(-1) === braceDepth) {
        const reKind = scanner.reScanTemplateToken(false)
        // 必须先调用 reScanTemplateToken 再读取起止偏移；若是 TemplateMiddle，仍处于同一模板插值嵌套层级内。
        tokens.push({ kind: reKind, start: scanner.getTokenStart(), end: scanner.getTextPos() })
        if (reKind !== ts.SyntaxKind.TemplateMiddle) {
          templateBraceDepths.pop()
          braceDepth = Math.max(0, braceDepth - 1)
        }
        continue
      }
      braceDepth = Math.max(0, braceDepth - 1)
    } else if (kind === ts.SyntaxKind.TemplateHead) {
      braceDepth += 1
      templateBraceDepths.push(braceDepth)
    }

    tokens.push({ kind, start: scanner.getTokenStart(), end: scanner.getTextPos() })
  }

  return tokens
}

/**
 * 在原始纯空行（排除多行字符串、模板字面量、多行注释内部）注入唯一占位注释，
 * 防止 `ts.transpileModule` 吞掉段落空行。
 */
function preserveBlankLines(source: string): string {
  const ranges = lineRangesOf(source)
  const occupiedOrInternal = new Set<number>()

  for (const tok of scanTokensWithTemplates(source)) {
    if (tok.kind !== ts.SyntaxKind.WhitespaceTrivia && tok.kind !== ts.SyntaxKind.NewLineTrivia) {
      const startLine = lineIndexAt(ranges, tok.start)
      const endLine = lineIndexAt(ranges, Math.max(tok.start, tok.end - 1))
      for (let l = startLine; l <= endLine; l++) occupiedOrInternal.add(l)
    }
  }

  const lines = source.split('\n')
  return lines
    .map((line, index) => (line.trim() === '' && !occupiedOrInternal.has(index) ? BLANK_LINE_MARKER : line))
    .join('\n')
}

function restoreBlankLines(code: string): string {
  return code
    .split('\n')
    .map(line => (line.trim() === BLANK_LINE_MARKER ? '' : line))
    .join('\n')
}

/**
 * 基于 `ts.createScanner` 做 token 级轻量排版收敛：
 * 1. 行前导 4 空格倍数缩进收敛为 2 空格（`ts.transpileModule` 默认输出 4 空格）；
 * 2. 去除安全的行尾分号（若下一有效 token 存在 ASI 风险则保守保留）。
 */
function formatDerivedJs(code: string): string {
  const tokens = scanTokensWithTemplates(code)

  const removeSemicolons = new Set<number>()
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!
    if (tok.kind !== ts.SyntaxKind.SemicolonToken) continue

    // 仅处理行尾分号（其后紧跟换行/空白+换行/行尾注释+换行，或 EOF）
    let j = i + 1
    let atLineEnd = j >= tokens.length
    while (j < tokens.length) {
      const next = tokens[j]!
      if (next.kind === ts.SyntaxKind.NewLineTrivia) {
        atLineEnd = true
        break
      }
      if (
        next.kind === ts.SyntaxKind.WhitespaceTrivia ||
        next.kind === ts.SyntaxKind.SingleLineCommentTrivia ||
        next.kind === ts.SyntaxKind.MultiLineCommentTrivia
      ) {
        j += 1
        continue
      }
      break
    }
    if (!atLineEnd) continue

    // 查找下一个非 trivia 有效 token，判断是否存在 ASI 风险
    let k = i + 1
    while (
      k < tokens.length &&
      (tokens[k]!.kind === ts.SyntaxKind.WhitespaceTrivia ||
        tokens[k]!.kind === ts.SyntaxKind.NewLineTrivia ||
        tokens[k]!.kind === ts.SyntaxKind.SingleLineCommentTrivia ||
        tokens[k]!.kind === ts.SyntaxKind.MultiLineCommentTrivia)
    ) {
      k += 1
    }
    const nextMeaningful = tokens[k]
    if (!nextMeaningful || !ASI_HAZARD_TOKENS.has(nextMeaningful.kind)) {
      removeSemicolons.add(tok.start)
    }
  }

  let stripped = ''
  let cursor = 0
  for (const start of removeSemicolons) {
    stripped += code.slice(cursor, start)
    cursor = start + 1
  }
  stripped += code.slice(cursor)

  return stripped
    .split('\n')
    .map(line => {
      const match = /^( +)/.exec(line)
      if (!match) return line
      const spaces = match[1]!.length
      const nextSpaces = spaces >= 4 && spaces % 4 === 0 ? ' '.repeat(spaces / 2) : match[1]!
      return nextSpaces + line.slice(spaces)
    })
    .join('\n')
    .trimEnd()
}

function hasExecutableTokens(code: string): boolean {
  const scanner = ts.createScanner(ts.ScriptTarget.ESNext, true, ts.LanguageVariant.Standard, code)
  const kinds: ts.SyntaxKind[] = []
  while (true) {
    const kind = scanner.scan()
    if (kind === ts.SyntaxKind.EndOfFileToken) break
    kinds.push(kind)
  }
  if (kinds.length === 0) return false
  // TypeScript 在擦除 `export interface` / `export type` 后可能残留孤立的 `export {}` 模块标记。
  if (
    kinds.length === 3 &&
    kinds[0] === ts.SyntaxKind.ExportKeyword &&
    kinds[1] === ts.SyntaxKind.OpenBraceToken &&
    kinds[2] === ts.SyntaxKind.CloseBraceToken
  ) {
    return false
  }
  return true
}

/**
 * 构建期 TS → ESNext JS 视图衍生器：
 * - 仅处理 `ts` 围栏，支持 `no-derive` 显式豁免；
 * - 保留空行、注释与 2 空格无分号风格，并通过公开 `reportDiagnostics` 校验衍生 JS 语法合法性；
 * - 纯类型片段（擦除后无有效 JS token）自动返回空数组。
 */
export function deriveJsFromTs(fence: FenceDeriveInput): readonly DerivedFence[] {
  if (fence.lang !== 'ts') return []
  if (fence.meta && NO_DERIVE_RE.test(fence.meta)) return []

  const prepared = preserveBlankLines(fence.code)
  const transpiled = ts.transpileModule(prepared, {
    fileName: 'snippet.ts',
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      removeComments: false,
      verbatimModuleSyntax: false,
      newLine: ts.NewLineKind.LineFeed
    }
  })

  const restored = restoreBlankLines(transpiled.outputText)
  const formatted = formatDerivedJs(restored)
  if (!hasExecutableTokens(formatted)) return []

  const check = ts.transpileModule(formatted, {
    fileName: 'derived.js',
    reportDiagnostics: true,
    compilerOptions: {
      allowJs: true,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext
    }
  })
  if (check.diagnostics && check.diagnostics.length > 0) {
    const messages = check.diagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('; ')
    throw new Error(`deriveJsFromTs 产出非法 JS 语法：${messages}`)
  }

  return [{ lang: 'js', code: formatted }]
}
