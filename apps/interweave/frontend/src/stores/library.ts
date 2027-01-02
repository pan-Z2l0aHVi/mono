/**
 * Library headless view-model store。
 *
 * 职责边界（apps/interweave/AGENTS.md 的「不在前端复制领域规则」：Pinia 不复制 Go 内部规则）：这里只做两类事——
 * 1. DTO → view-model 翻译：与后端契约的词汇在此一次性对齐。name / broken /
 *    sourceType: 'local'|'link' 等分歧词汇，对应关系为
 *    name→title、broken→!available、local/link→file/url；页面不得各自翻译 DTO。
 * 2. 列表展示语义：搜索、过滤、排序与派生标签集合，恰好实现一次。
 * preferred 基数、唯一 Source 删除约束等领域不变量留在 Go core，前端只读。
 *
 * 与 generated bindings 的关系：仅类型导入（import type），运行时零 Wails 依赖，
 * store 可在 Node 环境单测。
 */
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'

import type { LibraryMcpFilterPatch } from '@/utils/library/mcp-filter'
import {
  applyAiFilterAndSort,
  cloneAiFilter,
  compareByTagName,
  getResourceFormat,
  matchesResourceSearchQuery,
  type AiFilterState
} from '@/utils/library/resource-filter'

import type {
  ResourceDTO,
  ResourceKind as ResourceDTOKind
} from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import type { TagColor as TagColorDTO } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

export { compareByTagName }
export type { AiFilterState }

type PendingDeleteCommittedListener = (ids: readonly string[]) => void
const pendingDeleteCommitListeners = new Set<PendingDeleteCommittedListener>()

/** 订阅延迟删除真正落库后的同步广播（同 tick 多批提交不丢批次）。 */
export function onPendingDeleteCommitted(listener: PendingDeleteCommittedListener): () => void {
  pendingDeleteCommitListeners.add(listener)
  return () => {
    pendingDeleteCommitListeners.delete(listener)
  }
}

function notifyPendingDeleteCommitted(ids: readonly string[]) {
  if (ids.length === 0) return
  const snapshot = [...ids]
  for (const listener of Array.from(pendingDeleteCommitListeners)) {
    try {
      listener(snapshot)
    } catch (err) {
      console.error('[library-store] onPendingDeleteCommitted listener threw:', err)
    }
  }
}

export type SourceType = 'file' | 'url'

/** 生成闭集之外的旧客户端或异常值统一降级为 unknown。 */
export type ResourceKind = ResourceDTOKind | 'unknown'

/**
 * 标签展示色，由后端按标签名持久化。
 *
 * 颜色不是前端的装饰决策：同一名称在全库各处必须是同一个颜色，所以这里只搬运
 * 后端给的 key，映射成 chip 样式是 presentation 层的事。
 */
export type TagColor = TagColorDTO

export type IngestionOrigin = 'manual' | 'sync_folder' | 'rss'
/** 空数组表示不按入库方式筛选；多选语义为并集（OR）。 */
export type IngestionOriginSelection = IngestionOrigin[]

export interface TagView {
  id: string
  name: string
  color: TagColor
  protected?: boolean
}

export interface ResourceSourceView {
  id: string
  type: SourceType
  location: string
  available: boolean
  isPreferred: boolean
  orderIndex: number
  /** file 入口的原始字节地址；url 入口与浏览器预览没有本地媒体，为 null。 */
  mediaUrl: string | null
  /** 派生缩略图地址（读 GET / 回填 POST 同址）；不提供时为 null，调用方回退原图。 */
  thumbnailUrl: string | null
  /** 抓取到的展示元数据；本地文件或抓取失败时为 null（service 层已解析，前端不再碰 JSON）。 */
  metadata: {
    title: string
    siteName: string
    description: string
    faviconUrl: string
    embedBlocked?: boolean
  } | null
  width?: number
  height?: number
  durationMs?: number
}

export interface ResourceView {
  id: string
  title: string
  note: string
  createdAt: number
  updatedAt: number
  sources: ResourceSourceView[]
  /** 首选入口；DTO 契约保证恰有一个，view 只做派生快照。 */
  preferred: ResourceSourceView | null
  tags: TagView[]
  /**
   * tags 的按名投影，供按名称工作的界面使用：编辑标签 dialog 的草稿与入队队列都只有
   * 名称（队列里的标签尚未落库，没有颜色可言），过滤与排序也只认名称。
   */
  tagNames: string[]
  /** 至少一个入口可用即为可用。 */
  available: boolean
  manual?: boolean
  ingestionOrigin?: IngestionOrigin
  kind: ResourceKind
  sizeBytes: number | null
}

export type AvailabilityFilter = 'all' | 'available' | 'unavailable'
export type TagMatchMode = 'and' | 'or'
export type FilterOrigin = 'user' | 'mcp'
export type SortOption = 'createdAt' | 'updatedAt' | 'name' | 'tagName' | 'sizeBytes'
export type SortDirection = 'asc' | 'desc'

export interface ListCriteria {
  searchQuery: string
  filterSource: SourceType | 'all'
  filterIngestionOrigins?: IngestionOriginSelection
  filterKinds: ResourceKind[]
  filterAvailability: AvailabilityFilter
  filterTags: string[]
  tagMatchMode?: TagMatchMode
  excludeTags?: string[]
  untaggedOnly?: boolean
  selectedFormats?: string[]
  aiFilter?: AiFilterState | null
  useAiOrder?: boolean
  sort: SortOption
  sortDirection: SortDirection
}

function toSourceView(source: ResourceDTO['sources'][number]): ResourceSourceView {
  const metadata = source.metadata
  return {
    id: source.id,
    type: source.type as SourceType,
    location: source.location,
    available: source.available,
    isPreferred: source.is_preferred,
    orderIndex: source.order_index,
    mediaUrl: source.media_url ?? null,
    thumbnailUrl: source.thumbnail_url ?? null,
    metadata: metadata
      ? {
          title: metadata.title,
          siteName: metadata.site_name,
          description: metadata.description,
          faviconUrl: metadata.favicon_url,
          embedBlocked: Boolean(metadata.embed_blocked)
        }
      : null,
    width: source.width ?? 0,
    height: source.height ?? 0,
    durationMs: source.duration_ms ?? 0
  }
}

/** DTO → view-model；preferred 派生自 is_preferred，available 由各入口聚合。 */
export function toResourceView(dto: ResourceDTO): ResourceView {
  const rawSources = dto.sources
  const sources: ResourceSourceView[] = []
  let preferred: ResourceSourceView | null = null
  let available = false
  for (let i = 0; i < rawSources.length; i += 1) {
    const view = toSourceView(rawSources[i]!)
    sources.push(view)
    if (preferred === null && view.isPreferred) preferred = view
    if (view.available) available = true
  }

  const rawTags = dto.tags
  const tags: TagView[] = []
  const tagNames: string[] = []
  for (let i = 0; i < rawTags.length; i += 1) {
    const tag = rawTags[i]!
    tags.push(toTagView(tag))
    tagNames.push(tag.name)
  }

  return {
    id: dto.id,
    title: dto.title,
    note: dto.note,
    createdAt: dto.created_at,
    updatedAt: dto.updated_at,
    sources,
    preferred,
    tags,
    tagNames,
    available,
    manual: dto.manual ?? true,
    ingestionOrigin: normalizeResourceIngestionOrigin(dto.ingestion_origin, dto.manual),
    kind: dto.kind || 'unknown',
    sizeBytes: dto.size_bytes ?? null
  }
}

function normalizeResourceIngestionOrigin(raw?: string, manual?: boolean): IngestionOrigin {
  if (raw === 'manual' || raw === 'sync_folder' || raw === 'rss') return raw
  if (manual === false) return 'sync_folder'
  return 'manual'
}

function toTagView(tag: ResourceDTO['tags'][number]): TagView {
  return { id: tag.id, name: tag.name, color: tag.color, protected: Boolean(tag.protected) }
}

export function countAdvancedFilters(params: {
  includeTags: readonly string[]
  excludeTags: readonly string[]
  untaggedOnly: boolean
  selectedFormats: readonly string[]
  ingestionOrigins?: readonly IngestionOrigin[]
}): number {
  return (
    params.includeTags.length +
    params.excludeTags.length +
    (params.untaggedOnly ? 1 : 0) +
    params.selectedFormats.length +
    (params.ingestionOrigins?.length ?? 0)
  )
}

export function filterAndSort(resources: ResourceView[], criteria: ListCriteria): ResourceView[] {
  const query = criteria.searchQuery.trim().toLowerCase()
  const tagMatchMode = criteria.tagMatchMode ?? 'and'
  const excludeSet = criteria.excludeTags?.length ? new Set(criteria.excludeTags) : null
  const formatSet = criteria.selectedFormats?.length
    ? new Set(criteria.selectedFormats.map(item => item.toLowerCase()))
    : null
  const originSet = criteria.filterIngestionOrigins?.length ? new Set(criteria.filterIngestionOrigins) : null
  const untaggedOnly = Boolean(criteria.untaggedOnly)
  const hasFilterKinds = criteria.filterKinds.length > 0
  const hasFilterTags = !untaggedOnly && criteria.filterTags.length > 0

  const hasRegularFilter =
    query !== '' ||
    criteria.filterSource !== 'all' ||
    originSet !== null ||
    hasFilterKinds ||
    criteria.filterAvailability !== 'all' ||
    formatSet !== null ||
    untaggedOnly ||
    hasFilterTags ||
    excludeSet !== null

  let candidates: ResourceView[]
  let ownsCandidates = false

  if (!hasRegularFilter) {
    candidates = resources
  } else {
    ownsCandidates = true
    candidates = resources.filter(resource => {
      if (query && !matchesResourceSearchQuery(resource, query)) return false
      if (criteria.filterSource !== 'all' && !resource.sources.some(source => source.type === criteria.filterSource))
        return false
      if (originSet && (!resource.ingestionOrigin || !originSet.has(resource.ingestionOrigin))) return false
      if (hasFilterKinds && !criteria.filterKinds.includes(resource.kind)) return false
      if (criteria.filterAvailability === 'available' && !resource.available) return false
      if (criteria.filterAvailability === 'unavailable' && resource.available) return false
      if (formatSet) {
        const fmt = getResourceFormat(resource)
        if (!fmt || !formatSet.has(fmt)) return false
      }
      if (untaggedOnly) {
        if (resource.tagNames.length > 0) return false
      } else if (hasFilterTags) {
        if (tagMatchMode === 'or') {
          if (!criteria.filterTags.some(tag => resource.tagNames.includes(tag))) return false
        } else if (!criteria.filterTags.every(tag => resource.tagNames.includes(tag))) {
          return false
        }
      }
      if (excludeSet && resource.tagNames.some(tag => excludeSet.has(tag))) return false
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

export const useLibraryStore = defineStore('library', () => {
  /**
   * 顶层浅响应式数组：切断 Vue 对 10 万条 ResourceView 及其嵌套 sources/tags/metadata 的
   * 递归 Proxy 包装；所有单条/批量变更必须通过浅拷贝替换目标对象并更新数组引用触发派生重算。
   */
  const resources = shallowRef<ResourceView[]>([])
  const pendingDeleteIds = ref<string[]>([])
  const hasLoaded = ref(false)
  const searchQuery = ref('')
  const filterSource = ref<SourceType | 'all'>('all')
  const filterIngestionOrigins = ref<IngestionOriginSelection>([])
  const filterKinds = ref<ResourceKind[]>([])
  const filterAvailability = ref<AvailabilityFilter>('all')
  const filterTags = ref<string[]>([])
  const tagMatchMode = ref<TagMatchMode>('and')
  const excludeTags = ref<string[]>([])
  const untaggedOnly = ref(false)
  const selectedFormats = ref<string[]>([])
  const aiFilter = ref<AiFilterState | null>(null)
  const useAiOrder = ref(false)
  const filterOrigin = ref<FilterOrigin>('user')
  const sort = ref<SortOption>('createdAt')
  const sortDirection = ref<SortDirection>('desc')
  const scrollY = ref(0)
  const filterSyncVersion = ref(0)

  const pendingDeleteIdSet = computed<ReadonlySet<string>>(() => new Set(pendingDeleteIds.value))

  const activeResources = computed<ResourceView[]>(() => {
    if (pendingDeleteIds.value.length === 0) return resources.value
    const hidden = pendingDeleteIdSet.value
    return resources.value.filter(resource => !hidden.has(resource.id))
  })

  /** 单遍扫描 activeResources 汇总标签、格式、颜色与受保护标签，避免 4 个 getter 重复扫 10 万条。 */
  const derivedFacets = computed(() => {
    const tagSet = new Set<string>()
    const formatSet = new Set<string>()
    const colors: Record<string, TagColor> = {}
    const protectedTags: Record<string, boolean> = {}

    const list = activeResources.value
    for (let i = 0; i < list.length; i += 1) {
      const resource = list[i]!
      const tags = resource.tags
      for (let j = 0; j < tags.length; j += 1) {
        const tag = tags[j]!
        tagSet.add(tag.name)
        colors[tag.name] = tag.color
        if (tag.protected) protectedTags[tag.name] = true
      }
      if (tags.length !== resource.tagNames.length) {
        for (let j = 0; j < resource.tagNames.length; j += 1) {
          tagSet.add(resource.tagNames[j]!)
        }
      }
      const fmt = getResourceFormat(resource)
      if (fmt) formatSet.add(fmt)
    }

    return {
      allTagNames: [...tagSet].sort(),
      availableFormats: [...formatSet].sort(),
      tagColors: colors,
      protectedTagNames: protectedTags
    }
  })

  const allTagNames = computed<string[]>(() => derivedFacets.value.allTagNames)
  const availableFormats = computed<string[]>(() => derivedFacets.value.availableFormats)

  const advancedFilterCount = computed<number>(() =>
    countAdvancedFilters({
      includeTags: filterTags.value,
      excludeTags: excludeTags.value,
      untaggedOnly: untaggedOnly.value,
      selectedFormats: selectedFormats.value,
      ingestionOrigins: filterIngestionOrigins.value
    })
  )

  /**
   * 标签名 → 持久化颜色。
   *
   * 入队队列与编辑标签 dialog 手里只有标签名（队列里的标签还没落库，不存在颜色），
   * 它们要显示已存在标签的颜色只能按名回查。不在这张表里的名称就是尚未创建，
   * 展示中性档。
   */
  const tagColors = computed<Record<string, TagColor>>(() => derivedFacets.value.tagColors)
  const protectedTagNames = computed<Record<string, boolean>>(() => derivedFacets.value.protectedTagNames)

  const hasActiveFilter = computed<boolean>(
    () =>
      searchQuery.value.trim() !== '' ||
      filterSource.value !== 'all' ||
      filterIngestionOrigins.value.length > 0 ||
      filterKinds.value.length > 0 ||
      filterAvailability.value !== 'all' ||
      filterTags.value.length > 0 ||
      excludeTags.value.length > 0 ||
      untaggedOnly.value ||
      selectedFormats.value.length > 0 ||
      aiFilter.value !== null
  )

  const filteredResources = computed<ResourceView[]>(() =>
    filterAndSort(activeResources.value, {
      searchQuery: searchQuery.value,
      filterSource: filterSource.value,
      filterIngestionOrigins: filterIngestionOrigins.value,
      filterKinds: filterKinds.value,
      filterAvailability: filterAvailability.value,
      filterTags: filterTags.value,
      tagMatchMode: tagMatchMode.value,
      excludeTags: excludeTags.value,
      untaggedOnly: untaggedOnly.value,
      selectedFormats: selectedFormats.value,
      aiFilter: aiFilter.value,
      useAiOrder: useAiOrder.value,
      sort: sort.value,
      sortDirection: sortDirection.value
    })
  )

  /** 整表替换视图；由 service 调用方（页面/composable）喂数据，store 不直接触达 Wails。 */
  function setResources(items: ResourceDTO[]) {
    resources.value = items.map(toResourceView)
    hasLoaded.value = true
  }

  /** 合并 service 返回的最新快照，避免 CRUD 后等待整表重载。 */
  function upsertResource(resource: ResourceDTO) {
    const nextResource = toResourceView(resource)
    const current = resources.value
    const index = current.findIndex(item => item.id === nextResource.id)
    const next = current.slice()
    if (index === -1) {
      next.push(nextResource)
    } else {
      next[index] = nextResource
    }
    resources.value = next
  }

  /** 批量合并快照：单次替换数组引用，避免批量导入/找回期间逐条触发列表重算与重排。 */
  function upsertResources(items: ResourceDTO[]) {
    if (!items.length) return
    const next = resources.value.slice()
    const indexById = new Map<string, number>()
    for (let i = 0; i < next.length; i += 1) indexById.set(next[i]!.id, i)
    for (const dto of items) {
      const view = toResourceView(dto)
      const existing = indexById.get(view.id)
      if (existing === undefined) {
        indexById.set(view.id, next.length)
        next.push(view)
      } else {
        next[existing] = view
      }
    }
    resources.value = next
  }

  /** 浅拷贝替换标题，用于重命名提交瞬间的乐观展示与失败回滚。 */
  function patchResourceTitle(id: string, title: string) {
    const current = resources.value
    const index = current.findIndex(item => item.id === id)
    if (index === -1) return
    const prev = current[index]!
    if (prev.title === title) return
    const next = current.slice()
    next[index] = { ...prev, title }
    resources.value = next
  }

  function removeResources(ids: string[]) {
    const removedIds = new Set(ids)
    resources.value = resources.value.filter(resource => !removedIds.has(resource.id))
  }

  /** 标记待延迟删除的资源 ID；返回本次新标记的去重 ID 列表。 */
  function markPendingDelete(ids: string[]): string[] {
    if (ids.length === 0) return []
    const existing = new Set(pendingDeleteIds.value)
    const accepted: string[] = []
    for (const id of ids) {
      if (existing.has(id)) continue
      existing.add(id)
      accepted.push(id)
    }
    if (accepted.length > 0) {
      pendingDeleteIds.value = [...pendingDeleteIds.value, ...accepted]
    }
    return accepted
  }

  /** 撤销或提交失败回滚时恢复可见。 */
  function restorePendingDelete(ids: string[]) {
    if (ids.length === 0 || pendingDeleteIds.value.length === 0) return
    const restored = new Set(ids)
    pendingDeleteIds.value = pendingDeleteIds.value.filter(id => !restored.has(id))
  }

  /** 延迟删除真正落库后原子移除资源、清除待删集合并同步广播通知。 */
  function commitPendingDelete(ids: string[]) {
    if (ids.length === 0) return
    const committed = new Set(ids)
    resources.value = resources.value.filter(resource => !committed.has(resource.id))
    if (pendingDeleteIds.value.length > 0) {
      pendingDeleteIds.value = pendingDeleteIds.value.filter(id => !committed.has(id))
    }
    notifyPendingDeleteCommitted(ids)
  }

  function updateSourceMediaMeta(sourceId: string, width: number, height: number, durationMs: number) {
    if (width <= 0 && height <= 0 && durationMs <= 0) return
    const current = resources.value
    for (let i = 0; i < current.length; i += 1) {
      const resource = current[i]!
      const sourceIndex = resource.sources.findIndex(item => item.id === sourceId)
      if (sourceIndex === -1) continue
      const source = resource.sources[sourceIndex]!
      const nextWidth = width > 0 ? width : source.width
      const nextHeight = height > 0 ? height : source.height
      const nextDurationMs = durationMs > 0 ? durationMs : source.durationMs
      if (nextWidth === source.width && nextHeight === source.height && nextDurationMs === source.durationMs) return

      const nextSource: ResourceSourceView = {
        ...source,
        width: nextWidth,
        height: nextHeight,
        durationMs: nextDurationMs
      }
      const nextSources = resource.sources.slice()
      nextSources[sourceIndex] = nextSource
      const nextPreferred = resource.preferred?.id === sourceId ? nextSource : resource.preferred
      const next = current.slice()
      next[i] = {
        ...resource,
        sources: nextSources,
        preferred: nextPreferred
      }
      resources.value = next
      return
    }
  }

  /**
   * 按 source 浅拷贝翻转 available 并重算派生字段；sourceId 不存在时静默 no-op。
   *
   * 不能走 toResourceView：那条路需要完整 ResourceDTO，而事件只带局部字段。
   * preferred 与 sources[] 共享同一对象引用，所以替换为 nextSource 时同步更新
   * preferred——但仅当它就是首选时；sizeBytes 的判断已把这条约束写明。
   */
  function applySourceAvailability(sourceId: string, available: boolean, sizeBytes: number | null | undefined) {
    const current = resources.value
    for (let i = 0; i < current.length; i += 1) {
      const resource = current[i]!
      const sourceIndex = resource.sources.findIndex(item => item.id === sourceId)
      if (sourceIndex === -1) continue
      const source = resource.sources[sourceIndex]!
      const nextSource: ResourceSourceView = { ...source, available }
      const nextSources = resource.sources.slice()
      nextSources[sourceIndex] = nextSource
      const isPreferred = resource.preferred?.id === sourceId
      const nextPreferred = isPreferred ? nextSource : resource.preferred
      // size 只在翻转的是首选 source 时才有意义（size 由首选 source 派生）。
      const nextSizeBytes = isPreferred ? (sizeBytes ?? null) : resource.sizeBytes
      // available 是 sources 的聚合，必须重算，否则过滤与行内样式不会立即生效。
      const nextAvailable = nextSources.some(item => item.available)
      const next = current.slice()
      next[i] = {
        ...resource,
        sources: nextSources,
        preferred: nextPreferred,
        sizeBytes: nextSizeBytes,
        available: nextAvailable
      }
      resources.value = next
      return
    }
  }

  function markUserFilterChange() {
    filterOrigin.value = 'user'
  }

  function setSort(nextSort: SortOption) {
    filterOrigin.value = 'user'
    useAiOrder.value = false
    sort.value = nextSort
  }

  function setSortDirection(direction: SortDirection) {
    filterOrigin.value = 'user'
    useAiOrder.value = false
    sortDirection.value = direction
  }

  function clearAiFilter() {
    aiFilter.value = null
    useAiOrder.value = false
    filterOrigin.value = 'user'
  }

  function setFilterKinds(kinds: ResourceKind[]) {
    filterOrigin.value = 'user'
    filterKinds.value = [...new Set(kinds)]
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
    const idx = filterTags.value.indexOf(tag)
    if (idx === -1) filterTags.value.push(tag)
    else filterTags.value.splice(idx, 1)
  }

  function setUntaggedOnly(value: boolean) {
    filterOrigin.value = 'user'
    untaggedOnly.value = value
    if (value) filterTags.value = []
  }

  function toggleExcludeTag(tag: string) {
    filterOrigin.value = 'user'
    const incIdx = filterTags.value.indexOf(tag)
    if (incIdx !== -1) filterTags.value.splice(incIdx, 1)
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

  function applyMcpFilter(patch: LibraryMcpFilterPatch) {
    searchQuery.value = patch.searchQuery
    filterTags.value = [...patch.filterTags]
    tagMatchMode.value = patch.tagMatchMode
    excludeTags.value = [...patch.excludeTags]
    untaggedOnly.value = patch.untaggedOnly
    filterKinds.value = [...patch.filterKinds]
    selectedFormats.value = [...patch.selectedFormats]
    filterSource.value = patch.filterSource
    filterIngestionOrigins.value = [...(patch.filterIngestionOrigins ?? [])]
    filterAvailability.value = patch.filterAvailability
    aiFilter.value = cloneAiFilter(patch.aiFilter)
    useAiOrder.value = Boolean(aiFilter.value && patch.useAiOrder)
    sort.value = patch.sort
    sortDirection.value = patch.sortDirection
    filterOrigin.value = 'mcp'
    filterSyncVersion.value += 1
  }

  function clearMcpFilter() {
    resetFilters()
  }

  function resetFilters() {
    searchQuery.value = ''
    filterSource.value = 'all'
    filterIngestionOrigins.value = []
    filterKinds.value = []
    filterAvailability.value = 'all'
    filterTags.value = []
    tagMatchMode.value = 'and'
    excludeTags.value = []
    untaggedOnly.value = false
    selectedFormats.value = []
    aiFilter.value = null
    useAiOrder.value = false
    filterOrigin.value = 'user'
    filterSyncVersion.value += 1
  }

  return {
    resources,
    pendingDeleteIds,
    hasLoaded,
    searchQuery,
    filterSource,
    filterIngestionOrigins,
    filterKinds,
    filterAvailability,
    filterTags,
    tagMatchMode,
    excludeTags,
    untaggedOnly,
    selectedFormats,
    aiFilter,
    useAiOrder,
    filterOrigin,
    sort,
    sortDirection,
    scrollY,
    filterSyncVersion,
    pendingDeleteIdSet,
    activeResources,
    allTagNames,
    availableFormats,
    advancedFilterCount,
    tagColors,
    protectedTagNames,
    hasActiveFilter,
    filteredResources,
    setResources,
    upsertResource,
    upsertResources,
    patchResourceTitle,
    removeResources,
    markPendingDelete,
    restorePendingDelete,
    commitPendingDelete,
    updateSourceMediaMeta,
    applySourceAvailability,
    markUserFilterChange,
    setSort,
    setSortDirection,
    clearAiFilter,
    setFilterKinds,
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
