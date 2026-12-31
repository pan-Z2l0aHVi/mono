import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vite-plus/test'
import { nextTick, ref } from 'vue'

import type { LibraryRuntime, RestoreSourceResultDTO } from '@/services/library'

import type { ResourceDTO } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import {
  ResourceKind,
  SourceType
} from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { createPreviewLease } from '../preview-lease'
import type { LibraryRestoreQueueItem, RecoveryCandidate, RecoveryScanUpdate } from '../restore'
import { createRestoreSession, formatMatchReason, type RestorePorts } from '../restore-session'

function createTestLease() {
  const prepareFilePreview = vi.fn<LibraryRuntime['resources']['prepareFilePreview']>(async path => ({
    kind: ResourceKind.ResourceKindImage,
    token: `token:${path}`,
    media_url: `/media${path}`
  }))
  const releaseFilePreview = vi.fn<LibraryRuntime['resources']['releaseFilePreview']>(async () => undefined)
  const runtime = fromPartial<LibraryRuntime>({
    isAvailable: true,
    resources: { prepareFilePreview, releaseFilePreview },
    events: { onPreviewRevoked: () => () => {} }
  })
  return { lease: createPreviewLease(runtime), prepareFilePreview, releaseFilePreview }
}

function fileItem(id: string, title = `File ${id}`): LibraryRestoreQueueItem {
  return {
    id,
    sourceId: id,
    resourceId: `res-${id}`,
    resourceTitle: title,
    resourceKind: ResourceKind.ResourceKindImage,
    kind: 'file',
    location: `/old/${id}.png`,
    replacementLocation: ''
  }
}

function urlItem(id: string): LibraryRestoreQueueItem {
  return {
    id,
    sourceId: id,
    resourceId: `res-${id}`,
    resourceTitle: `Web ${id}`,
    resourceKind: ResourceKind.ResourceKindWeb,
    kind: 'url',
    location: `https://old.example/${id}`,
    replacementLocation: `https://old.example/${id}`
  }
}

function candidate(sourceID: string, path: string, matchReasons = ['name']): RecoveryCandidate {
  return {
    sourceID,
    path,
    size: 42,
    modifiedAt: 1700000000000,
    matchReasons,
    snapshot: `snap:${path}`
  }
}

function doneUpdate(overrides: Partial<RecoveryScanUpdate> = {}): RecoveryScanUpdate {
  return {
    candidates: [],
    checked: 0,
    currentDirectory: '',
    skipped: 0,
    done: true,
    cancelled: false,
    error: '',
    ...overrides
  }
}

describe('restoreSession', () => {
  it('手动文件/链接准备、撤回草稿保留与提交载荷正确', async () => {
    const { lease, releaseFilePreview } = createTestLease()
    const replaceSource = vi.fn<NonNullable<RestorePorts['replaceSource']>>(async () => undefined)
    const replaceScannedFileSource = vi.fn<RestorePorts['replaceScannedFileSource']>(async () => undefined)

    const chooseFilePath = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('/new/f1.png')

    const session = createRestoreSession(
      { allUnavailableFiles: () => [] },
      {
        chooseFilePath,
        chooseDirectory: async () => null,
        startScan: async () => 'scan-1',
        pollScan: async () => doneUpdate(),
        cancelScan: async () => undefined,
        discardScan: async () => undefined,
        replaceSource,
        replaceScannedFileSource,
        lease
      }
    )

    try {
      session.openWith([fileItem('f1'), urlItem('u1')])
      // 取消文件选择后仍留在待找回列
      await session.prepare(session.queue.value[0]!)
      expect(session.pendingItems.value.map(i => i.id)).toEqual(['f1', 'u1'])
      expect(session.readyItems.value).toEqual([])

      // 选择文件后进入已找到列并准备预览
      await session.prepare(session.queue.value[0]!)
      expect(session.readyItems.value.map(i => i.id)).toEqual(['f1'])
      await vi.waitFor(() => expect(session.previewSource('f1')?.mediaUrl).toBe('/media/new/f1.png'))

      // 撤回文件会释放预览授权并回到待找回列
      session.cancelPrepare(session.queue.value[0]!)
      await vi.waitFor(() => expect(releaseFilePreview).toHaveBeenCalledWith('token:/new/f1.png'))
      expect(session.readyItems.value).toEqual([])

      // 链接编辑、撤回后再次打开保留上次输入的草稿
      await session.prepare(session.queue.value[1]!)
      expect(session.editingUrlItem.value?.id).toBe('u1')
      expect(session.urlDraft.value).toBe('')
      session.completeUrl('https://new.example/u1')
      expect(session.readyItems.value.map(i => i.id)).toEqual(['u1'])

      session.cancelPrepare(session.queue.value[1]!)
      await session.prepare(session.queue.value[1]!)
      expect(session.urlDraft.value).toBe('https://new.example/u1')
      session.completeUrl('https://new.example/u1-v2')

      await session.submit()
      expect(replaceSource).toHaveBeenCalledWith('u1', 'https://new.example/u1-v2')
      expect(replaceScannedFileSource).not.toHaveBeenCalled()
      // 队列仍剩未准备的 f1，因此弹窗保持打开且仅移除了已完成的 u1
      expect(session.open.value).toBe(true)
      expect(session.queue.value.map(i => i.id)).toEqual(['f1'])
    } finally {
      session.dispose()
      lease.dispose()
    }
  })

  it('扫描单候选与多候选均自动进入已找到（按优先级预选最佳项），手动选择后不再被后续扫描覆盖，且顺带找到的项不污染待找回', async () => {
    const allUnavailableFiles = ref<LibraryRestoreQueueItem[]>([fileItem('f2'), fileItem('f3')])
    const { lease } = createTestLease()
    const replaceScannedFileSource = vi.fn<RestorePorts['replaceScannedFileSource']>(async () => undefined)
    const startScan = vi.fn<(ids: string[], directory: string) => Promise<string>>(async () => 'scan-1')

    const scheduled: (() => void)[] = []
    const timers: NonNullable<RestorePorts['timers']> = {
      setTimeout: callback => {
        scheduled.push(callback)
        return fromAny<ReturnType<typeof setTimeout>, unknown>(scheduled.length)
      },
      clearTimeout: () => {}
    }

    const pollScan = vi
      .fn<() => Promise<RecoveryScanUpdate>>()
      .mockResolvedValueOnce(
        doneUpdate({
          done: false,
          checked: 1,
          candidates: [candidate('f1', '/a.png', ['name']), candidate('f2', '/extra-f2.png', ['hash'])]
        })
      )
      .mockResolvedValueOnce(doneUpdate({ done: false, checked: 2, candidates: [candidate('f1', '/b.png', ['hash'])] }))
      .mockResolvedValueOnce(
        doneUpdate({ done: true, checked: 3, candidates: [candidate('f1', '/c.png', ['identity'])] })
      )

    const session = createRestoreSession(
      { allUnavailableFiles: () => allUnavailableFiles.value },
      {
        chooseFilePath: async () => null,
        chooseDirectory: async () => null,
        startScan,
        pollScan,
        cancelScan: async () => undefined,
        discardScan: async () => undefined,
        replaceSource: async () => undefined,
        replaceScannedFileSource,
        lease,
        timers
      }
    )

    try {
      session.openWith([fileItem('f1')])
      expect(session.includeOtherUnavailable.value).toBe(true)
      expect(session.otherUnavailableFiles.value.map(i => i.id)).toEqual(['f2', 'f3'])

      session.scanAllDisks()
      await vi.waitFor(() => expect(pollScan).toHaveBeenCalledTimes(1))
      expect(startScan).toHaveBeenCalledWith(['f1', 'f2', 'f3'], '')
      // 未命中的 f3 不污染待找回，命中的 f2 直接进入已找到
      expect(session.pendingItems.value).toEqual([])
      expect(session.readyItems.value.map(i => i.id)).toEqual(['f1', 'f2'])
      expect(session.prepared.value.f1).toBe('/a.png')
      expect(session.matchReasonsFor('f1')).toEqual(['文件名一致'])
      await vi.waitFor(() => expect(session.previewSource('f1')?.mediaUrl).toBe('/media/a.png'))

      // 第二批出现更高优先级候选（hash > name）：继续留在已找到并自动切换到 /b.png
      scheduled.shift()!()
      await vi.waitFor(() => expect(pollScan).toHaveBeenCalledTimes(2))
      expect(session.pendingItems.value).toEqual([])
      expect(session.prepared.value.f1).toBe('/b.png')
      expect(session.matchReasonsFor('f1')).toEqual(['内容一致'])
      expect(session.candidates.value.f1).toHaveLength(2)

      // 顺带找到的 f2 被撤回时直接移出弹窗，不退回左侧待找回
      session.cancelPrepare(session.readyItems.value.find(i => i.id === 'f2')!)
      expect(session.pendingItems.value).toEqual([])
      expect(session.readyItems.value.map(i => i.id)).toEqual(['f1'])

      // 用户手动选择 /a.png 后，即使第三批扫到更高优先级的 /c.png（identity）也不覆盖手动决定
      session.chooseCandidate(session.candidates.value.f1![0]!)
      expect(session.prepared.value.f1).toBe('/a.png')

      scheduled.shift()!()
      await vi.waitFor(() => expect(session.scanning.value).toBe(false))
      expect(session.prepared.value.f1).toBe('/a.png')
      expect(session.candidates.value.f1).toHaveLength(3)

      await session.submit()
      expect(replaceScannedFileSource).toHaveBeenCalledWith('f1', '/a.png', 'snap:/a.png')
      expect(session.open.value).toBe(false)
    } finally {
      session.dispose()
      lease.dispose()
    }
  })

  it('关闭「同时查找其他失效文件」时仅扫描当前队列，且撤回后重新扫描可再次自动归入已找到', async () => {
    const allUnavailableFiles = ref<LibraryRestoreQueueItem[]>([fileItem('f2')])
    const { lease } = createTestLease()
    const startScan = vi.fn<(ids: string[], directory: string) => Promise<string>>(async () => 'scan-1')
    const pollScan = vi
      .fn<() => Promise<RecoveryScanUpdate>>()
      .mockResolvedValue(doneUpdate({ done: true, checked: 1, candidates: [candidate('f1', '/a.png', ['hash'])] }))

    const session = createRestoreSession(
      { allUnavailableFiles: () => allUnavailableFiles.value },
      {
        chooseFilePath: async () => null,
        chooseDirectory: async () => null,
        startScan,
        pollScan,
        cancelScan: async () => undefined,
        discardScan: async () => undefined,
        replaceSource: async () => undefined,
        replaceScannedFileSource: async () => undefined,
        lease
      }
    )

    try {
      session.openWith([fileItem('f1')])
      session.includeOtherUnavailable.value = false
      session.scanAllDisks()
      await vi.waitFor(() => expect(session.scanning.value).toBe(false))
      expect(startScan).toHaveBeenCalledWith(['f1'], '')
      expect(session.readyItems.value.map(i => i.id)).toEqual(['f1'])

      // 撤回后回到待找回，再次一键扫描应重新归入已找到
      session.cancelPrepare(session.queue.value[0]!)
      expect(session.pendingItems.value.map(i => i.id)).toEqual(['f1'])
      expect(session.readyItems.value).toEqual([])

      session.scanAllDisks()
      await vi.waitFor(() => expect(session.readyItems.value.map(i => i.id)).toEqual(['f1']))
    } finally {
      session.dispose()
      lease.dispose()
    }
  })

  it('找回提交部分失败时保留未完成项、清理已完成项（含顺带命中项）状态与预览，全部成功时关闭弹窗并批量 upsert', async () => {
    const { lease, releaseFilePreview } = createTestLease()
    const savedOk = fromPartial<ResourceDTO>({ id: 'res-ok' })
    const savedExtra = fromPartial<ResourceDTO>({ id: 'res-extra' })
    const savedBad = fromPartial<ResourceDTO>({ id: 'res-bad' })
    const replaceSource = vi.fn<NonNullable<RestorePorts['replaceSource']>>(async () => savedOk)
    const replaceScannedFileSource = vi
      .fn<RestorePorts['replaceScannedFileSource']>()
      .mockRejectedValueOnce(new Error('snapshot mismatch'))
      .mockResolvedValueOnce(savedExtra)
      .mockResolvedValueOnce(savedBad)
    const upsertResources = vi.fn<(resources: ResourceDTO[]) => void>()
    const reportError = vi.fn<(cause: unknown, fallback: string) => void>()

    const pollScan = vi.fn<() => Promise<RecoveryScanUpdate>>().mockResolvedValueOnce(
      doneUpdate({
        done: true,
        checked: 2,
        candidates: [candidate('bad', '/bad.png', ['hash']), candidate('extra', '/extra.png', ['hash'])]
      })
    )

    const session = createRestoreSession(
      { allUnavailableFiles: () => [fileItem('extra')] },
      {
        chooseFilePath: async () => null,
        chooseDirectory: async () => null,
        startScan: async () => 'scan-1',
        pollScan,
        cancelScan: async () => undefined,
        discardScan: async () => undefined,
        replaceSource,
        replaceScannedFileSource,
        upsertResources,
        reportError,
        lease
      }
    )

    try {
      session.openWith([urlItem('ok'), fileItem('bad')])
      expect(session.open.value).toBe(true)

      await session.prepare(session.queue.value[0]!)
      session.completeUrl('https://new.example/ok')
      session.scanAllDisks()
      await vi.waitFor(() => expect(session.scanning.value).toBe(false))
      await vi.waitFor(() => expect(session.previewSource('extra')?.mediaUrl).toBe('/media/extra.png'))
      expect(session.readyItems.value.map(i => i.id)).toEqual(['ok', 'bad', 'extra'])

      await session.submit()

      // 部分失败：弹窗保持打开，已完成的 ok 与 extra 全部清理（含 extraMatchedItems 与预览），失败的 bad 退回待找回
      expect(session.open.value).toBe(true)
      expect(session.queue.value.map(i => i.id)).toEqual(['bad'])
      expect(session.pendingItems.value.map(i => i.id)).toEqual(['bad'])
      expect(session.readyItems.value).toEqual([])
      expect(session.prepared.value.extra).toBeUndefined()
      expect(session.prepared.value.bad).toBeUndefined()
      await vi.waitFor(() => expect(releaseFilePreview).toHaveBeenCalledWith('token:/extra.png'))
      await vi.waitFor(() => expect(releaseFilePreview).toHaveBeenCalledWith('token:/bad.png'))
      expect(reportError).toHaveBeenCalledWith(expect.any(Error), '有 1 项找回失败，请重试')
      expect(upsertResources).toHaveBeenCalledWith([savedOk, savedExtra])

      // 重试剩余失败项成功 -> 清空队列、批量回流并关闭弹窗
      session.chooseCandidate(candidate('bad', '/bad-retry.png', ['hash']))
      await session.submit()
      expect(session.queue.value).toEqual([])
      expect(session.open.value).toBe(false)
      expect(upsertResources).toHaveBeenLastCalledWith([savedBad])
    } finally {
      session.dispose()
      lease.dispose()
    }
  })

  it('关闭弹窗作废在途目录/文件选择，队列移出时清理对应预览租约', async () => {
    const { lease, releaseFilePreview } = createTestLease()

    let resolvePick!: (value: string | null) => void
    const chooseFilePath = vi.fn<() => Promise<string | null>>(
      () =>
        new Promise(resolve => {
          resolvePick = resolve
        })
    )
    const startScan = vi.fn<(ids: string[], directory: string) => Promise<string>>(async () => 'scan-2')

    const session = createRestoreSession(
      { allUnavailableFiles: () => [] },
      {
        chooseFilePath,
        chooseDirectory: async () => '/picked-dir',
        startScan,
        pollScan: async () => doneUpdate(),
        cancelScan: async () => undefined,
        discardScan: async () => undefined,
        replaceSource: async () => undefined,
        replaceScannedFileSource: async () => undefined,
        lease
      }
    )

    try {
      session.openWith([fileItem('f1'), fileItem('f2')])
      // 在途文件选择期间关闭并重新打开：旧选择结果必须被代次丢弃
      const pendingPick = session.prepare(session.queue.value[0]!)
      expect(session.picking.value).toBe('f1')
      session.setOpen(false)
      await nextTick()
      session.setOpen(true)
      await nextTick()
      resolvePick('/stale/f1.png')
      await pendingPick
      expect(session.prepared.value.f1).toBeUndefined()
      expect(session.picking.value).toBeNull()

      // 为 f1 和 f2 分别选中候选，移出 f2 时清理其预览租约
      session.chooseCandidate(candidate('f1', '/ok/f1.png'))
      session.chooseCandidate(candidate('f2', '/ok/f2.png'))
      await vi.waitFor(() => expect(session.previewSource('f1')?.mediaUrl).toBe('/media/ok/f1.png'))
      await vi.waitFor(() => expect(session.previewSource('f2')?.mediaUrl).toBe('/media/ok/f2.png'))

      session.queue.value = [session.queue.value[0]!]
      await nextTick()
      await vi.waitFor(() => expect(releaseFilePreview).toHaveBeenCalledWith('token:/ok/f2.png'))

      // 选择目录触发目录扫描
      await session.chooseScanDirectory()
      expect(startScan).toHaveBeenCalledWith(['f1'], '/picked-dir')
    } finally {
      session.dispose()
      lease.dispose()
    }
  })

  it('连续相同的选择失败每次都上报，不依赖错误文本变化触发 toast', async () => {
    const { lease } = createTestLease()
    const notifyError = vi.fn<(message: string) => void>()
    const chooseDirectory = vi
      .fn<() => Promise<string | null>>()
      .mockRejectedValueOnce(new Error('picker unavailable'))
      .mockRejectedValueOnce(new Error('picker unavailable'))
    const session = createRestoreSession(
      { allUnavailableFiles: () => [] },
      {
        chooseFilePath: async () => null,
        chooseDirectory,
        startScan: async () => 'scan-1',
        pollScan: async () => doneUpdate(),
        cancelScan: async () => undefined,
        discardScan: async () => undefined,
        replaceSource: async () => undefined,
        replaceScannedFileSource: async () => undefined,
        lease,
        notifyError
      }
    )

    try {
      session.openWith([fileItem('f1')])
      await session.chooseScanDirectory()
      await session.chooseScanDirectory()
      expect(notifyError).toHaveBeenCalledTimes(2)
      expect(notifyError).toHaveBeenNthCalledWith(1, '选择文件夹失败，请重试')
      expect(notifyError).toHaveBeenNthCalledWith(2, '选择文件夹失败，请重试')
    } finally {
      session.dispose()
      lease.dispose()
    }
  })

  it('formatMatchReason 覆盖已知与未知匹配原因', () => {
    expect(formatMatchReason('identity')).toBe('可能是原文件')
    expect(formatMatchReason('hash')).toBe('内容一致')
    expect(formatMatchReason('name')).toBe('文件名一致')
    expect(formatMatchReason('custom')).toBe('可能匹配')
  })

  it('找回 URL 填写新链接后应触发预览准备并保留 url 来源类型', async () => {
    const { lease, prepareFilePreview } = createTestLease()
    const session = createRestoreSession(
      { allUnavailableFiles: () => [] },
      {
        chooseFilePath: async () => null,
        chooseDirectory: async () => null,
        startScan: async () => 'scan-1',
        pollScan: async () => doneUpdate(),
        cancelScan: async () => undefined,
        discardScan: async () => undefined,
        replaceSource: async () => undefined,
        replaceScannedFileSource: async () => undefined,
        lease
      }
    )

    try {
      const urlItem: LibraryRestoreQueueItem = {
        id: 'u1',
        sourceId: 'u1',
        resourceId: 'res-u1',
        replacementLocation: '',
        resourceTitle: 'Remote Image',
        resourceKind: ResourceKind.ResourceKindImage,
        kind: 'url',
        location: 'https://old.example.com/a.jpg'
      }
      session.openWith([urlItem])
      await session.prepare(urlItem)
      session.completeUrl('https://new.example.com/b.jpg')

      await vi.waitFor(() => expect(prepareFilePreview).toHaveBeenCalledWith('https://new.example.com/b.jpg'))
      await vi.waitFor(() =>
        expect(session.previewSource('u1')).toMatchObject({
          id: 'u1',
          type: 'url',
          location: 'https://new.example.com/b.jpg'
        })
      )
    } finally {
      session.dispose()
      lease.dispose()
    }
  })

  it('单项找回遇位置冲突弹出接管确认，确认后以 forceTakeover=true 重试并回流；批量找回遇冲突直接跳过', async () => {
    const { lease } = createTestLease()
    const notifyWarning = vi.fn<(message: string) => void>()
    const upsertResources = vi.fn<(resources: unknown[]) => void>()
    const replaceResourceSource =
      vi.fn<NonNullable<Parameters<typeof createRestoreSession>[1]['replaceResourceSource']>>()
    replaceResourceSource
      .mockResolvedValueOnce({
        resource: null,
        conflicts: [
          { resource_id: 'other-1', resource_title: '冲突资源', source_id: 'other-src', location: '/taken/a.png' }
        ],
        displaced_resources: []
      })
      .mockResolvedValueOnce({
        resource: fromPartial<ResourceDTO>({ id: 'res-1' }),
        conflicts: [],
        displaced_resources: [fromPartial<ResourceDTO>({ id: 'other-1' })]
      })
      .mockResolvedValueOnce({
        resource: null,
        conflicts: [
          { resource_id: 'other-2', resource_title: '冲突2', source_id: 'other-src-2', location: '/taken/b.png' }
        ],
        displaced_resources: []
      })
      .mockResolvedValueOnce({
        resource: fromPartial<ResourceDTO>({ id: 'res-2' }),
        conflicts: [],
        displaced_resources: []
      })

    const session = createRestoreSession(
      { allUnavailableFiles: () => [] },
      {
        chooseFilePath: async () => '/taken/a.png',
        chooseDirectory: async () => null,
        startScan: async () => 'scan-1',
        pollScan: async () => doneUpdate(),
        cancelScan: async () => undefined,
        discardScan: async () => undefined,
        replaceResourceSource,
        replaceScannedFileSource: async () => undefined,
        upsertResources,
        notifyWarning,
        lease
      }
    )

    try {
      const single = fileItem('f1')
      session.openWith([single])
      await session.prepare(single)
      await session.submit()

      expect(session.conflictPrompt.value?.conflicts).toHaveLength(1)
      expect(session.open.value).toBe(true)

      await session.confirmConflictTakeover()
      expect(replaceResourceSource).toHaveBeenNthCalledWith(2, 'f1', 'file', '/taken/a.png', true)
      expect(session.conflictPrompt.value).toBeNull()
      expect(upsertResources).toHaveBeenCalledWith([{ id: 'res-1' }, { id: 'other-1' }])
      expect(session.open.value).toBe(false)

      const b1 = fileItem('b1')
      const b2 = fileItem('b2')
      session.openWith([b1, b2])
      session.prepared.value = { b1: '/taken/b.png', b2: '/ok/c.png' }
      await session.submit()

      expect(session.conflictPrompt.value).toBeNull()
      expect(notifyWarning).toHaveBeenCalledWith('有 1 项目标位置已被其他资源占用，已跳过')
    } finally {
      session.dispose()
    }
  })

  it('批量找回端口：一次 submit 只调用一次 restoreSources，处理冲突跳过、失败保留与 upserts 回流', async () => {
    const { lease } = createTestLease()
    const savedOk = fromPartial<ResourceDTO>({ id: 'res-ok' })
    const savedDisplaced = fromPartial<ResourceDTO>({ id: 'res-displaced' })
    const notifyWarning = vi.fn<(message: string) => void>()
    const upsertResources = vi.fn<(resources: ResourceDTO[]) => void>()
    const reportError = vi.fn<(cause: unknown, fallback: string) => void>()
    const restoreSources = vi.fn<NonNullable<RestorePorts['restoreSources']>>(async () => [
      fromPartial<RestoreSourceResultDTO>({
        index: 0,
        result: { resource: savedOk, displaced_resources: [savedDisplaced], conflicts: [] }
      }),
      fromPartial<RestoreSourceResultDTO>({ index: 1, error: 'source not found' }),
      fromPartial<RestoreSourceResultDTO>({
        index: 2,
        result: {
          conflicts: [
            { resource_id: 'other-2', resource_title: '冲突2', source_id: 'other-src-2', location: '/taken/c.png' }
          ],
          displaced_resources: []
        }
      })
    ])

    const session = createRestoreSession(
      { allUnavailableFiles: () => [] },
      {
        chooseFilePath: async () => null,
        chooseDirectory: async () => null,
        startScan: async () => 'scan-1',
        pollScan: async () => doneUpdate(),
        cancelScan: async () => undefined,
        discardScan: async () => undefined,
        replaceScannedFileSource: async () => undefined,
        restoreSources,
        upsertResources,
        notifyWarning,
        reportError,
        lease
      }
    )

    try {
      session.openWith([urlItem('u1'), fileItem('f-bad'), fileItem('f-conflict')])
      session.prepared.value = {
        u1: 'https://new.example/u1',
        'f-bad': '/new/bad.png',
        'f-conflict': '/taken/c.png'
      }
      session.snapshots.value = { 'f-bad': 'snap-bad' }

      await session.submit()

      expect(restoreSources).toHaveBeenCalledExactlyOnceWith([
        {
          source_id: 'u1',
          target_type: SourceType.SourceTypeURL,
          location: 'https://new.example/u1'
        },
        {
          source_id: 'f-bad',
          target_type: SourceType.SourceTypeFile,
          location: '/new/bad.png',
          snapshot: 'snap-bad'
        },
        {
          source_id: 'f-conflict',
          target_type: SourceType.SourceTypeFile,
          location: '/taken/c.png'
        }
      ])
      expect(session.conflictPrompt.value).toBeNull()
      expect(notifyWarning).toHaveBeenCalledWith('有 1 项目标位置已被其他资源占用，已跳过')
      expect(reportError).toHaveBeenCalledWith(expect.any(Error), '有 1 项找回失败，请重试')
      expect((reportError.mock.calls[0]![0] as Error).message).toBe('source not found')
      expect(upsertResources).toHaveBeenCalledWith([savedOk, savedDisplaced])
      expect(session.queue.value.map(item => item.id)).toEqual(['f-bad', 'f-conflict'])
      expect(session.readyItems.value).toEqual([])
      expect(session.open.value).toBe(true)
    } finally {
      session.dispose()
      lease.dispose()
    }
  })

  it('批量找回端口下单项手动冲突仍进入 conflictPrompt，确认后以 forceTakeover 重试并回流', async () => {
    const { lease } = createTestLease()
    const upsertResources = vi.fn<(resources: unknown[]) => void>()
    const conflicts = [
      { resource_id: 'other-1', resource_title: '冲突资源', source_id: 'other-src', location: '/taken/a.png' }
    ]
    const restoreSources = vi.fn<NonNullable<RestorePorts['restoreSources']>>(async () => [
      fromPartial<RestoreSourceResultDTO>({ index: 0, result: { conflicts, displaced_resources: [] } })
    ])
    const replaceResourceSource = vi.fn<NonNullable<RestorePorts['replaceResourceSource']>>(async () => ({
      resource: fromPartial<ResourceDTO>({ id: 'res-1' }),
      conflicts: [],
      displaced_resources: [fromPartial<ResourceDTO>({ id: 'other-1' })]
    }))

    const session = createRestoreSession(
      { allUnavailableFiles: () => [] },
      {
        chooseFilePath: async () => '/taken/a.png',
        chooseDirectory: async () => null,
        startScan: async () => 'scan-1',
        pollScan: async () => doneUpdate(),
        cancelScan: async () => undefined,
        discardScan: async () => undefined,
        replaceResourceSource,
        replaceScannedFileSource: async () => undefined,
        restoreSources,
        upsertResources,
        lease
      }
    )

    try {
      const single = fileItem('f1')
      session.openWith([single])
      await session.prepare(session.queue.value[0]!)
      await session.submit()

      expect(restoreSources).toHaveBeenCalledOnce()
      expect(restoreSources).toHaveBeenCalledWith([
        { source_id: 'f1', target_type: SourceType.SourceTypeFile, location: '/taken/a.png' }
      ])
      expect(session.conflictPrompt.value?.item.id).toBe('f1')
      expect(session.conflictPrompt.value?.replacementLocation).toBe('/taken/a.png')
      expect(session.conflictPrompt.value?.conflicts).toEqual(conflicts)
      expect(session.open.value).toBe(true)
      expect(session.prepared.value.f1).toBe('/taken/a.png')

      await session.confirmConflictTakeover()
      expect(replaceResourceSource).toHaveBeenCalledExactlyOnceWith('f1', 'file', '/taken/a.png', true)
      expect(session.conflictPrompt.value).toBeNull()
      expect(upsertResources).toHaveBeenCalledWith([{ id: 'res-1' }, { id: 'other-1' }])
      expect(session.open.value).toBe(false)
    } finally {
      session.dispose()
      lease.dispose()
    }
  })
})
