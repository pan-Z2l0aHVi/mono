// @vitest-environment jsdom
import type { ToastOptions } from '@greypan/web-ui/components/toast'
import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import type { DeleteResourcesResult } from '@/composables/use-resource-actions'
import { __resetUndoToastManagerForTest } from '@/composables/use-undo-toast'
import { useLibraryStore, type ResourceView } from '@/stores/library'

import type { ResourceDTO } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import { ResourceKind } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { useDeferredResourceDelete } from '../use-deferred-resource-delete'

const toastInfo = vi.hoisted(() => vi.fn<(heading: string, options?: ToastOptions) => string>())
const toastClose = vi.hoisted(() => vi.fn<(id: string) => void>())

vi.mock('@greypan/web-ui/components/toast', () => ({
  toast: {
    info: toastInfo,
    close: toastClose
  }
}))

function makeDto(id: string, title: string): ResourceDTO {
  return fromPartial<ResourceDTO>({
    id,
    title,
    note: '',
    kind: ResourceKind.ResourceKindImage,
    size_bytes: 100,
    created_at: 100,
    updated_at: 200,
    sources: [],
    tags: []
  })
}

describe('use-deferred-resource-delete', () => {
  const toasts: Array<{ heading: string; options: ToastOptions }> = []

  beforeEach(() => {
    toasts.length = 0
    toastInfo.mockReset()
    toastClose.mockReset()
    toastInfo.mockImplementation((heading, options = {}) => {
      toasts.push({ heading, options })
      return options.id ?? 'mock-id'
    })
    setActivePinia(createPinia())
    __resetUndoToastManagerForTest()
  })

  afterEach(() => {
    __resetUndoToastManagerForTest()
  })

  it('单条删除先乐观隐藏并弹出撤销提示，撤销后无损恢复且不调用后端删除', () => {
    const store = useLibraryStore()
    store.setResources([makeDto('r1', '海报设计'), makeDto('r2', '草图')])
    const deleteResources = vi.fn<(ids: string[]) => Promise<DeleteResourcesResult>>(async ids => ({
      deletedIds: ids,
      failedIds: []
    }))
    const onAfterHide = vi.fn<(acceptedIds: string[]) => void>()

    const { scheduleDeleteResources } = useDeferredResourceDelete({ deleteResources })
    const target = store.activeResources[0] as ResourceView
    const accepted = scheduleDeleteResources({ resources: [target], onAfterHide })

    expect(accepted).toEqual(['r1'])
    expect(onAfterHide).toHaveBeenCalledWith(['r1'])
    expect(store.activeResources.map(r => r.id)).toEqual(['r2'])
    expect(store.resources.map(r => r.id)).toEqual(['r1', 'r2'])
    expect(toasts).toHaveLength(1)
    expect(toasts[0]!.heading).toBe('已删除「海报设计」')
    expect(deleteResources).not.toHaveBeenCalled()

    // 点击撤销 → 立即恢复
    void toasts[0]!.options.action?.onClick()
    expect(store.activeResources.map(r => r.id)).toEqual(['r1', 'r2'])
    expect(deleteResources).not.toHaveBeenCalled()
  })

  it('批量删除过滤已待删 ID，到期后原子提交成功项并精确回滚失败项', async () => {
    const store = useLibraryStore()
    store.setResources([makeDto('r1', 'A'), makeDto('r2', 'B'), makeDto('r3', 'C')])
    const deleteResources = vi.fn<(ids: string[]) => Promise<DeleteResourcesResult>>(async () => ({
      deletedIds: ['r2'],
      failedIds: ['r3'],
      error: new Error('disk busy')
    }))

    const { scheduleDeleteResources } = useDeferredResourceDelete({ deleteResources })
    // 先把 r1 标为待删
    store.markPendingDelete(['r1'])

    const targets = store.resources.slice()
    const accepted = scheduleDeleteResources({ resources: targets })
    // r1 被去重过滤，只处理 r2 与 r3
    expect(accepted).toEqual(['r2', 'r3'])
    expect(toasts).toHaveLength(1)
    expect(toasts[0]!.heading).toBe('已删除 2 个资源')
    expect(store.activeResources).toHaveLength(0)

    // 到期触发提交
    toasts[0]!.options.onClose?.('auto')
    await vi.waitFor(() => expect(deleteResources).toHaveBeenCalledWith(['r2', 'r3']))
    await Promise.resolve()

    // r2 已从 resources 移除，r3 因失败恢复可见，r1 仍处于 pendingDelete
    expect(store.resources.map(r => r.id)).toEqual(['r1', 'r3'])
    expect(store.activeResources.map(r => r.id)).toEqual(['r3'])
    expect(store.pendingDeleteIds).toEqual(['r1'])
  })

  it('deleteResources 抛出未捕获异常时回滚全部 pendingDeleteIds，防止资源永久隐藏', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const store = useLibraryStore()
      store.setResources([makeDto('r1', 'A'), makeDto('r2', 'B')])
      const deleteResources = vi.fn<(ids: string[]) => Promise<DeleteResourcesResult>>(async () => {
        throw new Error('unexpected crash')
      })

      const { scheduleDeleteResources } = useDeferredResourceDelete({ deleteResources })
      scheduleDeleteResources({ resources: store.activeResources })
      expect(store.activeResources).toHaveLength(0)

      toasts[0]!.options.onClose?.('auto')
      await vi.waitFor(() => expect(store.activeResources.map(r => r.id)).toEqual(['r1', 'r2']))
      expect(store.pendingDeleteIds).toEqual([])
    } finally {
      consoleError.mockRestore()
    }
  })
})
