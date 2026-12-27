import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vite-plus/test'

import { useGalleryStore } from '@/stores/gallery'
import { toResourceView, useLibraryStore } from '@/stores/library'
import {
  galleryStateToMcpDTO,
  libraryStateToMcpDTO,
  mcpCriteriaToGalleryPatch,
  mcpCriteriaToLibraryPatch
} from '@/utils/library/mcp-filter'

import type { ResourceDTO } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import {
  IngestionOrigin,
  ResourceKind,
  SourceType,
  TagColor
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

function makeResourceDTO(overrides: Partial<ResourceDTO> = {}): ResourceDTO {
  return {
    id: 'res-1',
    title: 'Sample',
    note: '',
    created_at: 1000,
    updated_at: 1000,
    sources: [
      {
        id: 'src-1',
        resource_id: 'res-1',
        created_at: 1000,
        updated_at: 1000,
        type: SourceType.SourceTypeURL,
        location: 'https://example.com/image.png',
        available: true,
        is_preferred: true,
        order_index: 0,
        media_url: undefined,
        thumbnail_url: undefined,
        metadata: null,
        width: 800,
        height: 600,
        duration_ms: 0
      }
    ],
    tags: [],
    manual: true,
    ingestion_origin: IngestionOrigin.IngestionOriginManual,
    kind: ResourceKind.ResourceKindImage,
    size_bytes: null,
    ...overrides
  }
}

describe('RSS 入库方式与受保护标签前端 store 契约', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('toResourceView 正确映射 ingestion_origin 与 TagView.protected', () => {
    const view = toResourceView(
      makeResourceDTO({
        id: 'rss-1',
        manual: false,
        ingestion_origin: IngestionOrigin.IngestionOriginRSS,
        tags: [
          { id: 't1', name: '科技周刊', color: TagColor.TagColorBlue, protected: true, created_at: 1 },
          { id: 't2', name: '待读', color: TagColor.TagColorTeal, protected: false, created_at: 1 }
        ]
      })
    )

    expect(view.ingestionOrigin).toBe('rss')
    expect(view.tags[0]?.protected).toBe(true)
    expect(view.tags[1]?.protected).toBe(false)
  })

  it('library 与 gallery store 支持按 filterIngestionOrigin 筛选、计入高级筛选数并在 reset 后归零', () => {
    const library = useLibraryStore()
    const gallery = useGalleryStore()

    library.setResources([
      makeResourceDTO({ id: 'm1', title: 'Manual Img', ingestion_origin: IngestionOrigin.IngestionOriginManual }),
      makeResourceDTO({
        id: 's1',
        title: 'Sync Img',
        manual: false,
        ingestion_origin: IngestionOrigin.IngestionOriginSyncFolder
      }),
      makeResourceDTO({
        id: 'r1',
        title: 'RSS Img',
        manual: false,
        ingestion_origin: IngestionOrigin.IngestionOriginRSS,
        tags: [{ id: 't-rss', name: 'RSSFeed', color: TagColor.TagColorOrange, protected: true, created_at: 1 }]
      })
    ])

    expect(library.protectedTagNames).toEqual({ RSSFeed: true })
    expect(library.advancedFilterCount).toBe(0)
    expect(library.hasActiveFilter).toBe(false)

    library.setFilterIngestionOrigin('rss')
    expect(library.filteredResources.map(item => item.id)).toEqual(['r1'])
    expect(library.advancedFilterCount).toBe(1)
    expect(library.hasActiveFilter).toBe(true)

    gallery.setFilterIngestionOrigin('sync_folder')
    expect(gallery.filteredResources.map(item => item.id)).toEqual(['s1'])
    expect(gallery.hasActiveFilter).toBe(true)

    library.resetFilters()
    gallery.resetFilters()
    expect(library.filterIngestionOrigin).toBe('all')
    expect(library.filteredResources).toHaveLength(3)
    expect(gallery.filterIngestionOrigin).toBe('all')
    expect(gallery.filteredResources).toHaveLength(3)
  })

  it('MCP UI 筛选转换往返保留 origin ↔ filterIngestionOrigin', () => {
    const libPatch = mcpCriteriaToLibraryPatch({ origin: 'rss', sourceType: 'url' })
    expect(libPatch.filterIngestionOrigin).toBe('rss')

    const libDto = libraryStateToMcpDTO({
      ...libPatch,
      filterIngestionOrigin: libPatch.filterIngestionOrigin
    })
    expect(libDto.origin).toBe('rss')

    const galPatch = mcpCriteriaToGalleryPatch({ origin: 'sync_folder' })
    expect(galPatch.filterIngestionOrigin).toBe('sync_folder')

    const galDto = galleryStateToMcpDTO({
      ...galPatch,
      filterIngestionOrigin: galPatch.filterIngestionOrigin
    })
    expect(galDto.origin).toBe('sync_folder')
  })
})
