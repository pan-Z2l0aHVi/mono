import { $isCodeNode } from '@lexical/code'
import { $isLinkNode } from '@lexical/link'
import {
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  type LexicalEditor,
  type TextNode
} from 'lexical'

import { setSelectionBlockKind, type BlockKind } from './block-ops'
import { INSERT_WEB_COMPONENT_COMMAND, listWebComponentDefinitions } from './nodes/web-component-node'

export type SlashCommandId =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'number'
  | 'check'
  | 'quote'
  | 'code'
  | 'hr'
  | 'table'
  | 'image'
  | `web-component:${string}`

export interface SlashCommandItem {
  id: SlashCommandId
  kind: BlockKind
  tag?: string
  keywords: readonly string[]
}

export interface SlashTriggerMatch {
  query: string
  /** Length of the `/query` substring to delete before executing the command. */
  replaceLength: number
}

const SLASH_QUERY_RE = /(?:^|\s)\/([^\s/]*)$/

export function getSlashCommandItems(): SlashCommandItem[] {
  const base: SlashCommandItem[] = [
    { id: 'paragraph', kind: 'paragraph', keywords: ['paragraph', 'text', 'p', '正文', '段落'] },
    { id: 'h1', kind: 'h1', keywords: ['h1', 'heading1', 'title', '标题1', '一级标题'] },
    { id: 'h2', kind: 'h2', keywords: ['h2', 'heading2', 'subtitle', '标题2', '二级标题'] },
    { id: 'h3', kind: 'h3', keywords: ['h3', 'heading3', '标题3', '三级标题'] },
    { id: 'bullet', kind: 'bullet', keywords: ['bullet', 'ul', 'list', '无序列表', '列表'] },
    { id: 'number', kind: 'number', keywords: ['number', 'ol', 'ordered', '有序列表', '编号'] },
    { id: 'check', kind: 'check', keywords: ['check', 'todo', 'task', 'checklist', '待办', '任务'] },
    { id: 'quote', kind: 'quote', keywords: ['quote', 'blockquote', '引用'] },
    { id: 'code', kind: 'code', keywords: ['code', 'codeblock', '代码块', '代码'] },
    { id: 'table', kind: 'table', keywords: ['table', 'grid', '表格'] },
    { id: 'image', kind: 'image', keywords: ['image', 'img', 'picture', 'photo', '图片', '插图'] },
    { id: 'hr', kind: 'hr', keywords: ['hr', 'divider', 'line', '分隔线', '分割线'] }
  ]

  for (const def of listWebComponentDefinitions()) {
    // 隐藏内置示例提示框组件，避免出现在 `/` 菜单中干扰正常编辑
    if (def.tag === 'iw-callout' || def.id === 'callout') continue
    base.push({
      id: `web-component:${def.tag}`,
      kind: 'web-component',
      tag: def.tag,
      keywords: [def.tag, def.id]
    })
  }

  return base
}

export function filterSlashCommands(items: readonly SlashCommandItem[], query: string): SlashCommandItem[] {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return [...items]
  return items.filter(
    item =>
      item.id.toLowerCase().includes(normalized) || item.keywords.some(kw => kw.toLowerCase().includes(normalized))
  )
}

/**
 * Inspects the current collapsed Lexical selection inside a paragraph, concatenating sibling
 * TextNodes up to the caret offset so formatted text before `/` doesn't break matching.
 */
export function detectSlashTrigger(editor: LexicalEditor): SlashTriggerMatch | null {
  let result: SlashTriggerMatch | null = null

  editor.getEditorState().read(() => {
    const selection = $getSelection()
    if (!$isRangeSelection(selection) || !selection.isCollapsed()) return

    const anchorNode = selection.anchor.getNode()
    if (!$isTextNode(anchorNode)) return

    // Disable inside CodeNode or LinkNode
    let parent = anchorNode.getParent()
    while (parent) {
      if ($isCodeNode(parent) || $isLinkNode(parent)) return
      parent = parent.getParent()
    }

    const paragraph = anchorNode.getParent()
    if (!$isParagraphNode(paragraph)) return

    let textBeforeCaret = ''
    for (const child of paragraph.getChildren()) {
      if (child === anchorNode) {
        textBeforeCaret += anchorNode.getTextContent().slice(0, selection.anchor.offset)
        break
      }
      if ($isTextNode(child)) {
        textBeforeCaret += child.getTextContent()
      } else {
        textBeforeCaret += child.getTextContent()
      }
    }

    const match = SLASH_QUERY_RE.exec(textBeforeCaret)
    if (!match) return

    const query = match[1] ?? ''
    result = {
      query,
      replaceLength: query.length + 1 // `/` + query
    }
  })

  return result
}

/**
 * Removes the `/query` text in a single editor update and executes the selected slash command.
 */
export function executeSlashCommand(editor: LexicalEditor, item: SlashCommandItem, replaceLength: number): void {
  editor.update(
    () => {
      const selection = $getSelection()
      if (!$isRangeSelection(selection) || !selection.isCollapsed()) return

      let remaining = replaceLength
      const rawAnchor = selection.anchor.getNode()
      let node: TextNode | null = $isTextNode(rawAnchor) ? rawAnchor : null
      let offset = selection.anchor.offset

      while (remaining > 0 && node) {
        const text = node.getTextContent()
        const take = Math.min(offset, remaining)
        if (take > 0) {
          const before = text.slice(0, offset - take)
          const after = text.slice(offset)
          const nextText = before + after
          node.setTextContent(nextText)
          const newOffset = offset - take
          node.select(newOffset, newOffset)
          remaining -= take
          offset = newOffset
        }
        if (remaining > 0) {
          const prev = node.getPreviousSibling()
          if ($isTextNode(prev)) {
            node = prev
            offset = prev.getTextContent().length
          } else {
            break
          }
        }
      }
    },
    { discrete: true }
  )

  if (item.tag) {
    const def = listWebComponentDefinitions().find(d => d.tag === item.tag)
    editor.dispatchCommand(INSERT_WEB_COMPONENT_COMMAND, {
      tag: item.tag,
      attributes: def?.defaultAttributes,
      content: def?.defaultContent ?? ''
    })
    return
  }

  if (item.kind === 'image') {
    return
  }

  setSelectionBlockKind(editor, item.kind)
}
