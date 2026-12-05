import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import {
  useLibraryStore,
  type AvailabilityFilter,
  type ResourceView,
  type SortDirection,
  type SourceType
} from './library'

export type GalleryMediaKind = 'image' | 'video' | 'audio'
export type GalleryTagMatchMode = 'and' | 'or'
export type GallerySortOption = 'createdAt' | 'updatedAt' | 'name' | 'sizeBytes'

export interface GalleryCriteria {
  selectedKinds: GalleryMediaKind[]
  searchQuery: string
  includeTags: string[]
  tagMatchMode: GalleryTagMatchMode
  excludeTags: string[]
  untaggedOnly: boolean
  filterSource: SourceType | 'all'
  filterAvailability: AvailabilityFilter
  selectedFormats: string[]
  sort: GallerySortOption
  sortDirection: SortDirection
}

export function isGalleryMediaResource(resource: ResourceView): boolean {
  return resource.kind === 'image' || resource.kind === 'video' || resource.kind === 'audio'
}

/**
 * 从首选 Source 的 location 提取小写文件扩展名（不含点，如 jpg / mp4 / mp3）。
 * URL 自动忽略 query/hash；无扩展名返回空串。
 */
export function extractSourceFormat(resource: ResourceView): string {
  const location = resource.preferred?.location ?? ''
  if (!location) return ''
  let path = location
  if (resource.preferred?.type === 'url') {
    try {
      path = new URL(location).pathname
    } catch {
      path = location.split(/[?#]/)[0] ?? location
    }
  }
  const base = path.split(/[\\/]/).pop() ?? ''
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) return ''
  return base.slice(dot + 1).toLowerCase()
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

export function filterAndSortGallery(resources: ResourceView[], criteria: GalleryCriteria): ResourceView[] {
  const query = criteria.searchQuery.trim().toLowerCase()
  const kindSet = criteria.selectedKinds.length > 0 ? new Set<GalleryMediaKind>(criteria.selectedKinds) : null
  const formatSet =
    criteria.selectedFormats.length > 0 ? new Set(criteria.selectedFormats.map(item => item.toLowerCase())) : null
  const excludeSet = criteria.excludeTags.length > 0 ? new Set(criteria.excludeTags) : null

  const filtered = resources.filter(resource => {
    if (!isGalleryMediaResource(resource)) return false
    if (kindSet && !kindSet.has(resource.kind as GalleryMediaKind)) return false

    if (criteria.filterAvailability === 'available' && !resource.available) return false
    if (criteria.filterAvailability === 'unavailable' && resource.available) return false

    if (criteria.filterSource !== 'all') {
      if ((resource.preferred?.type ?? null) !== criteria.filterSource) return false
    }

    if (formatSet) {
      const fmt = extractSourceFormat(resource)
      if (!fmt || !formatSet.has(fmt)) return false
    }

    if (criteria.untaggedOnly) {
      if (resource.tagNames.length > 0) return false
    } else if (criteria.includeTags.length > 0) {
      if (criteria.tagMatchMode === 'and') {
        if (!criteria.includeTags.every(tag => resource.tagNames.includes(tag))) return false
      } else {
        if (!criteria.includeTags.some(tag => resource.tagNames.includes(tag))) return false
      }
    }

    if (excludeSet && resource.tagNames.some(tag => excludeSet.has(tag))) return false

    if (query) {
      const inTitle = resource.title.toLowerCase().includes(query)
      const inNote = resource.note.toLowerCase().includes(query)
      const inTags = resource.tagNames.some(tag => tag.toLowerCase().includes(query))
      const inLocation = (resource.preferred?.location ?? '').toLowerCase().includes(query)
      if (!inTitle && !inNote && !inTags && !inLocation) return false
    }

    return true
  })

  const byName = (a: ResourceView, b: ResourceView) => a.title.toLowerCase().localeCompare(b.title.toLowerCase())
  return filtered.sort((a, b) => {
    let result: number
    if (criteria.sort === 'name') {
      result = byName(a, b)
    } else if (criteria.sort === 'sizeBytes') {
      const sa = a.sizeBytes ?? -1
      const sb = b.sizeBytes ?? -1
      result = sa - sb || byName(a, b)
    } else {
      result = a[criteria.sort] - b[criteria.sort]
    }
    return criteria.sortDirection === 'asc' ? result : -result
  })
}

export const useGalleryStore = defineStore('gallery', () => {
  const library = useLibraryStore()

  const selectedKinds = ref<GalleryMediaKind[]>([])
  const searchQuery = ref('')
  const includeTags = ref<string[]>([])
  const tagMatchMode = ref<GalleryTagMatchMode>('and')
  const excludeTags = ref<string[]>([])
  const untaggedOnly = ref(false)
  const filterSource = ref<SourceType | 'all'>('all')
  const filterAvailability = ref<AvailabilityFilter>('available')
  const selectedFormats = ref<string[]>([])
  const sort = ref<GallerySortOption>('createdAt')
  const sortDirection = ref<SortDirection>('desc')

  const allGalleryResources = computed<ResourceView[]>(() => library.resources.filter(isGalleryMediaResource))

  const allMediaTagNames = computed<string[]>(() => {
    const names = new Set<string>()
    for (const resource of allGalleryResources.value) {
      for (const tag of resource.tagNames) names.add(tag)
    }
    return [...names].sort()
  })

  const availableFormats = computed<string[]>(() => {
    const formats = new Set<string>()
    for (const resource of allGalleryResources.value) {
      const fmt = extractSourceFormat(resource)
      if (fmt) formats.add(fmt)
    }
    return [...formats].sort()
  })

  const hasActiveFilter = computed<boolean>(
    () =>
      selectedKinds.value.length > 0 ||
      searchQuery.value.trim() !== '' ||
      includeTags.value.length > 0 ||
      excludeTags.value.length > 0 ||
      untaggedOnly.value ||
      filterSource.value !== 'all' ||
      filterAvailability.value !== 'available' ||
      selectedFormats.value.length > 0
  )

  const filteredResources = computed<ResourceView[]>(() =>
    filterAndSortGallery(allGalleryResources.value, {
      selectedKinds: selectedKinds.value,
      searchQuery: searchQuery.value,
      includeTags: includeTags.value,
      tagMatchMode: tagMatchMode.value,
      excludeTags: excludeTags.value,
      untaggedOnly: untaggedOnly.value,
      filterSource: filterSource.value,
      filterAvailability: filterAvailability.value,
      selectedFormats: selectedFormats.value,
      sort: sort.value,
      sortDirection: sortDirection.value
    })
  )

  function toggleKind(kind: GalleryMediaKind) {
    const idx = selectedKinds.value.indexOf(kind)
    if (idx === -1) selectedKinds.value.push(kind)
    else selectedKinds.value.splice(idx, 1)
  }

  function clearKinds() {
    selectedKinds.value = []
  }

  function toggleIncludeTag(tag: string) {
    untaggedOnly.value = false
    const exIdx = excludeTags.value.indexOf(tag)
    if (exIdx !== -1) excludeTags.value.splice(exIdx, 1)
    const idx = includeTags.value.indexOf(tag)
    if (idx === -1) includeTags.value.push(tag)
    else includeTags.value.splice(idx, 1)
  }

  function setUntaggedOnly(value: boolean) {
    untaggedOnly.value = value
    if (value) includeTags.value = []
  }

  function toggleExcludeTag(tag: string) {
    const incIdx = includeTags.value.indexOf(tag)
    if (incIdx !== -1) includeTags.value.splice(incIdx, 1)
    const idx = excludeTags.value.indexOf(tag)
    if (idx === -1) excludeTags.value.push(tag)
    else excludeTags.value.splice(idx, 1)
  }

  function toggleFormat(format: string) {
    const fmt = format.toLowerCase()
    const idx = selectedFormats.value.indexOf(fmt)
    if (idx === -1) selectedFormats.value.push(fmt)
    else selectedFormats.value.splice(idx, 1)
  }

  function resetFilters() {
    selectedKinds.value = []
    searchQuery.value = ''
    includeTags.value = []
    tagMatchMode.value = 'and'
    excludeTags.value = []
    untaggedOnly.value = false
    filterSource.value = 'all'
    filterAvailability.value = 'available'
    selectedFormats.value = []
  }

  return {
    selectedKinds,
    searchQuery,
    includeTags,
    tagMatchMode,
    excludeTags,
    untaggedOnly,
    filterSource,
    filterAvailability,
    selectedFormats,
    sort,
    sortDirection,
    allGalleryResources,
    allMediaTagNames,
    availableFormats,
    hasActiveFilter,
    filteredResources,
    toggleKind,
    clearKinds,
    toggleIncludeTag,
    setUntaggedOnly,
    toggleExcludeTag,
    toggleFormat,
    resetFilters
  }
})
