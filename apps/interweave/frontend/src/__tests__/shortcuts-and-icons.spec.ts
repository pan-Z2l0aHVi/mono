import '@greypan/web-ui'

import { akarIconsPause, akarIconsPlay } from '@greypan/icons/akar-icons'
import { cooliconsHash } from '@greypan/icons/coolicons'
import { lucideGalleryHorizontalEnd, lucideTagCog } from '@greypan/icons/lucide'
import { pepiconsPopHashCircle } from '@greypan/icons/pepicons-pop'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import WindowsMenuItems from '@/app/components/app-layout/components/windows-title-bar/components/windows-menu-items/index.vue'
import DetailDrawer from '@/components/detail-drawer/index.vue'
import QueueResourceItem from '@/components/queue-resource-item/index.vue'
import ResourceContextMenuItems from '@/components/resource-context-menu-items/index.vue'
import ResourceRow from '@/components/resource-row/index.vue'
import TagPill from '@/components/tag-pill/index.vue'
import GalleryCard from '@/pages/gallery/-components/gallery-masonry/components/gallery-card/index.vue'
import GalleryToolbar from '@/pages/gallery/-components/gallery-toolbar/index.vue'
import MapHeader from '@/pages/map/-components/map-header/index.vue'
import { formatPlatformAccelerator } from '@/services/runtime'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import {
  ResourceKind,
  TagColor
} from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { MenuItem } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/menu'

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  delete (window as Window & { _wails?: unknown })._wails
})

function mountTracked(render: () => ReturnType<typeof h>) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render })
  app.mount(host)
  cleanups.push(() => {
    app.unmount()
    host.remove()
  })
  return host
}

function makeResource(overrides: Partial<ResourceView> = {}): ResourceView {
  const source: ResourceSourceView = {
    id: 'src-1',
    type: 'file',
    location: '/tmp/sample.png',
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: null,
    thumbnailUrl: null,
    metadata: null
  }
  return {
    id: 'res-1',
    title: '示例资源',
    note: '',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 1024,
    createdAt: 1700000000,
    updatedAt: 1700000000,
    available: true,
    tags: [],
    tagNames: [],
    sources: [source],
    preferred: source,
    ...overrides
  }
}

describe('跨平台快捷键格式化与菜单展示', () => {
  it('formatPlatformAccelerator 按平台输出 macOS 符号与 Windows/Linux 组合键', () => {
    expect(formatPlatformAccelerator('CmdOrCtrl+C', true)).toBe('⌘C')
    expect(formatPlatformAccelerator('CmdOrCtrl+Shift+V', true)).toBe('⇧⌘V')
    expect(formatPlatformAccelerator('Ctrl+Cmd+F', true)).toBe('⌃⌘F')
    expect(formatPlatformAccelerator('CmdOrCtrl+plus', true)).toBe('⌘+')
    expect(formatPlatformAccelerator('backspace', true)).toBe('⌫')

    expect(formatPlatformAccelerator('CmdOrCtrl+C', false)).toBe('Ctrl+C')
    expect(formatPlatformAccelerator('CmdOrCtrl+Shift+V', false)).toBe('Ctrl+Shift+V')
    expect(formatPlatformAccelerator('CmdOrCtrl+plus', false)).toBe('Ctrl++')
    expect(formatPlatformAccelerator('backspace', false)).toBe('Backspace')
    expect(formatPlatformAccelerator('F5', false)).toBe('F5')
  })

  it('ResourceContextMenuItems 仅在传入有效快捷键时渲染提示，未绑定快捷键的场景不展示假提示', async () => {
    const resource = makeResource()
    const withShortcut = mountTracked(() =>
      h(ResourceContextMenuItems, {
        resource,
        defaultOpenWithName: 'Preview',
        defaultOpenWithIconUrl: null,
        fileManagerIconUrl: null,
        copyShortcutHint: '⌘C'
      })
    )
    await nextTick()
    expect(withShortcut.querySelector('[data-menu-shortcut]')?.textContent?.trim()).toBe('⌘C')

    const withoutShortcut = mountTracked(() =>
      h(ResourceContextMenuItems, {
        resource,
        defaultOpenWithName: 'Preview',
        defaultOpenWithIconUrl: null,
        fileManagerIconUrl: null
      })
    )
    await nextTick()
    expect(withoutShortcut.querySelector('[data-menu-shortcut]')).toBeNull()
  })

  it('WindowsMenuItems 按当前运行平台自动展示菜单快捷键', async () => {
    ;(window as Window & { _wails?: { environment: { OS: string; Arch: string } } })._wails = {
      environment: { OS: 'darwin', Arch: 'arm64' }
    }
    const items = [MenuItem.createFrom({ label: '复制', accelerator: 'CmdOrCtrl+C' })]
    const macHost = mountTracked(() => h(WindowsMenuItems, { items }))
    await nextTick()
    expect(macHost.querySelector('[data-menu-shortcut]')?.textContent?.trim()).toBe('⌘C')
    ;(window as Window & { _wails?: { environment: { OS: string; Arch: string } } })._wails = {
      environment: { OS: 'windows', Arch: 'amd64' }
    }
    const winHost = mountTracked(() => h(WindowsMenuItems, { items }))
    await nextTick()
    expect(winHost.querySelector('[data-menu-shortcut]')?.textContent?.trim()).toBe('Ctrl+C')
  })
})

describe('实时下载进度展示（ResourceRow 与 GalleryCard）', () => {
  it('ResourceRow 在下载进行中于标签区右侧渲染 pie 进度，未知总大小时降级 spinner，空闲时不渲染', async () => {
    const resource = makeResource({
      tags: [{ id: 't1', name: '设计', color: TagColor.TagColorBlue }],
      tagNames: ['设计']
    })
    const activeHost = mountTracked(() =>
      h(ResourceRow, {
        resource,
        index: 0,
        total: 1,
        mediaUrl: null,
        active: false,
        checked: false,
        checkedAbove: false,
        checkedBelow: false,
        selectionMode: false,
        editingNameKey: null,
        tabbable: true,
        editorRef: () => {},
        downloadProgress: { bytesWritten: 420, totalBytes: 1000, percent: 42 }
      })
    )
    await nextTick()
    const progressEl = activeHost.querySelector('[data-resource-download-progress]') as
      | (HTMLElement & { variant?: string; value?: number })
      | null
    expect(progressEl).not.toBeNull()
    expect(progressEl?.tagName.toLowerCase()).toBe('web-ui-progress-circle')
    expect(progressEl?.getAttribute('variant')).toBe('pie')
    expect(progressEl?.textContent).toContain('42%')

    // 确认进度位于标签区域之后（最右侧）
    const tagChip = [...activeHost.querySelectorAll('span')].find(el => el.textContent?.trim() === '设计') ?? null
    expect(tagChip).not.toBeNull()
    expect(
      Boolean(tagChip && progressEl && tagChip.compareDocumentPosition(progressEl) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true)

    // 未知总大小（percent: null）降级为 spinner 且容器不是 div（避免受不可用行 [&>div]:opacity-60 影响）
    const indeterminateHost = mountTracked(() =>
      h(ResourceRow, {
        resource,
        index: 0,
        total: 1,
        mediaUrl: null,
        active: false,
        checked: false,
        checkedAbove: false,
        checkedBelow: false,
        selectionMode: false,
        editingNameKey: null,
        tabbable: true,
        editorRef: () => {},
        downloadProgress: { bytesWritten: 128, totalBytes: -1, percent: null }
      })
    )
    await nextTick()
    const indeterminateEl = indeterminateHost.querySelector('[data-resource-download-progress]')
    expect(indeterminateEl?.tagName.toLowerCase()).toBe('span')
    expect(indeterminateEl?.getAttribute('role')).toBe('progressbar')
    expect(indeterminateEl?.querySelector('web-ui-spinner')).not.toBeNull()

    const idleHost = mountTracked(() =>
      h(ResourceRow, {
        resource,
        index: 0,
        total: 1,
        mediaUrl: null,
        active: false,
        checked: false,
        checkedAbove: false,
        checkedBelow: false,
        selectionMode: false,
        editingNameKey: null,
        tabbable: true,
        editorRef: () => {},
        downloadProgress: null
      })
    )
    await nextTick()
    expect(idleHost.querySelector('[data-resource-download-progress]')).toBeNull()
  })

  it('GalleryCard 居中毛玻璃下载遮罩支持多尺寸档位、音频封面内挂载与未知总大小 spinner 降级', async () => {
    const resource = makeResource()
    const activeHost = mountTracked(() =>
      h(GalleryCard, {
        resource,
        cardSize: 'medium',
        selectionMode: false,
        checked: false,
        hoverVideoActive: false,
        isScrolling: false,
        audioActive: false,
        audioPlaying: false,
        audioProgress: 0,
        downloadProgress: { bytesWritten: 680, totalBytes: 1000, percent: 68 }
      })
    )
    await nextTick()
    const regularOverlay = activeHost.querySelector('[data-gallery-download-progress]')
    expect(regularOverlay?.getAttribute('data-download-variant')).toBe('regular')
    expect(regularOverlay?.textContent).toContain('68%')
    expect(regularOverlay?.querySelector('web-ui-progress-circle[variant="pie"]')).not.toBeNull()

    // 矮宽封面（5:1 横幅 -> hintHeight < 84）降级为 pill
    const bannerResource = makeResource({
      id: 'res-banner',
      preferred: {
        ...resource.preferred!,
        width: 1200,
        height: 240
      }
    })
    const pillHost = mountTracked(() =>
      h(GalleryCard, {
        resource: bannerResource,
        cardSize: 'medium',
        selectionMode: false,
        checked: false,
        hoverVideoActive: false,
        isScrolling: false,
        audioActive: false,
        audioPlaying: false,
        audioProgress: 0,
        downloadProgress: { bytesWritten: 500, totalBytes: 1000, percent: 50 }
      })
    )
    await nextTick()
    expect(pillHost.querySelector('[data-gallery-download-progress]')?.getAttribute('data-download-variant')).toBe(
      'pill'
    )

    // 音频 2:1 卡片：遮罩统一挂载在整张卡片封面层内居中，small 档位使用 compact
    const audioResource = makeResource({
      id: 'res-audio',
      kind: ResourceKind.ResourceKindAudio
    })
    const audioHost = mountTracked(() =>
      h(GalleryCard, {
        resource: audioResource,
        cardSize: 'small',
        selectionMode: false,
        checked: false,
        hoverVideoActive: false,
        isScrolling: false,
        audioActive: false,
        audioPlaying: false,
        audioProgress: 0,
        downloadProgress: { bytesWritten: 120, totalBytes: -1, percent: null }
      })
    )
    await nextTick()
    const audioCover = audioHost.querySelector('[data-gallery-audio-cover]')
    expect(audioCover?.querySelector('[data-gallery-download-progress]')).toBeNull()
    const audioOverlay = audioHost.querySelector('[data-gallery-card-cover] [data-gallery-download-progress]')
    expect(audioOverlay).not.toBeNull()
    expect(audioOverlay?.getAttribute('data-download-variant')).toBe('compact')
    expect(audioOverlay?.getAttribute('role')).toBe('progressbar')
    expect(audioOverlay?.querySelector('web-ui-spinner')).not.toBeNull()

    const idleHost = mountTracked(() =>
      h(GalleryCard, {
        resource,
        cardSize: 'medium',
        selectionMode: false,
        checked: false,
        hoverVideoActive: false,
        isScrolling: false,
        audioActive: false,
        audioPlaying: false,
        audioProgress: 0,
        downloadProgress: null
      })
    )
    await nextTick()
    expect(idleHost.querySelector('[data-gallery-download-progress]')).toBeNull()
  })
})

describe('图谱页与相册页 Header 图标更新', () => {
  it('MapHeader 公转切换按钮在运动态使用 akar-icons:pause，静止态使用 akar-icons:play', async () => {
    const movingHost = mountTracked(() =>
      h(MapHeader, {
        candidates: [],
        canGoBack: false,
        canGoForward: false,
        motionEnabled: true,
        mobile: false
      })
    )
    await nextTick()
    const pauseIcon = movingHost.querySelector('[data-testid="map-motion-toggle-btn"] web-ui-icon') as
      | (HTMLElement & { icon?: unknown })
      | null
    expect(pauseIcon?.icon).toEqual(akarIconsPause)

    const pausedHost = mountTracked(() =>
      h(MapHeader, {
        candidates: [],
        canGoBack: false,
        canGoForward: false,
        motionEnabled: false,
        mobile: false
      })
    )
    await nextTick()
    const playIcon = pausedHost.querySelector('[data-testid="map-motion-toggle-btn"] web-ui-icon') as
      | (HTMLElement & { icon?: unknown })
      | null
    expect(playIcon?.icon).toEqual(akarIconsPlay)
  })

  it('GalleryToolbar 视图大小按钮使用 lucide:gallery-horizontal-end 图标', async () => {
    const host = mountTracked(() =>
      h(GalleryToolbar, {
        selectedKind: 'all',
        searchQuery: '',
        includeTags: [],
        excludeTags: [],
        untaggedOnly: false,
        filterSource: 'all',
        selectedFormats: [],
        sort: 'createdAt',
        sortDirection: 'desc',
        cardSize: 'medium',
        hasActiveFilter: false,
        filterOpen: true,
        searchOpen: false,
        selectionMode: false,
        selectedCount: 0,
        visibleCount: 0,
        allVisibleSelected: false,
        mobile: false,
        canGoBack: false,
        canGoForward: false
      })
    )
    await nextTick()
    const sizeIcon = host.querySelector('web-ui-select[aria-label="卡片宽度"] web-ui-icon') as
      | (HTMLElement & { icon?: unknown })
      | null
    expect(sizeIcon?.icon).toEqual(lucideGalleryHorizontalEnd)
  })

  it('队列与右键菜单编辑标签入口保留 pepicons-pop:hash-circle，详情抽屉编辑标签无前缀图标，标签前缀 # 保持 coolicons:hash 不变', async () => {
    const sampleSource: ResourceSourceView = {
      id: 'src-tag-icon',
      type: 'url',
      location: 'https://example.com',
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
    const sampleResource: ResourceView = {
      id: 'res-tag-icon',
      title: '示例资源',
      note: '',
      kind: ResourceKind.ResourceKindWeb,
      sizeBytes: null,
      available: true,
      createdAt: 1704067200,
      updatedAt: 1704067200,
      tags: [{ id: 'tag-1', name: '设计', color: TagColor.TagColorBlue }],
      tagNames: ['设计'],
      sources: [sampleSource],
      preferred: sampleSource
    }

    const queueHost = mountTracked(() =>
      h(QueueResourceItem, {
        title: 'archive.apache.org',
        location: 'https://archive.apache.org/dist/tomcat/tomcat-10/v10.1.34/bin/apache-tomcat-10.1.34.zip',
        sourceKind: 'url',
        resourceKind: ResourceKind.ResourceKindArchive,
        source: sampleSource,
        editable: true
      })
    )
    const menuHost = mountTracked(() =>
      h(ResourceContextMenuItems, {
        resource: sampleResource,
        tagsTestId: 'ctx-edit-tags',
        defaultOpenWithName: null,
        defaultOpenWithIconUrl: null,
        fileManagerIconUrl: null
      })
    )
    const drawerHost = mountTracked(() =>
      h(DetailDrawer, {
        open: true,
        resource: sampleResource,
        mobile: false,
        editingNameKey: null,
        editorRef: () => {},
        replacingSourceIds: [],
        resolveDefaultOpenWith: async () => '',
        resolveDefaultOpenWithIcon: async () => '',
        fileManagerIconUrl: null
      })
    )
    const pillHost = mountTracked(() =>
      h(TagPill, {
        label: '设计',
        color: TagColor.TagColorBlue,
        hash: true
      })
    )

    await nextTick()

    const queueIcon = queueHost.querySelector('web-ui-button[aria-label="编辑标签"] web-ui-icon') as
      | (HTMLElement & { icon?: unknown })
      | null
    const menuIcon = menuHost.querySelector('[data-testid="ctx-edit-tags"] web-ui-icon') as
      | (HTMLElement & { icon?: unknown })
      | null
    const drawerButton = drawerHost.querySelector<HTMLElement>('web-ui-button[aria-label="编辑标签"]')
    const drawerIcon = drawerButton?.querySelector('web-ui-icon') ?? null
    const pillIcon = pillHost.querySelector('web-ui-icon') as (HTMLElement & { icon?: unknown }) | null

    expect(queueIcon?.icon).toEqual(pepiconsPopHashCircle)
    expect(menuIcon?.icon).toEqual(lucideTagCog)
    expect(drawerIcon).toBeNull()
    expect(drawerButton?.textContent?.trim()).toBe('编辑')
    expect(pillIcon?.icon).toEqual(cooliconsHash)
  })
})
