import { defineLocal } from '@greypan/browser-kit'
import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'

import { extractSourceFormat } from '@/utils/library/format'
import type { GalleryMcpFilterPatch } from '@/utils/library/mcp-filter'
import {
  applyAiFilterAndSort,
  cloneAiFilter,
  getResourceFormat,
  matchesResourceSearchQuery,
  type AiFilterState
} from '@/utils/library/resource-filter'

import {
  useLibraryStore,
  type FilterOrigin,
  type IngestionOriginSelection,
  type ResourceView,
  type SortDirection,
  type SortOption,
  type SourceType
} from './library'

export { extractSourceFormat }

export type GalleryMediaKind = 'image' | 'video' | 'audio'
export type GalleryKindTab = 'all' | GalleryMediaKind
export type GalleryTagMatchMode = 'and' | 'or'
export type GallerySortOption = SortOption
export type GalleryCardSize = 'small' | 'medium' | 'large'

export const GALLERY_CARD_SIZE_WIDTH: Record<GalleryCardSize, number> = {
  small: 200,
  medium: 260,
  large: 340
}

const CARD_SIZE_STORAGE_KEY = 'interweave.gallery.cardSize'
// 沿用旧键名不迁移历史数据：browser-kit codec 对旧版裸字符串会原文返回，首次写入后升级为统一信封。
const galleryStorage = defineLocal()

function readPersistedCardSize(): GalleryCardSize {
  const raw = galleryStorage.get<unknown>(CARD_SIZE_STORAGE_KEY)
  if (raw === 'small' || raw === 'medium' || raw === 'large') return raw
  return 'medium'
}

export interface GalleryCriteria {
  selectedKind: GalleryKindTab
  searchQuery: string
  includeTags: string[]
  tagMatchMode: GalleryTagMatchMode
  excludeTags: string[]
  untaggedOnly: boolean
  filterSource: SourceType | 'all'
  filterIngestionOrigins?: IngestionOriginSelection
  selectedFormats: string[]
  aiFilter?: AiFilterState | null
  useAiOrder?: boolean
  sort: GallerySortOption
  sortDirection: SortDirection
}

export function isGalleryMediaResource(resource: ResourceView): boolean {
  return resource.kind === 'image' || resource.kind === 'video' || resource.kind === 'audio'
}

/**
 * 相册仅展示「有效」的图像/视频/音频资源：
 * - 必须 `available === true`（本地文件或远程链接均可）；
 * - 图像与视频必须具备有效的宽高元数据（`width > 0 && height > 0`），缺失宽高视为失效、不予渲染；
 * - 音频使用 1:1 封面，可用即有效。
 */
export function isGalleryRenderableResource(resource: ResourceView): boolean {
  if (!isGalleryMediaResource(resource) || !resource.available) return false
  if (resource.kind === 'image' || resource.kind === 'video') {
    const w = resource.preferred?.width ?? 0
    const h = resource.preferred?.height ?? 0
    return w > 0 && h > 0
  }
  return true
}

export function formatMediaDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return ''
  const totalSeconds = Math.floor(durationMs / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`
  return `${pad(minutes)}:${pad(seconds)}`
}

function filterAndSortGalleryInternal(
  resources: ResourceView[],
  criteria: GalleryCriteria,
  assumeRenderable: boolean
): ResourceView[] {
  const query = criteria.searchQuery.trim().toLowerCase()
  const formatSet =
    criteria.selectedFormats.length > 0 ? new Set(criteria.selectedFormats.map(item => item.toLowerCase())) : null
  const excludeSet = criteria.excludeTags.length > 0 ? new Set(criteria.excludeTags) : null
  const originSet = criteria.filterIngestionOrigins?.length ? new Set(criteria.filterIngestionOrigins) : null
  const hasIncludeTags = !criteria.untaggedOnly && criteria.includeTags.length > 0

  const hasRegularFilter =
    !assumeRenderable ||
    criteria.selectedKind !== 'all' ||
    criteria.filterSource !== 'all' ||
    originSet !== null ||
    formatSet !== null ||
    criteria.untaggedOnly ||
    hasIncludeTags ||
    excludeSet !== null ||
    query !== ''

  let candidates: ResourceView[]
  let ownsCandidates = false

  if (!hasRegularFilter) {
    candidates = resources
  } else {
    ownsCandidates = true
    candidates = resources.filter(resource => {
      if (!assumeRenderable && !isGalleryRenderableResource(resource)) return false
      if (criteria.selectedKind !== 'all' && resource.kind !== criteria.selectedKind) return false

      if (criteria.filterSource !== 'all') {
        if ((resource.preferred?.type ?? null) !== criteria.filterSource) return false
      }

      if (originSet && (!resource.ingestionOrigin || !originSet.has(resource.ingestionOrigin))) return false

      if (formatSet) {
        const fmt = getResourceFormat(resource)
        if (!fmt || !formatSet.has(fmt)) return false
      }

      if (criteria.untaggedOnly) {
        if (resource.tagNames.length > 0) return false
      } else if (hasIncludeTags) {
        if (criteria.tagMatchMode === 'and') {
          if (!criteria.includeTags.every(tag => resource.tagNames.includes(tag))) return false
        } else {
          if (!criteria.includeTags.some(tag => resource.tagNames.includes(tag))) return false
        }
      }

      if (excludeSet && resource.tagNames.some(tag => excludeSet.has(tag))) return false

      if (query && !matchesResourceSearchQuery(resource, query)) return false

      return true
    })
  }

  return applyAiFilterAndSort(candidates, {
    aiFilter: criteria.aiFilter,
    useAiOrder: criteria.useAiOrder,
    sort: criteria.sort,
    sortDirection: criteria.sortDirection,
    mutateInput: ownsCandidates
  })
}

export function filterAndSortGallery(resources: ResourceView[], criteria: GalleryCriteria): ResourceView[] {
  return filterAndSortGalleryInternal(resources, criteria, false)
}

export const useGalleryStore = defineStore('gallery', () => {
  const library = useLibraryStore()

  const selectedKind = ref<GalleryKindTab>('all')
  const searchQuery = ref('')
  const includeTags = ref<string[]>([])
  const tagMatchMode = ref<GalleryTagMatchMode>('and')
  const excludeTags = ref<string[]>([])
  const untaggedOnly = ref(false)
  const filterSource = ref<SourceType | 'all'>('all')
  const filterIngestionOrigins = ref<IngestionOriginSelection>([])
  const selectedFormats = ref<string[]>([])
  const aiFilter = ref<AiFilterState | null>(null)
  const useAiOrder = ref(false)
  const filterOrigin = ref<FilterOrigin>('user')
  const sort = ref<GallerySortOption>('createdAt')
  const sortDirection = ref<SortDirection>('desc')
  const cardSize = ref<GalleryCardSize>(readPersistedCardSize())
  const scrollY = ref(0)
  const filterSyncVersion = ref(0)

  watch(
    cardSize,
    next => {
      galleryStorage.set(CARD_SIZE_STORAGE_KEY, next)
    },
    { flush: 'sync' }
  )

  const allGalleryResources = computed<ResourceView[]>(() =>
    library.activeResources.filter(isGalleryRenderableResource)
  )

  /** 单遍扫描画廊有效媒体，合并标签与格式集合计算。 */
  const derivedGalleryFacets = computed(() => {
    const names = new Set<string>()
    const formats = new Set<string>()
    const list = allGalleryResources.value
    for (let i = 0; i < list.length; i += 1) {
      const resource = list[i]!
      const tagNames = resource.tagNames
      for (let j = 0; j < tagNames.length; j += 1) names.add(tagNames[j]!)
      const fmt = getResourceFormat(resource)
      if (fmt) formats.add(fmt)
    }
    return {
      allMediaTagNames: [...names].sort(),
      availableFormats: [...formats].sort()
    }
  })

  const allMediaTagNames = computed<string[]>(() => derivedGalleryFacets.value.allMediaTagNames)
  const availableFormats = computed<string[]>(() => derivedGalleryFacets.value.availableFormats)

  // 标注 ⑤：图像/视频/音频切换不进入已激活筛选列表，也不受「清空筛选」影响
  const hasActiveFilter = computed<boolean>(
    () =>
      searchQuery.value.trim() !== '' ||
      includeTags.value.length > 0 ||
      excludeTags.value.length > 0 ||
      untaggedOnly.value ||
      filterSource.value !== 'all' ||
      filterIngestionOrigins.value.length > 0 ||
      selectedFormats.value.length > 0 ||
      aiFilter.value !== null
  )

  const filteredResources = computed<ResourceView[]>(() =>
    filterAndSortGalleryInternal(
      allGalleryResources.value,
      {
        selectedKind: selectedKind.value,
        searchQuery: searchQuery.value,
        includeTags: includeTags.value,
        tagMatchMode: tagMatchMode.value,
        excludeTags: excludeTags.value,
        untaggedOnly: untaggedOnly.value,
        filterSource: filterSource.value,
        filterIngestionOrigins: filterIngestionOrigins.value,
        selectedFormats: selectedFormats.value,
        aiFilter: aiFilter.value,
        useAiOrder: useAiOrder.value,
        sort: sort.value,
        sortDirection: sortDirection.value
      },
      true
    )
  )

  function markUserFilterChange() {
    filterOrigin.value = 'user'
  }

  function setSort(nextSort: GallerySortOption) {
    filterOrigin.value = 'user'
    useAiOrder.value = false
    sort.value = nextSort
  }

  function setSortDirection(nextDirection: SortDirection) {
    filterOrigin.value = 'user'
    useAiOrder.value = false
    sortDirection.value = nextDirection
  }

  function clearAiFilter() {
    aiFilter.value = null
    useAiOrder.value = false
    filterOrigin.value = 'user'
  }

  function setKind(kind: GalleryKindTab) {
    filterOrigin.value = 'user'
    selectedKind.value = kind
  }

  function setFilterIngestionOrigins(origins: IngestionOriginSelection) {
    filterOrigin.value = 'user'
    filterIngestionOrigins.value = [...new Set(origins)]
  }

  function toggleIncludeTag(tag: string) {
    filterOrigin.value = 'user'
    untaggedOnly.value = false
    const exIdx = excludeTags.value.indexOf(tag)
    if (exIdx !== -1) excludeTags.value.splice(exIdx, 1)
    const idx = includeTags.value.indexOf(tag)
    if (idx === -1) includeTags.value.push(tag)
    else includeTags.value.splice(idx, 1)
  }

  function setUntaggedOnly(value: boolean) {
    filterOrigin.value = 'user'
    untaggedOnly.value = value
    if (value) includeTags.value = []
  }

  function toggleExcludeTag(tag: string) {
    filterOrigin.value = 'user'
    const incIdx = includeTags.value.indexOf(tag)
    if (incIdx !== -1) includeTags.value.splice(incIdx, 1)
    const idx = excludeTags.value.indexOf(tag)
    if (idx === -1) excludeTags.value.push(tag)
    else excludeTags.value.splice(idx, 1)
  }

  function toggleFormat(format: string) {
    filterOrigin.value = 'user'
    const fmt = format.toLowerCase()
    const idx = selectedFormats.value.indexOf(fmt)
    if (idx === -1) selectedFormats.value.push(fmt)
    else selectedFormats.value.splice(idx, 1)
  }

  function applyMcpFilter(patch: GalleryMcpFilterPatch) {
    selectedKind.value = patch.selectedKind
    searchQuery.value = patch.searchQuery
    includeTags.value = [...patch.includeTags]
    tagMatchMode.value = patch.tagMatchMode
    excludeTags.value = [...patch.excludeTags]
    untaggedOnly.value = patch.untaggedOnly
    filterSource.value = patch.filterSource
    filterIngestionOrigins.value = [...(patch.filterIngestionOrigins ?? [])]
    selectedFormats.value = [...patch.selectedFormats]
    aiFilter.value = cloneAiFilter(patch.aiFilter)
    useAiOrder.value = Boolean(aiFilter.value && patch.useAiOrder)
    sort.value = patch.sort
    sortDirection.value = patch.sortDirection
    filterOrigin.value = 'mcp'
    filterSyncVersion.value += 1
  }

  function clearMcpFilter(resetKind = false) {
    resetFilters()
    if (resetKind) selectedKind.value = 'all'
  }

  function resetFilters() {
    searchQuery.value = ''
    includeTags.value = []
    tagMatchMode.value = 'and'
    excludeTags.value = []
    untaggedOnly.value = false
    filterSource.value = 'all'
    filterIngestionOrigins.value = []
    selectedFormats.value = []
    aiFilter.value = null
    useAiOrder.value = false
    filterOrigin.value = 'user'
    filterSyncVersion.value += 1
  }

  return {
    selectedKind,
    searchQuery,
    includeTags,
    tagMatchMode,
    excludeTags,
    untaggedOnly,
    filterSource,
    filterIngestionOrigins,
    selectedFormats,
    aiFilter,
    useAiOrder,
    filterOrigin,
    sort,
    sortDirection,
    cardSize,
    scrollY,
    filterSyncVersion,
    allGalleryResources,
    allMediaTagNames,
    availableFormats,
    hasActiveFilter,
    filteredResources,
    markUserFilterChange,
    setSort,
    setSortDirection,
    clearAiFilter,
    setKind,
    setFilterIngestionOrigins,
    toggleIncludeTag,
    setUntaggedOnly,
    toggleExcludeTag,
    toggleFormat,
    applyMcpFilter,
    clearMcpFilter,
    resetFilters
  }
})
