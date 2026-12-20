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

import type {
  ResourceDTO,
  ResourceKind as ResourceDTOKind
} from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import type { TagColor as TagColorDTO } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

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

export interface TagView {
  id: string
  name: string
  color: TagColor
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
  kind: ResourceKind
  sizeBytes: number | null
}

export type AvailabilityFilter = 'all' | 'available' | 'unavailable'
export type SortOption = 'createdAt' | 'updatedAt' | 'name' | 'tagName'
export type SortDirection = 'asc' | 'desc'

export interface ListCriteria {
  searchQuery: string
  filterSource: SourceType | 'all'
  filterKind: ResourceKind | 'all'
  filterAvailability: AvailabilityFilter
  filterTags: string[]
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
    kind: dto.kind || 'unknown',
    sizeBytes: dto.size_bytes ?? null
  }
}

function toTagView(tag: ResourceDTO['tags'][number]): TagView {
  return { id: tag.id, name: tag.name, color: tag.color }
}

export function filterAndSort(resources: ResourceView[], criteria: ListCriteria): ResourceView[] {
  const query = criteria.searchQuery.trim().toLowerCase()

  const filtered = resources.filter(resource => {
    if (query && !resource.title.toLowerCase().includes(query)) return false
    if (criteria.filterSource !== 'all' && !resource.sources.some(source => source.type === criteria.filterSource))
      return false
    if (criteria.filterKind !== 'all' && resource.kind !== criteria.filterKind) return false
    if (criteria.filterAvailability === 'available' && !resource.available) return false
    if (criteria.filterAvailability === 'unavailable' && resource.available) return false
    if (criteria.filterTags.length > 0 && !criteria.filterTags.every(tag => resource.tagNames.includes(tag)))
      return false
    return true
  })

  const byName = (a: ResourceView, b: ResourceView) => a.title.toLowerCase().localeCompare(b.title.toLowerCase())
  const byTagName = (a: ResourceView, b: ResourceView) => {
    const tag = (a.tagNames[0] ?? '').localeCompare(b.tagNames[0] ?? '')
    return tag || byName(a, b)
  }
  return filtered.sort((a, b) => {
    let result: number
    if (criteria.sort === 'name') result = byName(a, b)
    else if (criteria.sort === 'tagName') result = byTagName(a, b)
    else result = a[criteria.sort] - b[criteria.sort]
    return criteria.sortDirection === 'asc' ? result : -result
  })
}

interface LibraryState {
  resources: ResourceView[]
  hasLoaded: boolean
  searchQuery: string
  filterSource: SourceType | 'all'
  filterKind: ResourceKind | 'all'
  filterAvailability: AvailabilityFilter
  filterTags: string[]
  sort: SortOption
  sortDirection: SortDirection
  scrollY: number
}

export const useLibraryStore = defineStore('library', {
  state: (): LibraryState => ({
    resources: [],
    hasLoaded: false,
    searchQuery: '',
    filterSource: 'all',
    filterKind: 'all',
    filterAvailability: 'all',
    filterTags: [],
    sort: 'createdAt',
    sortDirection: 'desc',
    scrollY: 0
  }),
  getters: {
    allTagNames(state): string[] {
      return [...new Set(state.resources.flatMap(resource => resource.tagNames))].sort()
    },
    /**
     * 标签名 → 持久化颜色。
     *
     * 入队队列与编辑标签 dialog 手里只有标签名（队列里的标签还没落库，不存在颜色），
     * 它们要显示已存在标签的颜色只能按名回查。不在这张表里的名称就是尚未创建，
     * 展示中性档。
     */
    tagColors(state): Record<string, TagColor> {
      const colors: Record<string, TagColor> = {}
      for (const resource of state.resources) {
        for (const tag of resource.tags) colors[tag.name] = tag.color
      }
      return colors
    },
    hasActiveFilter(state): boolean {
      return (
        state.searchQuery.trim() !== '' ||
        state.filterSource !== 'all' ||
        state.filterKind !== 'all' ||
        state.filterAvailability !== 'all' ||
        state.filterTags.length > 0
      )
    },
    filteredResources(state): ResourceView[] {
      return filterAndSort(state.resources, {
        searchQuery: state.searchQuery,
        filterSource: state.filterSource,
        filterKind: state.filterKind,
        filterAvailability: state.filterAvailability,
        filterTags: state.filterTags,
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
    resetFilters() {
      this.searchQuery = ''
      this.filterSource = 'all'
      this.filterKind = 'all'
      this.filterAvailability = 'all'
      this.filterTags = []
    }
  }
})
