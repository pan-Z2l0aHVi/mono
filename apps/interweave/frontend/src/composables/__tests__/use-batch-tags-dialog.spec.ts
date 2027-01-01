import { toast } from '@greypan/web-ui/components/toast'
import { fromPartial } from '@total-typescript/shoehorn'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { nextTick, ref } from 'vue'

import type { BatchTagMutationResultDTO, ResourceDTO } from '@/services/library'
import type { ResourceView } from '@/stores/library'

import { useBatchTagsDialog } from '../use-batch-tags-dialog'

type BatchTagFn = (resourceIds: string[], tagNames: string[]) => Promise<BatchTagMutationResultDTO>
type UpsertFn = (resources: ResourceDTO[]) => void

function makeResourceView(id: string, available: boolean): ResourceView {
  return fromPartial<ResourceView>({ id, available, tags: [], tagNames: [] })
}

function makeResult(partial: Partial<BatchTagMutationResultDTO> = {}): BatchTagMutationResultDTO {
  return {
    updated_resources: [],
    skipped_unavailable_ids: [],
    skipped_protected_tags: [],
    failed_ids: [],
    failed_items: [],
    ...partial
  }
}

describe('useBatchTagsDialog', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('正确计算可用资源数与被筛选隐藏的已选可用数，无可用资源时阻止打开', () => {
    const r1 = makeResourceView('r1', true)
    const r2 = makeResourceView('r2', true)
    const r3 = makeResourceView('r3', false)
    const selectedResources = ref<ResourceView[]>([r3])
    const visibleResources = ref<ResourceView[]>([r1, r3])
    const selectionMode = ref(true)

    const ctrl = useBatchTagsDialog({
      selectedResources,
      visibleResources,
      selectionMode,
      batchAddTags: vi.fn<BatchTagFn>(),
      batchRemoveTags: vi.fn<BatchTagFn>(),
      upsertResources: vi.fn<UpsertFn>()
    })

    expect(ctrl.batchAvailableCount.value).toBe(0)
    ctrl.openBatchAddTags()
    ctrl.openBatchRemoveTags()
    expect(ctrl.open.value).toBe(false)

    selectedResources.value = [r1, r2, r3]
    expect(ctrl.batchAvailableCount.value).toBe(2)
    expect(ctrl.hiddenSelectedAvailableCount.value).toBe(1)

    ctrl.openBatchRemoveTags()
    expect(ctrl.open.value).toBe(true)
    expect(ctrl.mode.value).toBe('remove')
  })

  it('提交成功后显式 upsertResources、关闭弹窗并弹出对应 toast（含跳过受保护标签与不可用资源的合并提示）', async () => {
    const successSpy = vi.spyOn(toast, 'success').mockImplementation(() => '')
    const warningSpy = vi.spyOn(toast, 'warning').mockImplementation(() => '')
    const updated = [fromPartial<ResourceDTO>({ id: 'r1' })]
    const batchAddTags = vi.fn<BatchTagFn>().mockResolvedValue(makeResult({ updated_resources: updated }))
    const batchRemoveTags = vi.fn<BatchTagFn>().mockResolvedValue(
      makeResult({
        updated_resources: updated,
        skipped_protected_tags: ['RSS订阅'],
        skipped_unavailable_ids: ['r3']
      })
    )
    const upsertResources = vi.fn<UpsertFn>()

    const ctrl = useBatchTagsDialog({
      selectedResources: ref([makeResourceView('r1', true)]),
      visibleResources: ref([makeResourceView('r1', true)]),
      selectionMode: ref(true),
      batchAddTags,
      batchRemoveTags,
      upsertResources
    })

    ctrl.openBatchAddTags()
    await ctrl.handleSubmit({ mode: 'add', resourceIds: ['r1'], tagNames: ['A'] })
    expect(upsertResources).toHaveBeenCalledWith(updated)
    expect(ctrl.open.value).toBe(false)
    expect(successSpy).toHaveBeenCalledWith('已为 1 个资源添加标签', { position: 'top-center' })

    ctrl.openBatchRemoveTags()
    await ctrl.handleSubmit({ mode: 'remove', resourceIds: ['r1', 'r3'], tagNames: ['A', 'RSS订阅'] })
    expect(ctrl.open.value).toBe(false)
    expect(warningSpy).toHaveBeenCalledWith('已从 1 个资源移除标签', {
      position: 'top-center',
      message: '已跳过受保护标签：RSS订阅；已跳过 1 个不可用资源'
    })
  })

  it('无变更幂等结果给出轻量提示，RPC 抛错时保留弹窗并复位 busy', async () => {
    const successSpy = vi.spyOn(toast, 'success').mockImplementation(() => '')
    const batchAddTags = vi
      .fn<BatchTagFn>()
      .mockResolvedValueOnce(makeResult())
      .mockRejectedValueOnce(new Error('boom'))
    const upsertResources = vi.fn<UpsertFn>()

    const ctrl = useBatchTagsDialog({
      selectedResources: ref([makeResourceView('r1', true)]),
      visibleResources: ref([makeResourceView('r1', true)]),
      selectionMode: ref(true),
      batchAddTags,
      batchRemoveTags: vi.fn<BatchTagFn>(),
      upsertResources
    })

    ctrl.openBatchAddTags()
    await ctrl.handleSubmit({ mode: 'add', resourceIds: ['r1'], tagNames: ['Existing'] })
    expect(upsertResources).not.toHaveBeenCalled()
    expect(ctrl.open.value).toBe(false)
    expect(successSpy).toHaveBeenCalledWith('所选资源已包含这些标签', { position: 'top-center' })

    ctrl.openBatchAddTags()
    await ctrl.handleSubmit({ mode: 'add', resourceIds: ['r1'], tagNames: ['Fail'] })
    expect(ctrl.open.value).toBe(true)
    expect(ctrl.busy.value).toBe(false)
  })

  it('退出选择模式或路由离场时非忙态自动关闭弹窗，忙态期间不提前关闭', async () => {
    let resolveRpc!: (value: BatchTagMutationResultDTO) => void
    const batchAddTags = vi.fn<BatchTagFn>(
      () =>
        new Promise<BatchTagMutationResultDTO>(resolve => {
          resolveRpc = resolve
        })
    )
    const selectionMode = ref(true)

    const ctrl = useBatchTagsDialog({
      selectedResources: ref([makeResourceView('r1', true)]),
      visibleResources: ref([makeResourceView('r1', true)]),
      selectionMode,
      batchAddTags,
      batchRemoveTags: vi.fn<BatchTagFn>(),
      upsertResources: vi.fn<UpsertFn>()
    })

    ctrl.openBatchAddTags()
    expect(ctrl.open.value).toBe(true)

    const pending = ctrl.handleSubmit({ mode: 'add', resourceIds: ['r1'], tagNames: ['A'] })
    expect(ctrl.busy.value).toBe(true)

    selectionMode.value = false
    ctrl.closeOnLeave()
    await nextTick()
    expect(ctrl.open.value).toBe(true)

    resolveRpc(makeResult())
    await pending
    expect(ctrl.open.value).toBe(false)
    expect(ctrl.busy.value).toBe(false)
  })

  it('忙态期间触发离场后即使 RPC 失败也在结束后关闭弹窗，避免僵尸弹窗', async () => {
    let rejectRpc!: (reason: Error) => void
    const batchAddTags = vi.fn<BatchTagFn>(
      () =>
        new Promise<BatchTagMutationResultDTO>((_, reject) => {
          rejectRpc = reject
        })
    )
    const selectionMode = ref(true)

    const ctrl = useBatchTagsDialog({
      selectedResources: ref([makeResourceView('r1', true)]),
      visibleResources: ref([makeResourceView('r1', true)]),
      selectionMode,
      batchAddTags,
      batchRemoveTags: vi.fn<BatchTagFn>(),
      upsertResources: vi.fn<UpsertFn>()
    })

    ctrl.openBatchAddTags()
    const pending = ctrl.handleSubmit({ mode: 'add', resourceIds: ['r1'], tagNames: ['A'] })
    ctrl.closeOnLeave()
    expect(ctrl.open.value).toBe(true)

    rejectRpc(new Error('network'))
    await pending
    expect(ctrl.busy.value).toBe(false)
    expect(ctrl.open.value).toBe(false)
  })
})
