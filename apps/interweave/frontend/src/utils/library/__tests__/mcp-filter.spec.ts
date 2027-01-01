import { describe, expect, it } from 'vite-plus/test'

import {
  galleryStateToMcpDTO,
  libraryStateToMcpDTO,
  mapAvailabilityFromMcp,
  mapAvailabilityToMcp,
  mapGallerySortByFromMcp,
  mapSortByFromMcp,
  mapSortByToMcp,
  mcpCriteriaToGalleryPatch,
  mcpCriteriaToLibraryPatch,
  routePathToActiveView
} from '../mcp-filter'

describe('mcp-filter mapping', () => {
  it('maps route paths to active view', () => {
    expect(routePathToActiveView('/library')).toBe('library')
    expect(routePathToActiveView('/gallery')).toBe('gallery')
    expect(routePathToActiveView('/map')).toBe('map')
    expect(routePathToActiveView('/extensions')).toBe('extensions')
    expect(routePathToActiveView('/unknown')).toBe('other')
  })

  it('maps sort fields and availability bidirectionally', () => {
    expect(mapSortByFromMcp('updated_at')).toBe('updatedAt')
    expect(mapSortByFromMcp('title')).toBe('name')
    expect(mapSortByFromMcp('tag_name')).toBe('tagName')
    expect(mapSortByFromMcp('size_bytes')).toBe('sizeBytes')
    expect(mapSortByFromMcp('created_at')).toBe('createdAt')
    expect(mapSortByFromMcp('')).toBe('createdAt')

    expect(mapGallerySortByFromMcp('tag_name')).toBe('tagName')
    expect(mapGallerySortByFromMcp('size_bytes')).toBe('sizeBytes')

    expect(mapSortByToMcp('updatedAt')).toBe('updated_at')
    expect(mapSortByToMcp('name')).toBe('title')
    expect(mapSortByToMcp('tagName')).toBe('tag_name')
    expect(mapSortByToMcp('sizeBytes')).toBe('size_bytes')
    expect(mapSortByToMcp('createdAt')).toBe('created_at')

    expect(mapAvailabilityFromMcp(true)).toBe('available')
    expect(mapAvailabilityFromMcp(false)).toBe('unavailable')
    expect(mapAvailabilityFromMcp(null)).toBe('all')
    expect(mapAvailabilityFromMcp(undefined)).toBe('all')

    expect(mapAvailabilityToMcp('available')).toBe(true)
    expect(mapAvailabilityToMcp('unavailable')).toBe(false)
    expect(mapAvailabilityToMcp('all')).toBeNull()
  })

  it('converts UIFilterCriteriaDTO to library patch with normalization and untaggedOnly precedence', () => {
    const patch = mcpCriteriaToLibraryPatch({
      query: 'report',
      tags: ['work'],
      tagMatchMode: 'or',
      excludeTags: ['draft'],
      untaggedOnly: true,
      kind: 'DOCUMENT',
      kinds: ['image', 'document'],
      formats: [' .PDF ', 'md', ''],
      sourceType: 'file',
      available: false,
      sortBy: 'size_bytes',
      sortOrder: 'asc'
    })

    expect(patch).toEqual({
      searchQuery: 'report',
      filterTags: [],
      tagMatchMode: 'or',
      excludeTags: ['draft'],
      untaggedOnly: true,
      filterKinds: ['document', 'image'],
      selectedFormats: ['pdf', 'md'],
      filterSource: 'file',
      filterIngestionOrigins: [],
      filterAvailability: 'unavailable',
      aiFilter: null,
      useAiOrder: false,
      sort: 'sizeBytes',
      sortDirection: 'asc'
    })
  })

  it('converts UIFilterCriteriaDTO to gallery patch and resets omitted/non-media kind to all', () => {
    const omittedKind = mcpCriteriaToGalleryPatch({
      query: 'sunset',
      tags: ['travel'],
      tagMatchMode: 'and',
      excludeTags: [],
      untaggedOnly: false,
      kind: '',
      formats: ['.PNG'],
      sourceType: 'url',
      available: true,
      sortBy: 'updated_at',
      sortOrder: 'desc'
    })
    expect(omittedKind.selectedKind).toBe('all')
    expect(omittedKind.selectedFormats).toEqual(['png'])
    expect(omittedKind.sort).toBe('updatedAt')

    const nonMediaKind = mcpCriteriaToGalleryPatch({
      query: '',
      tags: [],
      tagMatchMode: 'and',
      excludeTags: [],
      untaggedOnly: false,
      kind: 'document',
      formats: [],
      sourceType: '',
      available: null,
      sortBy: 'created_at',
      sortOrder: 'desc'
    })
    expect(nonMediaKind.selectedKind).toBe('all')

    const singleMediaKinds = mcpCriteriaToGalleryPatch({
      query: '',
      tags: [],
      tagMatchMode: 'and',
      excludeTags: [],
      untaggedOnly: false,
      kind: '',
      kinds: ['video'],
      formats: [],
      sourceType: '',
      available: null,
      sortBy: 'tag_name',
      sortOrder: 'asc'
    })
    expect(singleMediaKinds.selectedKind).toBe('video')
    expect(singleMediaKinds.sort).toBe('tagName')

    const multiMediaKinds = mcpCriteriaToGalleryPatch({
      query: '',
      tags: [],
      tagMatchMode: 'and',
      excludeTags: [],
      untaggedOnly: false,
      kind: '',
      kinds: ['image', 'video'],
      formats: [],
      sourceType: '',
      available: null,
      sortBy: 'created_at',
      sortOrder: 'desc'
    })
    expect(multiMediaKinds.selectedKind).toBe('all')
  })

  it('serializes library and gallery store states to MCP DTOs', () => {
    expect(
      libraryStateToMcpDTO({
        searchQuery: 'q',
        filterTags: ['a'],
        tagMatchMode: 'or',
        excludeTags: ['b'],
        untaggedOnly: false,
        filterKinds: ['image' as never, 'unknown'],
        selectedFormats: ['pdf'],
        filterSource: 'all',
        filterAvailability: 'available',
        sort: 'tagName',
        sortDirection: 'asc'
      })
    ).toEqual({
      query: 'q',
      tags: ['a'],
      tagMatchMode: 'or',
      excludeTags: ['b'],
      untaggedOnly: false,
      kind: 'image',
      kinds: ['image'],
      formats: ['pdf'],
      sourceType: '',
      origin: '',
      origins: [],
      available: true,
      aiFilter: null,
      useAIOrder: false,
      sortBy: 'tag_name',
      sortOrder: 'asc'
    })

    expect(
      galleryStateToMcpDTO({
        searchQuery: 'pic',
        includeTags: ['trip'],
        tagMatchMode: 'and',
        excludeTags: ['blur'],
        untaggedOnly: false,
        selectedKind: 'image',
        selectedFormats: ['jpg'],
        filterSource: 'file',
        sort: 'sizeBytes',
        sortDirection: 'desc'
      })
    ).toEqual({
      query: 'pic',
      tags: ['trip'],
      tagMatchMode: 'and',
      excludeTags: ['blur'],
      untaggedOnly: false,
      kind: 'image',
      formats: ['jpg'],
      sourceType: 'file',
      origin: '',
      origins: [],
      aiFilter: null,
      useAIOrder: false,
      sortBy: 'size_bytes',
      sortOrder: 'desc'
    })
  })

  it('maps aiFilter and useAIOrder bidirectionally with deduplication and normalization', () => {
    const libPatch = mcpCriteriaToLibraryPatch({
      aiFilter: {
        resourceIds: [' r2 ', 'r1', 'r2', ''],
        label: ' 这个人的图片 ',
        description: ' 按相关度排序 '
      },
      useAIOrder: true
    })
    expect(libPatch.aiFilter).toEqual({
      resourceIds: ['r2', 'r1'],
      label: '这个人的图片',
      description: '按相关度排序'
    })
    expect(libPatch.useAiOrder).toBe(true)

    const galPatch = mcpCriteriaToGalleryPatch({
      aiFilter: { resourceIds: ['img-1'] },
      useAIOrder: false
    })
    expect(galPatch.aiFilter).toEqual({
      resourceIds: ['img-1'],
      label: '',
      description: ''
    })
    expect(galPatch.useAiOrder).toBe(false)

    // useAIOrder without valid aiFilter must normalize to false
    const emptyAi = mcpCriteriaToLibraryPatch({
      aiFilter: { resourceIds: ['   '] },
      useAIOrder: true
    })
    expect(emptyAi.aiFilter).toBeNull()
    expect(emptyAi.useAiOrder).toBe(false)

    const libDto = libraryStateToMcpDTO({
      searchQuery: '',
      filterTags: [],
      tagMatchMode: 'and',
      excludeTags: [],
      untaggedOnly: false,
      filterKinds: [],
      selectedFormats: [],
      filterSource: 'all',
      filterAvailability: 'all',
      aiFilter: { resourceIds: ['r2', 'r1'], label: '精选', description: '说明' },
      useAiOrder: true,
      sort: 'createdAt',
      sortDirection: 'desc'
    })
    expect(libDto.aiFilter).toEqual({ resourceIds: ['r2', 'r1'], label: '精选', description: '说明' })
    expect(libDto.useAIOrder).toBe(true)
  })

  it('maps multi-select ingestion origins bidirectionally and keeps singular origin only for single selection', () => {
    const libPatch = mcpCriteriaToLibraryPatch({
      origin: 'rss',
      origins: ['MANUAL', 'rss', 'manual', 'bogus']
    })
    expect(libPatch.filterIngestionOrigins).toEqual(['rss', 'manual'])

    const multiDto = libraryStateToMcpDTO({
      ...libPatch,
      filterIngestionOrigins: libPatch.filterIngestionOrigins
    })
    expect(multiDto.origin).toBe('')
    expect(multiDto.origins).toEqual(['rss', 'manual'])

    const singleDto = libraryStateToMcpDTO({
      ...libPatch,
      filterIngestionOrigins: ['sync_folder']
    })
    expect(singleDto.origin).toBe('sync_folder')
    expect(singleDto.origins).toEqual(['sync_folder'])

    const galPatch = mcpCriteriaToGalleryPatch({
      origins: ['sync_folder', 'rss']
    })
    expect(galPatch.filterIngestionOrigins).toEqual(['sync_folder', 'rss'])
    const galDto = galleryStateToMcpDTO({
      ...galPatch,
      filterIngestionOrigins: galPatch.filterIngestionOrigins
    })
    expect(galDto.origin).toBe('')
    expect(galDto.origins).toEqual(['sync_folder', 'rss'])
  })
})
