import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiEditableText, WebUiEvent } from '@greypan/web-ui'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref, type Ref } from 'vue'

import { query } from '@/__tests__/test-utils'
import { selectLitEditor } from '@/composables/use-editor-focus-restore'
import type { ResourceSourceView, ResourceView } from '@/stores/library'
import { normalizeRenameTitle, type NameEditorRef } from '@/utils/library/rename'

import { ResourceKind } from '../../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import GalleryMasonry from '../index.vue'

const GAP = 16
const LONG_TITLE =
  '这是一个非常非常长且会换行到多行的画廊卡片标题_VeryLongUnbrokenSegmentForWrappingCheck_20261221_FinalVersion'

function makeResource(index: number, overrides: Partial<ResourceView> = {}): ResourceView {
  const source: ResourceSourceView = {
    id: `src-${index}`,
    type: 'file',
    location: `/tmp/photo-${index}.png`,
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: null,
    thumbnailUrl: null,
    metadata: null,
    width: 800,
    height: 600,
    durationMs: 0
  }
  return {
    id: `r${index}`,
    title: `画廊图片 ${index}`,
    note: '',
    createdAt: 1_700_000_000_000 - index,
    updatedAt: 1_700_000_000_000 - index,
    sources: [source],
    preferred: source,
    tags: [],
    tagNames: [],
    available: true,
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 1024,
    ...overrides
  }
}

function describeActiveElement(): string {
  const active = document.activeElement
  if (!active) return 'null'
  const id = active.getAttribute('data-resource-id')
  return id ? `${active.tagName.toLowerCase()}[data-resource-id=${id}]` : active.tagName.toLowerCase()
}

async function waitFor(
  condition: () => boolean,
  label: string,
  maxFrames = 180,
  snapshot: () => string = () => `activeElement=${describeActiveElement()}`
): Promise<void> {
  const start = performance.now()
  for (let i = 0; i < maxFrames; i++) {
    if (condition()) return
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
  }
  const elapsedMs = Math.round(performance.now() - start)
  throw new Error(`条件在 ${maxFrames} 帧（${elapsedMs}ms）内未成立：${label}；末次快照：${snapshot()}`)
}

interface CardGeometry {
  id: string
  left: number
  top: number
  width: number
  height: number
  bottom: number
  titleTop: number
  titleLeft: number
  titleHeight: number
}

function cardGeometries(host: HTMLElement): CardGeometry[] {
  return [...host.querySelectorAll<HTMLElement>('[data-gallery-card]')].map(card => {
    const rect = card.getBoundingClientRect()
    const titleP = card.querySelector<HTMLElement>('p')!
    const titleRect = titleP.getBoundingClientRect()
    return {
      id: card.dataset.resourceId!,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      bottom: rect.bottom,
      titleTop: titleRect.top,
      titleLeft: titleRect.left,
      titleHeight: titleRect.height
    }
  })
}

function findCardBelow(geometries: CardGeometry[], target: CardGeometry): CardGeometry | undefined {
  return geometries
    .filter(g => Math.abs(g.left - target.left) < 2 && g.top > target.top)
    .sort((a, b) => a.top - b.top)[0]
}

async function waitForGeometriesSettled(
  host: HTMLElement,
  extraCondition: () => boolean = () => true,
  maxFrames = 180
): Promise<void> {
  const start = performance.now()
  let prev = ''
  let lastSnapshot = '<empty>'
  let lastExtraOk = false
  let stableFrames = 0
  for (let i = 0; i < maxFrames; i++) {
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
    const geometries = cardGeometries(host)
    lastSnapshot =
      geometries.length === 0
        ? '<empty>'
        : geometries.map(g => `${g.id}:${g.left.toFixed(1)},${g.top.toFixed(1)},${g.height.toFixed(1)}`).join('|')
    lastExtraOk = extraCondition()
    if (!lastExtraOk) {
      prev = ''
      stableFrames = 0
      continue
    }
    if (geometries.length === 0) continue
    if (lastSnapshot === prev) {
      stableFrames++
      if (stableFrames >= 3) return
    } else {
      prev = lastSnapshot
      stableFrames = 0
    }
  }
  const elapsedMs = Math.round(performance.now() - start)
  throw new Error(
    `布局几何在 ${maxFrames} 帧（${elapsedMs}ms）内未稳定（stableFrames=${stableFrames}, extraCondition=${String(lastExtraOk)}）；末次快照：${lastSnapshot}`
  )
}

async function openContextMenuAndRename(card: HTMLElement): Promise<void> {
  const rect = card.getBoundingClientRect()
  card.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: rect.left + 20,
      clientY: rect.top + 20
    })
  )

  let renameItem: HTMLElement | null = null
  await waitFor(
    () => {
      renameItem =
        [...document.querySelectorAll<HTMLElement>('web-ui-dropdown-item')].find(
          el => el.textContent?.trim() === '重命名' && Boolean(el.closest('dialog'))
        ) ?? null
      return renameItem !== null
    },
    '右键菜单打开并显示「重命名」',
    180,
    () =>
      `dialogs=${document.querySelectorAll('dialog').length}, items=${document.querySelectorAll('web-ui-dropdown-item').length}`
  )

  await userEvent.click(renameItem!)
}

function assertNoLaneOverlap(geometries: CardGeometry[]): void {
  // 按列（left 坐标四舍五入归组）检查同列卡片间严格保留 GAP 且不重叠
  const lanes = new Map<number, CardGeometry[]>()
  for (const g of geometries) {
    const colKey = Math.round(g.left)
    const list = lanes.get(colKey) ?? []
    list.push(g)
    lanes.set(colKey, list)
  }
  for (const [colKey, cards] of lanes.entries()) {
    const sorted = [...cards].sort((a, b) => a.top - b.top)
    for (let i = 1; i < sorted.length; i++) {
      const above = sorted[i - 1]!
      const below = sorted[i]!
      expect(
        below.top - above.bottom,
        `列 ${colKey} 中 ${above.id} 与 ${below.id} 之间的垂直间距应保持 ${GAP}px 且不重叠`
      ).toBeGreaterThanOrEqual(GAP - 1)
      expect(
        Math.abs(below.top - (above.bottom + GAP)),
        `列 ${colKey} 中 ${above.id} 与 ${below.id} 之间的垂直间距偏差应小于 1px`
      ).toBeLessThan(1.5)
    }
  }
}

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

function mountMasonry(options: {
  resources: Ref<ResourceView[]>
  editingNameKey: Ref<string | null>
  onOpenPreview?: (resource: ResourceView) => void
  onRenameCommit?: (resource: ResourceView, nextTitle: string) => void
}) {
  const host = document.createElement('div')
  host.style.width = '900px'
  host.style.padding = '16px'
  document.body.append(host)
  hosts.push(host)

  const editors = new Map<string, WebUiEditableText | null>()
  const callbacks = new Map<string, NameEditorRef>()
  const editorRef = (id: string): NameEditorRef => {
    let cb = callbacks.get(id)
    if (!cb) {
      cb = element => {
        editors.set(id, element instanceof Element ? (element as WebUiEditableText) : null)
      }
      callbacks.set(id, cb)
    }
    return cb
  }

  const app = createApp({
    render: () =>
      h(GalleryMasonry, {
        resources: options.resources.value,
        cardSize: 'medium',
        selectionMode: false,
        checkedIds: [],
        activeHoverVideoId: null,
        playingAudioId: null,
        audioPlaying: false,
        audioProgress: 0,
        resolveDefaultOpenWith: () => Promise.resolve(''),
        resolveDefaultOpenWithIcon: () => Promise.resolve(null),
        fileManagerIconUrl: null,
        editingNameKey: options.editingNameKey.value,
        editorRef,
        onOpenPreview: (resource: ResourceView) => options.onOpenPreview?.(resource),
        onStartRename: (resource: ResourceView) => {
          options.editingNameKey.value = resource.id
          void nextTick(() => {
            const editor = editors.get(resource.id)
            void selectLitEditor(
              editor,
              () => options.editingNameKey.value === resource.id && editors.get(resource.id) === editor
            )
          })
        },
        onRenameChange: (resource: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>) => {
          const nextTitle = normalizeRenameTitle(event.currentTarget, resource.title)
          if (options.editingNameKey.value === resource.id) {
            options.editingNameKey.value = null
          }
          if (nextTitle !== resource.title) {
            options.resources.value = options.resources.value.map(item =>
              item.id === resource.id ? { ...item, title: nextTitle } : item
            )
            options.onRenameCommit?.(resource, nextTitle)
          }
        },
        onCancelRename: () => {
          options.editingNameKey.value = null
        }
      })
  })
  app.mount(host)
  apps.push(app)
  return { host, editors }
}

describe('GalleryMasonry 卡片内重命名（真实浏览器）', () => {
  it('右键菜单点「重命名」直接在卡片上聚焦并全选，不产生 UI 跳变，点击编辑区不触发预览，Escape 取消并归还焦点', async () => {
    const resources = ref(Array.from({ length: 12 }, (_, i) => makeResource(i)))
    const editingNameKey = ref<string | null>(null)
    const previewOpened: string[] = []

    const { host } = mountMasonry({
      resources,
      editingNameKey,
      onOpenPreview: r => previewOpened.push(r.id)
    })

    await waitForGeometriesSettled(host)

    const beforeGeometries = cardGeometries(host)
    const beforeR0 = beforeGeometries.find(g => g.id === 'r0')!
    expect(beforeR0).toBeDefined()
    assertNoLaneOverlap(beforeGeometries)

    const card0 = host.querySelector<HTMLElement>('[data-gallery-card][data-resource-id="r0"]')!
    await openContextMenuAndRename(card0)

    await waitFor(() => {
      const editor = card0.querySelector<WebUiEditableText>('web-ui-editable-text')
      return editor !== null && document.activeElement === editor
    }, '焦点落到卡片内 web-ui-editable-text')

    const editor = card0.querySelector<WebUiEditableText>('web-ui-editable-text')!
    const textarea = query<HTMLTextAreaElement>(editor.shadowRoot, 'textarea')
    await waitFor(
      () => textarea.selectionStart === 0 && textarea.selectionEnd === '画廊图片 0'.length,
      '编辑态文本已全选',
      180,
      () => `selection=[${textarea.selectionStart},${textarea.selectionEnd}], value=${JSON.stringify(textarea.value)}`
    )

    // 验证进入编辑态零跳变（卡片高度、标题位置与高度偏差 < 1px）
    await waitForGeometriesSettled(host)
    const editingGeometries = cardGeometries(host)
    const editingR0 = editingGeometries.find(g => g.id === 'r0')!
    expect(Math.abs(editingR0.height - beforeR0.height), '进入编辑态卡片高度无跳变').toBeLessThan(1)
    expect(Math.abs(editingR0.titleHeight - beforeR0.titleHeight), '进入编辑态标题高度无跳变').toBeLessThan(1)
    expect(Math.abs(editingR0.titleTop - beforeR0.titleTop), '进入编辑态标题纵坐标无跳变').toBeLessThan(1)
    assertNoLaneOverlap(editingGeometries)

    // 点击编辑区内部不应触发卡片预览
    await userEvent.click(editor)
    expect(previewOpened).toEqual([])

    // 按 Escape 取消重命名，标题恢复且焦点归还到卡片 trigger
    await userEvent.keyboard('{Escape}')
    await waitFor(
      () => editingNameKey.value === null && card0.querySelector('web-ui-editable-text') === null,
      'Escape 退出编辑态',
      180,
      () => `editingNameKey=${String(editingNameKey.value)}`
    )
    const trigger0 = card0.querySelector<HTMLElement>('[data-gallery-card-trigger]')!
    await waitFor(() => document.activeElement === trigger0, '取消重命名后焦点归还卡片 trigger')

    await waitForGeometriesSettled(host)
    const afterCancelGeometries = cardGeometries(host)
    const afterCancelR0 = afterCancelGeometries.find(g => g.id === 'r0')!
    expect(Math.abs(afterCancelR0.height - beforeR0.height), '取消编辑后卡片高度与初始一致').toBeLessThan(1)
    assertNoLaneOverlap(afterCancelGeometries)
  })

  it('卡片标题编辑变长成多行及缩短回单行时，虚拟滚动瀑布流高度实时更新且同列卡片不重叠', async () => {
    const resources = ref(Array.from({ length: 12 }, (_, i) => makeResource(i)))
    const editingNameKey = ref<string | null>(null)
    const committed: string[] = []

    const { host } = mountMasonry({
      resources,
      editingNameKey,
      onRenameCommit: (_r, title) => committed.push(title)
    })

    await waitForGeometriesSettled(host)
    const initialGeometries = cardGeometries(host)
    const initialR0 = initialGeometries.find(g => g.id === 'r0')!
    const belowInitial = findCardBelow(initialGeometries, initialR0)
    expect(belowInitial, '应存在与 r0 同列且位于下方的卡片').toBeDefined()

    // 1. 进入编辑态并输入超长多行标题
    const card0 = host.querySelector<HTMLElement>('[data-gallery-card][data-resource-id="r0"]')!
    await openContextMenuAndRename(card0)
    await waitFor(() => card0.querySelector('web-ui-editable-text') !== null, '进入编辑态')

    const editor = card0.querySelector<WebUiEditableText>('web-ui-editable-text')!
    const textarea = query<HTMLTextAreaElement>(editor.shadowRoot, 'textarea')
    textarea.value = LONG_TITLE
    textarea.dispatchEvent(new Event('input', { bubbles: true, composed: true }))

    await waitForGeometriesSettled(host, () => {
      const curr = cardGeometries(host).find(g => g.id === 'r0')
      return Boolean(curr && curr.height > initialR0.height + 24)
    })

    const expandedGeometries = cardGeometries(host)
    const expandedR0 = expandedGeometries.find(g => g.id === 'r0')!
    const belowExpanded = findCardBelow(expandedGeometries, expandedR0)
    expect(expandedR0.height, '输入多行标题后卡片高度增加').toBeGreaterThan(initialR0.height + 24)
    expect(belowExpanded, '同列仍存在位于 r0 下方的卡片').toBeDefined()
    expect(belowExpanded!.top, '同列紧邻下方卡片随 r0 高度增长下移且不重叠').toBeGreaterThan(belowInitial!.top + 24)
    assertNoLaneOverlap(expandedGeometries)

    // 2. Enter 提交：退出编辑态后展示态高度与编辑态一致，无跳变、无重叠
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
    await waitFor(
      () => editingNameKey.value === null && committed.length === 1 && committed[0] === LONG_TITLE,
      'Enter 提交新标题',
      180,
      () => `editingNameKey=${String(editingNameKey.value)}, committed=${JSON.stringify(committed)}`
    )
    await waitForGeometriesSettled(host)

    const committedGeometries = cardGeometries(host)
    const committedR0 = committedGeometries.find(g => g.id === 'r0')!
    expect(Math.abs(committedR0.height - expandedR0.height), '提交后多行展示态与编辑态高度一致').toBeLessThan(1)
    assertNoLaneOverlap(committedGeometries)

    // 3. 再次编辑并将长标题改回短标题，验证高度回缩且下方卡片正确上移
    editingNameKey.value = 'r0'
    await waitFor(() => card0.querySelector('web-ui-editable-text') !== null, '再次进入编辑态')
    const editor2 = card0.querySelector<WebUiEditableText>('web-ui-editable-text')!
    await selectLitEditor(editor2)
    await waitFor(() => editor2.hasAttribute('editing'), 'editor2 进入编辑态')
    const textarea2 = query<HTMLTextAreaElement>(editor2.shadowRoot, 'textarea')
    textarea2.value = '短标题'
    textarea2.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    textarea2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))

    await waitFor(
      () => editingNameKey.value === null && committed.length === 2,
      '提交短标题',
      180,
      () => `editingNameKey=${String(editingNameKey.value)}, committed=${JSON.stringify(committed)}`
    )
    await waitForGeometriesSettled(host)

    const shrunkGeometries = cardGeometries(host)
    const shrunkR0 = shrunkGeometries.find(g => g.id === 'r0')!
    const belowShrunk = findCardBelow(shrunkGeometries, shrunkR0)
    expect(Math.abs(shrunkR0.height - initialR0.height), '改回短标题后卡片高度恢复单行高度').toBeLessThan(1)
    expect(belowShrunk, '改回短标题后同列下方仍有卡片').toBeDefined()
    expect(Math.abs(belowShrunk!.top - belowInitial!.top), '同列紧邻下方卡片位置恢复到单行时的位置').toBeLessThan(1.5)
    assertNoLaneOverlap(shrunkGeometries)
  })

  it('编辑卡片 A 有未提交草稿时直接右键重命名卡片 B：卡片 A 草稿提交保存，卡片 B 保持编辑态且聚焦全选', async () => {
    const resources = ref(Array.from({ length: 12 }, (_, i) => makeResource(i)))
    const editingNameKey = ref<string | null>(null)
    const committed: { id: string; title: string }[] = []

    const { host } = mountMasonry({
      resources,
      editingNameKey,
      onRenameCommit: (r, title) => committed.push({ id: r.id, title })
    })

    await waitForGeometriesSettled(host)

    const card0 = host.querySelector<HTMLElement>('[data-gallery-card][data-resource-id="r0"]')!
    const card1 = host.querySelector<HTMLElement>('[data-gallery-card][data-resource-id="r1"]')!

    await openContextMenuAndRename(card0)
    await waitFor(() => card0.querySelector('web-ui-editable-text') !== null, '卡片 A 进入编辑态')

    const editor0 = card0.querySelector<WebUiEditableText>('web-ui-editable-text')!
    const textarea0 = query<HTMLTextAreaElement>(editor0.shadowRoot, 'textarea')
    textarea0.value = '卡片 A 草稿新名'
    textarea0.dispatchEvent(new Event('input', { bubbles: true, composed: true }))

    // 不按 Enter，直接对卡片 B 打开右键菜单并点击「重命名」
    await openContextMenuAndRename(card1)

    await waitFor(
      () =>
        editingNameKey.value === 'r1' &&
        committed.some(entry => entry.id === 'r0' && entry.title === '卡片 A 草稿新名'),
      '卡片 A 卸载提交草稿且卡片 B 保持编辑态',
      180,
      () => `editingNameKey=${String(editingNameKey.value)}, committed=${JSON.stringify(committed)}`
    )

    await waitFor(() => {
      const editor1 = card1.querySelector<WebUiEditableText>('web-ui-editable-text')
      return editor1 !== null && document.activeElement === editor1
    }, '焦点落到卡片 B 的 web-ui-editable-text')

    const editor1 = card1.querySelector<WebUiEditableText>('web-ui-editable-text')!
    const textarea1 = query<HTMLTextAreaElement>(editor1.shadowRoot, 'textarea')
    await waitFor(
      () => textarea1.selectionStart === 0 && textarea1.selectionEnd === '画廊图片 1'.length,
      '卡片 B 编辑态文本已全选',
      180,
      () =>
        `selection=[${textarea1.selectionStart},${textarea1.selectionEnd}], value=${JSON.stringify(textarea1.value)}`
    )

    expect(card0.querySelector('web-ui-editable-text')).toBeNull()
    expect(resources.value.find(r => r.id === 'r0')?.title).toBe('卡片 A 草稿新名')
    await waitForGeometriesSettled(host)
    assertNoLaneOverlap(cardGeometries(host))
  })
})
