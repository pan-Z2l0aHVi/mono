import '@/assets/global.css'
import '@greypan/web-ui'

import { describe, expect, it } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import { query } from '@/__tests__/test-utils'

import {
  ResourceKind,
  TagColor
} from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ConfirmDialog from '../components/confirm-dialog/index.vue'
import DetailDrawer from '../components/detail-drawer/index.vue'
import EditTagsDialog from '../components/edit-tags-dialog/index.vue'
import ResourceAdvancedFilterDrawer from '../components/resource-advanced-filter-drawer/index.vue'
import ResourceRow from '../components/resource-row/index.vue'
import GalleryToolbar from '../pages/gallery/-components/gallery-toolbar/index.vue'
import MapResourceDrawer from '../pages/map/-components/map-resource-drawer/index.vue'

const LONG_TITLE =
  '风堇超长无空格资源标题_SUPERCALIFRAGILISTICEXPIALIDOCIOUS_20261213_FINAL_V99_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
const LONG_URL_WITH_TOKEN =
  'https://cdn.example.com/api/stream?file=clip.mp4&acctoken=ZMU4YJRMOTDMOTKXN2ZIZDLJNDAZM2VMOTYZN2VINGEXNWM0YWFHMJUYNJC5NDA2MZU5ZMJLZJE5YTHMYJFKYNWXNZK2OTI4MTQ5'
const LONG_LOCAL_EXT = '/Users/demo/archive/clip.SUPERLONGUNBROKENEXTENSIONNAME0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const LONG_TAG = '超长无空格标签名称_TAG_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_VERYLONGTAGNAME'

async function waitForDialogOpen(el: Element) {
  const panel = query<HTMLDialogElement>(el.shadowRoot, 'dialog')
  for (let frame = 0; !panel.open && frame < 300; frame++) {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  }
  expect(panel.open).toBe(true)
  return panel
}

describe('Interweave 超长可变文本防溢出回归', () => {
  it('ResourceRow 在超长标题、带长 token URL、超长扩展名与超长标签下不产生横向溢出', async () => {
    const host = document.createElement('div')
    host.style.width = '680px'
    document.body.append(host)

    const urlSource = {
      id: 'src-url',
      type: 'url' as const,
      location: LONG_URL_WITH_TOKEN,
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
    const localSource = {
      id: 'src-file',
      type: 'file' as const,
      location: LONG_LOCAL_EXT,
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }

    const resources = [
      {
        id: 'r-url',
        title: LONG_TITLE,
        note: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        sources: [urlSource],
        preferred: urlSource,
        tags: [
          { id: 't1', name: LONG_TAG, color: TagColor.TagColorBlue },
          { id: 't2', name: `${LONG_TAG}_2`, color: TagColor.TagColorPink }
        ],
        tagNames: [LONG_TAG, `${LONG_TAG}_2`],
        available: true,
        kind: ResourceKind.ResourceKindVideo,
        sizeBytes: 1024 * 1024 * 12
      },
      {
        id: 'r-local',
        title: LONG_TITLE,
        note: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        sources: [localSource],
        preferred: localSource,
        tags: [{ id: 't3', name: LONG_TAG, color: TagColor.TagColorAmber }],
        tagNames: [LONG_TAG],
        available: true,
        kind: ResourceKind.ResourceKindFile,
        sizeBytes: 2048
      }
    ]

    const app = createApp({
      render: () =>
        h(
          'div',
          { class: 'grid grid-cols-[minmax(0,1fr)] gap-1 w-full' },
          resources.map((resource, index) =>
            h(ResourceRow, {
              resource,
              index,
              total: resources.length,
              mediaUrl: null,
              thumbnailUrl: null,
              active: false,
              checked: false,
              checkedAbove: false,
              checkedBelow: false,
              selectionMode: false,
              editingNameKey: null,
              editorRef: () => {},
              tabbable: index === 0
            })
          )
        )
    })

    try {
      app.mount(host)
      await nextTick()
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

      const rows = host.querySelectorAll<HTMLElement>('[data-resource-row]')
      expect(rows.length).toBe(2)
      // URL query 中的 acctoken 不得被解析成扩展名渲染到列表行中
      expect(rows[0]!.textContent).not.toContain('ACCTOKEN')

      const hostRect = host.getBoundingClientRect()
      for (const row of rows) {
        const rowRect = row.getBoundingClientRect()
        expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1)
        expect(rowRect.right).toBeLessThanOrEqual(hostRect.right + 1)
      }
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('DetailDrawer / EditTagsDialog / ConfirmDialog 在超长文本下保持容器内截断或换行', async () => {
    const host = document.createElement('div')
    document.body.append(host)

    const source = {
      id: 's1',
      type: 'url' as const,
      location: LONG_URL_WITH_TOKEN,
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
    const resource = {
      id: 'r1',
      title: LONG_TITLE,
      note: LONG_TITLE,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      sources: [source],
      preferred: source,
      tags: [{ id: 't1', name: LONG_TAG, color: TagColor.TagColorBlue }],
      tagNames: [LONG_TAG],
      available: true,
      kind: ResourceKind.ResourceKindWeb,
      sizeBytes: 1024
    }

    const app = createApp({
      render: () =>
        h('div', [
          h(DetailDrawer, {
            open: true,
            mobile: false,
            resource,
            editingNameKey: null,
            editorRef: () => {},
            replacingSourceIds: [],
            resolveDefaultOpenWith: async () => '',
            resolveDefaultOpenWithIcon: async () => null,
            fileManagerIconUrl: null
          }),
          h(EditTagsDialog, {
            open: true,
            target: resource,
            allTagNames: [LONG_TAG],
            tagColors: { [LONG_TAG]: TagColor.TagColorBlue },
            busy: false
          }),
          h(ConfirmDialog, {
            open: true,
            title: `删除「${LONG_TITLE}」`,
            message: `确定要删除「${LONG_TITLE}」(${LONG_URL_WITH_TOKEN}) 吗？`,
            confirmLabel: '删除',
            busy: false,
            danger: true,
            compact: true
          })
        ])
    })

    try {
      app.mount(host)
      await nextTick()
      await waitForDialogOpen(host.querySelector('web-ui-drawer')!)
      const detailRoot = host.querySelector<HTMLElement>('.detail-drawer')!
      expect(detailRoot.scrollWidth).toBeLessThanOrEqual(detailRoot.clientWidth + 1)

      const dialogs = host.querySelectorAll('web-ui-dialog')
      expect(dialogs.length).toBe(2)
      for (const dialog of dialogs) {
        await waitForDialogOpen(dialog)
        const body = query<HTMLElement>(dialog.shadowRoot, '.wui-dialog-body')
        expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1)
      }
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('GalleryToolbar / GalleryAdvancedFilterDrawer / MapResourceDrawer 在超长标签与筛选条件下不横向溢出', async () => {
    const host = document.createElement('div')
    host.style.width = '760px'
    document.body.append(host)

    const app = createApp({
      render: () =>
        h('div', [
          h(GalleryToolbar, {
            selectedKind: 'all',
            searchQuery: LONG_TITLE,
            includeTags: [LONG_TAG],
            excludeTags: [`${LONG_TAG}_EXC`],
            untaggedOnly: false,
            filterSource: 'all',
            selectedFormats: ['superlongformatname0123456789'],
            aiFilter: { resourceIds: ['r1', 'r2'], label: LONG_TAG, description: LONG_TAG },
            sort: 'createdAt',
            sortDirection: 'desc',
            cardSize: 'medium',
            hasActiveFilter: true,
            filterOpen: true,
            searchOpen: false,
            selectionMode: false,
            selectedCount: 0,
            visibleCount: 1,
            allVisibleSelected: false,
            mobile: false,
            canGoBack: false,
            canGoForward: false
          }),
          h(ResourceAdvancedFilterDrawer, {
            open: true,
            mobile: false,
            scope: 'gallery',
            includeTags: [LONG_TAG],
            excludeTags: [],
            tagMatchMode: 'and',
            untaggedOnly: false,
            selectedFormats: ['superlongformatname0123456789'],
            allTagNames: [LONG_TAG],
            tagColors: { [LONG_TAG]: TagColor.TagColorViolet },
            availableFormats: ['superlongformatname0123456789'],
            hasActiveFilter: true
          }),
          h(MapResourceDrawer, {
            open: true,
            mode: { kind: 'tag', tagId: 't1', tagName: LONG_TAG, tagColor: TagColor.TagColorBlue },
            mobile: false,
            loading: false,
            resources: [],
            total: 0,
            cooccurringTags: [
              {
                tag_id: 't2',
                name: LONG_TAG,
                color: TagColor.TagColorCyan,
                resource_count: 12
              }
            ],
            activeResourceId: null
          })
        ])
    })

    try {
      app.mount(host)
      await nextTick()
      const filterPanel = host.querySelector<HTMLElement>('#gallery-filter-panel')!
      expect(filterPanel.scrollWidth).toBeLessThanOrEqual(filterPanel.clientWidth + 1)
      const aiChip = query<HTMLElement>(host, '[data-ai-filter-pill]')
      const hostRect = host.getBoundingClientRect()
      expect(aiChip.getBoundingClientRect().right).toBeLessThanOrEqual(hostRect.right + 1)

      const drawers = host.querySelectorAll('web-ui-drawer')
      expect(drawers.length).toBe(2)
      for (const drawer of drawers) {
        await waitForDialogOpen(drawer)
      }
      const filterDrawerRoot = host.querySelector<HTMLElement>('.filter-drawer')!
      expect(filterDrawerRoot.scrollWidth).toBeLessThanOrEqual(filterDrawerRoot.clientWidth + 1)

      const mapDrawerBody = host.querySelector<HTMLElement>('.map-drawer-body')!
      expect(mapDrawerBody.scrollWidth).toBeLessThanOrEqual(mapDrawerBody.clientWidth + 1)
    } finally {
      app.unmount()
      host.remove()
    }
  })
})
