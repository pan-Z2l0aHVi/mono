import { defineLocal } from '@greypan/browser-kit'
import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'

import {
  extractSourceFormat,
  filterAndSortGallery,
  formatMediaDuration,
  isGalleryMediaResource,
  isGalleryRenderableResource,
  useGalleryStore
} from '../gallery'
import { useLibraryStore, type ResourceKind, type ResourceView } from '../library'

function makeResource(overrides: Partial<ResourceView> = {}): ResourceView {
  const kind = overrides.kind ?? ('image' as ResourceKind)
  const id = overrides.id ?? 'res-1'
  const sourceType = overrides.preferred?.type ?? 'file'
  const location = overrides.preferred?.location ?? `/tmp/${id}.jpg`
  const available = overrides.available ?? true
  const preferred = overrides.preferred ?? {
    id: `src-${id}`,
    resourceId: id,
    type: sourceType,
    location,
    available,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: sourceType === 'file' ? `/resource-media/src-${id}` : null,
    thumbnailUrl: `/resource-thumbnail/src-${id}`,
    metadata: null,
    width: 800,
    height: 600,
    durationMs: 0
  }
  return fromPartial<ResourceView>({
    id,
    title: overrides.title ?? `Title ${id}`,
    note: overrides.note ?? '',
    createdAt: overrides.createdAt ?? 100,
    updatedAt: overrides.updatedAt ?? 100,
    sources: overrides.sources ?? [preferred],
    preferred,
    tags: overrides.tags ?? [],
    tagNames: overrides.tagNames ?? [],
    available,
    kind,
    sizeBytes: overrides.sizeBytes ?? 1024
  })
}

describe('gallery store & helpers', () => {
  beforeEach(() => {
    window.localStorage.clear()
    setActivePinia(createPinia())
  })

  afterEach(() => {
    window.localStorage.clear()
  })

  it('includes only image, video, audio kinds based on Resource.kind', () => {
    expect(isGalleryMediaResource(makeResource({ kind: 'image' as ResourceKind }))).toBe(true)
    expect(isGalleryMediaResource(makeResource({ kind: 'video' as ResourceKind }))).toBe(true)
    expect(isGalleryMediaResource(makeResource({ kind: 'audio' as ResourceKind }))).toBe(true)
    expect(isGalleryMediaResource(makeResource({ kind: 'document' as ResourceKind }))).toBe(false)
    expect(isGalleryMediaResource(makeResource({ kind: 'web' as ResourceKind }))).toBe(false)
  })

  it('treats unavailable or missing-dimension image/video as non-renderable while allowing valid URLs & audio', () => {
    expect(isGalleryRenderableResource(makeResource({ kind: 'image' as ResourceKind }))).toBe(true)
    expect(isGalleryRenderableResource(makeResource({ kind: 'image' as ResourceKind, available: false }))).toBe(false)
    expect(
      isGalleryRenderableResource(
        makeResource({
          kind: 'image' as ResourceKind,
          preferred: { ...makeResource().preferred!, width: 0, height: 0 }
        })
      )
    ).toBe(false)
    expect(
      isGalleryRenderableResource(
        makeResource({
          kind: 'video' as ResourceKind,
          preferred: { ...makeResource().preferred!, width: 1280, height: 0 }
        })
      )
    ).toBe(false)
    expect(
      isGalleryRenderableResource(
        makeResource({
          kind: 'image' as ResourceKind,
          preferred: {
            ...makeResource().preferred!,
            type: 'url',
            location: 'https://example.com/pic.jpg',
            width: 1024,
            height: 768
          }
        })
      )
    ).toBe(true)
    expect(
      isGalleryRenderableResource(
        makeResource({
          kind: 'audio' as ResourceKind,
          preferred: { ...makeResource().preferred!, width: 0, height: 0 }
        })
      )
    ).toBe(true)
  })

  it('extracts lowercase format from local and URL locations', () => {
    expect(
      extractSourceFormat(makeResource({ preferred: { ...makeResource().preferred!, location: '/a/b/Photo.PNG' } }))
    ).toBe('png')
    expect(
      extractSourceFormat(
        makeResource({
          preferred: {
            ...makeResource().preferred!,
            type: 'url',
            location: 'https://example.com/clip.MP4?token=123#t=1'
          }
        })
      )
    ).toBe('mp4')
  })

  it('formats media duration cleanly', () => {
    expect(formatMediaDuration(0)).toBe('')
    expect(formatMediaDuration(65_000)).toBe('01:05')
    expect(formatMediaDuration(3_661_000)).toBe('1:01:01')
  })

  it('applies composite filters without treating media kind tab as an active filter chip', () => {
    const library = useLibraryStore()
    const gallery = useGalleryStore()

    library.resources = [
      makeResource({
        id: 'img-1',
        kind: 'image' as ResourceKind,
        title: 'Alpha',
        tagNames: ['nature', 'kyoto'],
        createdAt: 10,
        sizeBytes: 500
      }),
      makeResource({
        id: 'vid-1',
        kind: 'video' as ResourceKind,
        title: 'Beta',
        tagNames: ['kyoto'],
        createdAt: 30,
        sizeBytes: 2000
      }),
      makeResource({
        id: 'aud-1',
        kind: 'audio' as ResourceKind,
        title: 'Gamma',
        tagNames: [],
        createdAt: 20,
        sizeBytes: 1000,
        preferred: { ...makeResource().preferred!, id: 's-aud-1', location: '/music/gamma.flac', width: 0, height: 0 }
      }),
      makeResource({
        id: 'img-dead',
        kind: 'image' as ResourceKind,
        title: 'Dead',
        available: false,
        createdAt: 40,
        sizeBytes: 3000
      }),
      makeResource({
        id: 'img-no-meta',
        kind: 'image' as ResourceKind,
        title: 'NoMeta',
        createdAt: 45,
        preferred: { ...makeResource().preferred!, id: 's-no-meta', width: 0, height: 0 }
      }),
      makeResource({ id: 'doc-1', kind: 'document' as ResourceKind, title: 'Doc', createdAt: 50 })
    ]

    // Default hides unavailable, missing-meta image/video, and non-media; sorted by createdAt desc
    expect(gallery.filteredResources.map(r => r.id)).toEqual(['vid-1', 'aud-1', 'img-1'])

    // Media kind tab is single-select and does not trigger hasActiveFilter or resetFilters()
    gallery.setKind('video')
    expect(gallery.hasActiveFilter).toBe(false)
    expect(gallery.filteredResources.map(r => r.id)).toEqual(['vid-1'])
    gallery.resetFilters()
    expect(gallery.selectedKind).toBe('video')
    gallery.setKind('all')

    // Tag AND / OR / NOT
    gallery.toggleIncludeTag('nature')
    gallery.toggleIncludeTag('kyoto')
    expect(gallery.filteredResources.map(r => r.id)).toEqual(['img-1'])

    gallery.tagMatchMode = 'or'
    expect(gallery.filteredResources.map(r => r.id)).toEqual(['vid-1', 'img-1'])

    gallery.toggleExcludeTag('nature')
    expect(gallery.filteredResources.map(r => r.id)).toEqual(['vid-1'])

    // Untagged only clears includeTags
    gallery.resetFilters()
    gallery.toggleIncludeTag('nature')
    expect(gallery.includeTags).toEqual(['nature'])
    gallery.setUntaggedOnly(true)
    expect(gallery.includeTags).toEqual([])
    expect(gallery.filteredResources.map(r => r.id)).toEqual(['aud-1'])

    // Format + sizeBytes sort
    gallery.resetFilters()
    gallery.sort = 'sizeBytes'
    gallery.sortDirection = 'desc'
    expect(gallery.filteredResources.map(r => r.id)).toEqual(['vid-1', 'aud-1', 'img-1'])

    gallery.toggleFormat('flac')
    expect(gallery.filteredResources.map(r => r.id)).toEqual(['aud-1'])

    // TagName sort matches library store compareByTagName semantics
    gallery.resetFilters()
    gallery.sort = 'tagName'
    gallery.sortDirection = 'asc'
    expect(gallery.filteredResources.map(r => r.id)).toEqual(['aud-1', 'img-1', 'vid-1'])
    gallery.sortDirection = 'desc'
    expect(gallery.filteredResources.map(r => r.id)).toEqual(['vid-1', 'img-1', 'aud-1'])
  })

  it('persists 3-tier cardSize via browser-kit storage and reads legacy raw values', () => {
    const gallery = useGalleryStore()
    expect(gallery.cardSize).toBe('medium')
    gallery.cardSize = 'large'
    expect(defineLocal().get('interweave.gallery.cardSize')).toBe('large')

    // 旧版裸字符串值仍可读取（codec 对无信封原文返回）。
    window.localStorage.setItem('interweave.gallery.cardSize', 'small')
    setActivePinia(createPinia())
    expect(useGalleryStore().cardSize).toBe('small')
  })

  it('filterAndSortGallery matches keyword in title, note, tags, and location', () => {
    const items = [
      makeResource({ id: '1', title: 'Sunset', note: 'beach trip', tagNames: ['summer'] }),
      makeResource({ id: '2', title: 'Forest', note: '', tagNames: ['green'] })
    ]
    const res = filterAndSortGallery(items, {
      selectedKind: 'all',
      searchQuery: 'beach',
      includeTags: [],
      tagMatchMode: 'and',
      excludeTags: [],
      untaggedOnly: false,
      filterSource: 'all',
      selectedFormats: [],
      sort: 'createdAt',
      sortDirection: 'desc'
    })
    expect(res.map(r => r.id)).toEqual(['1'])
  })

  it('filterAndSortGallery matches non-preferred sources location and applyMcpFilter/clearMcpFilter tracks filterOrigin', () => {
    const gallery = useGalleryStore()
    const base = makeResource({ id: 'img-multi', kind: 'image' as ResourceKind, title: 'Photo' })
    const withBackup = {
      ...base,
      sources: [
        ...base.sources,
        {
          ...base.preferred!,
          id: 's-backup',
          isPreferred: false,
          location: 'https://cdn.example.com/archive-xyz.png'
        }
      ]
    }
    const res = filterAndSortGallery([withBackup], {
      selectedKind: 'all',
      searchQuery: 'archive-xyz',
      includeTags: [],
      tagMatchMode: 'and',
      excludeTags: [],
      untaggedOnly: false,
      filterSource: 'all',
      selectedFormats: [],
      sort: 'createdAt',
      sortDirection: 'desc'
    })
    expect(res.map(r => r.id)).toEqual(['img-multi'])

    gallery.applyMcpFilter({
      searchQuery: 'sunset',
      includeTags: ['trip'],
      tagMatchMode: 'or',
      excludeTags: ['blur'],
      untaggedOnly: false,
      selectedKind: 'video',
      selectedFormats: ['mp4'],
      filterSource: 'file',
      aiFilter: null,
      useAiOrder: false,
      sort: 'sizeBytes',
      sortDirection: 'asc'
    })
    expect(gallery.filterOrigin).toBe('mcp')
    expect(gallery.selectedKind).toBe('video')

    gallery.clearMcpFilter(false)
    expect(gallery.filterOrigin).toBe('user')
    expect(gallery.selectedKind).toBe('video')

    gallery.clearMcpFilter(true)
    expect(gallery.selectedKind).toBe('all')
  })

  it('画廊先预过滤可渲染媒体再与 AI 筛选取交集并支持 AI 顺序与确定性排序切换', () => {
    const library = useLibraryStore()
    const gallery = useGalleryStore()

    library.resources = [
      makeResource({ id: 'img-a', kind: 'image' as ResourceKind, title: 'A', createdAt: 100, tagNames: ['person'] }),
      makeResource({ id: 'img-b', kind: 'image' as ResourceKind, title: 'B', createdAt: 200, tagNames: ['person'] }),
      makeResource({
        id: 'doc-1',
        kind: 'document' as ResourceKind,
        title: 'Doc',
        createdAt: 300,
        tagNames: ['person']
      }),
      makeResource({
        id: 'broken-img',
        kind: 'image' as ResourceKind,
        title: 'Broken',
        available: false,
        createdAt: 400
      })
    ]

    gallery.applyMcpFilter({
      searchQuery: '',
      includeTags: [],
      tagMatchMode: 'and',
      excludeTags: [],
      untaggedOnly: false,
      selectedKind: 'all',
      selectedFormats: [],
      filterSource: 'all',
      aiFilter: { resourceIds: ['doc-1', 'broken-img', 'img-b', 'img-a'], label: '这个人的所有图片', description: '' },
      useAiOrder: true,
      sort: 'createdAt',
      sortDirection: 'desc'
    })

    // 非媒体与失效图片被画廊预过滤掉，剩余按 AI 顺序 [img-b, img-a]
    expect(gallery.hasActiveFilter).toBe(true)
    expect(gallery.filteredResources.map(r => r.id)).toEqual(['img-b', 'img-a'])

    // 切换排序方向即退出 AI 顺序，保留 AI 筛选
    gallery.setSortDirection('asc')
    expect(gallery.useAiOrder).toBe(false)
    expect(gallery.aiFilter).not.toBeNull()
    expect(gallery.filteredResources.map(r => r.id)).toEqual(['img-a', 'img-b'])

    // 仅移除 AI 筛选，保留其他本地条件
    gallery.toggleIncludeTag('person')
    gallery.clearAiFilter()
    expect(gallery.aiFilter).toBeNull()
    expect(gallery.includeTags).toEqual(['person'])
  })
})
