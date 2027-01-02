import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vite-plus/test'
import { isProxy } from 'vue'

import { extractSourceFormat } from '@/utils/library/format'

import type {
  ResourceDTO,
  SourceDTO
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import {
  ResourceKind,
  SourceType,
  TagColor
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { filterAndSort, onPendingDeleteCommitted, toResourceView, useLibraryStore } from '../library'

type ResourceDTOOverride = Omit<Partial<ResourceDTO>, 'sources'> & { sources?: Array<Partial<SourceDTO>> }

function dto(overrides: ResourceDTOOverride = {}): ResourceDTO {
  return fromPartial<ResourceDTO>({
    id: 'r1',
    title: 'Design Spec',
    note: '',
    kind: ResourceKind.ResourceKindWeb,
    size_bytes: null,
    created_at: 100,
    updated_at: 200,
    sources: [
      {
        id: 's1',
        resource_id: 'r1',
        type: SourceType.SourceTypeURL,
        location: 'https://example.com/spec',
        available: true,
        is_preferred: true,
        order_index: 0,
        metadata: { title: 'Spec', site_name: 'Example', description: 'd', favicon_url: 'f.png' },
        created_at: 100,
        updated_at: 200
      }
    ],
    tags: [{ id: 't1', name: 'design', created_at: 1, color: TagColor.TagColorTeal, protected: false }],
    ...overrides
  })
}

describe('toResourceView（DTO → view-model 翻译）', () => {
  it('词汇对齐：metadata_json 解析为对象、is_preferred 派生 preferred、tags 取名称', () => {
    const view = toResourceView(dto())
    expect(view.title).toBe('Design Spec')
    expect(view.preferred?.id).toBe('s1')
    expect(view.preferred?.metadata?.siteName).toBe('Example')
    expect(view.tagNames).toEqual(['design'])
  })

  it('标签颜色随 DTO 落到 view：id、名称、持久化色都保留，不在客户端按名称猜色', () => {
    const view = toResourceView(dto())
    expect(view.tags).toEqual([{ id: 't1', name: 'design', color: TagColor.TagColorTeal, protected: false }])
  })

  it('available 由各入口聚合：全部不可用才不可用', () => {
    const unavailable = { available: false }
    const two = toResourceView(
      dto({
        sources: [
          {
            id: 's1',
            type: SourceType.SourceTypeURL,
            location: 'https://a',
            available: false,
            is_preferred: true,
            order_index: 0
          },
          {
            id: 's2',
            type: SourceType.SourceTypeFile,
            location: '/tmp/a.pdf',
            available: true,
            is_preferred: false,
            order_index: 1
          }
        ]
      })
    )
    expect(two.available).toBe(true)
    const none = toResourceView(
      dto({
        sources: [
          {
            id: 's1',
            type: SourceType.SourceTypeFile,
            location: '/a',
            ...unavailable,
            is_preferred: true,
            order_index: 0
          }
        ]
      })
    )
    expect(none.available).toBe(false)
  })

  it('kind 直接消费 DTO 权威值，缺失或 zero value 兜底为 unknown', () => {
    expect(toResourceView(dto()).kind).toBe(ResourceKind.ResourceKindWeb)
    expect(
      toResourceView(
        dto({
          kind: ResourceKind.ResourceKindDocument,
          sources: [
            {
              id: 's1',
              type: SourceType.SourceTypeFile,
              location: '/a/b.json',
              available: true,
              is_preferred: true,
              order_index: 0
            }
          ]
        })
      ).kind
    ).toBe(ResourceKind.ResourceKindDocument)
    expect(
      toResourceView(
        dto({
          kind: ResourceKind.$zero,
          sources: [
            {
              id: 's1',
              type: SourceType.SourceTypeFile,
              location: '/a/b.weird',
              available: true,
              is_preferred: true,
              order_index: 0
            }
          ]
        })
      ).kind
    ).toBe('unknown')
  })

  it('size_bytes 保留字节数，缺失或 null 统一为 null', () => {
    expect(toResourceView(dto({ size_bytes: 2_400_000 })).sizeBytes).toBe(2_400_000)
    expect(toResourceView(dto({ size_bytes: null })).sizeBytes).toBeNull()
    expect(toResourceView(dto({ size_bytes: undefined })).sizeBytes).toBeNull()
  })

  it('无 metadata（本地文件）时 metadata 为 null', () => {
    const view = toResourceView(
      dto({
        sources: [
          {
            id: 's1',
            type: SourceType.SourceTypeFile,
            location: '/a',
            available: true,
            is_preferred: true,
            order_index: 0
          }
        ]
      })
    )
    expect(view.preferred?.metadata).toBeNull()
  })
})

describe('filterAndSort（列表语义）', () => {
  const resources = [
    toResourceView(
      dto({
        id: 'r1',
        title: 'Alpha Spec',
        created_at: 100,
        updated_at: 300,
        tags: [{ id: 't1', name: 'design', created_at: 1, color: TagColor.TagColorTeal, protected: false }]
      })
    ),
    toResourceView(
      dto({
        id: 'r2',
        title: 'Beta Notes',
        created_at: 300,
        updated_at: 100,
        kind: ResourceKind.ResourceKindJSON,
        sources: [
          {
            id: 's2',
            type: SourceType.SourceTypeFile,
            location: '/b.json',
            available: false,
            is_preferred: true,
            order_index: 0
          }
        ],
        tags: [{ id: 't2', name: 'code', created_at: 2, color: TagColor.TagColorBlue, protected: false }]
      })
    ),
    toResourceView(
      dto({
        id: 'r3',
        title: 'Gamma PDF',
        created_at: 200,
        updated_at: 200,
        kind: ResourceKind.ResourceKindDocument,
        sources: [
          {
            id: 's3',
            type: SourceType.SourceTypeFile,
            location: '/c.pdf',
            available: true,
            is_preferred: true,
            order_index: 0
          }
        ],
        tags: [{ id: 't3', name: 'docs', created_at: 3, color: TagColor.TagColorAmber, protected: false }]
      })
    )
  ]
  const base: Parameters<typeof filterAndSort>[1] = {
    searchQuery: '',
    filterSource: 'all',
    filterKinds: [],
    filterAvailability: 'all',
    filterTags: [],
    sort: 'updatedAt',
    sortDirection: 'desc'
  }

  it('搜索命中 title（大小写不敏感）', () => {
    expect(filterAndSort(resources, { ...base, searchQuery: 'beta' }).map(r => r.id)).toEqual(['r2'])
  })

  it('来源/可用性/分类/标签过滤', () => {
    expect(filterAndSort(resources, { ...base, filterSource: 'url' }).map(r => r.id)).toEqual(['r1'])
    expect(filterAndSort(resources, { ...base, filterAvailability: 'unavailable' }).map(r => r.id)).toEqual(['r2'])
    expect(
      filterAndSort(resources, { ...base, filterKinds: [ResourceKind.ResourceKindDocument] }).map(r => r.id)
    ).toEqual(['r3'])
    expect(
      filterAndSort(resources, {
        ...base,
        filterKinds: [ResourceKind.ResourceKindDocument, ResourceKind.ResourceKindJSON]
      }).map(r => r.id)
    ).toEqual(['r3', 'r2'])
    expect(filterAndSort(resources, { ...base, filterTags: ['design'] }).map(r => r.id)).toEqual(['r1'])
    expect(filterAndSort(resources, { ...base, filterTags: ['design', 'nonexistent'] })).toEqual([])
  })

  it('按选定字段和方向排序', () => {
    expect(filterAndSort(resources, base).map(r => r.id)).toEqual(['r1', 'r3', 'r2'])
    expect(filterAndSort(resources, { ...base, sort: 'createdAt' }).map(r => r.id)).toEqual(['r2', 'r3', 'r1'])
    expect(filterAndSort(resources, { ...base, sort: 'updatedAt', sortDirection: 'asc' }).map(r => r.id)).toEqual([
      'r2',
      'r3',
      'r1'
    ])
    expect(filterAndSort(resources, { ...base, sort: 'name', sortDirection: 'asc' }).map(r => r.id)).toEqual([
      'r1',
      'r2',
      'r3'
    ])
    expect(filterAndSort(resources, { ...base, sort: 'tagName' }).map(r => r.id)).toEqual(['r3', 'r1', 'r2'])
  })
})

describe('useLibraryStore（Pinia 集成）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('默认按创建时间降序排列资源', () => {
    const store = useLibraryStore()
    store.setResources([
      dto({ id: 'older', created_at: 100, updated_at: 300 }),
      dto({ id: 'newer', created_at: 200, updated_at: 100 })
    ])
    expect(store.filteredResources.map(resource => resource.id)).toEqual(['newer', 'older'])
  })

  it('setResources 翻译整表，getter 派生标签集合', () => {
    const store = useLibraryStore()
    expect(store.hasLoaded).toBe(false)
    store.setResources([dto()])
    expect(store.hasLoaded).toBe(true)
    expect(store.resources).toHaveLength(1)
    expect(store.allTagNames).toEqual(['design'])
    expect(store.hasActiveFilter).toBe(false)
  })

  it('tagColors 按名汇总各资源的持久化颜色，供只有名称的界面回查', () => {
    const store = useLibraryStore()
    store.setResources([
      dto({
        id: 'r1',
        tags: [{ id: 't1', name: 'design', created_at: 1, color: TagColor.TagColorTeal, protected: false }]
      }),
      dto({
        id: 'r2',
        tags: [{ id: 't2', name: 'design', created_at: 1, color: TagColor.TagColorTeal, protected: false }]
      }),
      dto({
        id: 'r3',
        tags: [{ id: 't3', name: 'ops', created_at: 1, color: TagColor.TagColorPink, protected: false }]
      })
    ])
    // 同名标签在多个资源上必须收敛到同一个颜色，否则列表里两行同名标签长得不一样。
    expect(store.tagColors).toEqual({ design: TagColor.TagColorTeal, ops: TagColor.TagColorPink })
  })

  it('过滤状态驱动 filteredResources，resetFilters 归零', () => {
    const store = useLibraryStore()
    store.setResources([dto({ id: 'r1' }), dto({ id: 'r2', title: 'Other' })])
    store.searchQuery = 'other'
    expect(store.filteredResources.map(r => r.id)).toEqual(['r2'])
    expect(store.hasActiveFilter).toBe(true)
    store.resetFilters()
    expect(store.hasActiveFilter).toBe(false)
    expect(store.filteredResources).toHaveLength(2)
  })

  it('upsertResource 合并单条最新快照，removeResources 只移除指定 id', () => {
    const store = useLibraryStore()
    store.setResources([dto({ id: 'r1' }), dto({ id: 'r2', title: 'Other' })])

    store.upsertResource(dto({ id: 'r1', title: 'Updated title', updated_at: 400 }))
    expect(store.resources.map(resource => [resource.id, resource.title])).toEqual([
      ['r1', 'Updated title'],
      ['r2', 'Other']
    ])

    store.upsertResource(dto({ id: 'r3', title: 'New resource' }))
    expect(store.resources.map(resource => resource.id)).toEqual(['r1', 'r2', 'r3'])

    store.removeResources(['r1', 'missing'])
    expect(store.resources.map(resource => resource.id)).toEqual(['r2', 'r3'])
  })

  it('applySourceAvailability 翻转 preferred source 的 available 并同步聚合与 size', () => {
    const store = useLibraryStore()
    store.setResources([dto({ id: 'r1', size_bytes: 128 })])

    store.applySourceAvailability('s1', false, 96)

    const resource = store.resources[0]!
    expect(resource.sources[0]!.available).toBe(false)
    expect(resource.preferred!.available).toBe(false)
    expect(resource.available).toBe(false)
    expect(resource.sizeBytes).toBe(96)
  })

  it('applySourceAvailability：另有可用 source 时 resource 仍可用，非首选翻转不改 size', () => {
    const store = useLibraryStore()
    store.setResources([
      dto({
        id: 'r1',
        size_bytes: 128,
        sources: [
          {
            id: 's1',
            resource_id: 'r1',
            type: SourceType.SourceTypeFile,
            location: '/tmp/primary.pdf',
            available: true,
            is_preferred: true,
            order_index: 0
          },
          {
            id: 's2',
            resource_id: 'r1',
            type: SourceType.SourceTypeFile,
            location: '/tmp/backup.pdf',
            available: true,
            is_preferred: false,
            order_index: 1
          }
        ]
      })
    ])

    store.applySourceAvailability('s2', false, undefined)

    const resource = store.resources[0]!
    expect(resource.available).toBe(true)
    expect(resource.sizeBytes).toBe(128)

    // 最后一个可用 source 失效 → 聚合翻转为不可用；此时首选失效，size 随事件清空。
    store.applySourceAvailability('s1', false, undefined)
    expect(store.resources[0]!.available).toBe(false)
    expect(store.resources[0]!.sizeBytes).toBeNull()
  })

  it('applySourceAvailability：未知 sourceId 静默 no-op', () => {
    const store = useLibraryStore()
    store.setResources([dto({ id: 'r1' })])

    store.applySourceAvailability('missing-source', false, 0)

    expect(store.resources[0]!.available).toBe(true)
    expect(store.resources[0]!.sources[0]!.available).toBe(true)
  })

  it('对齐高级筛选：支持 tagMatchMode(and/or)、excludeTags、untaggedOnly、formats、sizeBytes 排序及全 sources location 搜索', () => {
    const store = useLibraryStore()
    store.setResources([
      dto({
        id: 'r1',
        title: 'Alpha',
        size_bytes: 500,
        tags: [
          { id: 't1', name: 'design', created_at: 1, color: TagColor.TagColorTeal, protected: false },
          { id: 't2', name: 'ui', created_at: 1, color: TagColor.TagColorBlue, protected: false }
        ],
        sources: [
          {
            id: 's1',
            resource_id: 'r1',
            type: SourceType.SourceTypeFile,
            location: '/tmp/alpha.pdf',
            available: true,
            is_preferred: true,
            order_index: 0
          },
          {
            id: 's1b',
            resource_id: 'r1',
            type: SourceType.SourceTypeURL,
            location: 'https://mirror.example.com/secret-token',
            available: true,
            is_preferred: false,
            order_index: 1
          }
        ]
      }),
      dto({
        id: 'r2',
        title: 'Beta',
        size_bytes: 2000,
        tags: [{ id: 't3', name: 'design', created_at: 1, color: TagColor.TagColorTeal, protected: false }],
        sources: [
          {
            id: 's2',
            resource_id: 'r2',
            type: SourceType.SourceTypeFile,
            location: '/tmp/beta.png',
            available: true,
            is_preferred: true,
            order_index: 0
          }
        ]
      }),
      dto({
        id: 'r3',
        title: 'Gamma',
        size_bytes: 100,
        tags: [],
        sources: [
          {
            id: 's3',
            resource_id: 'r3',
            type: SourceType.SourceTypeFile,
            location: '/tmp/gamma.md',
            available: true,
            is_preferred: true,
            order_index: 0
          }
        ]
      })
    ])

    // 匹配非 preferred source 的 location
    store.searchQuery = 'secret-token'
    expect(store.filteredResources.map(r => r.id)).toEqual(['r1'])
    store.resetFilters()

    // AND vs OR + excludeTags
    store.toggleIncludeTag('design')
    store.toggleIncludeTag('ui')
    expect(store.filteredResources.map(r => r.id)).toEqual(['r1'])

    store.tagMatchMode = 'or'
    expect(store.filteredResources.map(r => r.id)).toEqual(['r1', 'r2'])

    store.toggleExcludeTag('ui')
    expect(store.filteredResources.map(r => r.id)).toEqual(['r2'])

    // untaggedOnly 清空 filterTags
    store.setUntaggedOnly(true)
    expect(store.filterTags).toEqual([])
    expect(store.filteredResources.map(r => r.id)).toEqual(['r3'])

    // formats + sizeBytes 排序
    store.resetFilters()
    store.sort = 'sizeBytes'
    store.sortDirection = 'desc'
    expect(store.filteredResources.map(r => r.id)).toEqual(['r2', 'r1', 'r3'])

    store.toggleFormat('pdf')
    expect(store.filteredResources.map(r => r.id)).toEqual(['r1'])
    expect(store.availableFormats).toEqual(['md', 'pdf', 'png'])
  })

  it('applyMcpFilter 与 clearMcpFilter 正确维护 filterOrigin 且用户修改后回退 user', () => {
    const store = useLibraryStore()
    store.applyMcpFilter({
      searchQuery: 'spec',
      filterTags: ['design'],
      tagMatchMode: 'or',
      excludeTags: ['old'],
      untaggedOnly: false,
      filterKinds: ['document' as never],
      selectedFormats: ['pdf'],
      filterSource: 'file',
      filterAvailability: 'available',
      aiFilter: null,
      useAiOrder: false,
      sort: 'sizeBytes',
      sortDirection: 'asc'
    })

    expect(store.filterOrigin).toBe('mcp')
    expect(store.advancedFilterCount).toBe(3)

    store.toggleFormat('md')
    expect(store.filterOrigin).toBe('user')

    store.applyMcpFilter({
      searchQuery: 'again',
      filterTags: [],
      tagMatchMode: 'and',
      excludeTags: [],
      untaggedOnly: false,
      filterKinds: [],
      selectedFormats: [],
      filterSource: 'all',
      filterAvailability: 'all',
      aiFilter: null,
      useAiOrder: false,
      sort: 'createdAt',
      sortDirection: 'desc'
    })
    expect(store.filterOrigin).toBe('mcp')

    store.clearMcpFilter()
    expect(store.filterOrigin).toBe('user')
    expect(store.searchQuery).toBe('')
  })

  it('AI 筛选与常规筛选取交集、保留 AI 顺序，且支持独立移除与切换确定性排序', () => {
    const store = useLibraryStore()
    store.setResources([
      dto({
        id: 'r1',
        title: 'Alpha',
        created_at: 100,
        tags: [{ id: 't1', name: 'hero', color: 'blue' as never, created_at: 0, protected: false }]
      }),
      dto({
        id: 'r2',
        title: 'Bravo',
        created_at: 200,
        tags: [{ id: 't1', name: 'hero', color: 'blue' as never, created_at: 0, protected: false }]
      }),
      dto({
        id: 'r3',
        title: 'Charlie',
        created_at: 300,
        tags: [{ id: 't2', name: 'other', color: 'green' as never, created_at: 0, protected: false }]
      })
    ])

    store.applyMcpFilter({
      searchQuery: '',
      filterTags: [],
      tagMatchMode: 'and',
      excludeTags: [],
      untaggedOnly: false,
      filterKinds: [],
      selectedFormats: [],
      filterSource: 'all',
      filterAvailability: 'all',
      aiFilter: { resourceIds: ['r3', 'r1', 'r2'], label: '这个人的所有图片', description: '按相关度排序' },
      useAiOrder: true,
      sort: 'createdAt',
      sortDirection: 'desc'
    })

    expect(store.hasActiveFilter).toBe(true)
    expect(store.useAiOrder).toBe(true)
    expect(store.filteredResources.map(r => r.id)).toEqual(['r3', 'r1', 'r2'])

    // 叠加本地标签筛选：与 AI 筛选取交集且不清空 AI 筛选与 AI 顺序
    store.toggleIncludeTag('hero')
    expect(store.aiFilter).not.toBeNull()
    expect(store.useAiOrder).toBe(true)
    expect(store.filteredResources.map(r => r.id)).toEqual(['r1', 'r2'])

    // 手动切换确定性排序（哪怕点选当前默认值 createdAt / desc）：退出 AI 顺序，保留 AI 筛选
    store.setSort('createdAt')
    expect(store.useAiOrder).toBe(false)
    expect(store.aiFilter).not.toBeNull()
    expect(store.filteredResources.map(r => r.id)).toEqual(['r2', 'r1'])

    // 仅移除 AI 筛选：原子清空 aiFilter + useAiOrder，保留本地标签筛选
    store.clearAiFilter()
    expect(store.aiFilter).toBeNull()
    expect(store.useAiOrder).toBe(false)
    expect(store.filterTags).toEqual(['hero'])
    expect(store.filteredResources.map(r => r.id)).toEqual(['r2', 'r1'])

    // resetFilters 一并清空 AI 筛选
    store.applyMcpFilter({
      searchQuery: '',
      filterTags: ['hero'],
      tagMatchMode: 'and',
      excludeTags: [],
      untaggedOnly: false,
      filterKinds: [],
      selectedFormats: [],
      filterSource: 'all',
      filterAvailability: 'all',
      aiFilter: { resourceIds: ['r1'], label: '精选', description: '' },
      useAiOrder: true,
      sort: 'createdAt',
      sortDirection: 'desc'
    })
    store.resetFilters()
    expect(store.aiFilter).toBeNull()
    expect(store.useAiOrder).toBe(false)
    expect(store.hasActiveFilter).toBe(false)
  })

  it('pendingDeleteIds 驱动 activeResources 过滤，commitPendingDelete 原子移除并向订阅者广播', () => {
    const store = useLibraryStore()
    store.setResources([dto({ id: 'r1' }), dto({ id: 'r2', title: 'Two' }), dto({ id: 'r3', title: 'Three' })])

    const committedBatches: string[][] = []
    const unsubscribe = onPendingDeleteCommitted(ids => {
      committedBatches.push([...ids])
    })

    try {
      store.markPendingDelete(['r1', 'r2'])
      expect(store.activeResources.map(r => r.id)).toEqual(['r3'])
      expect(store.filteredResources.map(r => r.id)).toEqual(['r3'])

      // 后台全量刷新 setResources 时，pendingDeleteIds 中的条目保持隐藏不闪回
      store.setResources([dto({ id: 'r1' }), dto({ id: 'r2', title: 'Two' }), dto({ id: 'r3', title: 'Three' })])
      expect(store.activeResources.map(r => r.id)).toEqual(['r3'])

      // 撤销恢复 r2
      store.restorePendingDelete(['r2'])
      expect(store.activeResources.map(r => r.id)).toEqual(['r2', 'r3'])

      // 同 tick 连续提交两个不同批次：每次广播独立携带该批次 id 且 resources 已同步清理
      store.markPendingDelete(['r3'])
      store.commitPendingDelete(['r1'])
      store.commitPendingDelete(['r3'])

      expect(store.resources.map(r => r.id)).toEqual(['r2'])
      expect(store.pendingDeleteIdSet.size).toBe(0)
      expect(committedBatches).toEqual([['r1'], ['r3']])
    } finally {
      unsubscribe()
    }
  })

  it('resources 使用浅响应式，不对嵌套 ResourceView/sources/tags 创建深度 Proxy', () => {
    const store = useLibraryStore()
    store.setResources([dto({ id: 'r1' })])

    const item = store.resources[0]!
    expect(isProxy(item)).toBe(false)
    expect(isProxy(item.sources)).toBe(false)
    expect(isProxy(item.sources[0])).toBe(false)
    expect(isProxy(item.tags)).toBe(false)
    expect(isProxy(item.tags[0])).toBe(false)
  })

  it('patchResourceTitle 与 updateSourceMediaMeta 以浅拷贝替换触发响应式并刷新检索/排序缓存', () => {
    const store = useLibraryStore()
    store.setResources([
      dto({
        id: 'r1',
        title: 'Alpha Original',
        kind: ResourceKind.ResourceKindImage,
        sources: [
          {
            id: 's1',
            resource_id: 'r1',
            type: SourceType.SourceTypeFile,
            location: '/tmp/alpha.png',
            available: true,
            is_preferred: true,
            order_index: 0,
            width: 0,
            height: 0
          }
        ]
      })
    ])

    // 预热检索侧表缓存
    store.searchQuery = 'original'
    expect(store.filteredResources.map(r => r.id)).toEqual(['r1'])

    const beforeTitle = store.resources[0]!
    store.patchResourceTitle('r1', 'Zeta Renamed')
    const afterTitle = store.resources[0]!
    expect(afterTitle).not.toBe(beforeTitle)
    expect(afterTitle.title).toBe('Zeta Renamed')
    // 旧关键词不再命中，新关键词命中（证明 WeakMap 侧表未返回过期缓存）
    expect(store.filteredResources).toEqual([])
    store.searchQuery = 'renamed'
    expect(store.filteredResources.map(r => r.id)).toEqual(['r1'])

    const beforeMeta = store.resources[0]!
    store.updateSourceMediaMeta('s1', 1920, 1080, 0)
    const afterMeta = store.resources[0]!
    expect(afterMeta).not.toBe(beforeMeta)
    expect(afterMeta.sources[0]).toBe(afterMeta.preferred)
    expect(afterMeta.preferred?.width).toBe(1920)
    expect(afterMeta.preferred?.height).toBe(1080)
  })

  it('单遍 derivedFacets 与 pendingDeleteIds、protectedTagNames、availableFormats 保持一致', () => {
    const store = useLibraryStore()
    store.setResources([
      dto({
        id: 'r1',
        tags: [
          { id: 't1', name: 'beta', created_at: 1, color: TagColor.TagColorBlue, protected: true },
          { id: 't2', name: 'alpha', created_at: 1, color: TagColor.TagColorTeal, protected: false }
        ],
        sources: [
          {
            id: 's1',
            resource_id: 'r1',
            type: SourceType.SourceTypeFile,
            location: '/tmp/doc.PDF',
            available: true,
            is_preferred: true,
            order_index: 0
          }
        ]
      }),
      dto({
        id: 'r2',
        tags: [{ id: 't3', name: 'gamma', created_at: 1, color: TagColor.TagColorPink, protected: false }],
        sources: [
          {
            id: 's2',
            resource_id: 'r2',
            type: SourceType.SourceTypeURL,
            location: 'https://example.com/assets/pic.WEBP?v=1#top',
            available: true,
            is_preferred: true,
            order_index: 0
          }
        ]
      })
    ])

    expect(store.allTagNames).toEqual(['alpha', 'beta', 'gamma'])
    expect(store.availableFormats).toEqual(['pdf', 'webp'])
    expect(store.tagColors).toEqual({
      alpha: TagColor.TagColorTeal,
      beta: TagColor.TagColorBlue,
      gamma: TagColor.TagColorPink
    })
    expect(store.protectedTagNames).toEqual({ beta: true })

    store.markPendingDelete(['r1'])
    expect(store.allTagNames).toEqual(['gamma'])
    expect(store.availableFormats).toEqual(['webp'])
    expect(store.protectedTagNames).toEqual({})
  })

  it('applySourceAvailability 浅拷贝替换后驱动 filteredResources 可用性过滤与 sizeBytes 排序', () => {
    const store = useLibraryStore()
    store.setResources([
      dto({ id: 'r1', title: 'Alpha', size_bytes: 100 }),
      dto({
        id: 'r2',
        title: 'Beta',
        size_bytes: 200,
        sources: [
          {
            id: 's2',
            resource_id: 'r2',
            type: SourceType.SourceTypeFile,
            location: '/tmp/beta.png',
            available: true,
            is_preferred: true,
            order_index: 0
          }
        ]
      })
    ])

    store.filterAvailability = 'available'
    store.setSort('sizeBytes')
    store.setSortDirection('desc')
    expect(store.filteredResources.map(r => r.id)).toEqual(['r2', 'r1'])

    const before = store.resources[0]!
    store.applySourceAvailability('s1', true, 500)
    expect(store.resources[0]).not.toBe(before)
    expect(store.filteredResources.map(r => r.id)).toEqual(['r1', 'r2'])

    store.applySourceAvailability('s1', false, 500)
    expect(store.filteredResources.map(r => r.id)).toEqual(['r2'])
  })

  it('extractSourceFormat 覆盖目录带点、隐藏文件、尾点、反斜杠路径与非法 URL 边界', () => {
    const make = (type: 'file' | 'url', location: string) => ({
      preferred: {
        id: 's1',
        type,
        location,
        available: true,
        isPreferred: true,
        orderIndex: 0,
        mediaUrl: null,
        thumbnailUrl: null,
        metadata: null
      }
    })
    expect(extractSourceFormat(make('file', '/dir.v1/README'))).toBe('')
    expect(extractSourceFormat(make('file', '/workspace/.env'))).toBe('')
    expect(extractSourceFormat(make('file', '/workspace/file.'))).toBe('')
    expect(extractSourceFormat(make('file', 'C:\\pics\\hero.PNG'))).toBe('png')
    expect(extractSourceFormat(make('url', 'https://example.com/a/photo.WEBP///?v=1#top'))).toBe('webp')
    expect(extractSourceFormat(make('url', 'http://[invalid/img.JPG?x=1#y'))).toBe('jpg')
    expect(extractSourceFormat({ preferred: null })).toBe('')
  })
})
