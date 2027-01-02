import type { ResourceView, SortDirection, SortOption } from '@/stores/library'
import { extractSourceFormat } from '@/utils/library/format'

export interface AiFilterState {
  resourceIds: string[]
  label: string
  description: string
}

export interface RawAiFilterLike {
  resourceIds?: readonly string[] | null
  label?: string | null
  description?: string | null
}

interface ResourceIndexEntry {
  format?: string
  titleLower?: string
  minLowerTagName?: string
  searchText?: string
}

/**
 * 基于 ResourceView 对象身份的惰性只读侧表：
 * - 不向 ResourceView 挂额外字段，保持外部序列化结构纯净；
 * - 10 万条数据下按需计算并复用小写检索串、排序键与扩展名，避免每次筛选/排序重复分配；
 * - 旧 ResourceView 被浅拷贝替换或移除时自动随 GC 回收。
 */
const resourceIndexCache = new WeakMap<ResourceView, ResourceIndexEntry>()

const textCollator = new Intl.Collator(undefined)

function getOrCreateIndex(resource: ResourceView): ResourceIndexEntry {
  let entry = resourceIndexCache.get(resource)
  if (!entry) {
    entry = {}
    resourceIndexCache.set(resource, entry)
  }
  return entry
}

export function getResourceFormat(resource: ResourceView): string {
  const entry = getOrCreateIndex(resource)
  if (entry.format === undefined) {
    entry.format = extractSourceFormat(resource)
  }
  return entry.format
}

export function getResourceTitleLower(resource: ResourceView): string {
  const entry = getOrCreateIndex(resource)
  if (entry.titleLower === undefined) {
    entry.titleLower = resource.title.toLowerCase()
  }
  return entry.titleLower
}

function computeMinLowerTagName(tagNames: readonly string[]): string {
  if (tagNames.length === 0) return ''
  let best = tagNames[0]!.toLowerCase()
  for (let i = 1; i < tagNames.length; i += 1) {
    const candidate = tagNames[i]!.toLowerCase()
    if (candidate < best) best = candidate
  }
  return best
}

export function getResourceMinLowerTagName(resource: ResourceView): string {
  const entry = getOrCreateIndex(resource)
  if (entry.minLowerTagName === undefined) {
    entry.minLowerTagName = computeMinLowerTagName(resource.tagNames)
  }
  return entry.minLowerTagName
}

function buildResourceSearchText(resource: ResourceView, titleLower: string): string {
  const parts: string[] = [titleLower]
  if (resource.note) parts.push(resource.note.toLowerCase())
  for (let i = 0; i < resource.tagNames.length; i += 1) {
    parts.push(resource.tagNames[i]!.toLowerCase())
  }
  for (let i = 0; i < resource.sources.length; i += 1) {
    const location = resource.sources[i]!.location
    if (location) parts.push(location.toLowerCase())
  }
  return parts.join('\0')
}

export function matchesResourceSearchQuery(resource: ResourceView, normalizedLowerQuery: string): boolean {
  if (!normalizedLowerQuery) return true
  const entry = getOrCreateIndex(resource)
  if (entry.searchText === undefined) {
    const titleLower = entry.titleLower ?? (entry.titleLower = resource.title.toLowerCase())
    entry.searchText = buildResourceSearchText(resource, titleLower)
  }
  return entry.searchText.includes(normalizedLowerQuery)
}

export function compareByTagName(a: ResourceView, b: ResourceView): number {
  const tag = textCollator.compare(getResourceMinLowerTagName(a), getResourceMinLowerTagName(b))
  return tag || textCollator.compare(getResourceTitleLower(a), getResourceTitleLower(b))
}

/**
 * 规整 AI 筛选载荷：对 resourceIds 去空白、保序去重，空集合视为无 AI 筛选。
 */
export function normalizeAiFilter(raw?: RawAiFilterLike | null): AiFilterState | null {
  if (!raw || !Array.isArray(raw.resourceIds) || raw.resourceIds.length === 0) return null
  const seen = new Set<string>()
  const resourceIds: string[] = []
  for (const item of raw.resourceIds) {
    const id = typeof item === 'string' ? item.trim() : ''
    if (!id || seen.has(id)) continue
    seen.add(id)
    resourceIds.push(id)
  }
  if (resourceIds.length === 0) return null
  return {
    resourceIds,
    label: (raw.label ?? '').trim(),
    description: (raw.description ?? '').trim()
  }
}

export function cloneAiFilter(aiFilter?: AiFilterState | null): AiFilterState | null {
  if (!aiFilter) return null
  return {
    resourceIds: [...aiFilter.resourceIds],
    label: aiFilter.label,
    description: aiFilter.description
  }
}

/**
 * 资源库与画廊共享的 AI 筛选交集与排序内核：
 * - 当 aiFilter 存在时，仅保留命中 aiFilter.resourceIds 的资源（与前置常规筛选结果取交集）；
 * - 当 useAiOrder 为 true 且 aiFilter 存在时，按 aiFilter.resourceIds 原始顺序排列；
 * - 否则按确定性排序字段与方向排列。
 */
export function applyAiFilterAndSort(
  resources: ResourceView[],
  options: {
    aiFilter?: AiFilterState | null
    useAiOrder?: boolean
    sort: SortOption
    sortDirection: SortDirection
    /** 内部优化：调用方刚新建了专属数组时允许就地排序，避免二次拷贝 10 万条数组。 */
    mutateInput?: boolean
  }
): ResourceView[] {
  const aiIds = options.aiFilter?.resourceIds
  let idRank: Map<string, number> | null = null
  let matched: ResourceView[]

  if (aiIds && aiIds.length > 0) {
    idRank = new Map<string, number>()
    for (let i = 0; i < aiIds.length; i += 1) {
      const id = aiIds[i]!
      if (!idRank.has(id)) idRank.set(id, i)
    }
    matched = resources.filter(resource => idRank!.has(resource.id))
  } else {
    matched = options.mutateInput ? resources : resources.slice()
  }

  if (options.useAiOrder && idRank) {
    return matched.sort(
      (a, b) => (idRank!.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (idRank!.get(b.id) ?? Number.MAX_SAFE_INTEGER)
    )
  }

  const dir = options.sortDirection === 'asc' ? 1 : -1
  if (options.sort === 'createdAt') {
    return matched.sort((a, b) => (a.createdAt - b.createdAt) * dir)
  }
  if (options.sort === 'updatedAt') {
    return matched.sort((a, b) => (a.updatedAt - b.updatedAt) * dir)
  }
  if (options.sort === 'name') {
    return matched.sort((a, b) => textCollator.compare(getResourceTitleLower(a), getResourceTitleLower(b)) * dir)
  }
  if (options.sort === 'tagName') {
    return matched.sort((a, b) => compareByTagName(a, b) * dir)
  }
  return matched.sort((a, b) => {
    const diff = (a.sizeBytes ?? -1) - (b.sizeBytes ?? -1)
    return (diff || textCollator.compare(getResourceTitleLower(a), getResourceTitleLower(b))) * dir
  })
}
