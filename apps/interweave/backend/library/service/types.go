package service

import "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"

// 自定义事件名由后端独占定义；main 包用 application.RegisterEvent 登记后，
// 绑定生成器会把同名常量写进前端 bindings/events，两端不再各自硬编码字面量。
const (
	FileDropEventName           = "library:files-dropped"
	URLDropEventName            = "library:urls-dropped"
	SourceAvailabilityEventName = "library:source-availability-changed"
	// PreviewRevokedEventName 推送被容量淘汰的 pending media token；
	// 持有方收到后卸载对应预览，避免把 404 误读为文件消失。
	PreviewRevokedEventName = "library:previews-revoked"
)

// ResourceKind 是 Resource 展示分类的闭集；文件分类由 Go 侧维护，URL 固定为 web。
type ResourceKind = storage.ResourceKind

const (
	ResourceKindImage    = storage.ResourceKindImage
	ResourceKindVideo    = storage.ResourceKindVideo
	ResourceKindAudio    = storage.ResourceKindAudio
	ResourceKindDocument = storage.ResourceKindDocument
	ResourceKindWeb      = storage.ResourceKindWeb
	ResourceKindJSON     = storage.ResourceKindJSON
	ResourceKindFile     = storage.ResourceKindFile
)

// Source 抓取到的展示元数据。结构对应 remote.URLMetadata 的序列化形态，
// 在 service 层解析为类型化对象，前端不再接触 JSON 字符串。
type SourceMetadataDTO struct {
	Title        string `json:"title"`
	SiteName     string `json:"site_name"`
	Description  string `json:"description"`
	FaviconURL   string `json:"favicon_url"`
	EmbedBlocked bool   `json:"embed_blocked,omitempty"`
}

// FilePreviewDTO 为待添加文件提供权威 kind 与可选的本地媒体/缩略图读取授权。
// MediaURL 与 ThumbnailURL 由后端按 token 生成，前端不再自行拼接 pending 预览路由。
type FilePreviewDTO struct {
	Kind         ResourceKind `json:"kind"`
	Token        string       `json:"token,omitempty"`
	MediaURL     string       `json:"media_url,omitempty"`
	ThumbnailURL string       `json:"thumbnail_url,omitempty"`
}

// ResourceLocationMatchDTO 是「库内已有同一入口」的命中项，供添加前的重复确认框列出。
// 只带展示所需字段：完整资源视图（全部 Source、标签、元数据）对这条提示是过量数据。
type ResourceLocationMatchDTO struct {
	ResourceID string `json:"resource_id"`
	Title      string `json:"title"`
	// Location 是后端归一化后的位置，因此与库里记录逐字一致（前端无从自行归一化）。
	Location string `json:"location"`
}

// ImportExpansionDTO 是一次批量导入展开的结果：文件清单 + 实际递归展开的顶层文件夹数。
// 前端用 Folders 区分「文件夹递归展开」与「纯文件多选」，只在确有展开时补那句说明。
type ImportExpansionDTO struct {
	Files   []string `json:"files"`
	Folders int      `json:"folders"`
}

// 为前端呈现 Resource 的外部入口。
type SourceDTO struct {
	ID         string             `json:"id"`
	ResourceID string             `json:"resource_id"`
	Type       storage.SourceType `json:"type"`
	Location   string             `json:"location"`
	Available  bool               `json:"available"`
	// MediaURL 是 file Source 原始字节的 AssetServer 地址；url Source 没有本地媒体，字段省略。
	MediaURL string `json:"media_url,omitempty"`
	// ThumbnailURL 是派生缩略图地址；GET/HEAD 读取，POST 同址回填。
	ThumbnailURL string `json:"thumbnail_url,omitempty"`
	IsPreferred  bool   `json:"is_preferred"`
	OrderIndex   int    `json:"order_index"`
	// Metadata 为抓取到的展示元数据；无元数据（本地文件或抓取失败）时为 nil。
	Metadata  *SourceMetadataDTO `json:"metadata,omitempty"`
	CreatedAt int64              `json:"created_at"`
	UpdatedAt int64              `json:"updated_at"`
}

// 为前端呈现可复用的语义标签。
type TagDTO struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	CreatedAt int64  `json:"created_at"`
	// Color 是展示色 key，同一名称恒定；前端据此渲染 chip，不在客户端按名称猜颜色。
	Color storage.TagColor `json:"color"`
}

// CreateResourceInputDTO 是纳入新 Resource 的唯一入口参数；归一化与事务建齐由后端完成。
type CreateResourceInputDTO struct {
	// Kind 是入口类型："file" 或 "url"。
	Kind storage.SourceType `json:"kind"`
	// Location 是用户的原始输入，前端不预归一化。
	Location string `json:"location"`
	// Title 是可选的初始标题；trim 后非空才作为初始标题，空串或缺省由后端按探测结果定名。
	Title string `json:"title,omitempty"`
	// Tags 是可选的初始标签名集合（原始输入），语义同 SetResourceTags 的替换式集合。
	Tags []string `json:"tags,omitempty"`
}

// 为前端提供完整但不承载外部内容的资源视图。
type ResourceDTO struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	// Kind 由后端按首选 Source 派生；旧客户端可忽略此可选字段。
	Kind ResourceKind `json:"kind,omitempty"`
	// SizeBytes 是首选文件 Source 的当前字节数；URL、失效或不可读文件不提供该字段。
	SizeBytes *int64      `json:"size_bytes,omitempty"`
	Note      string      `json:"note"`
	CreatedAt int64       `json:"created_at"`
	UpdatedAt int64       `json:"updated_at"`
	Sources   []SourceDTO `json:"sources"`
	Tags      []TagDTO    `json:"tags"`
}

// SourceAvailabilityEventDTO 是可用性翻转的推送载荷。只推文件 Source：
// URL 没有监听，其可用性由打开时探测走返回值回流，不需要事件。
type SourceAvailabilityEventDTO struct {
	SourceID   string             `json:"source_id"`
	ResourceID string             `json:"resource_id"`
	Type       storage.SourceType `json:"type"`
	Available  bool               `json:"available"`
	// SizeBytes 只在翻转的是该 Resource 的首选文件 Source 时有值。
	SizeBytes *int64 `json:"size_bytes,omitempty"`
	ChangedAt int64  `json:"changed_at"`
}

// SourceProbeOutcome 是打开时探测的结论集合。
// 取值与 core.ProbeOutcome 一致，由 sourceProbeOutcomeDTO 显式映射，
// 使前端契约成为独立类型而不是对 Go 常量的再导出。
type SourceProbeOutcome string

const (
	SourceProbeOutcomeAvailable   SourceProbeOutcome = "available"
	SourceProbeOutcomeUnavailable SourceProbeOutcome = "unavailable"
	// SourceProbeOutcomeInconclusive 表示本次无法判定，未落库。
	SourceProbeOutcomeInconclusive SourceProbeOutcome = "inconclusive"
)

// SourceProbeResultDTO 承载打开时探测的结论；Inconclusive 时 Source 与 Resource 字段省略。
type SourceProbeResultDTO struct {
	Source *SourceDTO `json:"source,omitempty"`
	// Resource 是探测落库后的完整资源视图，前端据此直接回流，不必再按 resource_id 读取。
	Resource *ResourceDTO       `json:"resource,omitempty"`
	Outcome  SourceProbeOutcome `json:"outcome"`
	// Message 是用户可见文案，由后端出（沿用 core 哨兵文案口径），前端不自己拼领域文案。
	Message string `json:"message,omitempty"`
}

// 为 Map 提供主题聚合视图。
type TagNodeDTO struct {
	TagID         string `json:"tag_id"`
	Name          string `json:"name"`
	ResourceCount int    `json:"resource_count"`
}

// 为 Map 保留可解释的标签关联。
type TagEdgeDTO struct {
	SourceTagID string `json:"source_tag_id"`
	TargetTagID string `json:"target_tag_id"`
	Weight      int    `json:"weight"` // count of shared resources
}

// 为 Map 的全局概览提供聚合结果。
type GlobalMapDTO struct {
	TagNodes           []TagNodeDTO `json:"tag_nodes"`
	TagEdges           []TagEdgeDTO `json:"tag_edges"`
	UnconnectedCount   int          `json:"unconnected_resource_count"`
	TotalResourceCount int          `json:"total_resource_count"`
}

// 为围绕单个主题的探索提供局部上下文。
type LocalMapDTO struct {
	FocusedTag      TagDTO        `json:"focused_tag"`
	Resources       []ResourceDTO `json:"resources"`
	CooccurringTags []TagNodeDTO  `json:"cooccurring_tags"`
}
