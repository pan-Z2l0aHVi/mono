package core

import "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"

// 领域类型以持久化模型为唯一载体，避免复制结构体；核心层统一从这里暴露语义。
type (
	Resource = storage.ResourceModel
	Source   = storage.SourceModel
	Tag      = storage.TagModel
)

// Map 推导所需的聚合结果。
type (
	TagAggregate = storage.TagAggregate
	TagEdge      = storage.TagEdgeAggregate
)

// ResourceView 是 Resource 及其入口与标签的装配视图，供外观层映射为前端 DTO。
type ResourceView struct {
	Resource Resource
	Sources  []Source
	Tags     []Tag
	// Kind 与 SizeBytes 是从首选 Source 派生的展示元数据，不改变持久化模型。
	Kind      storage.ResourceKind
	SizeBytes *int64
	// Manual 为 true 表示手动导入或存量资源，false 表示自动同步导入的资源。
	Manual bool
	// IngestionOrigin 标明资源入库方式："manual" | "sync_folder" | "rss"。
	IngestionOrigin storage.IngestionOrigin
}

// TagGraph 是纯语义的全局标签共现拓扑（不含 2D 坐标或视觉字段），供 UI 布局与未来 MCP 直接复用。
type TagGraph struct {
	TagNodes           []TagAggregate
	TagEdges           []TagEdge
	UnconnectedCount   int
	TotalResourceCount int
}

// GlobalMap 保持与既有命名兼容，指向纯语义 TagGraph。
type GlobalMap = TagGraph

// LocalMap 是围绕单个主题的局部探索视图。
type LocalMap struct {
	FocusedTag      Tag
	Resources       []ResourceView
	Total           int
	HasMore         bool
	CooccurringTags []TagAggregate
}

// BridgeResources 是两个标签共享的桥接资源分页视图。
type BridgeResources struct {
	TagA      Tag
	TagB      Tag
	Resources []ResourceView
	Total     int
	HasMore   bool
}

// ResourceTopologyItem 是纯语义拓扑快照中的轻量资源条目（零 2D 几何耦合）。
type ResourceTopologyItem struct {
	ID                  string
	Title               string
	CreatedAt           int64
	Kind                storage.ResourceKind
	PreferredSourceID   string
	PreferredSourceType storage.SourceType
	// PreferredSourceUpdatedAt 用于给拓扑缩略图 URL 附加版本，封面落库后触发重新加载。
	PreferredSourceUpdatedAt int64
	Available                bool
	TagIDs                   []string
}

// ResourceTagTopology 是单只读事务产出的纯语义全局资源-标签拓扑快照。
// 排除零引用空标签，同时包含全量已标记与未标记资源的轻量元数据及有序 tag_ids。
type ResourceTagTopology struct {
	TagNodes  []TagAggregate
	TagEdges  []TagEdge
	Resources []ResourceTopologyItem
}
