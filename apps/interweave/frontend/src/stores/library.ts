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

import { extractSourceFormat } from '@/utils/library/format'
import type { LibraryMcpFilterPatch } from '@/utils/library/mcp-filter'
import {
  applyAiFilterAndSort,
  cloneAiFilter,
  compareByTagName,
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
  const sources = dto.sources.map(toSourceView)
  const preferred = sources.find(source => source.isPreferred) ?? null
  return {
    id: dto.id,
    title: dto.title,
    note: dto.note,
    createdAt: dto.created_at,
    updatedAt: dto.updated_at,
    sources,
    preferred,
    tags: dto.tags.map(toTagView),
    tagNames: dto.tags.map(tag => tag.name),
    available: sources.some(source => source.available),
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

  const filtered = resources.filter(resource => {
    if (query) {
      const inTitle = resource.title.toLowerCase().includes(query)
      const inNote = resource.note.toLowerCase().includes(query)
      const inTags = resource.tagNames.some(tag => tag.toLowerCase().includes(query))
      const inLocation = resource.sources.some(source => source.location.toLowerCase().includes(query))
      if (!inTitle && !inNote && !inTags && !inLocation) return false
    }
    if (criteria.filterSource !== 'all' && !resource.sources.some(source => source.type === criteria.filterSource))
      return false
    if (originSet && (!resource.ingestionOrigin || !originSet.has(resource.ingestionOrigin))) return false
    if (criteria.filterKinds.length > 0 && !criteria.filterKinds.includes(resource.kind)) return false
    if (criteria.filterAvailability === 'available' && !resource.available) return false
    if (criteria.filterAvailability === 'unavailable' && resource.available) return false
    if (formatSet) {
      const fmt = extractSourceFormat(resource)
      if (!fmt || !formatSet.has(fmt)) return false
    }
    if (untaggedOnly) {
      if (resource.tagNames.length > 0) return false
    } else if (criteria.filterTags.length > 0) {
      if (tagMatchMode === 'or') {
        if (!criteria.filterTags.some(tag => resource.tagNames.includes(tag))) return false
      } else if (!criteria.filterTags.every(tag => resource.tagNames.includes(tag))) {
        return false
      }
    }
    if (excludeSet && resource.tagNames.some(tag => excludeSet.has(tag))) return false
    return true
  })

  return applyAiFilterAndSort(filtered, {
    aiFilter: criteria.aiFilter,
    useAiOrder: criteria.useAiOrder,
    sort: criteria.sort,
    sortDirection: criteria.sortDirection
  })
}

interface LibraryState {
  resources: ResourceView[]
  pendingDeleteIds: string[]
  hasLoaded: boolean
  searchQuery: string
  filterSource: SourceType | 'all'
  filterIngestionOrigins: IngestionOriginSelection
  filterKinds: ResourceKind[]
  filterAvailability: AvailabilityFilter
  filterTags: string[]
  tagMatchMode: TagMatchMode
  excludeTags: string[]
  untaggedOnly: boolean
  selectedFormats: string[]
  aiFilter: AiFilterState | null
  useAiOrder: boolean
  filterOrigin: FilterOrigin
  sort: SortOption
  sortDirection: SortDirection
  scrollY: number
}

export const useLibraryStore = defineStore('library', {
  state: (): LibraryState => ({
    resources: [],
    pendingDeleteIds: [],
    hasLoaded: false,
    searchQuery: '',
    filterSource: 'all',
    filterIngestionOrigins: [],
    filterKinds: [],
    filterAvailability: 'all',
    filterTags: [],
    tagMatchMode: 'and',
    excludeTags: [],
    untaggedOnly: false,
    selectedFormats: [],
    aiFilter: null,
    useAiOrder: false,
    filterOrigin: 'user',
    sort: 'createdAt',
    sortDirection: 'desc',
    scrollY: 0
  }),
  getters: {
    pendingDeleteIdSet(state): ReadonlySet<string> {
      return new Set(state.pendingDeleteIds)
    },
    activeResources(state): ResourceView[] {
      if (state.pendingDeleteIds.length === 0) return state.resources
      const hidden = new Set(state.pendingDeleteIds)
      return state.resources.filter(resource => !hidden.has(resource.id))
    },
    allTagNames(): string[] {
      return [...new Set(this.activeResources.flatMap(resource => resource.tagNames))].sort()
    },
    availableFormats(): string[] {
      const formats = new Set<string>()
      for (const resource of this.activeResources) {
        const fmt = extractSourceFormat(resource)
        if (fmt) formats.add(fmt)
      }
      return [...formats].sort()
    },
    advancedFilterCount(state): number {
      return countAdvancedFilters({
        includeTags: state.filterTags,
        excludeTags: state.excludeTags,
        untaggedOnly: state.untaggedOnly,
        selectedFormats: state.selectedFormats,
        ingestionOrigins: state.filterIngestionOrigins
      })
    },
    /**
     * 标签名 → 持久化颜色。
     *
     * 入队队列与编辑标签 dialog 手里只有标签名（队列里的标签还没落库，不存在颜色），
     * 它们要显示已存在标签的颜色只能按名回查。不在这张表里的名称就是尚未创建，
     * 展示中性档。
     */
    tagColors(): Record<string, TagColor> {
      const colors: Record<string, TagColor> = {}
      for (const resource of this.activeResources) {
        for (const tag of resource.tags) colors[tag.name] = tag.color
      }
      return colors
    },
    protectedTagNames(): Record<string, boolean> {
      const result: Record<string, boolean> = {}
      for (const resource of this.activeResources) {
        for (const tag of resource.tags) {
          if (tag.protected) result[tag.name] = true
        }
      }
      return result
    },
    hasActiveFilter(state): boolean {
      return (
        state.searchQuery.trim() !== '' ||
        state.filterSource !== 'all' ||
        state.filterIngestionOrigins.length > 0 ||
        state.filterKinds.length > 0 ||
        state.filterAvailability !== 'all' ||
        state.filterTags.length > 0 ||
        state.excludeTags.length > 0 ||
        state.untaggedOnly ||
        state.selectedFormats.length > 0 ||
        state.aiFilter !== null
      )
    },
    filteredResources(state): ResourceView[] {
      return filterAndSort(this.activeResources, {
        searchQuery: state.searchQuery,
        filterSource: state.filterSource,
        filterIngestionOrigins: state.filterIngestionOrigins,
        filterKinds: state.filterKinds,
        filterAvailability: state.filterAvailability,
        filterTags: state.filterTags,
        tagMatchMode: state.tagMatchMode,
        excludeTags: state.excludeTags,
        untaggedOnly: state.untaggedOnly,
        selectedFormats: state.selectedFormats,
        aiFilter: state.aiFilter,
        useAiOrder: state.useAiOrder,
        sort: state.sort,
        sortDirection: state.sortDirection
      })
    }
  },
  actions: {
    /** 整表替换视图；由 service 调用方（页面/composable）喂数据，store 不直接触达 Wails。 */
    setResources(resources: ResourceDTO[]) {
      this.resources = resources.map(toResourceView)
      this.hasLoaded = true
    },
    /** 合并 service 返回的最新快照，避免 CRUD 后等待整表重载。 */
    upsertResource(resource: ResourceDTO) {
      const nextResource = toResourceView(resource)
      const index = this.resources.findIndex(item => item.id === nextResource.id)
      if (index === -1) {
        this.resources.push(nextResource)
        return
      }
      this.resources.splice(index, 1, nextResource)
    },
    /** 批量合并快照：单次替换数组引用，避免批量导入/找回期间逐条触发列表重算与重排。 */
    upsertResources(resources: ResourceDTO[]) {
      if (!resources.length) return
      const next = [...this.resources]
      const indexById = new Map<string, number>()
      for (let i = 0; i < next.length; i += 1) indexById.set(next[i]!.id, i)
      for (const dto of resources) {
        const view = toResourceView(dto)
        const existing = indexById.get(view.id)
        if (existing === undefined) {
          indexById.set(view.id, next.length)
          next.push(view)
        } else {
          next[existing] = view
        }
      }
      this.resources = next
    },
    /** 就地更新标题，用于重命名提交瞬间的乐观展示与失败回滚。 */
    patchResourceTitle(id: string, title: string) {
      const target = this.resources.find(item => item.id === id)
      if (target) target.title = title
    },
    removeResources(ids: string[]) {
      const removedIds = new Set(ids)
      this.resources = this.resources.filter(resource => !removedIds.has(resource.id))
    },
    /** 标记待延迟删除的资源 ID；返回本次新标记的去重 ID 列表。 */
    markPendingDelete(ids: string[]): string[] {
      if (ids.length === 0) return []
      const existing = new Set(this.pendingDeleteIds)
      const accepted: string[] = []
      for (const id of ids) {
        if (existing.has(id)) continue
        existing.add(id)
        accepted.push(id)
      }
      if (accepted.length > 0) {
        this.pendingDeleteIds = [...this.pendingDeleteIds, ...accepted]
      }
      return accepted
    },
    /** 撤销或提交失败回滚时恢复可见。 */
    restorePendingDelete(ids: string[]) {
      if (ids.length === 0 || this.pendingDeleteIds.length === 0) return
      const restored = new Set(ids)
      this.pendingDeleteIds = this.pendingDeleteIds.filter(id => !restored.has(id))
    },
    /** 延迟删除真正落库后原子移除资源、清除待删集合并同步广播通知。 */
    commitPendingDelete(ids: string[]) {
      if (ids.length === 0) return
      const committed = new Set(ids)
      this.resources = this.resources.filter(resource => !committed.has(resource.id))
      if (this.pendingDeleteIds.length > 0) {
        this.pendingDeleteIds = this.pendingDeleteIds.filter(id => !committed.has(id))
      }
      notifyPendingDeleteCommitted(ids)
    },
    updateSourceMediaMeta(sourceId: string, width: number, height: number, durationMs: number) {
      if (width <= 0 && height <= 0 && durationMs <= 0) return
      for (const resource of this.resources) {
        const source = resource.sources.find(item => item.id === sourceId)
        if (!source) continue
        if (width > 0) source.width = width
        if (height > 0) source.height = height
        if (durationMs > 0) source.durationMs = durationMs
        return
      }
    },
    /**
     * 按 source 就地翻转 available 并重算派生字段；sourceId 不存在时静默 no-op。
     *
     * 不能走 toResourceView：那条路需要完整 ResourceDTO，而事件只带局部字段。
     * preferred 与 sources[] 共享同一对象引用，所以改 source.available 会连带更新
     * preferred——但仅当它就是首选时；sizeBytes 的判断已把这条约束写明。
     */
    applySourceAvailability(sourceId: string, available: boolean, sizeBytes: number | null | undefined) {
      for (const resource of this.resources) {
        const source = resource.sources.find(item => item.id === sourceId)
        if (!source) continue
        source.available = available
        // size 只在翻转的是首选 source 时才有意义（size 由首选 source 派生）。
        if (resource.preferred?.id === sourceId) resource.sizeBytes = sizeBytes ?? null
        // available 是 sources 的聚合，必须重算，否则过滤与行内样式不会立即生效。
        resource.available = resource.sources.some(item => item.available)
        return
      }
    },
    markUserFilterChange() {
      this.filterOrigin = 'user'
    },
    setSort(sort: SortOption) {
      this.filterOrigin = 'user'
      this.useAiOrder = false
      this.sort = sort
    },
    setSortDirection(direction: SortDirection) {
      this.filterOrigin = 'user'
      this.useAiOrder = false
      this.sortDirection = direction
    },
    clearAiFilter() {
      this.aiFilter = null
      this.useAiOrder = false
      this.filterOrigin = 'user'
    },
    setFilterKinds(kinds: ResourceKind[]) {
      this.filterOrigin = 'user'
      this.filterKinds = [...new Set(kinds)]
    },
    setFilterIngestionOrigins(origins: IngestionOriginSelection) {
      this.filterOrigin = 'user'
      this.filterIngestionOrigins = [...new Set(origins)]
    },
    toggleIncludeTag(tag: string) {
      this.filterOrigin = 'user'
      this.untaggedOnly = false
      const exIdx = this.excludeTags.indexOf(tag)
      if (exIdx !== -1) this.excludeTags.splice(exIdx, 1)
      const idx = this.filterTags.indexOf(tag)
      if (idx === -1) this.filterTags.push(tag)
      else this.filterTags.splice(idx, 1)
    },
    setUntaggedOnly(value: boolean) {
      this.filterOrigin = 'user'
      this.untaggedOnly = value
      if (value) this.filterTags = []
    },
    toggleExcludeTag(tag: string) {
      this.filterOrigin = 'user'
      const incIdx = this.filterTags.indexOf(tag)
      if (incIdx !== -1) this.filterTags.splice(incIdx, 1)
      const idx = this.excludeTags.indexOf(tag)
      if (idx === -1) this.excludeTags.push(tag)
      else this.excludeTags.splice(idx, 1)
    },
    toggleFormat(format: string) {
      this.filterOrigin = 'user'
      const fmt = format.toLowerCase()
      const idx = this.selectedFormats.indexOf(fmt)
      if (idx === -1) this.selectedFormats.push(fmt)
      else this.selectedFormats.splice(idx, 1)
    },
    applyMcpFilter(patch: LibraryMcpFilterPatch) {
      this.searchQuery = patch.searchQuery
      this.filterTags = [...patch.filterTags]
      this.tagMatchMode = patch.tagMatchMode
      this.excludeTags = [...patch.excludeTags]
      this.untaggedOnly = patch.untaggedOnly
      this.filterKinds = [...patch.filterKinds]
      this.selectedFormats = [...patch.selectedFormats]
      this.filterSource = patch.filterSource
      this.filterIngestionOrigins = [...(patch.filterIngestionOrigins ?? [])]
      this.filterAvailability = patch.filterAvailability
      this.aiFilter = cloneAiFilter(patch.aiFilter)
      this.useAiOrder = Boolean(this.aiFilter && patch.useAiOrder)
      this.sort = patch.sort
      this.sortDirection = patch.sortDirection
      this.filterOrigin = 'mcp'
    },
    clearMcpFilter() {
      this.resetFilters()
    },
    resetFilters() {
      this.searchQuery = ''
      this.filterSource = 'all'
      this.filterIngestionOrigins = []
      this.filterKinds = []
      this.filterAvailability = 'all'
      this.filterTags = []
      this.tagMatchMode = 'and'
      this.excludeTags = []
      this.untaggedOnly = false
      this.selectedFormats = []
      this.aiFilter = null
      this.useAiOrder = false
      this.filterOrigin = 'user'
    }
  }
})
