import { $createLinkNode, $isLinkNode, LinkNode } from '@lexical/link'
import {
  $convertFromMarkdownString,
  CHECK_LIST,
  CODE,
  ELEMENT_TRANSFORMERS,
  LINK,
  MULTILINE_ELEMENT_TRANSFORMERS,
  TEXT_FORMAT_TRANSFORMERS,
  TEXT_MATCH_TRANSFORMERS,
  type ElementTransformer,
  type MultilineElementTransformer,
  type TextMatchTransformer,
  type Transformer
} from '@lexical/markdown'
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  TableCellHeaderStates,
  TableCellNode,
  TableNode,
  TableRowNode
} from '@lexical/table'
import {
  $createParagraphNode,
  $createTextNode,
  $isElementNode,
  $isParagraphNode,
  $isTextNode,
  type ElementNode,
  type LexicalNode
} from 'lexical'

import { $createHorizontalRuleNode, $isHorizontalRuleNode, HorizontalRuleNode } from '../nodes/horizontal-rule-node'
import {
  $createImageNode,
  $isImageNode,
  ImageNode,
  normalizeImageAlignment,
  normalizeImageWidth,
  sanitizeImageUrl
} from '../nodes/image-node'
import {
  $createWebComponentNode,
  $isWebComponentNode,
  getWebComponentDefinition,
  WebComponentNode
} from '../nodes/web-component-node'
import {
  escapeHtmlAttr,
  escapeHtmlText,
  isValidCustomElementTag,
  sanitizeComponentAttributes,
  sanitizeUrl,
  unescapeHtmlAttr,
  unescapeHtmlText
} from '../security'

import { hasUnescapedPipe, isGfmTableHeaderPair, parseHtmlAttributes, splitTableRowCells } from './fidelity'

/**
 * Safe link transformer replacing `@lexical/markdown`'s default `LINK`.
 * Sanitizes URLs during Markdown import and typing shortcuts, falling back to plain text if unsafe.
 */
export const SAFE_LINK_TRANSFORMER: TextMatchTransformer = {
  ...LINK,
  dependencies: [LinkNode],
  export: (node, exportChildren) => {
    if (!$isLinkNode(node)) {
      return null
    }
    const url = node.getURL()
    const safeUrl = sanitizeUrl(url)
    const linkContent = exportChildren(node)
    if (!safeUrl) {
      return linkContent
    }
    const title = node.getTitle()
    return title ? `[${linkContent}](${safeUrl} "${title}")` : `[${linkContent}](${safeUrl})`
  },
  replace: (textNode, match) => {
    const [, linkText = '', pointyLinkUrl, rawLinkUrl, quotedTitle, singleQuotedTitle, parenthesizedTitle] = match
    const linkUrl = pointyLinkUrl ?? rawLinkUrl ?? ''
    const linkTitle = quotedTitle ?? singleQuotedTitle ?? parenthesizedTitle
    const safeUrl = sanitizeUrl(linkUrl)
    if (!safeUrl) {
      // Unsafe protocol: degrade gracefully to plain text node without creating a LinkNode
      const fallbackText = $createTextNode(linkText)
      textNode.replace(fallbackText)
      return fallbackText
    }
    const linkNode = $createLinkNode(safeUrl, {
      rel: 'noopener noreferrer',
      title: linkTitle || undefined
    })
    const linkTextNode = $createTextNode(linkText)
    linkTextNode.setFormat(textNode.getFormat())
    linkNode.append(linkTextNode)
    textNode.replace(linkNode)
    return linkTextNode
  }
}

export const HR_TRANSFORMER: ElementTransformer = {
  dependencies: [HorizontalRuleNode],
  export: (node: LexicalNode) => {
    return $isHorizontalRuleNode(node) ? '---' : null
  },
  regExp: /^(---|\*\*\*|___)\s?$/,
  replace: (parentNode, _children, _match, isImport) => {
    const line = $createHorizontalRuleNode()
    if (isImport || parentNode.getNextSibling() != null) {
      parentNode.replace(line)
    } else {
      parentNode.insertBefore(line)
    }
    line.selectNext()
  },
  type: 'element'
}

const IMAGE_MD_RE = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)\s*$/
const IMAGE_HTML_RE = /^\s*<img\s+([^>]*?)\s*\/?>\s*$/i

export const IMAGE_TRANSFORMER: ElementTransformer = {
  dependencies: [ImageNode],
  export: (node: LexicalNode) => {
    if (!$isImageNode(node)) return null
    const safeSrc = sanitizeImageUrl(node.getSrc())
    if (!safeSrc) return null
    const alt = node.getAlt()
    const width = node.getWidth()
    const align = node.getAlign()
    if (width === null && align === 'left') {
      return `![${alt}](${safeSrc})`
    }
    const widthAttr = width !== null ? ` width="${width}"` : ''
    const alignAttr = align !== 'left' ? ` data-align="${align}"` : ''
    return `<img src="${escapeHtmlAttr(safeSrc)}" alt="${escapeHtmlAttr(alt)}"${widthAttr}${alignAttr} />`
  },
  regExp: IMAGE_MD_RE,
  replace: (parentNode, _children, match) => {
    const alt = match[1] ?? ''
    const safeSrc = sanitizeImageUrl(match[2])
    if (!safeSrc) return false
    const imgNode = $createImageNode({ src: safeSrc, alt, width: null, align: 'left' })
    parentNode.replace(imgNode)
  },
  type: 'element'
}

export const IMAGE_HTML_TRANSFORMER: ElementTransformer = {
  dependencies: [ImageNode],
  export: () => null,
  regExp: IMAGE_HTML_RE,
  replace: (parentNode, _children, match) => {
    const attrs = parseHtmlAttributes(match[1] ?? '')
    const safeSrc = sanitizeImageUrl(unescapeHtmlAttr(attrs.src ?? ''))
    if (!safeSrc) return false
    const imgNode = $createImageNode({
      src: safeSrc,
      alt: unescapeHtmlAttr(attrs.alt ?? ''),
      width: normalizeImageWidth(attrs.width),
      align: normalizeImageAlignment(attrs['data-align'] ?? attrs.align)
    })
    parentNode.replace(imgNode)
  },
  type: 'element'
}

const TABLE_ROW_REG_EXP = /^(?=.*\|).+$/
const TABLE_BODY_INTERRUPT_RE =
  /^\s{0,3}(?:`{3,}|~{3,}|#{1,6}\s|>|(?:[-*+]|\d+[.)])\s+|(?:-\s*-\s*-+|\*\s*\*\s*\*+|_\s*_\s*_+)\s*$)/

function escapeTableCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ')
}

function createTableCellWithText(text: string, isHeader: boolean): TableCellNode {
  const cell = $createTableCellNode(isHeader ? TableCellHeaderStates.ROW : TableCellHeaderStates.NO_STATUS)
  if (text) {
    $convertFromMarkdownString(text, INLINE_TABLE_CELL_TRANSFORMERS, cell)
  }
  if (cell.getChildrenSize() === 0) {
    cell.append($createParagraphNode())
  }
  return cell
}

export const TABLE_TRANSFORMER: MultilineElementTransformer = {
  dependencies: [TableNode, TableRowNode, TableCellNode],
  export: (node: LexicalNode, traverseChildren) => {
    if (!$isTableNode(node)) {
      return null
    }
    const rows: string[][] = []
    for (const row of node.getChildren()) {
      if (!$isTableRowNode(row)) continue
      const cells: string[] = []
      for (const cell of row.getChildren()) {
        if (!$isTableCellNode(cell)) continue
        const cellText = traverseChildren(cell).trim()
        cells.push(escapeTableCell(cellText))
      }
      if (cells.length > 0) {
        rows.push(cells)
      }
    }
    if (rows.length === 0) return null

    const colCount = Math.max(...rows.map(r => r.length))
    const normalizedRows = rows.map(r => {
      const padded = [...r]
      while (padded.length < colCount) padded.push('')
      return `| ${padded.join(' | ')} |`
    })
    const divider = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`

    if (normalizedRows.length === 1) {
      return `${normalizedRows[0]}\n${divider}`
    }
    return [normalizedRows[0], divider, ...normalizedRows.slice(1)].join('\n')
  },
  regExpStart: TABLE_ROW_REG_EXP,
  handleImportAfterStartMatch: ({ lines, rootNode, startLineIndex }) => {
    const headerLine = lines[startLineIndex]
    const dividerLine = lines[startLineIndex + 1]
    if (!headerLine || !dividerLine) return null
    if (!isGfmTableHeaderPair(headerLine, dividerLine)) {
      return null
    }

    const headerCells = splitTableRowCells(headerLine)
    const colCount = headerCells.length
    if (colCount === 0) return null

    const tableNode = $createTableNode()
    const headerRow = $createTableRowNode()
    for (const cellText of headerCells) {
      headerRow.append(createTableCellWithText(cellText, true))
    }
    tableNode.append(headerRow)

    let endLineIndex = startLineIndex + 1
    for (let i = startLineIndex + 2; i < lines.length; i++) {
      const line = lines[i] ?? ''
      if (!line.trim() || TABLE_BODY_INTERRUPT_RE.test(line) || !hasUnescapedPipe(line)) {
        break
      }
      const rowCells = splitTableRowCells(line)
      const bodyRow = $createTableRowNode()
      for (let c = 0; c < colCount; c++) {
        bodyRow.append(createTableCellWithText(rowCells[c] ?? '', false))
      }
      tableNode.append(bodyRow)
      endLineIndex = i
    }

    rootNode.append(tableNode)
    return [true, endLineIndex]
  },
  replace: () => {
    // Handled via handleImportAfterStartMatch
  },
  type: 'multiline-element'
}

const WEB_COMPONENT_OPEN_RE = /^\s*<([a-z][a-z0-9._-]*-[a-z0-9._-]*)((?:\s+[^<>]*?)?)\s*(\/?)>\s*([\s\S]*)$/i

function serializeWebComponentNode(node: WebComponentNode): string {
  const tag = node.getTag()
  const def = getWebComponentDefinition(tag)
  const rawAttrs = node.getAttributes()
  const sanitizedAttrs = def ? sanitizeComponentAttributes(rawAttrs, def.attributes).attributes : rawAttrs

  const attrParts: string[] = []
  for (const [k, v] of Object.entries(sanitizedAttrs)) {
    if (v === '') continue
    attrParts.push(`${k}="${escapeHtmlAttr(v)}"`)
  }
  const attrSuffix = attrParts.length > 0 ? ` ${attrParts.join(' ')}` : ''
  const escapedBody = escapeHtmlText(node.getContent())

  if (escapedBody.includes('\n')) {
    return `<${tag}${attrSuffix}>\n${escapedBody}\n</${tag}>`
  }
  return `<${tag}${attrSuffix}>${escapedBody}</${tag}>`
}

export const WEB_COMPONENT_TRANSFORMER: MultilineElementTransformer = {
  dependencies: [WebComponentNode],
  export: (node: LexicalNode) => {
    if (!$isWebComponentNode(node)) {
      return null
    }
    return serializeWebComponentNode(node)
  },
  regExpStart: WEB_COMPONENT_OPEN_RE,
  handleImportAfterStartMatch: ({ lines, rootNode, startLineIndex, startMatch }) => {
    const rawTag = (startMatch[1] ?? '').toLowerCase()
    if (!isValidCustomElementTag(rawTag)) return null

    const def = getWebComponentDefinition(rawTag)
    if (!def) return null

    const attrStr = startMatch[2] ?? ''
    const selfClosing = startMatch[3] === '/'
    const restOfLine = startMatch[4] ?? ''

    const rawAttrs = parseHtmlAttributes(attrStr)
    const decodedAttrs: Record<string, string> = Object.create(null)
    for (const [k, v] of Object.entries(rawAttrs)) {
      decodedAttrs[k] = unescapeHtmlAttr(v)
    }
    const { attributes } = sanitizeComponentAttributes(decodedAttrs, def.attributes)

    if (selfClosing) {
      rootNode.append($createWebComponentNode(rawTag, attributes, ''))
      return [true, startLineIndex]
    }

    const closeTag = `</${rawTag}>`
    const sameLineCloseIdx = restOfLine.toLowerCase().indexOf(closeTag)
    if (sameLineCloseIdx !== -1) {
      const inner = unescapeHtmlText(restOfLine.slice(0, sameLineCloseIdx))
      rootNode.append($createWebComponentNode(rawTag, attributes, inner))
      return [true, startLineIndex]
    }

    // Multi-line block
    const bodyLines: string[] = []
    if (restOfLine) {
      bodyLines.push(restOfLine)
    }
    for (let i = startLineIndex + 1; i < lines.length; i++) {
      const line = lines[i] ?? ''
      const closeIdx = line.toLowerCase().indexOf(closeTag)
      if (closeIdx !== -1) {
        const beforeClose = line.slice(0, closeIdx)
        if (beforeClose) {
          bodyLines.push(beforeClose)
        }
        const content = unescapeHtmlText(bodyLines.join('\n'))
        rootNode.append($createWebComponentNode(rawTag, attributes, content))
        return [true, i]
      }
      bodyLines.push(line)
    }

    return null
  },
  replace: () => {
    // Handled via handleImportAfterStartMatch
  },
  type: 'multiline-element'
}

const FILTERED_MULTILINE = MULTILINE_ELEMENT_TRANSFORMERS.filter(t => t !== CODE)
const FILTERED_TEXT_MATCH = TEXT_MATCH_TRANSFORMERS.filter(t => t !== LINK)
const INLINE_TABLE_CELL_TRANSFORMERS: Transformer[] = [
  ...TEXT_FORMAT_TRANSFORMERS,
  SAFE_LINK_TRANSFORMER,
  ...FILTERED_TEXT_MATCH
]

/**
 * Ordered transformer list for Lexical Markdown import, export, and live shortcuts.
 * Ordering invariants:
 * 1. `CODE` (fenced code block) MUST precede `WEB_COMPONENT_TRANSFORMER` and `TABLE_TRANSFORMER`
 *    so custom tags or pipes inside fenced code blocks are never parsed as blocks.
 * 2. `CHECK_LIST` MUST precede `ELEMENT_TRANSFORMERS` (unordered list) so `- [x]` is not swallowed by `- `.
 * 3. `SAFE_LINK_TRANSFORMER` replaces default `LINK` so unsafe URLs are sanitized at import time.
 */
export const RICH_TEXT_TRANSFORMERS: Transformer[] = [
  CODE,
  TABLE_TRANSFORMER,
  WEB_COMPONENT_TRANSFORMER,
  ...FILTERED_MULTILINE,
  IMAGE_TRANSFORMER,
  IMAGE_HTML_TRANSFORMER,
  HR_TRANSFORMER,
  CHECK_LIST,
  ...ELEMENT_TRANSFORMERS,
  ...TEXT_FORMAT_TRANSFORMERS,
  SAFE_LINK_TRANSFORMER,
  ...FILTERED_TEXT_MATCH
]

export function isNodeEmptyParagraph(node: LexicalNode | null | undefined): boolean {
  if (!$isParagraphNode(node)) return false
  return node.getTextContent().trim().length === 0 && node.getChildrenSize() <= 1
}

export function extractInlineText(node: ElementNode): string {
  let text = ''
  for (const child of node.getChildren()) {
    if ($isTextNode(child)) {
      text += child.getTextContent()
    } else if ($isElementNode(child)) {
      text += extractInlineText(child)
    }
  }
  return text
}
