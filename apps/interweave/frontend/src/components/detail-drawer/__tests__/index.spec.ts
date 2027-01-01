// @vitest-environment jsdom

import type { WebUiButton, WebUiDropdownItem, WebUiTextarea } from '@greypan/web-ui'
import { describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, shallowRef } from 'vue'

import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import DetailDrawer from '../index.vue'

type NoteChangeHandler = (resource: ResourceView, note: string, editor: WebUiTextarea | null) => void

function resourceView(overrides: Partial<ResourceView> = {}): ResourceView {
  return {
    id: 'resource-1',
    title: '示例资源',
    note: '',
    createdAt: 0,
    updatedAt: 0,
    sources: [],
    preferred: null,
    tags: [],
    tagNames: [],
    available: true,
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: null,
    ...overrides
  }
}

function mountDrawer(resource: ResourceView, listeners: Record<string, unknown> = {}) {
  const host = document.createElement('div')
  document.body.append(host)
  const current = shallowRef<ResourceView | null>(resource)
  const app = createApp({
    render: () =>
      h(DetailDrawer, {
        open: true,
        resource: current.value,
        mobile: false,
        editingNameKey: null,
        editorRef: () => () => {},
        replacingSourceIds: [],
        resolveDefaultOpenWith: () => Promise.resolve(''),
        resolveDefaultOpenWithIcon: () => Promise.resolve(null),
        fileManagerIconUrl: null,
        ...listeners
      })
  })
  app.mount(host)
  return {
    host,
    setResource: (next: ResourceView | null) => {
      current.value = next
    },
    close: () => {
      app.unmount()
      host.remove()
    }
  }
}

function noteEditor(host: HTMLElement): WebUiTextarea {
  const element = host.querySelector<WebUiTextarea>('web-ui-textarea')
  if (!element) throw new Error('note textarea not found')
  return element
}

function typeNote(host: HTMLElement, value: string) {
  const editor = noteEditor(host)
  editor.value = value
  editor.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
  return editor
}

function button(host: HTMLElement, label: string) {
  const element = [...host.querySelectorAll<WebUiButton>('web-ui-button')].find(
    candidate => candidate.getAttribute('aria-label') === label
  )
  if (!element) throw new Error(`button ${label} not found`)
  return element
}

describe('DetailDrawer', () => {
  it('仅移动端开启 draggable，桌面端禁用拖拽', async () => {
    const desktop = mountDrawer(resourceView())
    const mobile = mountDrawer(resourceView(), { mobile: true })
    try {
      await nextTick()
      const desktopDrawer = desktop.host.querySelector('web-ui-drawer')
      const mobileDrawer = mobile.host.querySelector('web-ui-drawer')
      expect(desktopDrawer?.draggable).toBe(false)
      expect(mobileDrawer?.draggable).toBe(true)
    } finally {
      desktop.close()
      mobile.close()
    }
  })

  it('失效资源展示每个来源并提供找回入口', async () => {
    const source = {
      id: 'source-1',
      type: 'file' as const,
      location: '/missing/file.png',
      available: false,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
    const resource = resourceView({ available: false, preferred: source, sources: [source] })
    const recover = vi.fn<(source: ResourceSourceView) => void>()
    const mounted = mountDrawer(resource, { onRecover: recover })
    try {
      await nextTick()
      expect(mounted.host.textContent).toContain('/missing/file.png')
      expect(mounted.host.textContent).toContain('已失效')
      const trigger = [...mounted.host.querySelectorAll('button')].find(el => el.textContent?.includes('找回资源'))
      expect(trigger).toBeDefined()
      trigger!.click()
      expect(recover).toHaveBeenCalledExactlyOnceWith(source)
    } finally {
      mounted.close()
    }
  })

  it('可用资源在操作区展示拷贝按钮，点击发出 copy', async () => {
    const source: ResourceSourceView = {
      id: 'source-file-1',
      type: 'file',
      location: '/assets/sample.png',
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
    const resource = resourceView({ available: true, preferred: source, sources: [source] })
    const copy = vi.fn<(target: ResourceView) => void>()
    const mounted = mountDrawer(resource, { onCopy: copy })

    try {
      await nextTick()
      const trigger = [...mounted.host.querySelectorAll('button')].find(el => el.textContent?.trim() === '拷贝')
      expect(trigger).toBeDefined()
      trigger!.click()
      expect(copy).toHaveBeenCalledExactlyOnceWith(resource)
    } finally {
      mounted.close()
    }
  })

  it('重命名 button 点击进入重命名流程', async () => {
    const resource = resourceView()
    const startRename = vi.fn<(target: ResourceView) => void>()
    const mounted = mountDrawer(resource, { onStartRename: startRename })

    try {
      await nextTick()
      button(mounted.host, '重命名').click()
      expect(startRename).toHaveBeenCalledOnce()
      expect(startRename).toHaveBeenCalledWith(resource)
    } finally {
      mounted.close()
    }
  })

  it('打开方式显示系统默认应用名，点击发出 openDefault', async () => {
    const resource = resourceView()
    const openDefault = vi.fn<(target: ResourceView) => void>()
    const mounted = mountDrawer(resource, {
      resolveDefaultOpenWith: async () => 'Preview',
      resolveDefaultOpenWithIcon: () => Promise.resolve(null),
      fileManagerIconUrl: null,
      onOpenDefault: openDefault
    })

    try {
      // 名字是异步查出来的：等 promise 落定后的渲染。
      await nextTick()
      await nextTick()

      const item = [...mounted.host.querySelectorAll<WebUiDropdownItem>('web-ui-dropdown-item')].find(
        candidate => candidate.textContent?.trim() === 'Preview'
      )
      if (!item) throw new Error('默认应用项未渲染')
      item.dispatchEvent(new MouseEvent('click', { bubbles: true }))

      expect(openDefault).toHaveBeenCalledExactlyOnceWith(resource)
    } finally {
      mounted.close()
    }
  })

  it('编辑态保留同一个标题编辑器并隐藏重命名入口', async () => {
    const mounted = mountDrawer(resourceView(), { editingNameKey: '__drawer-title__' })

    try {
      await nextTick()
      expect(mounted.host.querySelector('web-ui-editable-text')).not.toBeNull()
      const rename = mounted.host.querySelector<WebUiButton>('web-ui-button[aria-label="重命名"]')
      expect(rename).not.toBeNull()
      expect(rename?.getAttribute('aria-hidden')).toBe('true')
    } finally {
      mounted.close()
    }
  })

  it('失焦提交备注，并把待存值清掉', async () => {
    const resource = resourceView()
    const noteChange = vi.fn<NoteChangeHandler>()
    const mounted = mountDrawer(resource, { onNoteChange: noteChange })

    try {
      await nextTick()
      const editor = typeNote(mounted.host, '失焦备注')
      editor.dispatchEvent(new Event('change', { bubbles: true, composed: true }))

      expect(noteChange).toHaveBeenCalledOnce()
      expect(noteChange).toHaveBeenCalledWith(resource, '失焦备注', editor)

      // change 已提交，之后关闭不该再补一次。
      mounted.setResource(null)
      await nextTick()
      expect(noteChange).toHaveBeenCalledOnce()
    } finally {
      mounted.close()
    }
  })

  it('resource 清空时补提交未落库的备注', async () => {
    const resource = resourceView()
    const noteChange = vi.fn<NoteChangeHandler>()
    const mounted = mountDrawer(resource, { onNoteChange: noteChange })

    try {
      await nextTick()
      // 只 input 不 change：聚焦元素被摘出文档时不会再来 blur/change。
      typeNote(mounted.host, '键盘备注')
      expect(noteChange).not.toHaveBeenCalled()

      mounted.setResource(null)
      await nextTick()

      expect(noteChange).toHaveBeenCalledOnce()
      // 字段随 patch 卸载，没有可写回的编辑器。
      expect(noteChange).toHaveBeenCalledWith(resource, '键盘备注', null)
    } finally {
      mounted.close()
    }
  })

  it('drawer 切到另一条资源时，补提交上一条的待存备注', async () => {
    const resource = resourceView()
    const noteChange = vi.fn<NoteChangeHandler>()
    const mounted = mountDrawer(resource, { onNoteChange: noteChange })

    try {
      await nextTick()
      typeNote(mounted.host, '切走前的备注')

      mounted.setResource(resourceView({ id: 'resource-2', title: '另一条' }))
      await nextTick()

      expect(noteChange).toHaveBeenCalledOnce()
      expect(noteChange).toHaveBeenCalledWith(resource, '切走前的备注', null)
    } finally {
      mounted.close()
    }
  })

  it('store 回写同一条资源不触发补提交，避免重复落库', async () => {
    const resource = resourceView()
    const noteChange = vi.fn<NoteChangeHandler>()
    const mounted = mountDrawer(resource, { onNoteChange: noteChange })

    try {
      await nextTick()
      typeNote(mounted.host, '回写场景')

      // 同一 id 的新对象 = 保存成功或打标签后的 store 回写，不是切换也不是关闭。
      mounted.setResource(resourceView({ note: '回写场景' }))
      await nextTick()

      expect(noteChange).not.toHaveBeenCalled()
    } finally {
      mounted.close()
    }
  })

  it('没有未存输入时关闭不触发补提交', async () => {
    const noteChange = vi.fn<NoteChangeHandler>()
    const mounted = mountDrawer(resourceView(), { onNoteChange: noteChange })

    try {
      await nextTick()
      // 输入后又改回原值：待存值与已存值相同，不该产生写入。
      typeNote(mounted.host, '原值')
      typeNote(mounted.host, '')

      mounted.setResource(null)
      await nextTick()

      expect(noteChange).not.toHaveBeenCalled()
    } finally {
      mounted.close()
    }
  })

  it('关闭抽屉使 resource 置空时仍保留已渲染内容，待下次有新数据时覆盖', async () => {
    const mounted = mountDrawer(resourceView({ id: 'res-1', title: '旧资源标题' }))

    try {
      await nextTick()
      expect(mounted.host.querySelector('.detail-drawer')).not.toBeNull()
      expect(mounted.host.querySelector('web-ui-editable-text')?.getAttribute('aria-label')).toBe(
        '修改 旧资源标题 的标题'
      )

      mounted.setResource(null)
      await nextTick()
      expect(mounted.host.querySelector('.detail-drawer')).not.toBeNull()
      expect(mounted.host.querySelector('web-ui-editable-text')?.getAttribute('aria-label')).toBe(
        '修改 旧资源标题 的标题'
      )

      mounted.setResource(resourceView({ id: 'res-2', title: '新资源标题' }))
      await nextTick()
      expect(mounted.host.querySelector('web-ui-editable-text')?.getAttribute('aria-label')).toBe(
        '修改 新资源标题 的标题'
      )
    } finally {
      mounted.close()
    }
  })

  it('备注占位文案为“添加备注…”，失效资源仍可编辑标签与备注，且不残留硬编码蓝色 #007aff', async () => {
    const source = {
      id: 'source-1',
      type: 'file' as const,
      location: '/missing/file.png',
      available: false,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
    const resource = resourceView({ available: false, preferred: source, sources: [source] })
    const editTags = vi.fn<(target: ResourceView) => void>()
    const noteChange = vi.fn<NoteChangeHandler>()
    const mounted = mountDrawer(resource, { onEditTags: editTags, onNoteChange: noteChange })
    try {
      await nextTick()
      expect(mounted.host.innerHTML).not.toContain('#007aff')

      const editor = noteEditor(mounted.host)
      expect(editor.getAttribute('placeholder')).toBe('添加备注…')
      expect(editor.hasAttribute('disabled')).toBe(false)

      const tagsButton = button(mounted.host, '编辑标签')
      expect(tagsButton.hasAttribute('disabled')).toBe(false)
      expect(tagsButton.querySelector('web-ui-icon')).toBeNull()
      expect(tagsButton.textContent?.trim()).toBe('编辑')
      tagsButton.click()
      expect(editTags).toHaveBeenCalledExactlyOnceWith(resource)

      typeNote(mounted.host, '失效资源备注')
      editor.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      expect(noteChange).toHaveBeenCalledExactlyOnceWith(resource, '失效资源备注', editor)
    } finally {
      mounted.close()
    }
  })

  it('空来源资源展示空来源占位卡片，「更换资源」位于来源标题行右侧且无前缀图标', async () => {
    const emptySource = {
      id: 'source-empty',
      type: 'file' as const,
      location: '',
      available: false,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
    const resource = resourceView({ available: false, preferred: emptySource, sources: [emptySource] })
    const onReplaceSource = vi.fn<(source: ResourceSourceView) => void>()
    const mounted = mountDrawer(resource, { onReplaceSource })
    try {
      await nextTick()
      const emptyCard = mounted.host.querySelector('[data-testid="detail-empty-source"]')
      expect(emptyCard).not.toBeNull()
      expect(emptyCard?.textContent).toContain('未关联来源')
      const sourceCaption = [...mounted.host.querySelectorAll('p')].find(
        element => element.textContent?.trim() === '来源'
      )!
      const replaceBtn = mounted.host.querySelector<WebUiButton>('.detail-replace-source')
      expect(replaceBtn).not.toBeNull()
      expect(replaceBtn?.textContent?.trim()).toBe('更换资源')
      expect(replaceBtn?.parentElement).toBe(sourceCaption.parentElement)
      expect(replaceBtn?.querySelector('web-ui-icon')).toBeNull()
      expect(emptyCard?.querySelector('.detail-replace-source')).toBeNull()
      expect(mounted.host.querySelector('.detail-quick')).toBeNull()
      replaceBtn!.click()
      expect(onReplaceSource).toHaveBeenCalledExactlyOnceWith(emptySource)
    } finally {
      mounted.close()
    }
  })

  it('失效资源在 showRecover=false 时隐藏顶部快捷栏，仅保留来源标题行「更换资源」', async () => {
    const missingSource: ResourceSourceView = {
      id: 'source-missing',
      type: 'file',
      location: '/tmp/missing.png',
      available: false,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
    const resource = resourceView({ available: false, preferred: missingSource, sources: [missingSource] })
    const onReplaceSource = vi.fn<(source: ResourceSourceView) => void>()
    const mounted = mountDrawer(resource, { showRecover: false, onReplaceSource })
    try {
      await nextTick()
      expect(mounted.host.querySelector('.detail-quick')).toBeNull()
      const replaceBtn = mounted.host.querySelector<WebUiButton>('.detail-replace-source')
      expect(replaceBtn?.textContent?.trim()).toBe('更换资源')
      replaceBtn!.click()
      expect(onReplaceSource).toHaveBeenCalledExactlyOnceWith(missingSource)
    } finally {
      mounted.close()
    }
  })

  it('正常来源的「更换资源」ghost 按钮位于来源标题行右侧且无前缀图标', async () => {
    const fileSource: ResourceSourceView = {
      id: 'source-file',
      type: 'file',
      location: '/tmp/sample.png',
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: '/resource-media/source-file',
      thumbnailUrl: null,
      metadata: null
    }
    const resource = resourceView({ preferred: fileSource, sources: [fileSource] })
    const mounted = mountDrawer(resource)
    try {
      await nextTick()
      const sourceCaption = [...mounted.host.querySelectorAll('p')].find(
        element => element.textContent?.trim() === '来源'
      )!
      const replaceBtn = mounted.host.querySelector<WebUiButton>('.detail-replace-source')
      expect(replaceBtn).not.toBeNull()
      expect(replaceBtn?.getAttribute('variant')).toBe('ghost')
      expect(replaceBtn?.parentElement).toBe(sourceCaption.parentElement)
      expect(replaceBtn?.querySelector('web-ui-icon')).toBeNull()
      expect(mounted.host.querySelector('.detail-source .detail-replace-source')).toBeNull()
      expect(mounted.host.querySelectorAll('.detail-replace-source')).toHaveLength(1)
    } finally {
      mounted.close()
    }
  })

  it('多来源资源仍保留非首选来源的更换入口，并回传对应的来源对象', async () => {
    const fileSource: ResourceSourceView = {
      id: 'source-file',
      type: 'file',
      location: '/tmp/sample.png',
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: '/resource-media/source-file',
      thumbnailUrl: null,
      metadata: null
    }
    const urlSource: ResourceSourceView = {
      id: 'source-url',
      type: 'url',
      location: 'https://example.com/sample.png',
      available: true,
      isPreferred: false,
      orderIndex: 1,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
    const resource = resourceView({ preferred: fileSource, sources: [fileSource, urlSource] })
    const onReplaceSource = vi.fn<(source: ResourceSourceView) => void>()
    const mounted = mountDrawer(resource, { onReplaceSource })
    try {
      await nextTick()
      const buttons = [...mounted.host.querySelectorAll<WebUiButton>('.detail-replace-source')]
      expect(buttons).toHaveLength(2)
      const secondary = buttons.find(button => button.textContent?.trim() === '更换')
      expect(secondary).toBeDefined()
      expect(secondary?.querySelector('web-ui-icon')).toBeNull()
      secondary!.click()
      expect(onReplaceSource).toHaveBeenCalledExactlyOnceWith(urlSource)
    } finally {
      mounted.close()
    }
  })

  it('多来源资源的非首选空来源也可单独更换，不抢占首选标题行入口', async () => {
    const fileSource: ResourceSourceView = {
      id: 'source-file',
      type: 'file',
      location: '/tmp/sample.png',
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: '/resource-media/source-file',
      thumbnailUrl: null,
      metadata: null
    }
    const emptySource: ResourceSourceView = {
      id: 'source-empty',
      type: 'url',
      location: '',
      available: false,
      isPreferred: false,
      orderIndex: 1,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
    const resource = resourceView({ preferred: fileSource, sources: [fileSource, emptySource] })
    const onReplaceSource = vi.fn<(source: ResourceSourceView) => void>()
    const mounted = mountDrawer(resource, { onReplaceSource })
    try {
      await nextTick()
      const emptyCard = mounted.host.querySelector('[data-testid="detail-empty-source"]')!
      const emptyReplace = emptyCard.querySelector<WebUiButton>('.detail-replace-source')
      expect(emptyReplace).not.toBeNull()
      expect(emptyReplace?.textContent?.trim()).toBe('更换')
      expect(emptyReplace?.querySelector('web-ui-icon')).toBeNull()
      emptyReplace!.click()
      expect(onReplaceSource).toHaveBeenCalledExactlyOnceWith(emptySource)
      const headerButtons = [...mounted.host.querySelectorAll<WebUiButton>('.detail-replace-source')]
      expect(headerButtons).toHaveLength(2)
    } finally {
      mounted.close()
    }
  })
})
