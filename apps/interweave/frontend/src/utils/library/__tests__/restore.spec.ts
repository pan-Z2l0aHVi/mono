import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vite-plus/test'

import type { RestoreSourceInputDTO, RestoreSourceResultDTO } from '@/services/library'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import {
  ResourceKind,
  SourceType
} from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import {
  createLibraryRestoreQueue,
  normalizeLibraryURL,
  restoreLibraryQueue,
  type LibraryRestoreQueueItem
} from '../restore'

function source(id: string, type: ResourceSourceView['type']): ResourceSourceView {
  return {
    id,
    type,
    location: type === 'file' ? '/old/file.txt' : 'https://example.com/old',
    available: false,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: null,
    thumbnailUrl: null,
    metadata: null
  }
}

function resource(id: string, itemSource: ResourceSourceView): ResourceView {
  return {
    id,
    title: `Resource ${id}`,
    note: '',
    createdAt: 0,
    updatedAt: 0,
    sources: [itemSource],
    preferred: itemSource,
    tags: [],
    tagNames: [],
    available: false,
    kind: 'unknown',
    sizeBytes: null
  }
}

function queueItem(id: string, kind: LibraryRestoreQueueItem['kind']): LibraryRestoreQueueItem {
  return {
    id,
    sourceId: `source-${id}`,
    resourceId: `resource-${id}`,
    resourceTitle: `Resource ${id}`,
    resourceKind: ResourceKind.ResourceKindFile,
    kind,
    location: kind === 'file' ? `/old/${id}.txt` : `https://example.com/${id}`,
    replacementLocation: kind === 'file' ? '' : `https://example.com/${id}`
  }
}

describe('library restore queue', () => {
  it('按选中资源的首个失效来源建立队列', () => {
    const fileSource = source('file-source', 'file')
    const urlSource = source('url-source', 'url')
    const availableSource = { ...urlSource, id: 'available-source', available: true }
    const urlResource = {
      ...resource('url-resource', urlSource),
      sources: [urlSource, availableSource]
    }

    expect(createLibraryRestoreQueue([resource('file-resource', fileSource), urlResource])).toEqual([
      expect.objectContaining({ id: 'file-source', kind: 'file', replacementLocation: '' }),
      expect.objectContaining({ id: 'url-source', kind: 'url', replacementLocation: urlSource.location })
    ])
  })

  it('校验找回 URL', () => {
    expect(normalizeLibraryURL(' https://example.com/new ')).toBe('https://example.com/new')
    expect(normalizeLibraryURL('file:///tmp/new')).toBeNull()
    expect(normalizeLibraryURL('not a URL')).toBeNull()
  })

  it('逐项替换，失败后继续保存其他项', async () => {
    const items = [
      { ...queueItem('first', 'file'), replacementLocation: '/new/file.txt' },
      queueItem('second', 'url'),
      { ...queueItem('third', 'file'), replacementLocation: '/new/third.txt' }
    ]
    const failure = new Error('replace failed')
    const replaceSource = vi.fn<(sourceId: string, input: string) => Promise<unknown>>(async sourceId => {
      if (sourceId === 'source-second') throw failure
    })
    const replaceScannedFileSource = vi.fn<(sourceId: string, inputPath: string, snapshot: string) => Promise<unknown>>(
      async () => undefined
    )
    const result = await restoreLibraryQueue(items, { replaceSource, replaceScannedFileSource })
    expect(replaceSource).toHaveBeenCalledTimes(3)
    expect(replaceSource).toHaveBeenCalledWith('source-first', '/new/file.txt')
    expect(result.completedIds).toEqual(['first', 'third'])
    expect(result.failures).toEqual([{ item: items[1], cause: failure }])
  })

  it('批量优先路径：一次提交合并为一次 restoreSources，混合 snapshot 与普通替换并保留部分失败', async () => {
    const items = [
      { ...queueItem('first', 'file'), replacementLocation: '/new/first.txt', scanSnapshot: 'snap-first' },
      queueItem('second', 'url'),
      { ...queueItem('third', 'file'), replacementLocation: '' },
      { ...queueItem('fourth', 'file'), replacementLocation: '/new/fourth.txt' }
    ]
    const restoreSources = vi.fn<(inputs: RestoreSourceInputDTO[]) => Promise<RestoreSourceResultDTO[]>>(async () => [
      fromPartial<RestoreSourceResultDTO>({
        index: 0,
        result: { resource: { id: 'res-first' }, conflicts: [], displaced_resources: [] }
      }),
      fromPartial<RestoreSourceResultDTO>({ index: 1, error: 'source not found' }),
      fromPartial<RestoreSourceResultDTO>({
        index: 2,
        result: { resource: { id: 'res-fourth' }, conflicts: [], displaced_resources: [] }
      })
    ])

    const result = await restoreLibraryQueue(items, { restoreSources })

    expect(restoreSources).toHaveBeenCalledExactlyOnceWith([
      {
        source_id: 'source-first',
        target_type: SourceType.SourceTypeFile,
        location: '/new/first.txt',
        snapshot: 'snap-first'
      },
      {
        source_id: 'source-second',
        target_type: SourceType.SourceTypeURL,
        location: 'https://example.com/second'
      },
      {
        source_id: 'source-fourth',
        target_type: SourceType.SourceTypeFile,
        location: '/new/fourth.txt'
      }
    ])
    expect(result.completedIds).toEqual(['first', 'fourth'])
    expect(result.results.map(entry => entry.item.id)).toEqual(['first', 'fourth'])
    expect(result.failures.map(failure => failure.item.id)).toEqual(['second', 'third'])
    expect((result.failures[0]!.cause as Error).message).toBe('source not found')
    expect((result.failures[1]!.cause as Error).message).toBe('请选择新文件')
  })

  it('批量路径把位置冲突保留在该项 result.conflicts 而不是记失败', async () => {
    const item = { ...queueItem('conflict', 'file'), replacementLocation: '/taken.txt' }
    const conflicts = [
      { resource_id: 'other', resource_title: 'Other', source_id: 'source-other', location: '/taken.txt' }
    ]
    const restoreSources = vi.fn<(inputs: RestoreSourceInputDTO[]) => Promise<RestoreSourceResultDTO[]>>(async () => [
      fromPartial<RestoreSourceResultDTO>({
        index: 0,
        result: { conflicts, displaced_resources: [] }
      })
    ])

    const result = await restoreLibraryQueue([item], { restoreSources })

    expect(result.completedIds).toEqual(['conflict'])
    expect(result.failures).toEqual([])
    expect(result.results).toHaveLength(1)
    expect(result.results[0]!.result.conflicts).toEqual(conflicts)
  })

  it('批量路径空队列不调用批量 API', async () => {
    const restoreSources = vi.fn<(inputs: RestoreSourceInputDTO[]) => Promise<RestoreSourceResultDTO[]>>(async () => [])

    const result = await restoreLibraryQueue([], { restoreSources })

    expect(restoreSources).not.toHaveBeenCalled()
    expect(result).toEqual({ completedIds: [], failures: [], results: [] })
  })

  it('批量 API 整体拒绝时所有有效项都记为失败且保留输入顺序', async () => {
    const items = [
      { ...queueItem('first', 'file'), replacementLocation: '/new/first.txt' },
      { ...queueItem('second', 'file'), replacementLocation: '/new/second.txt' }
    ]
    const failure = new Error('ipc down')
    const restoreSources = vi.fn<(inputs: RestoreSourceInputDTO[]) => Promise<RestoreSourceResultDTO[]>>(async () => {
      throw failure
    })

    const result = await restoreLibraryQueue(items, { restoreSources })

    expect(result.completedIds).toEqual([])
    expect(result.failures).toEqual([
      { item: items[0], cause: failure },
      { item: items[1], cause: failure }
    ])
  })
})
