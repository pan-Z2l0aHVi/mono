import { $createListItemNode, $createListNode, $isListItemNode, $isListNode } from '@lexical/list'
import { $createTextNode, $getRoot } from 'lexical'
import { describe, expect, it, vi } from 'vite-plus/test'

import { createRichTextEditor } from '../editor/create-rich-editor'
import { resolveTableDragTargetIndex } from '../editor/table-drag'

function seedBullet(typed: string): ReturnType<typeof createRichTextEditor> {
  const instance = createRichTextEditor({ editable: true })
  instance.editor.update(
    () => {
      const root = $getRoot()
      root.clear()
      const list = $createListNode('bullet')
      const item = $createListItemNode()
      const text = $createTextNode(typed)
      item.append(text)
      list.append(item)
      root.append(list)
      text.select(typed.length, typed.length)
    },
    { discrete: true }
  )
  return instance
}

describe('bullet to checklist shortcut', () => {
  it.each([
    ['[ ] ', false],
    ['[x] ', true],
    ['[X] ', true]
  ])('converts %j typed in a bullet item into a checklist item', async (typed, expectedChecked) => {
    const { editor, dispose } = seedBullet(typed)
    try {
      await vi.waitFor(() => {
        editor.getEditorState().read(() => {
          const root = $getRoot()
          const list = root.getFirstChild()
          expect($isListNode(list)).toBe(true)
          if (!$isListNode(list)) return
          expect(list.getListType()).toBe('check')
          const item = list.getFirstChild()
          expect($isListItemNode(item)).toBe(true)
          if (!$isListItemNode(item)) return
          expect(item.getChecked()).toBe(expectedChecked)
          expect(item.getTextContent()).toBe('')
        })
      })
    } finally {
      dispose()
    }
  })

  it('does not convert when the checklist marker is not at the start of the item', async () => {
    const { editor, dispose } = seedBullet('foo [ ] ')
    try {
      await new Promise(resolve => setTimeout(resolve, 0))
      editor.getEditorState().read(() => {
        const list = $getRoot().getFirstChild()
        expect($isListNode(list)).toBe(true)
        const listType = $isListNode(list) ? list.getListType() : null
        expect(listType).toBe('bullet')
      })
    } finally {
      dispose()
    }
  })
})

describe('table drag target index', () => {
  it.each([
    [0, 1, true, 1],
    [0, 1, false, 0],
    [1, 2, true, 2],
    [1, 2, false, 1],
    [2, 0, true, 1],
    [2, 0, false, 0],
    [2, 1, true, 2],
    [2, 1, false, 1]
  ])('origin %i to hit %i after=%s resolves to final index %i', (origin, hit, after, expected) => {
    expect(resolveTableDragTargetIndex(origin, hit, after)).toBe(expected)
  })
})
