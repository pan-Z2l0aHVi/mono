import { sanitizeImageUrl } from '../nodes/image-node'
import { getWebComponentDefinition } from '../nodes/web-component-node'
import {
  isForbiddenAttributeName,
  isValidCustomElementTag,
  sanitizeComponentAttributes,
  unescapeHtmlAttr
} from '../security'

export type LossySyntaxKind =
  | 'frontmatter'
  | 'image'
  | 'html_comment'
  | 'footnote'
  | 'reference_link'
  | 'indented_code'
  | 'setext_heading'
  | 'autolink'
  | 'table_br'
  | 'table_alignment'
  | 'raw_html'
  | 'web_component_extra_attrs'
  | 'web_component_nested_html'

export interface LossySyntaxFinding {
  kind: LossySyntaxKind
  count: number
}

export interface FidelityReport {
  isLossy: boolean
  findings: LossySyntaxFinding[]
}

const FENCE_OPEN_RE = /^\s{0,3}(`{3,}|~{3,})(.*)$/
const FRONTMATTER_DELIM_RE = /^(---|\+\+\+)\s*$/
const LIST_ITEM_RE = /^\s*(?:[-*+]|\d+[.)])\s+/
const HEADING_RE = /^\s{0,3}#{1,6}\s/
const BLOCKQUOTE_RE = /^\s{0,3}>/
const HR_RE = /^\s{0,3}(?:-\s*-\s*-+|\*\s*\*\s*\*+|_\s*_\s*_+)\s*$/
const SETEXT_UNDERLINE_RE = /^\s{0,3}(?:={2,}|-{2,})\s*$/
const REF_LINK_DEF_RE = /^\s{0,3}\[([^\]^][^\]]*)\]:\s+\S+/
const FOOTNOTE_DEF_RE = /^\s{0,3}\[\^[^\]]+\]:/
const FOOTNOTE_REF_RE = /\[\^[^\]]+\]/g
const IMAGE_RE = /!\[[^\]]*\]\([^)]+\)|!\[[^\]]*\]\[[^\]]*\]/g
const REF_LINK_USE_RE = /(?<!!)\[[^\]]+\]\[[^\]]*\]/g
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g
const AUTOLINK_RE = /<(?:https?:\/\/[^\s<>]+|[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+)>/g
const TABLE_ROW_RE = /^\s*\|.*\|\s*$/
const TABLE_DIVIDER_CELL_RE = /^:?-{1,}:?$/
const SUPPORTED_MD_IMAGE_LINE_RE = /^!\[[^\]]*\]\(([^)\s]+)\)$/
const SUPPORTED_HTML_IMAGE_LINE_RE = /^<img\s+([^>]*?)\s*\/?>$/i
const SUPPORTED_HTML_IMAGE_ATTRS = new Set(['src', 'alt', 'width', 'data-align', 'align'])

/**
 * Standalone images represented losslessly by ImageNode: `![alt](src)` (no title) or a bare
 * `<img>` tag with only supported attributes. Inline images and reference-style images remain lossy.
 */
function isSupportedStandaloneImageLine(strippedLine: string): boolean {
  const line = strippedLine.trimEnd()
  if (!line || line !== line.trimStart()) return false
  const mdMatch = SUPPORTED_MD_IMAGE_LINE_RE.exec(line)
  if (mdMatch) {
    return sanitizeImageUrl(mdMatch[1]) !== null
  }
  const htmlMatch = SUPPORTED_HTML_IMAGE_LINE_RE.exec(line)
  if (!htmlMatch) return false
  const attrs = parseHtmlAttributes(htmlMatch[1] ?? '')
  const keys = Object.keys(attrs)
  if (keys.some(key => !SUPPORTED_HTML_IMAGE_ATTRS.has(key))) return false
  return sanitizeImageUrl(unescapeHtmlAttr(attrs.src ?? '')) !== null
}

export function hasUnescapedPipe(line: string): boolean {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') {
      i++
      continue
    }
    if (line[i] === '|') return true
  }
  return false
}

export function splitTableRowCells(line: string): string[] {
  const trimmed = line.trim()
  const start = trimmed.startsWith('|') ? 1 : 0
  let end = trimmed.length
  if (end > start && trimmed[end - 1] === '|') {
    let backslashes = 0
    for (let j = end - 2; j >= start && trimmed[j] === '\\'; j--) {
      backslashes++
    }
    if (backslashes % 2 === 0) {
      end--
    }
  }
  const withoutOuter = trimmed.slice(start, end)
  const cells: string[] = []
  let current = ''
  for (let i = 0; i < withoutOuter.length; i++) {
    const ch = withoutOuter[i]
    if (ch === '\\' && withoutOuter[i + 1] === '|') {
      current += '|'
      i++
    } else if (ch === '|') {
      cells.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  cells.push(current.trim())
  return cells
}

export function isGfmTableDividerLine(line: string): boolean {
  const trimmed = line.trim()
  if (!hasUnescapedPipe(trimmed)) return false
  const cells = splitTableRowCells(trimmed)
  return cells.length > 0 && cells.every(cell => TABLE_DIVIDER_CELL_RE.test(cell))
}

export function isGfmTableHeaderPair(headerLine: string | undefined, dividerLine: string | undefined): boolean {
  if (!headerLine || !dividerLine) return false
  if (!hasUnescapedPipe(headerLine) || !isGfmTableDividerLine(dividerLine)) return false
  const headerCells = splitTableRowCells(headerLine)
  const dividerCells = splitTableRowCells(dividerLine)
  return headerCells.length > 0 && headerCells.length === dividerCells.length
}
const TABLE_BR_RE = /<br\s*\/?>/gi
const OPEN_TAG_LINE_RE = /^\s*<([a-zA-Z][a-zA-Z0-9._-]*)((?:\s+[^<>]*?)?)\s*(\/?)>\s*([\s\S]*)$/
const INLINE_HTML_TAG_RE = /<\/?[a-zA-Z][a-zA-Z0-9._-]*(?:\s+[^<>]*?)?\s*\/?>/g
const INLINE_HTML_TAG_TEST_RE = /<\/?[a-zA-Z][a-zA-Z0-9._-]*(?:\s+[^<>]*?)?\s*\/?>/

function stripInlineCodeSpans(line: string): string {
  let out = ''
  let i = 0
  while (i < line.length) {
    if (line[i] === '`') {
      let tickCount = 0
      while (i + tickCount < line.length && line[i + tickCount] === '`') {
        tickCount++
      }
      const closingMarker = '`'.repeat(tickCount)
      const closeIdx = line.indexOf(closingMarker, i + tickCount)
      if (closeIdx !== -1) {
        out += ' '.repeat(closeIdx + tickCount - i)
        i = closeIdx + tickCount
        continue
      }
      out += closingMarker
      i += tickCount
      continue
    }
    out += line[i]
    i++
  }
  return out
}

export function parseHtmlAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = Object.create(null)
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let match: RegExpExecArray | null
  while ((match = attrRe.exec(attrString)) !== null) {
    const rawName = match[1]
    if (!rawName) continue
    const val = match[2] ?? match[3] ?? match[4] ?? ''
    attrs[rawName] = val
  }
  return attrs
}

/**
 * CommonMark-aware line scanner that detects syntax not losslessly represented by
 * the rich-text editor's Lexical AST. Ignores fenced code blocks and inline code spans.
 */
export function detectLossyMarkdown(markdown: string): FidelityReport {
  const counts = new Map<LossySyntaxKind, number>()
  const addFinding = (kind: LossySyntaxKind, delta = 1) => {
    if (delta <= 0) return
    counts.set(kind, (counts.get(kind) ?? 0) + delta)
  }

  const normalized = markdown.replace(/\r\n/g, '\n')
  const lines = normalized.split('\n')

  let i = 0

  // 1. Frontmatter at top of document (require YAML/TOML-like key/value lines so leading `---` HRs aren't misclassified)
  if (lines.length >= 3 && FRONTMATTER_DELIM_RE.test(lines[0] ?? '')) {
    const delim = (lines[0] ?? '').trim()
    const maxScan = Math.min(lines.length, 100)
    let endIdx = -1
    for (let j = 1; j < maxScan; j++) {
      if ((lines[j] ?? '').trim() === delim) {
        endIdx = j
        break
      }
    }
    if (endIdx >= 2) {
      const inner = lines.slice(1, endIdx)
      const hasKeyValue = inner.some(line => /^\s*[\w.-]+\s*(?::|=)/.test(line))
      const allFrontmatterLike = inner.every(
        line =>
          !line.trim() ||
          /^\s*[\w.-]+\s*(?::|=)/.test(line) ||
          /^\s*#/.test(line) ||
          /^\s*-\s+/.test(line) ||
          /^\s+\S/.test(line)
      )
      if (hasKeyValue && allFrontmatterLike) {
        addFinding('frontmatter', 1)
        i = endIdx + 1
      }
    }
  }

  let inFence = false
  let fenceChar = ''
  let fenceLen = 0
  let inList = false
  let inTable = false
  let prevLineWasParagraphText = false

  while (i < lines.length) {
    const rawLine = lines[i] ?? ''

    // Handle fenced code blocks
    if (inFence) {
      const closeRe = new RegExp(`^\\s{0,3}${fenceChar === '`' ? '`' : '~'}{${fenceLen},}\\s*$`)
      if (closeRe.test(rawLine)) {
        inFence = false
        fenceChar = ''
        fenceLen = 0
      }
      prevLineWasParagraphText = false
      i++
      continue
    }

    const fenceMatch = FENCE_OPEN_RE.exec(rawLine)
    if (fenceMatch) {
      const ticks = fenceMatch[1] ?? ''
      const info = fenceMatch[2] ?? ''
      // Backtick info strings cannot contain backticks in CommonMark
      if (!(ticks.startsWith('`') && info.includes('`'))) {
        inFence = true
        fenceChar = ticks[0] ?? '`'
        fenceLen = ticks.length
        inList = false
        prevLineWasParagraphText = false
        i++
        continue
      }
    }

    const trimmed = rawLine.trim()
    if (!trimmed) {
      inList = false
      inTable = false
      prevLineWasParagraphText = false
      i++
      continue
    }

    // Track list context so 4-space indented list continuations aren't misclassified as indented code blocks
    if (LIST_ITEM_RE.test(rawLine)) {
      inList = true
    } else if (!/^(?: {2,}|\t)/.test(rawLine)) {
      inList = false
    }

    // Indented code block (4 spaces or tab outside list)
    if (!inList && /^(?: {4}|\t)/.test(rawLine)) {
      addFinding('indented_code', 1)
      prevLineWasParagraphText = false
      i++
      continue
    }

    // Setext heading underline (previous line was plain paragraph text)
    if (prevLineWasParagraphText && SETEXT_UNDERLINE_RE.test(rawLine) && !HR_RE.test(rawLine.replace(/-/g, '='))) {
      // `---` under paragraph text is a Setext H2 in CommonMark!
      addFinding('setext_heading', 1)
      prevLineWasParagraphText = false
      i++
      continue
    }

    // Multi-line HTML comment
    if (trimmed.startsWith('<!--')) {
      addFinding('html_comment', 1)
      if (!trimmed.includes('-->')) {
        while (i + 1 < lines.length && !(lines[i + 1] ?? '').includes('-->')) {
          i++
        }
        if (i + 1 < lines.length) i++
      }
      prevLineWasParagraphText = false
      i++
      continue
    }

    // Footnote definition
    if (FOOTNOTE_DEF_RE.test(rawLine)) {
      addFinding('footnote', 1)
      prevLineWasParagraphText = false
      i++
      continue
    }

    // Reference link definition
    if (REF_LINK_DEF_RE.test(rawLine)) {
      addFinding('reference_link', 1)
      prevLineWasParagraphText = false
      i++
      continue
    }

    // Check registered Web Component block (single-line or multi-line)
    const tagMatch = OPEN_TAG_LINE_RE.exec(rawLine)
    if (tagMatch) {
      const tagName = (tagMatch[1] ?? '').toLowerCase()
      const attrStr = tagMatch[2] ?? ''
      const selfClosing = tagMatch[3] === '/'
      const restOfLine = tagMatch[4] ?? ''
      const def = isValidCustomElementTag(tagName) ? getWebComponentDefinition(tagName) : undefined

      if (def) {
        const parsedAttrs = parseHtmlAttributes(attrStr)
        const { rejectedAttributes } = sanitizeComponentAttributes(parsedAttrs, def.attributes)
        const hasForbiddenOrExtra =
          rejectedAttributes.length > 0 || Object.keys(parsedAttrs).some(k => isForbiddenAttributeName(k))
        if (hasForbiddenOrExtra) {
          addFinding('web_component_extra_attrs', 1)
        }

        if (selfClosing) {
          if (restOfLine.trim()) {
            addFinding('raw_html', 1)
          }
          prevLineWasParagraphText = false
          i++
          continue
        }

        const closeTag = `</${tagName}>`
        const closeIdxOnSameLine = restOfLine.toLowerCase().indexOf(closeTag)
        if (closeIdxOnSameLine !== -1) {
          const innerBody = restOfLine.slice(0, closeIdxOnSameLine)
          const trailing = restOfLine.slice(closeIdxOnSameLine + closeTag.length).trim()
          if (INLINE_HTML_TAG_TEST_RE.test(innerBody)) {
            addFinding('web_component_nested_html', 1)
          }
          if (trailing) {
            addFinding('raw_html', 1)
          }
          prevLineWasParagraphText = false
          i++
          continue
        }

        // Multi-line registered Web Component block
        const bodyLines: string[] = []
        if (restOfLine) bodyLines.push(restOfLine)
        let closed = false
        let scan = i + 1
        while (scan < lines.length) {
          const candidate = lines[scan] ?? ''
          const closeIdx = candidate.toLowerCase().indexOf(closeTag)
          if (closeIdx !== -1) {
            const beforeClose = candidate.slice(0, closeIdx)
            if (beforeClose) bodyLines.push(beforeClose)
            const afterClose = candidate.slice(closeIdx + closeTag.length).trim()
            if (afterClose) {
              addFinding('raw_html', 1)
            }
            closed = true
            i = scan + 1
            break
          }
          bodyLines.push(candidate)
          scan++
        }

        if (closed) {
          const joinedBody = bodyLines.join('\n')
          if (INLINE_HTML_TAG_TEST_RE.test(joinedBody)) {
            addFinding('web_component_nested_html', 1)
          }
          prevLineWasParagraphText = false
          continue
        } else {
          // Unclosed tag -> raw HTML
          addFinding('raw_html', 1)
          prevLineWasParagraphText = false
          i++
          continue
        }
      }
    }

    // Track GFM table blocks (both bordered `| A | B |` and borderless `A | B`)
    const startsBlockInterrupt =
      HEADING_RE.test(rawLine) || BLOCKQUOTE_RE.test(rawLine) || LIST_ITEM_RE.test(rawLine) || HR_RE.test(rawLine)
    if (!inTable) {
      if (!startsBlockInterrupt && isGfmTableHeaderPair(rawLine, lines[i + 1])) {
        inTable = true
        if (splitTableRowCells(lines[i + 1] ?? '').some(cell => cell.includes(':'))) {
          addFinding('table_alignment', 1)
        }
      }
    } else if (startsBlockInterrupt || !hasUnescapedPipe(rawLine)) {
      inTable = false
    }
    const isTableRow = inTable || TABLE_ROW_RE.test(rawLine)

    // Inline checks on code-stripped line
    const stripped = stripInlineCodeSpans(rawLine)
    const supportedStandaloneImage = isSupportedStandaloneImageLine(stripped)

    // Table <br>
    if (isTableRow) {
      const brMatches = stripped.match(TABLE_BR_RE)
      if (brMatches) {
        addFinding('table_br', brMatches.length)
      }
    }

    // Inline HTML comments
    const commentMatches = stripped.match(HTML_COMMENT_RE)
    if (commentMatches) {
      addFinding('html_comment', commentMatches.length)
    }

    // Images (standalone Markdown/HTML images are represented by ImageNode and round-trip losslessly)
    if (!supportedStandaloneImage) {
      const imageMatches = stripped.match(IMAGE_RE)
      if (imageMatches) {
        addFinding('image', imageMatches.length)
      }
    }

    // Footnote references
    const footnoteMatches = stripped.match(FOOTNOTE_REF_RE)
    if (footnoteMatches) {
      addFinding('footnote', footnoteMatches.length)
    }

    // Reference link usages `[text][ref]`
    const refLinkMatches = stripped.match(REF_LINK_USE_RE)
    if (refLinkMatches) {
      addFinding('reference_link', refLinkMatches.length)
    }

    // Autolinks `<https://...>` / `<a@b.com>`
    const autolinkMatches = stripped.match(AUTOLINK_RE)
    if (autolinkMatches) {
      addFinding('autolink', autolinkMatches.length)
    }

    // Raw HTML tags (excluding already-counted autolinks, comments, table <br>, and supported <img>)
    const withoutCommentsAndAutolinks = stripped
      .replace(HTML_COMMENT_RE, '')
      .replace(AUTOLINK_RE, '')
      .replace(isTableRow ? TABLE_BR_RE : /$^/, '')
      .replace(supportedStandaloneImage ? SUPPORTED_HTML_IMAGE_LINE_RE : /$^/, '')
    const rawHtmlMatches = withoutCommentsAndAutolinks.match(INLINE_HTML_TAG_RE)
    if (rawHtmlMatches) {
      addFinding('raw_html', rawHtmlMatches.length)
    }

    prevLineWasParagraphText =
      !HEADING_RE.test(rawLine) &&
      !BLOCKQUOTE_RE.test(rawLine) &&
      !LIST_ITEM_RE.test(rawLine) &&
      !HR_RE.test(rawLine) &&
      !isTableRow

    i++
  }

  const findings: LossySyntaxFinding[] = Array.from(counts.entries()).map(([kind, count]) => ({
    kind,
    count
  }))

  return {
    isLossy: findings.length > 0,
    findings
  }
}
