import { $isCodeNode, CodeHighlightNode, CodeNode } from '@lexical/code'
import { createEmptyHistoryState, registerHistory, type HistoryState } from '@lexical/history'
import { $toggleLink, AutoLinkNode, LinkNode, TOGGLE_LINK_COMMAND } from '@lexical/link'
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  ListItemNode,
  ListNode,
  registerCheckList,
  registerList
} from '@lexical/list'
import { $generateNodesFromMarkdownString, registerMarkdownShortcuts } from '@lexical/markdown'
import { HeadingNode, QuoteNode, registerRichText } from '@lexical/rich-text'
import {
  registerTablePlugin,
  registerTableSelectionObserver,
  TableCellNode,
  TableNode,
  TableRowNode
} from '@lexical/table'
import { mergeRegister } from '@lexical/utils'
import {
  $createParagraphNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $insertNodes,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  COMMAND_PRIORITY_LOW,
  createEditor,
  INDENT_CONTENT_COMMAND,
  KEY_TAB_COMMAND,
  OUTDENT_CONTENT_COMMAND,
  PASTE_COMMAND,
  type LexicalEditor
} from 'lexical'

import { $getTopLevelBlock } from './block-ops'
import { RICH_TEXT_TRANSFORMERS } from './markdown/transformers'
import { ensureBuiltinWebComponentsRegistered } from './nodes/builtin-widgets'
import {
  $createHorizontalRuleNode,
  HorizontalRuleNode,
  INSERT_HORIZONTAL_RULE_COMMAND
} from './nodes/horizontal-rule-node'
import { $createImageNode, ImageNode, INSERT_IMAGE_COMMAND, sanitizeImageUrl } from './nodes/image-node'
import {
  $createWebComponentNode,
  getWebComponentDefinition,
  INSERT_WEB_COMPONENT_COMMAND,
  WebComponentNode
} from './nodes/web-component-node'
import { sanitizeUrl } from './security'
import { richTextEditorTheme } from './theme'

export interface RichTextEditorInstance {
  editor: LexicalEditor
  historyState: HistoryState
  dispose: () => void
}

export interface CreateRichTextEditorOptions {
  namespace?: string
  editable?: boolean
  onError?: (error: Error) => void
}

const RICH_TEXT_NODES = [
  HeadingNode,
  QuoteNode,
  ListNode,
  ListItemNode,
  LinkNode,
  AutoLinkNode,
  CodeNode,
  CodeHighlightNode,
  TableNode,
  TableRowNode,
  TableCellNode,
  HorizontalRuleNode,
  ImageNode,
  WebComponentNode
]

const MD_BLOCK_RE =
  /^\s{0,3}(?:#{1,6}\s+\S|(?:```|~~~)|>\s+\S|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?\S|(?:---+|\*\*\*+|___+)\s*$|.*\|.*\n\s{0,3}\|?\s*:?-{1,}:?\s*\|)/m
const MD_INLINE_RE =
  /(?:\*\*[^*\n]+\*\*|~~[^~\n]+~~|`[^`\n]+`|\[[^\]\n]+\]\((?:https?:\/\/|\/|#|\.)[^)\s]+\)|(?<!\*)\*[^*\s][^*\n]*\*(?!\*))/

function looksLikeMarkdown(text: string): { isMarkdown: boolean; hasBlock: boolean } {
  const hasBlock = MD_BLOCK_RE.test(text)
  if (hasBlock) return { isMarkdown: true, hasBlock: true }
  return { isMarkdown: MD_INLINE_RE.test(text), hasBlock: false }
}

export function createRichTextEditor(options: CreateRichTextEditorOptions = {}): RichTextEditorInstance {
  ensureBuiltinWebComponentsRegistered()

  const editor = createEditor({
    namespace: options.namespace ?? 'interweave-rich-text-editor',
    theme: richTextEditorTheme,
    editable: options.editable ?? true,
    nodes: RICH_TEXT_NODES,
    onError:
      options.onError ??
      ((error: Error) => {
        console.error('[interweave-rich-text-editor]', error)
      })
  })

  const historyState = createEmptyHistoryState()

  const unregister = mergeRegister(
    registerRichText(editor),
    registerHistory(editor, historyState, 300),
    registerList(editor),
    registerCheckList(editor),
    registerTablePlugin(editor),
    registerTableSelectionObserver(editor, true),
    registerMarkdownShortcuts(editor, RICH_TEXT_TRANSFORMERS),
    // Lexical's markdown shortcut turns `- ` into a bullet ListItemNode immediately; once inside a
    // bullet ListItemNode, runElementTransformers skips CHECK_LIST because grandparent is ListNode
    // instead of a block container. Catch `[ ] ` / `[x] ` typed right at the start of a bullet item.
    editor.registerUpdateListener(({ tags, editorState }) => {
      if (tags.has('historic') || tags.has('history-merge') || editor.isComposing()) return
      let candidate: { anchorKey: string; matchLength: number; checked: boolean } | null = null
      editorState.read(() => {
        const selection = $getSelection()
        if (!$isRangeSelection(selection) || !selection.isCollapsed()) return
        const anchorNode = selection.anchor.getNode()
        if (!$isTextNode(anchorNode)) return
        const parent = anchorNode.getParent()
        if (!$isListItemNode(parent) || parent.getFirstChild() !== anchorNode) return
        const list = parent.getParent()
        if (!$isListNode(list) || list.getListType() !== 'bullet') return
        const textBeforeCaret = anchorNode.getTextContent().slice(0, selection.anchor.offset)
        const match = /^\[([ xX]?)\]\s$/.exec(textBeforeCaret)
        if (!match) return
        candidate = {
          anchorKey: anchorNode.getKey(),
          matchLength: match[0].length,
          checked: /^x$/i.test(match[1] ?? '')
        }
      })
      if (!candidate) return
      const { anchorKey, matchLength, checked } = candidate
      editor.update(() => {
        const anchorNode = $getNodeByKey(anchorKey)
        if (!$isTextNode(anchorNode)) return
        const parent = anchorNode.getParent()
        if (!$isListItemNode(parent)) return
        const list = parent.getParent()
        if (!$isListNode(list) || list.getListType() !== 'bullet') return

        const remainingText = anchorNode.getTextContent().slice(matchLength)
        anchorNode.setTextContent(remainingText)

        const checkItem = $createListItemNode(checked)
        for (const child of parent.getChildren()) {
          checkItem.append(child)
        }
        const prevSiblings = parent.getPreviousSiblings()
        const nextSiblings = parent.getNextSiblings()
        const checkList = $createListNode('check')
        checkList.append(checkItem)

        if (prevSiblings.length === 0 && nextSiblings.length === 0) {
          list.replace(checkList)
        } else if (prevSiblings.length === 0) {
          list.insertBefore(checkList)
          parent.remove()
        } else if (nextSiblings.length === 0) {
          list.insertAfter(checkList)
          parent.remove()
        } else {
          const trailingList = $createListNode('bullet')
          for (const sib of nextSiblings) {
            trailingList.append(sib)
          }
          list.insertAfter(checkList)
          checkList.insertAfter(trailingList)
          parent.remove()
        }
        checkItem.select(0, 0)
      })
    }),
    // Safe link toggle command enforcing sanitizeUrl + noopener noreferrer
    editor.registerCommand(
      TOGGLE_LINK_COMMAND,
      payload => {
        if (payload === null) {
          $toggleLink(null)
          return true
        }
        const rawUrl = typeof payload === 'string' ? payload : payload.url
        const safeUrl = sanitizeUrl(rawUrl)
        if (!safeUrl) {
          return true
        }
        const attrs =
          typeof payload === 'string'
            ? { rel: 'noopener noreferrer', target: '_blank' }
            : {
                rel: payload.rel ?? 'noopener noreferrer',
                target: payload.target ?? '_blank',
                title: payload.title
              }
        $toggleLink(safeUrl, attrs)
        return true
      },
      COMMAND_PRIORITY_LOW
    ),
    // Paste handler:
    // 1) Wrap selected text in a link when pasting a valid URL;
    // 2) Convert pasted Markdown text into rich-text Lexical nodes (except inside code blocks or internal pastes).
    editor.registerCommand(
      PASTE_COMMAND,
      event => {
        const selection = $getSelection()
        if (!$isRangeSelection(selection)) {
          return false
        }
        const clipboardEvent = event as ClipboardEvent
        const clipboardData = clipboardEvent.clipboardData
        if (!clipboardData) return false

        const rawText = clipboardData.getData('text/plain')
        const trimmedText = rawText.trim()
        if (!trimmedText) return false

        if (!selection.isCollapsed() && /^https?:\/\//i.test(trimmedText)) {
          const safeUrl = sanitizeUrl(trimmedText)
          if (safeUrl) {
            event.preventDefault()
            $toggleLink(safeUrl, { rel: 'noopener noreferrer', target: '_blank' })
            return true
          }
        }

        if (clipboardData.types?.includes('application/x-lexical-editor')) {
          return false
        }

        const topBlock = $getTopLevelBlock(selection.anchor.getNode())
        if (topBlock && $isCodeNode(topBlock)) {
          return false
        }

        const { isMarkdown, hasBlock } = looksLikeMarkdown(rawText)
        if (!isMarkdown) {
          return false
        }

        const nodes = $generateNodesFromMarkdownString(rawText, RICH_TEXT_TRANSFORMERS)
        if (nodes.length === 0) {
          return false
        }

        event.preventDefault()
        if (nodes.length === 1 && !hasBlock && $isParagraphNode(nodes[0])) {
          const inlineChildren = nodes[0].getChildren()
          if (inlineChildren.length > 0) {
            $insertNodes(inlineChildren)
            return true
          }
        }
        $insertNodes(nodes)
        return true
      },
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      INSERT_HORIZONTAL_RULE_COMMAND,
      () => {
        const selection = $getSelection()
        const hr = $createHorizontalRuleNode()
        const nextP = $createParagraphNode()
        if ($isRangeSelection(selection)) {
          const top = $getTopLevelBlock(selection.anchor.getNode())
          if (top) {
            top.insertAfter(hr)
            hr.insertAfter(nextP)
            nextP.select()
            return true
          }
        }
        $getRoot().append(hr, nextP)
        nextP.select()
        return true
      },
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      INSERT_IMAGE_COMMAND,
      payload => {
        const safeSrc = sanitizeImageUrl(payload.src)
        if (!safeSrc) return false
        const imageNode = $createImageNode({
          src: safeSrc,
          alt: payload.alt ?? '',
          width: payload.width ?? null,
          align: payload.align ?? 'left'
        })
        const nextP = $createParagraphNode()
        const selection = $getSelection()
        if ($isRangeSelection(selection)) {
          const top = $getTopLevelBlock(selection.anchor.getNode())
          if (top) {
            if ($isParagraphNode(top) && top.getTextContent().trim().length === 0) {
              top.replace(imageNode)
            } else {
              top.insertAfter(imageNode)
            }
            imageNode.insertAfter(nextP)
            nextP.select()
            return true
          }
        }
        $getRoot().append(imageNode, nextP)
        nextP.select()
        return true
      },
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(
      INSERT_WEB_COMPONENT_COMMAND,
      payload => {
        const def = getWebComponentDefinition(payload.tag)
        if (!def) return false
        const wcNode = $createWebComponentNode(
          def.tag,
          payload.attributes ?? def.defaultAttributes ?? {},
          payload.content ?? def.defaultContent ?? ''
        )
        const nextP = $createParagraphNode()
        const selection = $getSelection()
        if ($isRangeSelection(selection)) {
          const top = $getTopLevelBlock(selection.anchor.getNode())
          if (top) {
            top.insertAfter(wcNode)
            wcNode.insertAfter(nextP)
            nextP.select()
            return true
          }
        }
        $getRoot().append(wcNode, nextP)
        nextP.select()
        return true
      },
      COMMAND_PRIORITY_LOW
    ),
    // Tab indentation inside lists/paragraphs (tables handle Tab via registerTableSelectionObserver)
    editor.registerCommand(
      KEY_TAB_COMMAND,
      event => {
        const selection = $getSelection()
        if (!$isRangeSelection(selection)) return false
        event.preventDefault()
        editor.dispatchCommand(event.shiftKey ? OUTDENT_CONTENT_COMMAND : INDENT_CONTENT_COMMAND, undefined)
        return true
      },
      COMMAND_PRIORITY_LOW
    )
  )

  return {
    editor,
    historyState,
    dispose: () => {
      unregister()
      editor.setRootElement(null)
    }
  }
}
