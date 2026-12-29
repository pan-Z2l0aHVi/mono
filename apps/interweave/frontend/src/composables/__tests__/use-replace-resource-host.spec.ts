import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import ReplaceResourceDialog from '@/app/components/app-layout/components/replace-resource-dialog/index.vue'
import {
  clearReplaceResourceConflicts,
  closeReplaceResource,
  openConvertToLocalConflict,
  openReplaceResource,
  openReplaceResourceWithConflict,
  resetReplaceResourceHost,
  useReplaceResourceHost
} from '@/composables/use-replace-resource-host'
import type * as LibraryService from '@/services/library'
import type { LibraryRuntime, ReplaceSourceResultDTO, SourceLocationConflictDTO } from '@/services/library'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import {
  ResourceKind,
  SourceType
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

const { toastWarning } = vi.hoisted(() => ({
  toastWarning: vi.fn<(message: string) => void>()
}))

const { runtimeStub } = vi.hoisted(() => ({
  runtimeStub: { current: null as LibraryRuntime | null }
}))

vi.mock('@greypan/web-ui/components/toast', () => ({
  toast: {
    error: vi.fn<(message: string) => void>(),
    success: vi.fn<(message: string) => void>(),
    warning: toastWarning
  }
}))

vi.mock('@/services/library', async importOriginal => {
  const original = await importOriginal<typeof LibraryService>()
  return {
    ...original,
    createLibraryRuntime: () => runtimeStub.current ?? original.createLibraryRuntime()
  }
})

function makeSource(overrides: Partial<ResourceSourceView> = {}): ResourceSourceView {
  return {
    id: 'src-url-1',
    type: 'url',
    location: 'https://example.com/poster.png',
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: null,
    thumbnailUrl: null,
    metadata: null,
    ...overrides
  }
}

function makeResource(source: ResourceSourceView = makeSource()): ResourceView {
  return {
    id: 'res-url-1',
    title: '远端海报',
    note: '',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: null,
    createdAt: 1700000000,
    updatedAt: 1700000000,
    available: true,
    tags: [],
    tagNames: [],
    sources: [source],
    preferred: source
  }
}

describe('useReplaceResourceHost', () => {
  const mountedHosts: Array<{ app: ReturnType<typeof createApp>; el: HTMLDivElement }> = []

  beforeEach(() => {
    setActivePinia(createPinia())
    resetReplaceResourceHost()
    runtimeStub.current = null
    toastWarning.mockReset()
  })

  afterEach(() => {
    while (mountedHosts.length > 0) {
      const entry = mountedHosts.pop()!
      entry.app.unmount()
      entry.el.remove()
    }
    resetReplaceResourceHost()
  })

  it('openReplaceResourceWithConflict 预填目标位置与冲突，并在关闭、外部关闭或普通打开时清空 initialState', async () => {
    const host = useReplaceResourceHost()
    const source = makeSource()
    const resource = makeResource(source)
    const conflicts: SourceLocationConflictDTO[] = [
      {
        resource_id: 'res-existing',
        resource_title: '已有本地海报',
        source_id: 'src-existing',
        location: '/tmp/poster.png'
      }
    ]

    const opened = openReplaceResourceWithConflict({
      resource,
      source,
      targetType: SourceType.SourceTypeFile,
      location: '/tmp/poster.png',
      conflicts
    })
    expect(opened).toBe(true)
    expect(host.open.value).toBe(true)
    expect(host.target.value).toEqual({ resource, source })
    expect(host.initialState.value).toEqual({
      targetType: SourceType.SourceTypeFile,
      location: '/tmp/poster.png'
    })
    expect(host.conflicts.value).toEqual(conflicts)

    // 弹窗已打开时拒绝抢占，且 openConvertToLocalConflict 给出可见告警
    const preempted = openConvertToLocalConflict({
      resource,
      source,
      savedPath: '/tmp/other.png',
      conflicts
    })
    expect(preempted).toBe(false)
    expect(host.initialState.value?.location).toBe('/tmp/poster.png')
    expect(toastWarning).toHaveBeenCalledWith('文件已保存，但目标路径已被其他资源占用，请稍后通过「更换资源」处理')

    // clearConflicts 仅清冲突，不清除预填位置
    clearReplaceResourceConflicts()
    expect(host.conflicts.value).toEqual([])
    expect(host.initialState.value?.location).toBe('/tmp/poster.png')

    // 模拟外部关闭（如 ESC/遮罩层更新 v-model:open 为 false）也会清空 initialState
    host.open.value = false
    await nextTick()
    expect(host.initialState.value).toBeNull()

    // 再次打开后通过 closeReplaceResource 关闭同样清空
    openReplaceResourceWithConflict({
      resource,
      source,
      targetType: SourceType.SourceTypeFile,
      location: '/tmp/poster-2.png',
      conflicts
    })
    closeReplaceResource()
    expect(host.open.value).toBe(false)
    expect(host.initialState.value).toBeNull()

    // 普通打开不会残留旧的 initialState
    openReplaceResource(resource, source)
    expect(host.open.value).toBe(true)
    expect(host.initialState.value).toBeNull()
  })

  it('submitReplace 进行中（busy === true）拒绝 openReplaceResourceWithConflict 抢占', async () => {
    let resolveReplace!: (value: ReplaceSourceResultDTO) => void
    const pendingReplace = new Promise<ReplaceSourceResultDTO>(resolve => {
      resolveReplace = resolve
    })
    runtimeStub.current = fromPartial<LibraryRuntime>({
      isAvailable: true,
      events: {
        onPreviewRevoked: () => () => {}
      },
      sources: {
        replaceResourceSource: vi.fn<LibraryRuntime['sources']['replaceResourceSource']>(() => pendingReplace)
      }
    })

    const host = useReplaceResourceHost()
    const source = makeSource()
    const resource = makeResource(source)
    openReplaceResource(resource, source)

    const submitting = host.submitReplace({
      targetType: SourceType.SourceTypeFile,
      location: '/tmp/in-flight.png',
      forceTakeover: false
    })
    expect(host.busy.value).toBe(true)

    const preempted = openReplaceResourceWithConflict({
      resource,
      source,
      targetType: SourceType.SourceTypeFile,
      location: '/tmp/conflict.png',
      conflicts: [
        {
          resource_id: 'res-existing',
          resource_title: '已有本地海报',
          source_id: 'src-existing',
          location: '/tmp/conflict.png'
        }
      ]
    })
    expect(preempted).toBe(false)

    resolveReplace({ conflicts: [], displaced_resources: [] })
    await submitting
    expect(host.busy.value).toBe(false)
  })

  it('ReplaceResourceDialog 预填 file 模式与 savedPath、展示冲突，点击「返回修改」仅清冲突并保留路径', async () => {
    const source = makeSource()
    const resource = makeResource(source)
    const conflicts = ref<SourceLocationConflictDTO[]>([
      {
        resource_id: 'res-existing',
        resource_title: '已有本地海报',
        source_id: 'src-existing',
        location: '/tmp/poster.png'
      }
    ])
    const onClearConflicts = vi.fn<() => void>(() => {
      conflicts.value = []
    })
    const onSubmit = vi.fn<() => void>()

    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp({
      setup() {
        return () =>
          h(ReplaceResourceDialog, {
            open: true,
            resource,
            source,
            busy: false,
            conflicts: conflicts.value,
            initialTargetType: SourceType.SourceTypeFile,
            initialLocation: '/tmp/poster.png',
            chooseFilePath: async () => null,
            onClearConflicts,
            onSubmit
          })
      }
    })
    app.mount(el)
    mountedHosts.push({ app, el })
    await nextTick()

    expect(el.textContent).toContain('已有本地海报')

    const backButton = [...el.querySelectorAll('web-ui-button')].find(btn => btn.textContent?.trim() === '返回修改')
    expect(backButton).toBeDefined()
    ;(backButton as HTMLElement).click()
    await nextTick()

    expect(onClearConflicts).toHaveBeenCalledTimes(1)
    expect(el.textContent).toContain('/tmp/poster.png')

    const confirmButton = [...el.querySelectorAll('web-ui-button')].find(btn => btn.textContent?.trim() === '确认替换')
    expect(confirmButton).toBeDefined()
    ;(confirmButton as HTMLElement).click()
    await nextTick()

    await vi.waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          targetType: SourceType.SourceTypeFile,
          location: '/tmp/poster.png',
          forceTakeover: false
        })
      )
    })
  })
})
