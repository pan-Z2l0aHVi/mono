package service

// UIFilterCommandEventName 是后端（例如内嵌 MCP）向当前桌面窗口下发资源库/画廊筛选指令的 Wails 事件名。
const UIFilterCommandEventName = "library:ui-filter-command"

// UIAIFilterDTO 描述由外部 Agent 通过 MCP 下发的独立 AI 筛选条件（纯易失态，不落盘）。
type UIAIFilterDTO struct {
	ResourceIDs []string `json:"resourceIds"`
	Label       string   `json:"label,omitempty"`
	Description string   `json:"description,omitempty"`
}

// UIFilterCriteriaDTO 描述跨 Wails 事件与 RPC 传递的视图筛选与排序条件。
// 所有字段均为值语义，避免暴露底层存储结构。
type UIFilterCriteriaDTO struct {
	Query        string         `json:"query,omitempty"`
	Tags         []string       `json:"tags,omitempty"`
	TagMatchMode string         `json:"tagMatchMode,omitempty"` // "and" | "or"
	ExcludeTags  []string       `json:"excludeTags,omitempty"`
	UntaggedOnly bool           `json:"untaggedOnly,omitempty"`
	Kind         string         `json:"kind,omitempty"`
	Kinds        []string       `json:"kinds,omitempty"`
	Formats      []string       `json:"formats,omitempty"`
	SourceType   string         `json:"sourceType,omitempty"` // "" | "file" | "url"
	Origin       string         `json:"origin,omitempty"`     // "" | "manual" | "sync_folder" | "rss"
	Origins      []string       `json:"origins,omitempty"`    // 多选入库方式，与 origin 取并集
	Available    *bool          `json:"available,omitempty"`
	AIFilter     *UIAIFilterDTO `json:"aiFilter,omitempty"`
	UseAIOrder   bool           `json:"useAIOrder,omitempty"`
	SortBy       string         `json:"sortBy,omitempty"`    // "created_at" | "updated_at" | "title" | "tag_name" | "size_bytes"
	SortOrder    string         `json:"sortOrder,omitempty"` // "desc" | "asc"
}

// UIFilterCommandDTO 是随 UIFilterCommandEventName 下发给前端窗口的指令载荷。
type UIFilterCommandDTO struct {
	WindowGeneration uint64               `json:"windowGeneration"`
	CommandSeq       uint64               `json:"commandSeq"`
	Action           string               `json:"action"`     // "apply" | "clear" | "navigate" | "open_drawer" | "close_drawer"
	TargetView       string               `json:"targetView"` // "library" | "gallery" | "map" | "extensions" | "settings" | "all"
	Criteria         *UIFilterCriteriaDTO `json:"criteria,omitempty"`
	ResetKind        bool                 `json:"resetKind,omitempty"`
	SettingsTab      string               `json:"settingsTab,omitempty"`     // "general" | "appearance" | "library"
	SettingsSubPage  string               `json:"settingsSubPage,omitempty"` // "root" | "sync" | "rss"
	ExtensionID      string               `json:"extensionId,omitempty"`
	DrawerKind       string               `json:"drawerKind,omitempty"` // "preview" | "detail" | "settings" | "all"
	ResourceID       string               `json:"resourceId,omitempty"`
	Source           string               `json:"source"` // "mcp"
}

// UILibraryFilterStateDTO 描述资源库视图当前的易失筛选态快照。
type UILibraryFilterStateDTO struct {
	Query        string         `json:"query"`
	Tags         []string       `json:"tags"`
	TagMatchMode string         `json:"tagMatchMode"`
	ExcludeTags  []string       `json:"excludeTags"`
	UntaggedOnly bool           `json:"untaggedOnly"`
	Kind         string         `json:"kind"`
	Kinds        []string       `json:"kinds"`
	Formats      []string       `json:"formats"`
	SourceType   string         `json:"sourceType"`
	Origin       string         `json:"origin"`
	Origins      []string       `json:"origins"`
	Available    *bool          `json:"available,omitempty"`
	AIFilter     *UIAIFilterDTO `json:"aiFilter,omitempty"`
	UseAIOrder   bool           `json:"useAIOrder"`
	SortBy       string         `json:"sortBy"`
	SortOrder    string         `json:"sortOrder"`
}

// UIGalleryFilterStateDTO 描述画廊视图当前的易失筛选态快照。
type UIGalleryFilterStateDTO struct {
	Query        string         `json:"query"`
	Tags         []string       `json:"tags"`
	TagMatchMode string         `json:"tagMatchMode"`
	ExcludeTags  []string       `json:"excludeTags"`
	UntaggedOnly bool           `json:"untaggedOnly"`
	Kind         string         `json:"kind"`
	Formats      []string       `json:"formats"`
	SourceType   string         `json:"sourceType"`
	Origin       string         `json:"origin"`
	Origins      []string       `json:"origins"`
	AIFilter     *UIAIFilterDTO `json:"aiFilter,omitempty"`
	UseAIOrder   bool           `json:"useAIOrder"`
	SortBy       string         `json:"sortBy"`
	SortOrder    string         `json:"sortOrder"`
}

// UISettingsStateDTO 描述应用设置弹窗当前的打开状态与所在分页。
type UISettingsStateDTO struct {
	Open           bool   `json:"open"`
	Tab            string `json:"tab"`
	LibrarySubPage string `json:"librarySubPage"`
}

// UIDrawerStateDTO 描述当前打开的资源抽屉或原生 WebPreview 状态。
type UIDrawerStateDTO struct {
	Kind       string `json:"kind"` // "none" | "preview" | "detail" | "web_preview"
	ResourceID string `json:"resourceId,omitempty"`
}

// UIViewStateDTO 是前端向桌面后端上报的当前活跃视图与筛选态快照（纯易失态，不落盘）。
type UIViewStateDTO struct {
	WindowGeneration uint64                  `json:"windowGeneration"`
	CommandSeq       uint64                  `json:"commandSeq"`
	ActiveView       string                  `json:"activeView"` // "library" | "gallery" | "map" | "extensions" | "other"
	Library          UILibraryFilterStateDTO `json:"library"`
	Gallery          UIGalleryFilterStateDTO `json:"gallery"`
	Settings         *UISettingsStateDTO     `json:"settings,omitempty"`
	Drawer           *UIDrawerStateDTO       `json:"drawer,omitempty"`
	UpdatedAt        int64                   `json:"updatedAt"`
}
