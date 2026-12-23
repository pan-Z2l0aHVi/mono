import type { GalleryKindTab, GallerySortOption, GalleryTagMatchMode } from '@/stores/gallery'
import type {
  AvailabilityFilter,
  ResourceKind,
  SortDirection,
  SortOption,
  SourceType,
  TagMatchMode
} from '@/stores/library'

import type {
  UIFilterCriteriaDTO,
  UIGalleryFilterStateDTO,
  UILibraryFilterStateDTO
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'

export type ActiveUIView = 'library' | 'gallery' | 'map' | 'other'

export interface LibraryMcpFilterPatch {
  searchQuery: string
  filterTags: string[]
  tagMatchMode: TagMatchMode
  excludeTags: string[]
  untaggedOnly: boolean
  filterKind: ResourceKind | 'all'
  selectedFormats: string[]
  filterSource: SourceType | 'all'
  filterAvailability: AvailabilityFilter
  sort: SortOption
  sortDirection: SortDirection
}

export interface GalleryMcpFilterPatch {
  searchQuery: string
  includeTags: string[]
  tagMatchMode: GalleryTagMatchMode
  excludeTags: string[]
  untaggedOnly: boolean
  selectedKind: GalleryKindTab
  selectedFormats: string[]
  filterSource: SourceType | 'all'
  sort: GallerySortOption
  sortDirection: SortDirection
}

const VALID_LIBRARY_KINDS = new Set<string>(['image', 'video', 'audio', 'document', 'json', 'archive', 'web', 'file'])

const VALID_GALLERY_KINDS = new Set<string>(['image', 'video', 'audio'])

export function routePathToActiveView(path: string): ActiveUIView {
  if (path === '/library') return 'library'
  if (path === '/gallery') return 'gallery'
  if (path === '/map') return 'map'
  return 'other'
}

export function mapSortByFromMcp(sortBy?: string): SortOption {
  switch (sortBy) {
    case 'updated_at':
      return 'updatedAt'
    case 'title':
      return 'name'
    case 'tag_name':
      return 'tagName'
    case 'size_bytes':
      return 'sizeBytes'
    case 'created_at':
    default:
      return 'createdAt'
  }
}

export function mapGallerySortByFromMcp(sortBy?: string): GallerySortOption {
  const mapped = mapSortByFromMcp(sortBy)
  return mapped === 'tagName' ? 'createdAt' : mapped
}

export function mapSortByToMcp(sort: SortOption | GallerySortOption): string {
  switch (sort) {
    case 'updatedAt':
      return 'updated_at'
    case 'name':
      return 'title'
    case 'tagName':
      return 'tag_name'
    case 'sizeBytes':
      return 'size_bytes'
    case 'createdAt':
    default:
      return 'created_at'
  }
}

export function mapAvailabilityFromMcp(available?: boolean | null): AvailabilityFilter {
  if (available === true) return 'available'
  if (available === false) return 'unavailable'
  return 'all'
}

export function mapAvailabilityToMcp(filterAvailability: AvailabilityFilter): boolean | null {
  if (filterAvailability === 'available') return true
  if (filterAvailability === 'unavailable') return false
  return null
}

function normalizeTagMatchMode(mode?: string): TagMatchMode {
  return mode === 'or' ? 'or' : 'and'
}

function normalizeSortDirection(order?: string): SortDirection {
  return order === 'asc' ? 'asc' : 'desc'
}

function normalizeSourceType(sourceType?: string): SourceType | 'all' {
  if (sourceType === 'file' || sourceType === 'url') return sourceType
  return 'all'
}

function normalizeFormats(formats?: string[] | null): string[] {
  if (!Array.isArray(formats)) return []
  return formats.map(item => item.trim().replace(/^\.+/, '').toLowerCase()).filter(Boolean)
}

export function mcpCriteriaToLibraryPatch(dto?: UIFilterCriteriaDTO | null): LibraryMcpFilterPatch {
  const kindRaw = (dto?.kind ?? '').trim().toLowerCase()
  const filterKind: ResourceKind | 'all' = VALID_LIBRARY_KINDS.has(kindRaw) ? (kindRaw as ResourceKind) : 'all'
  const untaggedOnly = Boolean(dto?.untaggedOnly)
  const filterTags = untaggedOnly ? [] : [...(dto?.tags ?? [])]
  return {
    searchQuery: dto?.query ?? '',
    filterTags,
    tagMatchMode: normalizeTagMatchMode(dto?.tagMatchMode),
    excludeTags: [...(dto?.excludeTags ?? [])],
    untaggedOnly,
    filterKind,
    selectedFormats: normalizeFormats(dto?.formats),
    filterSource: normalizeSourceType(dto?.sourceType),
    filterAvailability: mapAvailabilityFromMcp(dto?.available),
    sort: mapSortByFromMcp(dto?.sortBy),
    sortDirection: normalizeSortDirection(dto?.sortOrder)
  }
}

export function mcpCriteriaToGalleryPatch(dto?: UIFilterCriteriaDTO | null): GalleryMcpFilterPatch {
  const kindRaw = (dto?.kind ?? '').trim().toLowerCase()
  // 画廊省略 kind 时显式重置为 'all'（全量替换语义）
  const selectedKind: GalleryKindTab = VALID_GALLERY_KINDS.has(kindRaw) ? (kindRaw as GalleryKindTab) : 'all'
  const untaggedOnly = Boolean(dto?.untaggedOnly)
  const includeTags = untaggedOnly ? [] : [...(dto?.tags ?? [])]
  return {
    searchQuery: dto?.query ?? '',
    includeTags,
    tagMatchMode: normalizeTagMatchMode(dto?.tagMatchMode),
    excludeTags: [...(dto?.excludeTags ?? [])],
    untaggedOnly,
    selectedKind,
    selectedFormats: normalizeFormats(dto?.formats),
    filterSource: normalizeSourceType(dto?.sourceType),
    sort: mapGallerySortByFromMcp(dto?.sortBy),
    sortDirection: normalizeSortDirection(dto?.sortOrder)
  }
}

export function libraryStateToMcpDTO(state: {
  searchQuery: string
  filterTags: string[]
  tagMatchMode: TagMatchMode
  excludeTags: string[]
  untaggedOnly: boolean
  filterKind: ResourceKind | 'all'
  selectedFormats: string[]
  filterSource: SourceType | 'all'
  filterAvailability: AvailabilityFilter
  sort: SortOption
  sortDirection: SortDirection
}): UILibraryFilterStateDTO {
  return {
    query: state.searchQuery,
    tags: [...state.filterTags],
    tagMatchMode: state.tagMatchMode,
    excludeTags: [...state.excludeTags],
    untaggedOnly: state.untaggedOnly,
    kind: state.filterKind === 'all' ? '' : state.filterKind,
    formats: [...state.selectedFormats],
    sourceType: state.filterSource === 'all' ? '' : state.filterSource,
    available: mapAvailabilityToMcp(state.filterAvailability),
    sortBy: mapSortByToMcp(state.sort),
    sortOrder: state.sortDirection
  }
}

export function galleryStateToMcpDTO(state: {
  searchQuery: string
  includeTags: string[]
  tagMatchMode: GalleryTagMatchMode
  excludeTags: string[]
  untaggedOnly: boolean
  selectedKind: GalleryKindTab
  selectedFormats: string[]
  filterSource: SourceType | 'all'
  sort: GallerySortOption
  sortDirection: SortDirection
}): UIGalleryFilterStateDTO {
  return {
    query: state.searchQuery,
    tags: [...state.includeTags],
    tagMatchMode: state.tagMatchMode,
    excludeTags: [...state.excludeTags],
    untaggedOnly: state.untaggedOnly,
    kind: state.selectedKind === 'all' ? '' : state.selectedKind,
    formats: [...state.selectedFormats],
    sourceType: state.filterSource === 'all' ? '' : state.filterSource,
    sortBy: mapSortByToMcp(state.sort),
    sortOrder: state.sortDirection
  }
}
