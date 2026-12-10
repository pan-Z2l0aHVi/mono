import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiEditableText, WebUiEvent } from '@greypan/web-ui'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

import { query } from '@/__tests__/test-utils'
import { type toResourceView, useLibraryStore, type ResourceView } from '@/stores/library'

type ResourceDTO = Parameters<typeof toResourceView>[0]

import {
  ResourceKind,
  SourceType
} from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import DetailDrawer from '../DetailDrawer.vue'
import { createOptimisticRename, DRAWER_TITLE_EDITOR_KEY, type NameEditorRef } from '../rename'
import ResourceList from '../ResourceList.vue'

function makeResourceDTO(overrides: Partial<ResourceDTO> = {}): ResourceDTO {
  return {
    id: 'r1',
    title: '旧名称',
    note: '',
    created_at: 1_700_000_000_000,
    updated_at: 1_700_000_000_000,
    sources: [
      {
        id: 's1',
        resource_id: 'r1',
        type: SourceType.SourceTypeFile,
        created_at: 1_700_000_000_000,
        updated_at: 1_700_000_000_000,
        location: '/tmp/a.png',
        available: true,
        is_preferred: true,
        order_index: 0,
        media_url: '',
        thumbnail_url: '',
        metadata: undefined
      }
    ],
    tags: [],
    manual: true,
    kind: ResourceKind.ResourceKindImage,
    size_bytes: 1024,
    ...overrides
  }
}

async function waitFor(condition: () => boolean, label: string, maxFrames = 180): Promise<void> {
  for (let i = 0; i < maxFrames; i++) {
    if (condition()) return
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
  }
  throw new Error(`条件在 ${maxFrames} 帧内未成立：${label}`)
}

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

describe('interweave editable-text 重命名提交时不闪回旧名称', () => {
  it('列表行内重命名提交后（异步落库完成前），界面立即展示新名称；失败时回滚旧名称', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)

    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useLibraryStore(pinia)
    store.setResources([makeResourceDTO()])

    const editingNameKey = ref<string | null>(null)
    const editors = new Map<string, WebUiEditableText | null>()
    const editorRef = (id: string): NameEditorRef => {
      return element => {
        editors.set(id, element instanceof Element ? (element as WebUiEditableText) : null)
      }
    }

    let rejectRename!: (reason?: unknown) => void
    const renamePending = new Promise<ResourceDTO>((_, reject) => {
      rejectRename = reject
    })

    const commitRename = createOptimisticRename<ResourceDTO>()
    const onRenameChange = (target: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>) => {
      const editor = event.currentTarget
      const title = editor.value.trim()
      const nextTitle = title || target.title
      if (editor.value !== nextTitle) editor.value = nextTitle
      if (nextTitle !== target.title) {
        void commitRename({
          id: target.id,
          previousTitle: target.title,
          nextTitle,
          applyTitle: value => store.patchResourceTitle(target.id, value),
          persist: () => renamePending,
          onSuccess: updated => store.upsertResource(updated)
        })
      }
      editingNameKey.value = null
    }

    const app = createApp({
      render: () =>
        h(ResourceList, {
          resources: store.resources,
          activeResourceId: null,
          checkedIds: [],
          selectionMode: false,
          editingNameKey: editingNameKey.value,
          editorRef,
          loading: false,
          runtimeAvailable: true,
          emptyDescription: '',
          resolveDefaultOpenWith: () => Promise.resolve(''),
          resolveDefaultOpenWithIcon: () => Promise.resolve(null),
          fileManagerIconUrl: null,
          onRenameChange
        })
    })
    app.use(pinia)
    apps.push(app)
    app.mount(host)
    await nextTick()

    await waitFor(() => host.querySelector('[data-resource-row]') !== null, '列表渲染出一行')
    editingNameKey.value = 'r1'
    await nextTick()
    await waitFor(() => host.querySelector('web-ui-editable-text') !== null, '进入编辑态')
    const editor = host.querySelector<WebUiEditableText>('web-ui-editable-text')!
    editor.select()
    await waitFor(() => editor.shadowRoot?.activeElement instanceof HTMLTextAreaElement, '焦点在 textarea')

    await userEvent.keyboard('新名称{Enter}')
    await nextTick()
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))

    const readVisibleTitle = () => {
      const row = host.querySelector('[data-resource-row]')!
      const ellipsis = row.querySelector<HTMLElement & { text?: string }>('web-ui-middle-ellipsis')
      return ellipsis ? (ellipsis.text ?? ellipsis.getAttribute('text')) : null
    }

    expect(readVisibleTitle(), '提交完成瞬间不应闪回旧名称').toBe('新名称')

    // 模拟后端失败：应回滚为旧名称
    rejectRename(new Error('disk full'))
    await waitFor(() => readVisibleTitle() === '旧名称', '失败后回滚旧名称')
    expect(readVisibleTitle()).toBe('旧名称')
  })

  it('DetailDrawer 标题重命名提交后（异步落库完成前），editable-text 不得闪回旧名称', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)

    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useLibraryStore(pinia)
    store.setResources([makeResourceDTO()])

    const editingNameKey = ref<string | null>(null)
    let editorInstance: WebUiEditableText | null = null

    let resolveRename!: (dto: ResourceDTO) => void
    const renamePending = new Promise<ResourceDTO>(resolve => {
      resolveRename = resolve
    })

    const commitRename = createOptimisticRename<ResourceDTO>()
    const onRenameChange = (target: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>) => {
      const editor = event.currentTarget
      const title = editor.value.trim()
      const nextTitle = title || target.title
      if (editor.value !== nextTitle) editor.value = nextTitle
      if (nextTitle !== target.title) {
        void commitRename({
          id: target.id,
          previousTitle: target.title,
          nextTitle,
          applyTitle: value => store.patchResourceTitle(target.id, value),
          persist: () => renamePending,
          onSuccess: updated => store.upsertResource(updated)
        })
      }
      editingNameKey.value = null
    }

    const app = createApp({
      render: () =>
        h(DetailDrawer, {
          open: true,
          mobile: false,
          resource: store.resources[0] ?? null,
          editingNameKey: editingNameKey.value,
          editorRef: (el => {
            editorInstance = el instanceof Element ? (el as WebUiEditableText) : null
          }) as NameEditorRef,
          replacingSourceIds: [],
          resolveDefaultOpenWith: () => Promise.resolve(''),
          resolveDefaultOpenWithIcon: () => Promise.resolve(null),
          fileManagerIconUrl: null,
          onRenameChange
        })
    })
    app.use(pinia)
    apps.push(app)
    app.mount(host)
    await nextTick()

    const drawer = host.querySelector('web-ui-drawer')!
    const panel = query<HTMLDialogElement>(drawer.shadowRoot, 'dialog')
    await waitFor(() => panel.open, 'detail drawer open')
    await waitFor(() => editorInstance !== null, 'detail editor mounted')
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
    await Promise.all([...panel.getAnimations()].map(a => a.finished.catch(() => undefined)))

    editingNameKey.value = DRAWER_TITLE_EDITOR_KEY
    await nextTick()
    await editorInstance!.updateComplete
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
    editorInstance!.select()
    await waitFor(() => editorInstance!.shadowRoot?.activeElement instanceof HTMLTextAreaElement, '焦点在 textarea')

    await userEvent.keyboard('新名称{Enter}')
    await nextTick()
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))

    const displayText = editorInstance!.shadowRoot?.querySelector('.text')?.textContent?.trim() ?? editorInstance!.value
    expect(editorInstance!.value, 'editable-text.value 不应被 prop 刷回旧名称').toBe('新名称')
    expect(displayText, 'editable-text 展示层不应闪回旧名称').toBe('新名称')

    resolveRename(makeResourceDTO({ title: '新名称' }))
    await nextTick()
    expect(store.resources[0]?.title).toBe('新名称')
  })
})
