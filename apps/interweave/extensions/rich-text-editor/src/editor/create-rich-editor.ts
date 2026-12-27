import { CodeHighlightNode, CodeNode } from '@lexical/code'
import { createEmptyHistoryState, registerHistory, type HistoryState } from '@lexical/history'
import { $toggleLink, AutoLinkNode, LinkNode, TOGGLE_LINK_COMMAND } from '@lexical/link'
import { ListItemNode, ListNode, registerCheckList, registerList } from '@lexical/list'
import { registerMarkdownShortcuts } from '@lexical/markdown'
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
  $getRoot,
  $getSelection,
  $isRangeSelection,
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

export function createRichTextEditor(options: CreateRichTextEditorOptions = {}): RichTextEditorInstance {
  ensureBuiltinWebComponentsRegistered()

  const editor = createEditor({
    namespace: options.namespace ?? 'interweave-rich-text-editor',
    theme: richTextEditorTheme,
    editable: options.editable ?? true,
    nodes: [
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
      WebComponentNode
    ],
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
    // Wrap selected text in a link when pasting a valid URL
    editor.registerCommand(
      PASTE_COMMAND,
      event => {
        const selection = $getSelection()
        if (!$isRangeSelection(selection) || selection.isCollapsed()) {
          return false
        }
        const clipboardEvent = event as ClipboardEvent
        const pastedText = clipboardEvent.clipboardData?.getData('text/plain')?.trim()
        if (!pastedText) return false
        if (!/^https?:\/\//i.test(pastedText)) return false
        const safeUrl = sanitizeUrl(pastedText)
        if (!safeUrl) return false
        event.preventDefault()
        $toggleLink(safeUrl, { rel: 'noopener noreferrer', target: '_blank' })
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
