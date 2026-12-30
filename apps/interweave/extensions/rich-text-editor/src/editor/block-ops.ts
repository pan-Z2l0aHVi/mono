import { $createCodeNode, $isCodeNode } from '@lexical/code'
import {
  $isListNode,
  INSERT_CHECK_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND
} from '@lexical/list'
import {
  $createHeadingNode,
  $createQuoteNode,
  $isHeadingNode,
  $isQuoteNode,
  type HeadingTagType
} from '@lexical/rich-text'
import { $setBlocksType } from '@lexical/selection'
import { $isTableNode, INSERT_TABLE_COMMAND } from '@lexical/table'
import {
  $createParagraphNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  type LexicalEditor,
  type LexicalNode
} from 'lexical'

import { $createHorizontalRuleNode, $isHorizontalRuleNode } from './nodes/horizontal-rule-node'
import { $createWebComponentNode, $isWebComponentNode, getWebComponentDefinition } from './nodes/web-component-node'

export type BlockKind =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'h5'
  | 'h6'
  | 'bullet'
  | 'number'
  | 'check'
  | 'quote'
  | 'code'
  | 'hr'
  | 'table'
  | 'image'
  | 'web-component'

export function $getTopLevelBlock(node: LexicalNode | null | undefined): LexicalNode | null {
  if (!node) return null
  const root = $getRoot()
  let current: LexicalNode | null = node
  while (current !== null) {
    const parent: LexicalNode | null = current.getParent()
    if (parent === root) {
      return current
    }
    current = parent
  }
  return null
}

export function $getBlockKind(node: LexicalNode | null | undefined): BlockKind {
  if (!node) return 'paragraph'
  if ($isHeadingNode(node)) return node.getTag()
  if ($isQuoteNode(node)) return 'quote'
  if ($isCodeNode(node)) return 'code'
  if ($isHorizontalRuleNode(node)) return 'hr'
  if ($isTableNode(node)) return 'table'
  if ($isWebComponentNode(node)) return 'web-component'
  if ($isListNode(node)) {
    const listType = node.getListType()
    if (listType === 'number') return 'number'
    if (listType === 'check') return 'check'
    return 'bullet'
  }
  return 'paragraph'
}

export function setSelectionBlockKind(editor: LexicalEditor, kind: BlockKind): void {
  if (kind === 'bullet') {
    editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined)
    return
  }
  if (kind === 'number') {
    editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined)
    return
  }
  if (kind === 'check') {
    editor.dispatchCommand(INSERT_CHECK_LIST_COMMAND, undefined)
    return
  }
  if (kind === 'table') {
    editor.dispatchCommand(INSERT_TABLE_COMMAND, { columns: '3', rows: '3', includeHeaders: true })
    return
  }

  editor.update(
    () => {
      const selection = $getSelection()
      if (!$isRangeSelection(selection)) return

      if (kind === 'hr') {
        const top = $getTopLevelBlock(selection.anchor.getNode())
        const hr = $createHorizontalRuleNode()
        const nextP = $createParagraphNode()
        if (top) {
          top.insertAfter(hr)
          hr.insertAfter(nextP)
          nextP.select()
        } else {
          $getRoot().append(hr, nextP)
          nextP.select()
        }
        return
      }

      if (kind === 'web-component') {
        const def = getWebComponentDefinition('iw-callout')
        const top = $getTopLevelBlock(selection.anchor.getNode())
        const wc = $createWebComponentNode(
          'iw-callout',
          def?.defaultAttributes ?? { type: 'info' },
          def?.defaultContent ?? ''
        )
        const nextP = $createParagraphNode()
        if (top) {
          top.insertAfter(wc)
          wc.insertAfter(nextP)
          nextP.select()
        } else {
          $getRoot().append(wc, nextP)
          nextP.select()
        }
        return
      }

      if (kind === 'paragraph') {
        $setBlocksType(selection, () => $createParagraphNode())
      } else if (kind === 'quote') {
        $setBlocksType(selection, () => $createQuoteNode())
      } else if (kind === 'code') {
        $setBlocksType(selection, () => $createCodeNode())
      } else if (kind.startsWith('h')) {
        $setBlocksType(selection, () => $createHeadingNode(kind as HeadingTagType))
      }
    },
    { discrete: true }
  )
}

export function turnBlockInto(editor: LexicalEditor, nodeKey: string, targetKind: BlockKind): void {
  let shouldRunSetSelectionBlockKind = false
  editor.update(
    () => {
      const target = $getNodeByKey(nodeKey)
      if (!target || target.getParent() !== $getRoot()) return

      if ($isElementNode(target)) {
        target.selectStart()
        shouldRunSetSelectionBlockKind = true
        return
      }

      // DecoratorNode (e.g. HorizontalRuleNode, WebComponentNode): replace in place so the original node is not left behind
      if (targetKind === 'hr') {
        if ($isHorizontalRuleNode(target)) return
        const hr = $createHorizontalRuleNode()
        target.replace(hr)
        return
      }
      if (targetKind === 'web-component') {
        if ($isWebComponentNode(target)) return
        const def = getWebComponentDefinition('iw-callout')
        const wc = $createWebComponentNode(
          'iw-callout',
          def?.defaultAttributes ?? { type: 'info' },
          def?.defaultContent ?? ''
        )
        target.replace(wc)
        return
      }

      const p = $createParagraphNode()
      target.replace(p)
      p.selectStart()
      shouldRunSetSelectionBlockKind = true
    },
    { discrete: true }
  )
  if (shouldRunSetSelectionBlockKind) {
    setSelectionBlockKind(editor, targetKind)
  }
}

export function insertParagraphAfterBlock(editor: LexicalEditor, nodeKey: string, initialText = ''): void {
  editor.update(
    () => {
      const target = $getNodeByKey(nodeKey)
      const root = $getRoot()
      // 若当前块本身已是空段落，直接复用当前行并写入 trigger，避免点击「+」后多换一行。
      if (target && target.getParent() === root && $isParagraphNode(target) && target.getTextContent().length === 0) {
        target.selectEnd()
        if (initialText) {
          const sel = $getSelection()
          if ($isRangeSelection(sel)) {
            sel.insertText(initialText)
          }
        }
        return
      }
      const p = $createParagraphNode()
      if (target && target.getParent() === root) {
        target.insertAfter(p)
      } else {
        root.append(p)
      }
      p.selectEnd()
      if (initialText) {
        const sel = $getSelection()
        if ($isRangeSelection(sel)) {
          sel.insertText(initialText)
        }
      }
    },
    { discrete: true }
  )
}

export function duplicateBlock(editor: LexicalEditor, nodeKey: string): boolean {
  let duplicated = false
  editor.update(
    () => {
      const target = $getNodeByKey(nodeKey)
      const root = $getRoot()
      if (!target || target.getParent() !== root) return

      if ($isWebComponentNode(target)) {
        const cloned = $createWebComponentNode(target.getTag(), target.getAttributes(), target.getContent())
        target.insertAfter(cloned)
        duplicated = true
        return
      }

      if ($isHorizontalRuleNode(target)) {
        target.insertAfter($createHorizontalRuleNode())
        duplicated = true
        return
      }

      const serialized = target.exportJSON()
      const cloneFn = (target.constructor as { importJSON?: (s: unknown) => LexicalNode }).importJSON
      if (typeof cloneFn === 'function') {
        const fresh = cloneFn(serialized)
        if ($isElementNode(target) && $isElementNode(fresh)) {
          const copyChildren = (src: LexicalNode, dst: LexicalNode) => {
            if (!$isElementNode(src) || !$isElementNode(dst)) return
            for (const child of src.getChildren()) {
              const childCtor = child.constructor as { importJSON?: (s: unknown) => LexicalNode }
              if (typeof childCtor.importJSON === 'function') {
                const clonedChild = childCtor.importJSON(child.exportJSON())
                copyChildren(child, clonedChild)
                dst.append(clonedChild)
              }
            }
          }
          copyChildren(target, fresh)
        }
        target.insertAfter(fresh)
        duplicated = true
      }
    },
    { discrete: true }
  )
  return duplicated
}

export function moveBlockUp(editor: LexicalEditor, nodeKey: string): boolean {
  let moved = false
  editor.update(
    () => {
      const target = $getNodeByKey(nodeKey)
      const root = $getRoot()
      if (!target || target.getParent() !== root) return
      const prev = target.getPreviousSibling()
      if (!prev) return
      prev.insertBefore(target)
      moved = true
    },
    { discrete: true }
  )
  return moved
}

export function moveBlockDown(editor: LexicalEditor, nodeKey: string): boolean {
  let moved = false
  editor.update(
    () => {
      const target = $getNodeByKey(nodeKey)
      const root = $getRoot()
      if (!target || target.getParent() !== root) return
      const next = target.getNextSibling()
      if (!next) return
      next.insertAfter(target)
      moved = true
    },
    { discrete: true }
  )
  return moved
}

export function reorderBlock(
  editor: LexicalEditor,
  sourceKey: string,
  targetKey: string,
  placement: 'before' | 'after'
): boolean {
  if (!sourceKey || !targetKey || sourceKey === targetKey) return false
  let moved = false
  editor.update(
    () => {
      const root = $getRoot()
      const sourceNode = $getNodeByKey(sourceKey)
      const targetNode = $getNodeByKey(targetKey)
      if (!sourceNode || !targetNode) return
      if (sourceNode === targetNode) return
      if (sourceNode.getParent() !== root || targetNode.getParent() !== root) return

      if (placement === 'before') {
        targetNode.insertBefore(sourceNode)
      } else {
        targetNode.insertAfter(sourceNode)
      }
      moved = true
    },
    { discrete: true }
  )
  return moved
}

export function deleteBlock(editor: LexicalEditor, nodeKey: string): boolean {
  let deleted = false
  editor.update(
    () => {
      const root = $getRoot()
      const target = $getNodeByKey(nodeKey)
      if (!target || target.getParent() !== root) return

      const sibling = target.getPreviousSibling() ?? target.getNextSibling()
      target.remove()

      if (root.getChildrenSize() === 0) {
        const emptyP = $createParagraphNode()
        root.append(emptyP)
        emptyP.selectStart()
      } else if (sibling && $isElementNode(sibling)) {
        sibling.selectEnd()
      }
      deleted = true
    },
    { discrete: true }
  )
  return deleted
}

export function updateWebComponentBlock(
  editor: LexicalEditor,
  nodeKey: string,
  attributes: Record<string, string>,
  content: string
): boolean {
  let updated = false
  editor.update(
    () => {
      const target = $getNodeByKey(nodeKey)
      if (!$isWebComponentNode(target)) return
      target.setAttributes(attributes)
      target.setContent(content)
      updated = true
    },
    { discrete: true }
  )
  return updated
}

export function isBlockParagraphEmpty(editor: LexicalEditor, nodeKey: string): boolean {
  let empty = false
  editor.getEditorState().read(() => {
    const node = $getNodeByKey(nodeKey)
    if ($isParagraphNode(node)) {
      empty = node.getTextContent().trim().length === 0
    }
  })
  return empty
}
