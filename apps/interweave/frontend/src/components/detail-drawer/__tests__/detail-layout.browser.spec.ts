import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiButton } from '@greypan/web-ui'
import { describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import { query } from '@/__tests__/test-utils'

import {
  ResourceKind,
  TagColor
} from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import DetailDrawer from '../index.vue'

interface MountOptions {
  sourceType: 'file' | 'url'
  location: string
  available: boolean
  kind: ResourceKind
  title: string
  sizeBytes: number | null
  note?: string
  tagCount?: number
}

async function mountDetailDrawer(options: MountOptions) {
  const host = document.createElement('div')
  document.body.append(host)
  const source = {
    id: `s-${options.sourceType}-${options.available ? 'ok' : 'missing'}`,
    type: options.sourceType,
    location: options.location,
    available: options.available,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: null,
    thumbnailUrl: null,
    metadata: null
  }
  const tags = Array.from({ length: options.tagCount ?? 0 }, (_, index) => ({
    id: `t-${index}`,
    name: `标签${index}`,
    color: TagColor.TagColorBlue
  }))
  const app = createApp({
    render: () =>
      h(DetailDrawer, {
        open: true,
        mobile: false,
        editingNameKey: null,
        editorRef: () => () => {},
        replacingSourceIds: [],
        resolveDefaultOpenWith: async () => '',
        resolveDefaultOpenWithIcon: () => Promise.resolve(null),
        fileManagerIconUrl: null,
        resource: {
          id: `r-${options.sourceType}-${options.available ? 'ok' : 'missing'}`,
          title: options.title,
          note: options.note ?? '',
          createdAt: 0,
          updatedAt: 0,
          sources: [source],
          preferred: source,
          tags,
          tagNames: tags.map(tag => tag.name),
          available: options.available,
          kind: options.kind,
          sizeBytes: options.sizeBytes
        }
      })
  })
  app.mount(host)
  await nextTick()
  const drawer = host.querySelector('web-ui-drawer')!
  const panel = query<HTMLDialogElement>(drawer.shadowRoot, 'dialog')
  for (let frame = 0; !panel.open && frame < 300; frame++)
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  expect(panel.open).toBe(true)

  return {
    host,
    cleanup: () => {
      app.unmount()
      host.remove()
    }
  }
}

describe('资源详情抽屉', () => {
  it('无标签时编辑按钮位于标签标题行右侧，主要操作使用三列等宽网格', async () => {
    const { host, cleanup } = await mountDetailDrawer({
      sourceType: 'file',
      location: '/tmp/example.png',
      available: true,
      kind: ResourceKind.ResourceKindImage,
      title: '图片',
      sizeBytes: 1024
    })
    try {
      const caption = [...host.querySelectorAll('p')].find(element => element.textContent?.trim() === '标签')!
      const empty = [...host.querySelectorAll('span')].find(element => element.textContent === '暂未添加标签')!
      const edit = host.querySelector<WebUiButton>('web-ui-button[aria-label="编辑标签"]')!
      const captionRect = caption.getBoundingClientRect()
      const emptyRect = empty.getBoundingClientRect()
      const editRect = edit.getBoundingClientRect()
      expect(emptyRect.width).toBeGreaterThan(0)
      expect(editRect.left).toBeGreaterThan(captionRect.right)
      expect(Math.abs((captionRect.top + captionRect.bottom - editRect.top - editRect.bottom) / 2)).toBeLessThan(3)
      expect(emptyRect.top).toBeGreaterThan(editRect.bottom - 1)
      const preview = [...host.querySelectorAll('button')].find(element => element.textContent?.includes('预览'))!
      const open = host.querySelector<HTMLElement>('web-ui-dropdown button[slot="trigger"]')!
      expect(open.getBoundingClientRect().left).toBeGreaterThan(preview.getBoundingClientRect().right)
      const quickBar = host.querySelector<HTMLElement>('.detail-quick')!
      expect(getComputedStyle(quickBar).display).toBe('grid')
      const copy = [...host.querySelectorAll('button')].find(element => element.textContent?.includes('拷贝'))!
      const previewRect = preview.getBoundingClientRect()
      const openRect = open.getBoundingClientRect()
      const copyRect = copy.getBoundingClientRect()
      expect(Math.abs(openRect.width - previewRect.width)).toBeLessThanOrEqual(1)
      expect(Math.abs(copyRect.width - previewRect.width)).toBeLessThanOrEqual(1)
      const gap1 = openRect.left - previewRect.right
      const gap2 = copyRect.left - openRect.right
      expect(Math.abs(gap1 - gap2)).toBeLessThanOrEqual(1)
      const drawer = host.querySelector<HTMLElement>('web-ui-drawer')!
      const headerSlot = drawer.querySelector<HTMLElement>('[slot="header"]')!
      expect(headerSlot.textContent?.trim()).toBe('资源详情')
      const drawerHeader = query<HTMLElement>(drawer.shadowRoot, '.wui-drawer-header')
      const drawerContent = query<HTMLElement>(drawer.shadowRoot, '.wui-drawer-content')
      expect(drawerHeader.hidden).toBe(false)
      expect(drawerHeader.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        drawerContent.getBoundingClientRect().top + 1
      )
      const deleteGroup = host.querySelector<HTMLElement>('.detail-delete')!
      expect(getComputedStyle(deleteGroup).overflow).not.toBe('hidden')
    } finally {
      cleanup()
    }
  })

  it('网络链接三按钮（预览/打开/下载）与不可用单按钮均按三列等宽网格排布', async () => {
    const webCase = await mountDetailDrawer({
      sourceType: 'url',
      location: 'https://example.com',
      available: true,
      kind: ResourceKind.ResourceKindWeb,
      title: '网页',
      sizeBytes: null
    })
    try {
      const quickBar = webCase.host.querySelector<HTMLElement>('.detail-quick')!
      const preview = [...webCase.host.querySelectorAll('button')].find(element =>
        element.textContent?.includes('预览')
      )!
      const open = webCase.host.querySelector<HTMLElement>('web-ui-dropdown button[slot="trigger"]')!
      const download = [...webCase.host.querySelectorAll('button')].find(element =>
        element.textContent?.includes('下载')
      )!

      const barRect = quickBar.getBoundingClientRect()
      const previewRect = preview.getBoundingClientRect()
      const openRect = open.getBoundingClientRect()
      const downloadRect = download.getBoundingClientRect()

      expect(Math.abs(openRect.width - previewRect.width)).toBeLessThanOrEqual(1)
      expect(Math.abs(downloadRect.width - previewRect.width)).toBeLessThanOrEqual(1)
      expect(Math.abs(previewRect.left - barRect.left)).toBeLessThanOrEqual(1)
      expect(Math.abs(downloadRect.right - barRect.right)).toBeLessThanOrEqual(1)
    } finally {
      webCase.cleanup()
    }

    const unavailableCase = await mountDetailDrawer({
      sourceType: 'file',
      location: '/tmp/missing.png',
      available: false,
      kind: ResourceKind.ResourceKindImage,
      title: '失效图片',
      sizeBytes: null
    })
    try {
      const quickBar = unavailableCase.host.querySelector<HTMLElement>('.detail-quick')!
      const actionButton = quickBar.querySelector<HTMLButtonElement>('.detail-quick-button')!
      const barRect = quickBar.getBoundingClientRect()
      const btnRect = actionButton.getBoundingClientRect()

      expect(Math.abs(btnRect.width - (barRect.width - 20) / 3)).toBeLessThanOrEqual(1)
      expect(Math.abs(btnRect.left - barRect.left)).toBeLessThanOrEqual(1)
    } finally {
      unavailableCase.cleanup()
    }
  })

  it('直链网络图片展示 4 个快捷操作按钮：前 3 个占第 1 行，第 4 个换行与首列等宽', async () => {
    const mediaUrlCase = await mountDetailDrawer({
      sourceType: 'url',
      location: 'https://example.com/poster.png',
      available: true,
      kind: ResourceKind.ResourceKindImage,
      title: '远端海报',
      sizeBytes: null
    })
    try {
      const quickBar = mediaUrlCase.host.querySelector<HTMLElement>('.detail-quick')!
      expect(getComputedStyle(quickBar).display).toBe('grid')

      const preview = [...mediaUrlCase.host.querySelectorAll('button')].find(element =>
        element.textContent?.includes('预览')
      )!
      const open = mediaUrlCase.host.querySelector<HTMLElement>('web-ui-dropdown button[slot="trigger"]')!
      const download = [...mediaUrlCase.host.querySelectorAll('button')].find(
        element => element.textContent?.trim() === '下载'
      )!
      const convert = [...mediaUrlCase.host.querySelectorAll('button')].find(
        element => element.textContent?.trim() === '转本地'
      )!
      expect(convert).toBeTruthy()

      const barRect = quickBar.getBoundingClientRect()
      const previewRect = preview.getBoundingClientRect()
      const openRect = open.getBoundingClientRect()
      const downloadRect = download.getBoundingClientRect()
      const convertRect = convert.getBoundingClientRect()

      // 第 1 行 3 个按钮同行等宽且贴合左右边界
      expect(Math.abs(openRect.top - previewRect.top)).toBeLessThanOrEqual(1)
      expect(Math.abs(downloadRect.top - previewRect.top)).toBeLessThanOrEqual(1)
      expect(Math.abs(openRect.width - previewRect.width)).toBeLessThanOrEqual(1)
      expect(Math.abs(downloadRect.width - previewRect.width)).toBeLessThanOrEqual(1)
      expect(Math.abs(previewRect.left - barRect.left)).toBeLessThanOrEqual(1)
      expect(Math.abs(downloadRect.right - barRect.right)).toBeLessThanOrEqual(1)

      // 第 4 个按钮换至第 2 行，位于第 1 行下方且与首列等宽
      expect(convertRect.top).toBeGreaterThan(previewRect.bottom)
      expect(Math.abs(convertRect.left - barRect.left)).toBeLessThanOrEqual(1)
      expect(Math.abs(convertRect.width - previewRect.width)).toBeLessThanOrEqual(1)
    } finally {
      mediaUrlCase.cleanup()
    }
  })

  it('「更换资源」位于来源标题行右侧，与「标签-编辑」同一风格且无前缀图标', async () => {
    const { host, cleanup } = await mountDetailDrawer({
      sourceType: 'file',
      location: '/tmp/example.png',
      available: true,
      kind: ResourceKind.ResourceKindImage,
      title: '图片',
      sizeBytes: 1024
    })
    try {
      const replace = host.querySelector<WebUiButton>('.detail-replace-source')!
      const editTags = host.querySelector<WebUiButton>('web-ui-button[aria-label="编辑标签"]')!
      const sourceCaption = [...host.querySelectorAll('p')].find(element => element.textContent?.trim() === '来源')!
      const tagCaption = [...host.querySelectorAll('p')].find(element => element.textContent?.trim() === '标签')!

      expect(replace.textContent?.trim()).toBe('更换资源')
      expect(replace.querySelector('web-ui-icon')).toBeNull()
      expect(replace.parentElement).toBe(sourceCaption.parentElement)
      expect(editTags.parentElement).toBe(tagCaption.parentElement)
      expect(host.querySelector('.detail-source .detail-replace-source')).toBeNull()
      expect(host.querySelectorAll('.detail-replace-source')).toHaveLength(1)

      const replaceRect = replace.getBoundingClientRect()
      const editRect = editTags.getBoundingClientRect()
      const sourceRowRect = sourceCaption.parentElement!.getBoundingClientRect()
      const tagRowRect = tagCaption.parentElement!.getBoundingClientRect()
      expect(editTags.querySelector('web-ui-icon')).toBeNull()
      expect(Math.abs(replaceRect.right - editRect.right)).toBeLessThanOrEqual(1)
      expect(
        Math.abs(replaceRect.right - sourceRowRect.right - (editRect.right - tagRowRect.right))
      ).toBeLessThanOrEqual(1)
      expect(
        Math.abs((sourceRowRect.top + sourceRowRect.bottom - replaceRect.top - replaceRect.bottom) / 2)
      ).toBeLessThan(3)
      expect(Math.abs((tagRowRect.top + tagRowRect.bottom - editRect.top - editRect.bottom) / 2)).toBeLessThan(3)
      expect(Math.abs(replaceRect.height - editRect.height)).toBeLessThanOrEqual(1)
    } finally {
      cleanup()
    }
  })

  it('抽屉滚动到底部时底部留白与左右内边距一致', async () => {
    const { host, cleanup } = await mountDetailDrawer({
      sourceType: 'file',
      location: '/tmp/example.png',
      available: true,
      kind: ResourceKind.ResourceKindImage,
      title: '图片',
      sizeBytes: 1024,
      note: Array.from({ length: 20 }, (_, index) => `第 ${index + 1} 行备注内容`).join('\n'),
      tagCount: 40
    })
    try {
      const drawer = host.querySelector('web-ui-drawer')!
      const panel = query<HTMLDialogElement>(drawer.shadowRoot, 'dialog')
      const content = query<HTMLElement>(drawer.shadowRoot, '.wui-drawer-content')
      await vi.waitFor(() => {
        const panelRect = panel.getBoundingClientRect()
        const contentRect = content.getBoundingClientRect()
        expect(Math.abs(contentRect.left - panelRect.left)).toBeLessThanOrEqual(1)
        expect(Math.abs(contentRect.right - panelRect.right)).toBeLessThanOrEqual(1)
      })
      expect(content.scrollHeight).toBeGreaterThan(content.clientHeight)

      content.scrollTop = content.scrollHeight
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

      const panelRect = panel.getBoundingClientRect()
      const deleteRect = host.querySelector<HTMLElement>('.detail-delete')!.getBoundingClientRect()
      const sideGap = deleteRect.left - panelRect.left
      const bottomGap = panelRect.bottom - deleteRect.bottom
      expect(bottomGap).toBeGreaterThan(0)
      expect(Math.abs(bottomGap - sideGap)).toBeLessThanOrEqual(1)
    } finally {
      cleanup()
    }
  })

  it('备注输入框隐藏焦点环时仍保留可见光标颜色', async () => {
    const previousAccent = document.documentElement.style.getPropertyValue('--wui-color-accent')
    let mounted: Awaited<ReturnType<typeof mountDetailDrawer>> | undefined
    try {
      document.documentElement.style.setProperty('--wui-color-accent', 'rgb(18, 52, 86)')
      mounted = await mountDetailDrawer({
        sourceType: 'file',
        location: '/tmp/example.png',
        available: true,
        kind: ResourceKind.ResourceKindImage,
        title: '图片',
        sizeBytes: 1024
      })
      const noteHost = mounted.host.querySelector<HTMLElement>('web-ui-textarea[aria-label="备注"]')!
      const innerTextarea = query<HTMLTextAreaElement>(noteHost.shadowRoot, 'textarea')
      expect(getComputedStyle(innerTextarea).caretColor).toBe('rgb(18, 52, 86)')

      document.documentElement.style.removeProperty('--wui-color-accent')
      expect(getComputedStyle(innerTextarea).caretColor).toBe('rgb(0, 136, 254)')
    } finally {
      if (previousAccent) document.documentElement.style.setProperty('--wui-color-accent', previousAccent)
      else document.documentElement.style.removeProperty('--wui-color-accent')
      mounted?.cleanup()
    }
  })
})
