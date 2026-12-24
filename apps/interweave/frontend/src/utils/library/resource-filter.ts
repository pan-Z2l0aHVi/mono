import type { ResourceView, SortDirection, SortOption } from '@/stores/library'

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

function minLowerTagName(tagNames: string[]): string {
  if (tagNames.length === 0) return ''
  let best = tagNames[0]!.toLowerCase()
  for (let i = 1; i < tagNames.length; i += 1) {
    const candidate = tagNames[i]!.toLowerCase()
    if (candidate < best) best = candidate
  }
  return best
}

export function compareByTagName(a: ResourceView, b: ResourceView): number {
  const tag = minLowerTagName(a.tagNames).localeCompare(minLowerTagName(b.tagNames))
  return tag || a.title.toLowerCase().localeCompare(b.title.toLowerCase())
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
  }
): ResourceView[] {
  const aiIds = options.aiFilter?.resourceIds
  let idRank: Map<string, number> | null = null
  let matched = resources

  if (aiIds && aiIds.length > 0) {
    idRank = new Map<string, number>()
    for (let i = 0; i < aiIds.length; i += 1) {
      const id = aiIds[i]!
      if (!idRank.has(id)) idRank.set(id, i)
    }
    matched = resources.filter(resource => idRank!.has(resource.id))
  } else {
    matched = [...resources]
  }

  if (options.useAiOrder && idRank) {
    return matched.sort(
      (a, b) => (idRank!.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (idRank!.get(b.id) ?? Number.MAX_SAFE_INTEGER)
    )
  }

  const byName = (a: ResourceView, b: ResourceView) => a.title.toLowerCase().localeCompare(b.title.toLowerCase())
  return matched.sort((a, b) => {
    let result: number
    if (options.sort === 'name') result = byName(a, b)
    else if (options.sort === 'tagName') result = compareByTagName(a, b)
    else if (options.sort === 'sizeBytes') result = (a.sizeBytes ?? -1) - (b.sizeBytes ?? -1) || byName(a, b)
    else result = a[options.sort] - b[options.sort]
    return options.sortDirection === 'asc' ? result : -result
  })
}
