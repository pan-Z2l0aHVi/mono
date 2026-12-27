import type { GalleryKindTab, GallerySortOption, GalleryTagMatchMode } from '@/stores/gallery'
import type {
  AvailabilityFilter,
  IngestionOriginFilter,
  ResourceKind,
  SortDirection,
  SortOption,
  SourceType,
  TagMatchMode
} from '@/stores/library'
import { normalizeAiFilter, type AiFilterState } from '@/utils/library/resource-filter'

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
  filterKinds: ResourceKind[]
  selectedFormats: string[]
  filterSource: SourceType | 'all'
  filterIngestionOrigin?: IngestionOriginFilter
  filterAvailability: AvailabilityFilter
  aiFilter: AiFilterState | null
  useAiOrder: boolean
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
  filterIngestionOrigin?: IngestionOriginFilter
  aiFilter: AiFilterState | null
  useAiOrder: boolean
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
  return mapSortByFromMcp(sortBy)
}

export function mapSortByToMcp(sort: SortOption): string {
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

function normalizeIngestionOriginFilter(origin?: string): IngestionOriginFilter {
  if (origin === 'manual' || origin === 'sync_folder' || origin === 'rss') return origin
  return 'all'
}

function normalizeFormats(formats?: string[] | null): string[] {
  if (!Array.isArray(formats)) return []
  return formats.map(item => item.trim().replace(/^\.+/, '').toLowerCase()).filter(Boolean)
}

function extractValidKinds(dto?: UIFilterCriteriaDTO | null): ResourceKind[] {
  const seen = new Set<string>()
  const result: ResourceKind[] = []
  const pushIfValid = (raw?: string | null) => {
    const normalized = (raw ?? '').trim().toLowerCase()
    if (!normalized || !VALID_LIBRARY_KINDS.has(normalized) || seen.has(normalized)) return
    seen.add(normalized)
    result.push(normalized as ResourceKind)
  }
  pushIfValid(dto?.kind)
  if (Array.isArray(dto?.kinds)) {
    for (const item of dto.kinds) pushIfValid(item)
  }
  return result
}

export function mcpCriteriaToLibraryPatch(dto?: UIFilterCriteriaDTO | null): LibraryMcpFilterPatch {
  const filterKinds = extractValidKinds(dto)
  const untaggedOnly = Boolean(dto?.untaggedOnly)
  const filterTags = untaggedOnly ? [] : [...(dto?.tags ?? [])]
  const aiFilter = normalizeAiFilter(dto?.aiFilter)
  const useAiOrder = Boolean(dto?.useAIOrder && aiFilter !== null)
  return {
    searchQuery: dto?.query ?? '',
    filterTags,
    tagMatchMode: normalizeTagMatchMode(dto?.tagMatchMode),
    excludeTags: [...(dto?.excludeTags ?? [])],
    untaggedOnly,
    filterKinds,
    selectedFormats: normalizeFormats(dto?.formats),
    filterSource: normalizeSourceType(dto?.sourceType),
    filterIngestionOrigin: normalizeIngestionOriginFilter(dto?.origin),
    filterAvailability: mapAvailabilityFromMcp(dto?.available),
    aiFilter,
    useAiOrder,
    sort: mapSortByFromMcp(dto?.sortBy),
    sortDirection: normalizeSortDirection(dto?.sortOrder)
  }
}

export function mcpCriteriaToGalleryPatch(dto?: UIFilterCriteriaDTO | null): GalleryMcpFilterPatch {
  const merged = extractValidKinds(dto)
  // 画廊仅支持单个媒体类型；省略或多选/非媒体类型时显式重置为 'all'（与 Go checkGalleryCompatibility 对齐）
  const selectedKind: GalleryKindTab =
    merged.length === 1 && VALID_GALLERY_KINDS.has(merged[0]!) ? (merged[0]! as GalleryKindTab) : 'all'
  const untaggedOnly = Boolean(dto?.untaggedOnly)
  const includeTags = untaggedOnly ? [] : [...(dto?.tags ?? [])]
  const aiFilter = normalizeAiFilter(dto?.aiFilter)
  const useAiOrder = Boolean(dto?.useAIOrder && aiFilter !== null)
  return {
    searchQuery: dto?.query ?? '',
    includeTags,
    tagMatchMode: normalizeTagMatchMode(dto?.tagMatchMode),
    excludeTags: [...(dto?.excludeTags ?? [])],
    untaggedOnly,
    selectedKind,
    selectedFormats: normalizeFormats(dto?.formats),
    filterSource: normalizeSourceType(dto?.sourceType),
    filterIngestionOrigin: normalizeIngestionOriginFilter(dto?.origin),
    aiFilter,
    useAiOrder,
    sort: mapGallerySortByFromMcp(dto?.sortBy),
    sortDirection: normalizeSortDirection(dto?.sortOrder)
  }
}

function serializeAiFilterToDTO(aiFilter?: AiFilterState | null) {
  const normalized = normalizeAiFilter(aiFilter)
  if (!normalized) return null
  return {
    resourceIds: [...normalized.resourceIds],
    label: normalized.label,
    description: normalized.description
  }
}

export function libraryStateToMcpDTO(state: {
  searchQuery: string
  filterTags: string[]
  tagMatchMode: TagMatchMode
  excludeTags: string[]
  untaggedOnly: boolean
  filterKinds: ResourceKind[]
  selectedFormats: string[]
  filterSource: SourceType | 'all'
  filterIngestionOrigin?: IngestionOriginFilter
  filterAvailability: AvailabilityFilter
  aiFilter?: AiFilterState | null
  useAiOrder?: boolean
  sort: SortOption
  sortDirection: SortDirection
}): UILibraryFilterStateDTO {
  const validKinds = [...new Set(state.filterKinds.filter(kind => VALID_LIBRARY_KINDS.has(kind)))]
  const aiFilter = serializeAiFilterToDTO(state.aiFilter)
  return {
    query: state.searchQuery,
    tags: [...state.filterTags],
    tagMatchMode: state.tagMatchMode,
    excludeTags: [...state.excludeTags],
    untaggedOnly: state.untaggedOnly,
    kind: validKinds.length === 1 ? validKinds[0]! : '',
    kinds: validKinds,
    formats: [...state.selectedFormats],
    sourceType: state.filterSource === 'all' ? '' : state.filterSource,
    origin: state.filterIngestionOrigin && state.filterIngestionOrigin !== 'all' ? state.filterIngestionOrigin : '',
    available: mapAvailabilityToMcp(state.filterAvailability),
    aiFilter,
    useAIOrder: Boolean(aiFilter && state.useAiOrder),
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
  filterIngestionOrigin?: IngestionOriginFilter
  aiFilter?: AiFilterState | null
  useAiOrder?: boolean
  sort: GallerySortOption
  sortDirection: SortDirection
}): UIGalleryFilterStateDTO {
  const aiFilter = serializeAiFilterToDTO(state.aiFilter)
  return {
    query: state.searchQuery,
    tags: [...state.includeTags],
    tagMatchMode: state.tagMatchMode,
    excludeTags: [...state.excludeTags],
    untaggedOnly: state.untaggedOnly,
    kind: state.selectedKind === 'all' ? '' : state.selectedKind,
    formats: [...state.selectedFormats],
    sourceType: state.filterSource === 'all' ? '' : state.filterSource,
    origin: state.filterIngestionOrigin && state.filterIngestionOrigin !== 'all' ? state.filterIngestionOrigin : '',
    aiFilter,
    useAIOrder: Boolean(aiFilter && state.useAiOrder),
    sortBy: mapSortByToMcp(state.sort),
    sortOrder: state.sortDirection
  }
}
