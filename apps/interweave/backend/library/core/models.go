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

// UnconnectedResources 是无任何标签归属的资源分页视图。
type UnconnectedResources struct {
	Resources []ResourceView
	Total     int
	HasMore   bool
}
