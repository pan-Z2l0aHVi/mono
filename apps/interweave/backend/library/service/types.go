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
	// SyncBatchAppliedEventName 推送同步引擎节流聚合后的资源库增量变更，供前端按 ID 局部拉取。
	SyncBatchAppliedEventName = "library:sync-batch-applied"
	// SyncFolderChangedEventName 推送同步文件夹状态、进度与诊断信息变更。
	SyncFolderChangedEventName = "library:sync-folder-changed"
	// RSSFeedChangedEventName 推送 RSS 订阅状态与拉取进度变更。
	RSSFeedChangedEventName = "library:rss-feed-changed"
	LibraryChangedEventName = "library:changed"
)

// ResourceKind 是 Resource 展示分类的闭集；文件分类由 Go 侧维护，URL 固定为 web。
type ResourceKind = storage.ResourceKind

const (
	ResourceKindImage    = storage.ResourceKindImage
	ResourceKindVideo    = storage.ResourceKindVideo
	ResourceKindAudio    = storage.ResourceKindAudio
	ResourceKindDocument = storage.ResourceKindDocument
	ResourceKindArchive  = storage.ResourceKindArchive
	ResourceKindWeb      = storage.ResourceKindWeb
	ResourceKindJSON     = storage.ResourceKindJSON
	ResourceKindFile     = storage.ResourceKindFile
)

// SyncFolderStatus 是同步文件夹的健康/熔断状态闭集。
type SyncFolderStatus = storage.SyncFolderStatus

const (
	SyncFolderStatusActive            = storage.SyncFolderStatusActive
	SyncFolderStatusPausedRootMissing = storage.SyncFolderStatusPausedRootMissing
	SyncFolderStatusPausedMassDelete  = storage.SyncFolderStatusPausedMassDelete
	SyncFolderStatusDegraded          = storage.SyncFolderStatusDegraded
)

// IngestionOrigin 是资源入库方式的正交闭集（与 sources.type 独立）。
type IngestionOrigin = storage.IngestionOrigin

const (
	IngestionOriginManual     = storage.IngestionOriginManual
	IngestionOriginSyncFolder = storage.IngestionOriginSyncFolder
	IngestionOriginRSS        = storage.IngestionOriginRSS
	IngestionOriginExtension  = storage.IngestionOriginExtension
)

// RSSFeedStatus 是 RSS 订阅的健康状态闭集。
type RSSFeedStatus = storage.RSSFeedStatus

const (
	RSSFeedStatusActive = storage.RSSFeedStatusActive
	RSSFeedStatusError  = storage.RSSFeedStatusError
	RSSFeedStatusPaused = storage.RSSFeedStatusPaused
)

// SyncExclusionKind 是同步排除规则类型闭集。
type SyncExclusionKind = storage.SyncExclusionKind

const (
	SyncExclusionKindDir         = storage.SyncExclusionKindDir
	SyncExclusionKindFile        = storage.SyncExclusionKindFile
	SyncExclusionKindGlob        = storage.SyncExclusionKindGlob
	SyncExclusionKindDeletedFile = storage.SyncExclusionKindDeletedFile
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

// SourceLocationConflictDTO 描述更换来源或找回时与库内既有资源发生位置冲突的明细。
type SourceLocationConflictDTO struct {
	ResourceID    string `json:"resource_id"`
	ResourceTitle string `json:"resource_title"`
	SourceID      string `json:"source_id"`
	Location      string `json:"location"`
}

// ReplaceSourceResultDTO 承载更换来源的结果：成功时返回更新后的资源与被强占波及的原资源，
// 发生位置冲突且未开启强占时返回结构化 Conflicts 供前端二次确认。
type ReplaceSourceResultDTO struct {
	Resource           *ResourceDTO                `json:"resource,omitempty"`
	DisplacedResources []ResourceDTO               `json:"displaced_resources,omitempty"`
	Conflicts          []SourceLocationConflictDTO `json:"conflicts,omitempty"`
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
	Metadata   *SourceMetadataDTO `json:"metadata,omitempty"`
	Width      int                `json:"width,omitempty"`
	Height     int                `json:"height,omitempty"`
	DurationMs int64              `json:"duration_ms,omitempty"`
	CreatedAt  int64              `json:"created_at"`
	UpdatedAt  int64              `json:"updated_at"`
}

// 为前端呈现可复用的语义标签。
type TagDTO struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	CreatedAt int64  `json:"created_at"`
	// Color 是展示色 key，同一名称恒定；前端据此渲染 chip，不在客户端按名称猜颜色。
	Color storage.TagColor `json:"color"`
	// Protected 标记该标签是否由活跃 RSS 订阅受保护（不可移除/重命名/合并）。
	Protected bool `json:"protected"`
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
	SizeBytes *int64 `json:"size_bytes,omitempty"`
	// Manual 区分用户手动导入（true）与目录自动同步导入（false）。
	Manual bool `json:"manual"`
	// IngestionOrigin 标识资源入库方式：manual | sync_folder | rss | extension。
	IngestionOrigin IngestionOrigin `json:"ingestion_origin"`
	Note            string          `json:"note"`
	CreatedAt       int64           `json:"created_at"`
	UpdatedAt       int64           `json:"updated_at"`
	Sources         []SourceDTO     `json:"sources"`
	Tags            []TagDTO        `json:"tags"`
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

// SyncExclusionDTO 表示单条同步排除规则。
type SyncExclusionDTO struct {
	ID        string            `json:"id"`
	FolderID  string            `json:"folder_id"`
	Kind      SyncExclusionKind `json:"kind"`
	Pattern   string            `json:"pattern"`
	CreatedAt int64             `json:"created_at"`
}

// SyncFolderDTO 表示同步文件夹及其健康状态、排除规则与熔断上下文。
type SyncFolderDTO struct {
	ID                  string             `json:"id"`
	RootPath            string             `json:"root_path"`
	Enabled             bool               `json:"enabled"`
	Status              SyncFolderStatus   `json:"status"`
	LastError           string             `json:"last_error"`
	LastSyncedAt        int64              `json:"last_synced_at"`
	CreatedAt           int64              `json:"created_at"`
	SyncedCount         int                `json:"synced_count"`
	Exclusions          []SyncExclusionDTO `json:"exclusions"`
	BreakerMissingCount int                `json:"breaker_missing_count"`
	BreakerGeneration   int64              `json:"breaker_generation"`
}

// SyncSubdirCountDTO 表示无状态预扫返回的单条子目录文件计数。
type SyncSubdirCountDTO struct {
	RelPath   string `json:"rel_path"`
	Name      string `json:"name"`
	FileCount int    `json:"file_count"`
}

// SyncPrescanResultDTO 表示添加同步文件夹前的无状态预扫结果。
type SyncPrescanResultDTO struct {
	RootPath   string               `json:"root_path"`
	TotalFiles int                  `json:"total_files"`
	Subdirs    []SyncSubdirCountDTO `json:"subdirs"`
}

// SyncExclusionInputDTO 描述待添加的排除规则输入。
type SyncExclusionInputDTO struct {
	Kind    SyncExclusionKind `json:"kind"`
	Pattern string            `json:"pattern"`
}

// AddSyncExclusionPathsResultDTO 汇报批量添加本地排除路径的结果。
type AddSyncExclusionPathsResultDTO struct {
	Folder              SyncFolderDTO `json:"folder"`
	AddedCount          int           `json:"added_count"`
	SkippedOutsideCount int           `json:"skipped_outside_count"`
	SkippedMissingCount int           `json:"skipped_missing_count"`
}

// AddSyncFolderInputDTO 描述新增同步文件夹的输入与前置排除规则。
type AddSyncFolderInputDTO struct {
	RootPath   string                  `json:"root_path"`
	Exclusions []SyncExclusionInputDTO `json:"exclusions,omitempty"`
}

// SyncReconcileResultDTO 汇报一次显式对账/恢复的变更摘要与熔断结果。
type SyncReconcileResultDTO struct {
	AddedIDs     []string         `json:"added_ids"`
	UpdatedIDs   []string         `json:"updated_ids"`
	RemovedIDs   []string         `json:"removed_ids"`
	TrippedState SyncFolderStatus `json:"tripped_state,omitempty"`
}

// SyncBatchEventDTO 是节流聚合后的资源库增量变更事件载荷。
type SyncBatchEventDTO struct {
	FolderID   string   `json:"folder_id"`
	AddedIDs   []string `json:"added_ids"`
	UpdatedIDs []string `json:"updated_ids"`
	RemovedIDs []string `json:"removed_ids"`
	FullReload bool     `json:"full_reload"`
}

// SyncFolderEventDTO 推送同步文件夹状态与扫描进度变更。
type SyncFolderEventDTO struct {
	Folder        SyncFolderDTO `json:"folder"`
	Syncing       bool          `json:"syncing"`
	ProgressDone  int           `json:"progress_done"`
	ProgressTotal int           `json:"progress_total"`
}

// RSSFeedDTO 表示单个 RSS 订阅的配置、受保护标签、运行状态与入库计数。
type RSSFeedDTO struct {
	ID                string           `json:"id"`
	FeedURL           string           `json:"feed_url"`
	Title             string           `json:"title"`
	SiteURL           string           `json:"site_url"`
	TagID             string           `json:"tag_id"`
	TagName           string           `json:"tag_name"`
	TagColor          storage.TagColor `json:"tag_color"`
	Enabled           bool             `json:"enabled"`
	PollIntervalSec   int              `json:"poll_interval_sec"`
	InitialLimit      int              `json:"initial_limit"`
	Status            RSSFeedStatus    `json:"status"`
	LastError         string           `json:"last_error"`
	ConsecutiveErrors int              `json:"consecutive_errors"`
	LastPolledAt      int64            `json:"last_polled_at"`
	ItemCount         int              `json:"item_count"`
	CreatedAt         int64            `json:"created_at"`
}

// RSSFeedPreviewDTO 表示添加 RSS 订阅前的无状态预检结果。
type RSSFeedPreviewDTO struct {
	FeedURL          string `json:"feed_url"`
	Title            string `json:"title"`
	SiteURL          string `json:"site_url"`
	ItemCount        int    `json:"item_count"`
	SuggestedTagName string `json:"suggested_tag_name"`
	ExistingTag      bool   `json:"existing_tag"`
	TagConflict      bool   `json:"tag_conflict"`
}

// AddRSSFeedInputDTO 描述新增 RSS 订阅的输入参数。
type AddRSSFeedInputDTO struct {
	FeedURL         string `json:"feed_url"`
	TagName         string `json:"tag_name,omitempty"`
	PollIntervalSec int    `json:"poll_interval_sec,omitempty"`
	InitialLimit    int    `json:"initial_limit,omitempty"`
}

// RSSFeedEventDTO 推送 RSS 订阅状态与抓取进度变更。
type RSSFeedEventDTO struct {
	Feed    RSSFeedDTO `json:"feed"`
	Syncing bool       `json:"syncing"`
	Removed bool       `json:"removed,omitempty"`
}

// CooccurringTagDTO 表示局部抽屉视图中的共现标签聚合项（纯语义，无 2D 几何字段）。
type CooccurringTagDTO struct {
	TagID         string           `json:"tag_id"`
	Name          string           `json:"name"`
	Color         storage.TagColor `json:"color"`
	ResourceCount int              `json:"resource_count"`
}

// OrbitDTO 描述单颗行星的静态开普勒椭圆轨道参数；前端仅按连续公转时钟 t 做三角求值。
type OrbitDTO struct {
	Kind         string  `json:"kind"`
	SemiMajor    float64 `json:"semi_major"`
	SemiMinor    float64 `json:"semi_minor"`
	FocusShift   float64 `json:"focus_shift"`
	Rotation     float64 `json:"rotation"`
	InitialPhase float64 `json:"initial_phase"`
	AngularSpeed float64 `json:"angular_speed"`
}

// StarDTO 表示宇宙中的一颗恒星（拥有至少 1 份资源的标签），合并确定性静态几何与最新标签元数据。
type StarDTO struct {
	TagID          string           `json:"tag_id"`
	NodeID         string           `json:"node_id"`
	Name           string           `json:"name"`
	Color          storage.TagColor `json:"color"`
	SystemID       int              `json:"system_id"`
	X              float64          `json:"x"`
	Y              float64          `json:"y"`
	LocalX         float64          `json:"local_x"`
	LocalY         float64          `json:"local_y"`
	Radius         float64          `json:"radius"`
	EnvelopeRadius float64          `json:"envelope_radius"`
	TiltAngle      float64          `json:"tilt_angle"`
	Degree         int              `json:"degree"`
	ResourceCount  int              `json:"resource_count"`
	TopPriority    bool             `json:"top_priority"`
}

// PlanetDTO 表示拥有至少 1 个标签的资源在宇宙中的唯一行星；仅携带渲染、悬停与搜索最小字段。
type PlanetDTO struct {
	ResourceID   string       `json:"resource_id"`
	Title        string       `json:"title"`
	Kind         ResourceKind `json:"kind"`
	ThumbnailURL string       `json:"thumbnail_url,omitempty"`
	Available    bool         `json:"available"`
	SystemID     int          `json:"system_id"`
	AnchorNodeID string       `json:"anchor_node_id"`
	StarIDs      []string     `json:"star_ids"`
	Shared       bool         `json:"shared"`
	X            float64      `json:"x"`
	Y            float64      `json:"y"`
	Radius       float64      `json:"radius"`
	Orbit        OrbitDTO     `json:"orbit"`
}

// StarNodeDTO 表示层级多恒星树中的叶子或内部质心节点。
type StarNodeDTO struct {
	ID             string  `json:"id"`
	SystemID       int     `json:"system_id"`
	ParentID       string  `json:"parent_id"`
	Kind           string  `json:"kind"`
	StarID         string  `json:"star_id"`
	LeftID         string  `json:"left_id"`
	RightID        string  `json:"right_id"`
	Mass           float64 `json:"mass"`
	EnvelopeRadius float64 `json:"envelope_radius"`
	LocalX         float64 `json:"local_x"`
	LocalY         float64 `json:"local_y"`
	AngularSpeed   float64 `json:"angular_speed"`
	X              float64 `json:"x"`
	Y              float64 `json:"y"`
}

// CometDTO 表示无标签资源沿跨星系高偏心大椭圆轨道飞行的唯一彗星；仅携带渲染、悬停与搜索最小字段。
type CometDTO struct {
	ResourceID   string       `json:"resource_id"`
	Title        string       `json:"title"`
	Kind         ResourceKind `json:"kind"`
	ThumbnailURL string       `json:"thumbnail_url,omitempty"`
	Available    bool         `json:"available"`
	X            float64      `json:"x"`
	Y            float64      `json:"y"`
	Radius       float64      `json:"radius"`
	TailAngle    float64      `json:"tail_angle"`
	Orbit        OrbitDTO     `json:"orbit"`
}

// GravityLinkDTO 表示恒星间因共享至少 1 颗行星而产生的共现引力线。
type GravityLinkDTO struct {
	SourceTagID string `json:"source_tag_id"`
	TargetTagID string `json:"target_tag_id"`
	SystemID    int    `json:"system_id"`
	Weight      int    `json:"weight"`
}

// StarSystemDTO 表示银河三旋臂上的单个星系（引力连通分量）锚点与包络参数。
type StarSystemDTO struct {
	ID               int      `json:"id"`
	MultiStar        bool     `json:"multi_star"`
	ArmIndex         int      `json:"arm_index"`
	SpiralT          float64  `json:"spiral_t"`
	CenterX          float64  `json:"center_x"`
	CenterY          float64  `json:"center_y"`
	OrbitRadius      float64  `json:"orbit_radius"`
	InitialAngle     float64  `json:"initial_angle"`
	AngularSpeed     float64  `json:"angular_speed"`
	CoreAngularSpeed float64  `json:"core_angular_speed"`
	BoundingRadius   float64  `json:"bounding_radius"`
	StarIDs          []string `json:"star_ids"`
}

// UniverseBoundsDTO 表示包含全部星系与 360° 深空外环彗星的全宇宙世界包围盒。
type UniverseBoundsDTO struct {
	MinX float64 `json:"min_x"`
	MaxX float64 `json:"max_x"`
	MinY float64 `json:"min_y"`
	MaxY float64 `json:"max_y"`
}

// UniverseDTO 聚合 /map 星系图视图所需的全部静态几何、轨道参数与最新轻量元数据。
type UniverseDTO struct {
	Systems               []StarSystemDTO   `json:"systems"`
	Stars                 []StarDTO         `json:"stars"`
	Nodes                 []StarNodeDTO     `json:"nodes"`
	Planets               []PlanetDTO       `json:"planets"`
	Comets                []CometDTO        `json:"comets"`
	GravityLinks          []GravityLinkDTO  `json:"gravity_links"`
	SystemsEnvelopeRadius float64           `json:"systems_envelope_radius"`
	MaxSpiralT            float64           `json:"max_spiral_t"`
	GalacticAngularSpeed  float64           `json:"galactic_angular_speed"`
	TotalResourceCount    int               `json:"total_resource_count"`
	Bounds                UniverseBoundsDTO `json:"bounds"`
	TopologyHash          string            `json:"topology_hash"`
}

// UniverseSkeletonDTO 仅携带 /map 首屏骨架（星系、恒星、层级树节点、引力线与宇宙元信息），
// 不含行星与彗星全量列表，用于大幅降低首屏 IPC 载荷。
type UniverseSkeletonDTO struct {
	Systems               []StarSystemDTO   `json:"systems"`
	Stars                 []StarDTO         `json:"stars"`
	Nodes                 []StarNodeDTO     `json:"nodes"`
	GravityLinks          []GravityLinkDTO  `json:"gravity_links"`
	SystemsEnvelopeRadius float64           `json:"systems_envelope_radius"`
	MaxSpiralT            float64           `json:"max_spiral_t"`
	GalacticAngularSpeed  float64           `json:"galactic_angular_speed"`
	TotalResourceCount    int               `json:"total_resource_count"`
	TotalCometCount       int               `json:"total_comet_count"`
	Bounds                UniverseBoundsDTO `json:"bounds"`
	TopologyHash          string            `json:"topology_hash"`
}

// UniverseSystemPlanetsDTO 表示按需拉取的指定星系集合内行星切片；
// 若前端持有的 topology_hash 与服务端当前拓扑不一致则返回 Stale=true。
type UniverseSystemPlanetsDTO struct {
	TopologyHash string      `json:"topology_hash"`
	Stale        bool        `json:"stale"`
	SystemIDs    []int       `json:"system_ids"`
	Planets      []PlanetDTO `json:"planets"`
	Total        int         `json:"total"`
	HasMore      bool        `json:"has_more"`
}

// UntaggedResourcesDTO 表示无标签（未分类）资源的分页列表，用于星图外环星尘带抽屉浏览。
type UntaggedResourcesDTO struct {
	Resources []ResourceDTO `json:"resources"`
	Total     int           `json:"total"`
	HasMore   bool          `json:"has_more"`
}

// MapSearchResourceDTO 表示星图搜索命中的单条轻量资源定位结果（含所属星系 ID 或未分类标记）。
type MapSearchResourceDTO struct {
	ResourceID   string       `json:"resource_id"`
	Title        string       `json:"title"`
	Kind         ResourceKind `json:"kind"`
	ThumbnailURL string       `json:"thumbnail_url,omitempty"`
	Available    bool         `json:"available"`
	SystemID     int          `json:"system_id"`
	StarIDs      []string     `json:"star_ids"`
	Untagged     bool         `json:"untagged"`
}

// 为围绕单个主题的探索提供局部上下文。
type LocalMapDTO struct {
	FocusedTag      TagDTO              `json:"focused_tag"`
	Resources       []ResourceDTO       `json:"resources"`
	Total           int                 `json:"total"`
	HasMore         bool                `json:"has_more"`
	CooccurringTags []CooccurringTagDTO `json:"cooccurring_tags"`
}

// BridgeResourcesDTO 表示两个标签交集的桥接资源分页列表。
type BridgeResourcesDTO struct {
	TagA      TagDTO        `json:"tag_a"`
	TagB      TagDTO        `json:"tag_b"`
	Resources []ResourceDTO `json:"resources"`
	Total     int           `json:"total"`
	HasMore   bool          `json:"has_more"`
}

// LibraryChangedEventDTO 描述由 core 写事务提交后发射的粗粒度资源库变更事件。
type LibraryChangedEventDTO struct {
	Scope       string   `json:"scope"`
	ResourceIDs []string `json:"resource_ids"`
	Origin      string   `json:"origin"`
}
