import { $convertFromMarkdownString, $convertToMarkdownString } from '@lexical/markdown'
import { $createParagraphNode, $createTextNode, $getRoot } from 'lexical'
import { describe, expect, it } from 'vite-plus/test'

import {
  deleteBlock,
  duplicateBlock,
  moveBlockDown,
  moveBlockUp,
  reorderBlock,
  turnBlockInto
} from '../editor/block-ops'
import { createRichTextEditor } from '../editor/create-rich-editor'
import { RICH_TEXT_TRANSFORMERS } from '../editor/markdown/transformers'
import { detectSlashTrigger, executeSlashCommand, getSlashCommandItems } from '../editor/slash-commands'

describe('block operations & slash commands', () => {
  it('supports moveUp, moveDown, reorderBlock, duplicateBlock, turnBlockInto, and deleteBlock', () => {
    const { editor, dispose } = createRichTextEditor({ editable: true })
    try {
      editor.update(
        () => {
          $convertFromMarkdownString('第一段\n\n第二段\n\n第三段', RICH_TEXT_TRANSFORMERS)
        },
        { discrete: true }
      )

      const getTexts = (): string[] => {
        const res: string[] = []
        editor.getEditorState().read(() => {
          for (const child of $getRoot().getChildren()) {
            res.push(child.getTextContent())
          }
        })
        return res
      }

      const getKeys = (): string[] => {
        const keys: string[] = []
        editor.getEditorState().read(() => {
          for (const child of $getRoot().getChildren()) {
            keys.push(child.getKey())
          }
        })
        return keys
      }

      expect(getTexts()).toEqual(['第一段', '第二段', '第三段'])

      // Move second block up
      expect(moveBlockUp(editor, getKeys()[1]!)).toBe(true)
      expect(getTexts()).toEqual(['第二段', '第一段', '第三段'])

      // Move first block down
      expect(moveBlockDown(editor, getKeys()[0]!)).toBe(true)
      expect(getTexts()).toEqual(['第一段', '第二段', '第三段'])

      // Reorder third block before first
      const keysBeforeReorder = getKeys()
      expect(reorderBlock(editor, keysBeforeReorder[2]!, keysBeforeReorder[0]!, 'before')).toBe(true)
      expect(getTexts()).toEqual(['第三段', '第一段', '第二段'])

      // Duplicate first block
      expect(duplicateBlock(editor, getKeys()[0]!)).toBe(true)
      expect(getTexts()).toEqual(['第三段', '第三段', '第一段', '第二段'])

      // Turn first block into H1
      turnBlockInto(editor, getKeys()[0]!, 'h1')
      let md = ''
      editor.getEditorState().read(() => {
        md = $convertToMarkdownString(RICH_TEXT_TRANSFORMERS)
      })
      expect(md.startsWith('# 第三段')).toBe(true)

      // Delete all blocks leaves a clean empty paragraph
      for (const key of getKeys()) {
        deleteBlock(editor, key)
      }
      expect(getTexts()).toEqual([''])
    } finally {
      dispose()
    }
  })

  it('detects slash trigger across sibling TextNodes and executes slash command atomically', () => {
    const { editor, dispose } = createRichTextEditor({ editable: true })
    try {
      editor.update(
        () => {
          const root = $getRoot()
          root.clear()
          const p = $createParagraphNode()
          const t1 = $createTextNode('前缀 ')
          t1.toggleFormat('bold')
          const t2 = $createTextNode('/h2')
          p.append(t1, t2)
          root.append(p)
          t2.select(3, 3)
        },
        { discrete: true }
      )

      const trigger = detectSlashTrigger(editor)
      expect(trigger).toEqual({ query: 'h2', replaceLength: 3 })

      const h2Cmd = getSlashCommandItems().find(c => c.id === 'h2')!
      executeSlashCommand(editor, h2Cmd, trigger!.replaceLength)

      let md = ''
      editor.getEditorState().read(() => {
        md = $convertToMarkdownString(RICH_TEXT_TRANSFORMERS)
      })
      expect(md).toContain('## **前缀**')
      expect(md).not.toContain('/h2')
    } finally {
      dispose()
    }
  })
})
