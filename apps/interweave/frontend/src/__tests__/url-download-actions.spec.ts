import '@greypan/web-ui'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { ResourceKind } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import DetailDrawer from '../components/detail-drawer/index.vue'
import PreviewMoreMenu from '../components/preview-drawer/components/preview-more-menu/index.vue'
import ResourceContextMenuItems from '../components/resource-context-menu-items/index.vue'

function makeSource(overrides: Partial<ResourceSourceView> = {}): ResourceSourceView {
  return {
    id: 'src-1',
    type: 'file',
    location: '/tmp/sample.png',
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: null,
    thumbnailUrl: null,
    metadata: null,
    ...overrides
  }
}

function makeResource(overrides: Partial<ResourceView> = {}): ResourceView {
  const src = overrides.preferred ?? overrides.sources?.[0] ?? makeSource()
  return {
    id: 'res-1',
    title: '示例资源',
    note: '',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: null,
    createdAt: 1700000000,
    updatedAt: 1700000000,
    available: true,
    tags: [],
    tagNames: [],
    sources: [src],
    preferred: src,
    ...overrides
  }
}

function dropdownItemText(el: Element): string {
  return [...el.childNodes]
    .filter(node => node.nodeType === Node.TEXT_NODE)
    .map(node => node.textContent ?? '')
    .join('')
    .trim()
}

function dropdownItemLabels(root: ParentNode): string[] {
  return [...root.querySelectorAll('web-ui-dropdown-item')].map(dropdownItemText)
}

function findDropdownItem(root: ParentNode, label: string): HTMLElement | undefined {
  return [...root.querySelectorAll<HTMLElement>('web-ui-dropdown-item')].find(el => dropdownItemText(el) === label)
}

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
})

function createTrackedHost(): HTMLDivElement {
  const host = document.createElement('div')
  document.body.append(host)
  cleanups.push(() => host.remove())
  return host
}

function mountTracked(host: HTMLElement, render: () => ReturnType<typeof h>) {
  const app = createApp({ render })
  let unmounted = false
  const unmount = () => {
    if (unmounted) return
    unmounted = true
    app.unmount()
  }
  cleanups.push(unmount)
  app.mount(host)
  return { unmount }
}

describe('网络链接资源：隐藏拷贝并展示下载入口', () => {
  const urlSource = makeSource({
    id: 'src-url',
    type: 'url',
    location: 'https://example.com/assets/poster.png'
  })
  const urlResource = makeResource({
    id: 'res-url',
    title: '远端海报',
    sources: [urlSource],
    preferred: urlSource
  })
  const fileSource = makeSource({
    id: 'src-file',
    type: 'file',
    location: '/tmp/local.png'
  })
  const fileResource = makeResource({
    id: 'res-file',
    title: '本地图片',
    sources: [fileSource],
    preferred: fileSource
  })

  it('ResourceContextMenuItems（资源列表与相册卡片右键菜单）：URL 资源隐藏拷贝、展示下载与拷贝链接', async () => {
    const onDownload = vi.fn<(resource: ResourceView) => void>()
    const onCopy = vi.fn<(resource: ResourceView) => void>()
    const host = createTrackedHost()

    const appUrl = mountTracked(host, () =>
      h(ResourceContextMenuItems, {
        resource: urlResource,
        defaultOpenWithName: 'Safari',
        defaultOpenWithIconUrl: null,
        fileManagerIconUrl: null,
        copyShortcutHint: '⌘C',
        onDownload,
        onCopy
      })
    )
    await nextTick()

    const urlLabels = dropdownItemLabels(host)
    expect(urlLabels).not.toContain('拷贝')
    expect(urlLabels).toContain('下载')
    expect(urlLabels).toContain('拷贝链接')
    findDropdownItem(host, '下载')?.click()
    await nextTick()
    expect(onDownload).toHaveBeenCalledExactlyOnceWith(urlResource)
    expect(onCopy).not.toHaveBeenCalled()

    appUrl.unmount()

    const appFile = mountTracked(host, () =>
      h(ResourceContextMenuItems, {
        resource: fileResource,
        defaultOpenWithName: 'Preview',
        defaultOpenWithIconUrl: null,
        fileManagerIconUrl: null,
        copyShortcutHint: '⌘C',
        onDownload,
        onCopy
      })
    )
    await nextTick()

    const fileLabels = dropdownItemLabels(host)
    expect(fileLabels).toContain('拷贝')
    expect(fileLabels).toContain('拷贝文件路径')
    expect(fileLabels).not.toContain('下载')
    appFile.unmount()
  })

  it('PreviewMoreMenu（预览 drawer 更多菜单）：URL 来源隐藏拷贝、展示下载与拷贝链接', async () => {
    const onDownload = vi.fn<(resource: ResourceView) => void>()
    const onCopy = vi.fn<(resource: ResourceView) => void>()
    const host = createTrackedHost()

    const appUrl = mountTracked(host, () =>
      h(PreviewMoreMenu, {
        resource: urlResource,
        source: urlSource,
        defaultOpenWithName: 'Safari',
        defaultOpenWithIconUrl: null,
        onDownload,
        onCopy
      })
    )
    await nextTick()

    const urlLabels = dropdownItemLabels(host)
    expect(urlLabels).not.toContain('拷贝')
    expect(urlLabels).toContain('下载')
    expect(urlLabels).toContain('拷贝链接')
    findDropdownItem(host, '下载')?.click()
    await nextTick()
    expect(onDownload).toHaveBeenCalledExactlyOnceWith(urlResource)

    appUrl.unmount()

    const appFile = mountTracked(host, () =>
      h(PreviewMoreMenu, {
        resource: fileResource,
        source: fileSource,
        defaultOpenWithName: 'Preview',
        defaultOpenWithIconUrl: null,
        onDownload,
        onCopy
      })
    )
    await nextTick()

    const fileLabels = dropdownItemLabels(host)
    expect(fileLabels).toContain('拷贝')
    expect(fileLabels).toContain('拷贝文件路径')
    expect(fileLabels).not.toContain('下载')
    appFile.unmount()

    const unavailableUrlSource = makeSource({
      id: 'src-url-dead',
      type: 'url',
      location: 'https://example.com/assets/dead.png',
      available: false
    })
    const unavailableUrlResource = makeResource({
      id: 'res-url-dead',
      title: '失效链接',
      available: false,
      sources: [unavailableUrlSource],
      preferred: unavailableUrlSource
    })
    const appDead = mountTracked(host, () =>
      h(PreviewMoreMenu, {
        resource: unavailableUrlResource,
        source: unavailableUrlSource,
        defaultOpenWithName: 'Safari',
        defaultOpenWithIconUrl: null,
        onDownload,
        onCopy
      })
    )
    await nextTick()

    const deadLabels = dropdownItemLabels(host)
    expect(deadLabels).not.toContain('下载')
    expect(deadLabels).not.toContain('拷贝')
    expect(deadLabels).toContain('拷贝链接')
    appDead.unmount()
  })

  it('DetailDrawer（详情 action button）：URL 资源将拷贝按钮替换为下载按钮，本地文件保持拷贝', async () => {
    const onDownload = vi.fn<(resource: ResourceView) => void>()
    const onCopy = vi.fn<(resource: ResourceView) => void>()
    const host = createTrackedHost()

    const appUrl = mountTracked(host, () =>
      h(DetailDrawer, {
        open: true,
        resource: urlResource,
        mobile: false,
        editingNameKey: null,
        editorRef: () => {},
        replacingSourceIds: [],
        resolveDefaultOpenWith: async () => 'Safari',
        resolveDefaultOpenWithIcon: async () => null,
        fileManagerIconUrl: null,
        onDownload,
        onCopy
      })
    )
    await nextTick()

    const urlQuickButtons = [...host.querySelectorAll<HTMLButtonElement>('.detail-quick button')]
    const urlButtonLabels = urlQuickButtons.map(btn => btn.textContent?.trim())
    expect(urlButtonLabels).toEqual(['预览', '打开', '下载'])
    urlQuickButtons[2]?.click()
    await nextTick()
    expect(onDownload).toHaveBeenCalledExactlyOnceWith(urlResource)
    expect(onCopy).not.toHaveBeenCalled()

    appUrl.unmount()

    const appFile = mountTracked(host, () =>
      h(DetailDrawer, {
        open: true,
        resource: fileResource,
        mobile: false,
        editingNameKey: null,
        editorRef: () => {},
        replacingSourceIds: [],
        resolveDefaultOpenWith: async () => 'Preview',
        resolveDefaultOpenWithIcon: async () => null,
        fileManagerIconUrl: null,
        onDownload,
        onCopy
      })
    )
    await nextTick()

    const fileQuickButtons = [...host.querySelectorAll<HTMLButtonElement>('.detail-quick button')]
    const fileButtonLabels = fileQuickButtons.map(btn => btn.textContent?.trim())
    expect(fileButtonLabels).toEqual(['预览', '打开', '拷贝'])
    fileQuickButtons[2]?.click()
    await nextTick()
    expect(onCopy).toHaveBeenCalledExactlyOnceWith(fileResource)

    appFile.unmount()
  })
})
