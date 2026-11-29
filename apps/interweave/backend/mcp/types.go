package mcp

import (
	"context"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// State 是 MCP 服务运行态的封闭枚举，与 settings.MCPState 保持一一对应。
type State string

const (
	StateStopped State = "stopped"
	StateRunning State = "running"
	StateError   State = "error"
)

// Status 描述 MCP 服务的易失运行态快照。
type Status struct {
	State       State
	ListenAddr  string
	DesiredPort int
	LastError   string
	UpdatedAt   string
}

// SettingsSnapshot 是 settings_get 的 5 字段非敏感 UI 偏好白名单投影。
// 通过 main.go 窄闭包注入，彻底隔绝 backend/mcp 对 backend/settings 的包依赖。
type SettingsSnapshot struct {
	Locale        string `json:"locale" jsonschema:"User locale preference (system, zh-CN, or en)"`
	Appearance    string `json:"appearance" jsonschema:"Theme appearance (system, light, or dark)"`
	Accent        string `json:"accent" jsonschema:"UI accent color hex value"`
	ReducedMotion bool   `json:"reducedMotion" jsonschema:"Whether reduced motion is enabled"`
	Zoom          int    `json:"zoom" jsonschema:"UI zoom percentage"`
}

// SettingsReader 由组合根注入，仅读取非敏感 UI 偏好。
type SettingsReader func() SettingsSnapshot

// LibraryReader 收口首版 6 个只读 Tool 所需的最小领域接口；*core.Library 直接满足此接口。
type LibraryReader interface {
	SearchResources(ctx context.Context, query core.SearchResourcesQuery) (core.SearchResourcesResult, error)
	GetResource(ctx context.Context, resourceID string) (*core.ResourceView, error)
	FindResourceLocationMatches(ctx context.Context, input string, srcType storage.SourceType) ([]core.ResourceLocationMatch, error)
	ListTags(ctx context.Context, query core.ListTagsQuery) (core.ListTagsResult, error)
	GetGlobalMapBounded(ctx context.Context, opts core.GlobalMapOptions) (*core.BoundedGlobalMap, error)
	GetLocalMapBounded(ctx context.Context, tagID string, opts core.LocalMapOptions) (*core.BoundedLocalMap, error)
}

// --- Tool Input / Output DTOs（独立于 core/settings 内部模型，deny-by-default 显式投影）---

type SearchResourcesInput struct {
	Query      string   `json:"query,omitempty" jsonschema:"Optional search keyword matched against title, note, and source locations (max 256 chars)"`
	Tags       []string `json:"tags,omitempty" jsonschema:"Optional list of exact semantic tag names (AND semantics)"`
	SourceType string   `json:"sourceType,omitempty" jsonschema:"Optional filter by source type: file or url"`
	Available  *bool    `json:"available,omitempty" jsonschema:"Optional filter by preferred source availability"`
	SortBy     string   `json:"sortBy,omitempty" jsonschema:"Optional sort field: created_at (default), updated_at, or title"`
	SortOrder  string   `json:"sortOrder,omitempty" jsonschema:"Optional sort direction: desc (default) or asc"`
	Limit      int      `json:"limit,omitempty" jsonschema:"Maximum items to return (default 20, max 100)"`
	Offset     int      `json:"offset,omitempty" jsonschema:"Pagination offset (default 0)"`
}

type ResourceSummaryDTO struct {
	ID                  string   `json:"id"`
	Title               string   `json:"title"`
	NotePreview         string   `json:"notePreview"`
	Kind                string   `json:"kind"`
	SourceCount         int      `json:"sourceCount"`
	PreferredSourceType string   `json:"preferredSourceType"`
	PreferredLocation   string   `json:"preferredLocation"`
	Available           bool     `json:"available"`
	Tags                []string `json:"tags"`
	CreatedAt           int64    `json:"createdAt"`
	UpdatedAt           int64    `json:"updatedAt"`
}

type SearchResourcesOutput struct {
	Items []ResourceSummaryDTO `json:"items"`
	Total int                  `json:"total"`
}

type GetResourceInput struct {
	ID string `json:"id" jsonschema:"Resource ID to fetch"`
}

type SourceDTO struct {
	ID          string `json:"id"`
	Type        string `json:"type"`
	Location    string `json:"location"`
	Available   bool   `json:"available"`
	IsPreferred bool   `json:"isPreferred"`
	OrderIndex  int    `json:"orderIndex"`
	CreatedAt   int64  `json:"createdAt"`
	UpdatedAt   int64  `json:"updatedAt"`
}

type TagDTO struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Color     string `json:"color,omitempty"`
	CreatedAt int64  `json:"createdAt"`
}

type ResourceDetailDTO struct {
	ID            string      `json:"id"`
	Title         string      `json:"title"`
	Note          string      `json:"note"`
	NoteTruncated bool        `json:"noteTruncated"`
	Kind          string      `json:"kind"`
	SizeBytes     *int64      `json:"sizeBytes,omitempty"`
	Sources       []SourceDTO `json:"sources"`
	Tags          []TagDTO    `json:"tags"`
	CreatedAt     int64       `json:"createdAt"`
	UpdatedAt     int64       `json:"updatedAt"`
}

type FindByLocationInput struct {
	SourceType string `json:"sourceType" jsonschema:"Source type to match: file or url"`
	Location   string `json:"location" jsonschema:"Absolute file path or http/https URL to look up"`
}

type LocationMatchDTO struct {
	ResourceID string `json:"resourceId"`
	Title      string `json:"title"`
	Location   string `json:"location"`
}

type FindByLocationOutput struct {
	Matches   []LocationMatchDTO `json:"matches"`
	Truncated bool               `json:"truncated"`
}

type ListTagsInput struct {
	Prefix string `json:"prefix,omitempty" jsonschema:"Optional tag name prefix filter (max 256 chars)"`
	Limit  int    `json:"limit,omitempty" jsonschema:"Maximum tags to return (default 50, max 100)"`
	Offset int    `json:"offset,omitempty" jsonschema:"Pagination offset (default 0)"`
}

type TagWithCountDTO struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Color         string `json:"color,omitempty"`
	ResourceCount int    `json:"resourceCount"`
	CreatedAt     int64  `json:"createdAt"`
}

type ListTagsOutput struct {
	Items []TagWithCountDTO `json:"items"`
	Total int               `json:"total"`
}

type GetGlobalMapInput struct {
	MaxNodes int `json:"maxNodes,omitempty" jsonschema:"Maximum tag nodes to return (default 200, max 500)"`
	MaxEdges int `json:"maxEdges,omitempty" jsonschema:"Maximum co-occurrence edges to return (default 500, max 2000)"`
}

type MapNodeDTO struct {
	TagID         string `json:"tagId"`
	Name          string `json:"name"`
	ResourceCount int    `json:"resourceCount"`
}

type MapEdgeDTO struct {
	SourceTagID string `json:"sourceTagId"`
	TargetTagID string `json:"targetTagId"`
	Weight      int    `json:"weight"`
}

type GetGlobalMapOutput struct {
	TagNodes           []MapNodeDTO `json:"tagNodes"`
	TagEdges           []MapEdgeDTO `json:"tagEdges"`
	UnconnectedCount   int          `json:"unconnectedCount"`
	TotalResourceCount int          `json:"totalResourceCount"`
	Truncated          bool         `json:"truncated"`
}

type GetLocalMapInput struct {
	TagID        string `json:"tagId" jsonschema:"Focused semantic tag ID"`
	MaxNodes     int    `json:"maxNodes,omitempty" jsonschema:"Maximum co-occurring tags to return (default 200, max 500)"`
	MaxResources int    `json:"maxResources,omitempty" jsonschema:"Maximum associated resource summaries to return (default 50, max 100)"`
}

type GetLocalMapOutput struct {
	FocusedTag      TagDTO               `json:"focusedTag"`
	Resources       []ResourceSummaryDTO `json:"resources"`
	CooccurringTags []MapNodeDTO         `json:"cooccurringTags"`
	Truncated       bool                 `json:"truncated"`
}

type SettingsGetInput struct{}
