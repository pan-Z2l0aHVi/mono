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

// SettingsSnapshot 是 settings_get 的非敏感 UI 偏好白名单投影。
// 通过 main.go 窄闭包注入，彻底隔绝 backend/mcp 对 backend/settings 的包依赖。
type SettingsSnapshot struct {
	Locale                string `json:"locale" jsonschema:"User locale preference (system, zh-CN, or en)"`
	Appearance            string `json:"appearance" jsonschema:"Theme appearance (system, light, or dark)"`
	Accent                string `json:"accent" jsonschema:"UI accent color hex value"`
	ReducedMotion         bool   `json:"reducedMotion" jsonschema:"Whether reduced motion is enabled"`
	MinimizeToTrayOnClose bool   `json:"minimizeToTrayOnClose" jsonschema:"Whether closing the window minimizes to system tray"`
	Zoom                  int    `json:"zoom" jsonschema:"UI zoom percentage"`
}

// SettingsPatchInput 为 settings_update 的白名单写入补丁（仅非 nil 字段参与更新）。
type SettingsPatchInput struct {
	Locale                *string `json:"locale,omitempty"`
	Appearance            *string `json:"appearance,omitempty"`
	Accent                *string `json:"accent,omitempty"`
	ReducedMotion         *bool   `json:"reducedMotion,omitempty"`
	MinimizeToTrayOnClose *bool   `json:"minimizeToTrayOnClose,omitempty"`
	Zoom                  *int    `json:"zoom,omitempty"`
}

// SettingsReader 由组合根注入，仅读取非敏感 UI 偏好。
type SettingsReader func() SettingsSnapshot

// SettingsUpdater 由组合根注入，严格校验并原子写入非敏感 UI 偏好，同时触发保序事件广播。
type SettingsUpdater func(ctx context.Context, patch SettingsPatchInput) (SettingsSnapshot, error)

// OSExecutor 收口受控 OS 动作的窄接口（零 Wails 依赖），由 main.go 包装 native/service 注入。
type OSExecutor interface {
	OpenExternal(ctx context.Context, target string) error
	ShowInFileManager(ctx context.Context, filePath string) error
	SetWallpaper(ctx context.Context, location string, isRemote bool) error
	DefaultOpenWith(ctx context.Context, target string) (string, error)
}

// LibraryReader 收口只读 Tool 所需的最小领域接口；*core.Library 直接满足此接口。
type LibraryReader interface {
	SearchResources(ctx context.Context, query core.SearchResourcesQuery) (core.SearchResourcesResult, error)
	GetResource(ctx context.Context, resourceID string) (*core.ResourceView, error)
	GetResourcesByIDs(ctx context.Context, resourceIDs []string) ([]core.ResourceView, error)
	FindResourceLocationMatches(ctx context.Context, input string, srcType storage.SourceType) ([]core.ResourceLocationMatch, error)
	ListTags(ctx context.Context, query core.ListTagsQuery) (core.ListTagsResult, error)
	SuggestTags(ctx context.Context, query string, limit int) ([]core.Tag, error)
	GetGlobalMapBounded(ctx context.Context, opts core.GlobalMapOptions) (*core.BoundedGlobalMap, error)
	GetLocalMapBounded(ctx context.Context, tagID string, opts core.LocalMapOptions) (*core.BoundedLocalMap, error)
	GetBridgeResources(ctx context.Context, tagAID, tagBID string, limit, offset int) (*core.BridgeResources, error)
}

// LibraryMutator 扩展 LibraryReader 以支持全部资源与来源写操作；*core.Library 直接满足此接口。
type LibraryMutator interface {
	LibraryReader
	CreateResource(ctx context.Context, input core.CreateResourceInput, opts ...core.CreateOption) (*core.ResourceView, error)
	CreateResourcesBounded(ctx context.Context, items []core.CreateResourceInput, limit int, opts ...core.MutationOption) (core.BatchCreateSummary, error)
	UpdateResource(ctx context.Context, resourceID string, input core.UpdateResourceInput, opts ...core.MutationOption) (*core.ResourceView, error)
	DeleteResource(ctx context.Context, resourceID string, opts ...core.MutationOption) error
	DeleteResources(ctx context.Context, resourceIDs []string, opts ...core.MutationOption) (core.DeleteResourcesResult, error)
	BatchAddTagsToResources(ctx context.Context, resourceIDs []string, tagNames []string, opts ...core.MutationOption) (core.BatchTagMutationResult, error)
	BatchRemoveTagsFromResources(ctx context.Context, resourceIDs []string, tagNames []string, opts ...core.MutationOption) (core.BatchTagMutationResult, error)
	AddSource(ctx context.Context, resourceID string, srcType storage.SourceType, input string, opts ...core.CreateOption) (*core.ResourceView, error)
	ReplaceSource(ctx context.Context, sourceID string, input string, opts ...core.MutationOption) (*core.ResourceView, error)
	ReplaceSourceWithOptions(ctx context.Context, sourceID string, input string, cfg core.ReplaceSourceOptions, opts ...core.MutationOption) (*core.ReplaceSourceOutcome, error)
	RestoreSources(ctx context.Context, inputs []core.RestoreSourceInput, opts ...core.MutationOption) ([]core.RestoreSourceResult, error)
	SetPreferredSource(ctx context.Context, resourceID string, sourceID string, opts ...core.MutationOption) (*core.ResourceView, error)
	RemoveSource(ctx context.Context, sourceID string, opts ...core.MutationOption) (*core.ResourceView, error)
	RefreshSource(ctx context.Context, sourceID string, opts ...core.MutationOption) (core.RefreshSourceResult, error)
	ProbeURLSourceOnOpen(ctx context.Context, sourceID string, opts ...core.MutationOption) (core.URLProbeResult, error)
	DeleteTag(ctx context.Context, tagID string, force bool, opts ...core.MutationOption) (core.DeleteTagResult, error)
	RenameTag(ctx context.Context, tagID string, newName string, opts ...core.MutationOption) (core.Tag, error)
	MergeTags(ctx context.Context, sourceTagIDs []string, targetTagID string, opts ...core.MutationOption) (core.MergeTagsResult, error)
}

// SyncCoordinator 收口全部同步文件夹管理操作，零 Wails 依赖，由组合根将 core + syncwatch 编排注入。
type SyncCoordinator interface {
	ListSyncFolders(ctx context.Context) ([]core.SyncFolderView, error)
	GetSyncFolder(ctx context.Context, folderID string) (core.SyncFolderView, error)
	PrescanSyncFolder(ctx context.Context, rawPath string, exclusions []storage.SyncExclusionModel) (core.SyncPrescanResult, error)
	AddSyncFolder(ctx context.Context, input core.AddSyncFolderInput) (core.SyncFolderView, error)
	RemoveSyncFolder(ctx context.Context, folderID string, removeUnedited bool) ([]string, error)
	SetSyncFolderEnabled(ctx context.Context, folderID string, enabled bool) (core.SyncFolderView, error)
	AddSyncExclusion(ctx context.Context, folderID string, kind storage.SyncExclusionKind, rawPattern string) (core.SyncFolderView, error)
	AddSyncExclusionPaths(ctx context.Context, folderID string, rawPaths []string) (core.AddSyncExclusionPathsResult, error)
	RemoveSyncExclusion(ctx context.Context, exclusionID string) (core.SyncFolderView, error)
	ClearDeletedFileExclusions(ctx context.Context, folderID string) (core.SyncFolderView, error)
	RetrySyncFolder(ctx context.Context, folderID string) (core.ReconcileResult, error)
	ConfirmSyncFolderMassDelete(ctx context.Context, folderID string, generation int64) (core.ReconcileResult, error)
}

// RSSCoordinator 收口全部 RSS 订阅管理操作，零 Wails 依赖，由组合根注入。
type RSSCoordinator interface {
	ListRSSFeeds(ctx context.Context) ([]core.RSSFeedView, error)
	PreviewRSSFeed(ctx context.Context, rawURL string) (core.RSSFeedPreview, error)
	AddRSSFeed(ctx context.Context, input core.AddRSSFeedInput) (core.RSSFeedView, error)
	RemoveRSSFeed(ctx context.Context, feedID string, removeUnedited bool) ([]string, error)
	SetRSSFeedEnabled(ctx context.Context, feedID string, enabled bool) (core.RSSFeedView, error)
	RefreshRSSFeed(ctx context.Context, feedID string) (core.RSSFeedView, error)
}

// --- 只读 Tool Input / Output DTOs ---

type SearchResourcesInput struct {
	Query        string   `json:"query,omitempty" jsonschema:"Optional search keyword matched against title, note, tag names, and all source locations (max 256 chars)"`
	Tags         []string `json:"tags,omitempty" jsonschema:"Optional list of exact semantic tag names"`
	TagMatchMode string   `json:"tagMatchMode,omitempty" jsonschema:"Tag matching mode when tags is non-empty: and (default) or or"`
	ExcludeTags  []string `json:"excludeTags,omitempty" jsonschema:"Optional list of semantic tag names to exclude"`
	UntaggedOnly bool     `json:"untaggedOnly,omitempty" jsonschema:"When true, only match resources without any semantic tags (mutually exclusive with tags)"`
	Kind         string   `json:"kind,omitempty" jsonschema:"Optional single resource kind filter (backward-compatible; combined and deduplicated with kinds): image, video, audio, document, json, archive, web, or file"`
	Kinds        []string `json:"kinds,omitempty" jsonschema:"Optional list of resource kinds (combined and deduplicated with kind; empty or unsupported entries return invalid_argument): image, video, audio, document, json, archive, web, or file"`
	Formats      []string `json:"formats,omitempty" jsonschema:"Optional lowercase file extensions without leading dot (e.g. png, jpg, pdf)"`
	SourceType   string   `json:"sourceType,omitempty" jsonschema:"Optional filter by source type (any source): file or url"`
	Origin       string   `json:"origin,omitempty" jsonschema:"Optional single ingestion origin filter (backward-compatible; combined and deduplicated with origins): manual, sync_folder, rss, or extension"`
	Origins      []string `json:"origins,omitempty" jsonschema:"Optional list of ingestion origins (union semantics, combined and deduplicated with origin): manual, sync_folder, rss, or extension"`
	ExtensionID  string   `json:"extensionId,omitempty" jsonschema:"Optional extension ID filter for extension-ingested resources"`
	Available    *bool    `json:"available,omitempty" jsonschema:"Optional filter by aggregate resource availability (true if at least one source is available)"`
	ResourceIDs  []string `json:"resourceIds,omitempty" jsonschema:"Optional list of resource IDs to restrict the search to (max 200 items, deduplicated)"`
	SortBy       string   `json:"sortBy,omitempty" jsonschema:"Optional sort field: created_at (default), updated_at, title, tag_name, or size_bytes (indexed file fingerprint size, zero disk I/O, missing/URL ranked as -1)"`
	SortOrder    string   `json:"sortOrder,omitempty" jsonschema:"Optional sort direction: desc (default) or asc"`
	Limit        int      `json:"limit,omitempty" jsonschema:"Maximum items to return (default 20, max 100)"`
	Offset       int      `json:"offset,omitempty" jsonschema:"Pagination offset (default 0)"`
}

type ResourceSummaryDTO struct {
	ID                  string   `json:"id"`
	Title               string   `json:"title"`
	NotePreview         string   `json:"notePreview"`
	Kind                string   `json:"kind"`
	SourceCount         int      `json:"sourceCount"`
	PreferredSourceType string   `json:"preferredSourceType"`
	PreferredLocation   string   `json:"preferredLocation"`
	IngestionOrigin     string   `json:"ingestionOrigin"`
	Available           bool     `json:"available"`
	Tags                []string `json:"tags"`
	CreatedAt           int64    `json:"createdAt"`
	UpdatedAt           int64    `json:"updatedAt"`
}

type SearchResourcesOutput struct {
	Items   []ResourceSummaryDTO `json:"items"`
	Total   int                  `json:"total"`
	HasMore bool                 `json:"hasMore"`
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
	Protected bool   `json:"protected"`
	CreatedAt int64  `json:"createdAt"`
}

type ResourceDetailDTO struct {
	ID                string      `json:"id"`
	Title             string      `json:"title"`
	Note              string      `json:"note"`
	NoteTruncated     bool        `json:"noteTruncated"`
	Kind              string      `json:"kind"`
	IngestionOrigin   string      `json:"ingestionOrigin"`
	PreferredSourceID string      `json:"preferredSourceId,omitempty"`
	SizeBytes         *int64      `json:"sizeBytes,omitempty"`
	Sources           []SourceDTO `json:"sources"`
	Tags              []TagDTO    `json:"tags"`
	CreatedAt         int64       `json:"createdAt"`
	UpdatedAt         int64       `json:"updatedAt"`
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
	Prefix           string `json:"prefix,omitempty" jsonschema:"Optional tag name prefix filter (max 256 chars)"`
	MinResourceCount *int   `json:"minResourceCount,omitempty" jsonschema:"Optional minimum resourceCount filter (inclusive)"`
	MaxResourceCount *int   `json:"maxResourceCount,omitempty" jsonschema:"Optional maximum resourceCount filter (inclusive; unreferenced orphan tags are automatically pruned)"`
	Limit            int    `json:"limit,omitempty" jsonschema:"Maximum tags to return (default 50, max 100)"`
	Offset           int    `json:"offset,omitempty" jsonschema:"Pagination offset (default 0)"`
}

type TagWithCountDTO struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Color         string `json:"color,omitempty"`
	Protected     bool   `json:"protected"`
	ResourceCount int    `json:"resourceCount"`
	IsOrphan      bool   `json:"isOrphan"`
	CreatedAt     int64  `json:"createdAt"`
}

type ListTagsOutput struct {
	Items []TagWithCountDTO `json:"items"`
	Total int               `json:"total"`
}

type SuggestTagsInput struct {
	Query string `json:"query,omitempty" jsonschema:"Optional substring query for tag suggestions"`
	Limit int    `json:"limit,omitempty" jsonschema:"Maximum suggestions to return (default 10, max 50)"`
}

type SuggestTagsOutput struct {
	Items []TagDTO `json:"items"`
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

// --- 写操作 Tool Input / Output DTOs ---

type CreateResourceInput struct {
	SourceType string   `json:"sourceType" jsonschema:"Source type: file or url"`
	Location   string   `json:"location" jsonschema:"Absolute local file path or http/https URL"`
	Title      string   `json:"title,omitempty" jsonschema:"Optional initial title; derived from filename or webpage if omitted"`
	Note       string   `json:"note,omitempty" jsonschema:"Optional initial personal note"`
	Tags       []string `json:"tags,omitempty" jsonschema:"Optional initial semantic tag names"`
}

type BatchCreateItemDTO struct {
	SourceType string   `json:"sourceType" jsonschema:"Source type: file (file or directory to expand) or url"`
	Location   string   `json:"location" jsonschema:"Absolute file/directory path or http/https URL"`
	Title      string   `json:"title,omitempty" jsonschema:"Optional title (applies to single file or URL items)"`
	Note       string   `json:"note,omitempty" jsonschema:"Optional note"`
	Tags       []string `json:"tags,omitempty" jsonschema:"Optional semantic tag names"`
}

type BatchCreateResourcesInput struct {
	Items []BatchCreateItemDTO `json:"items" jsonschema:"Array of import item objects ({sourceType: 'file'|'url', location, title?, note?, tags?}). When sourceType='file', location is an absolute file or directory path (directories expanded recursively); when sourceType='url', location is an http/https URL (max 100 items after expansion)"`
}

type BatchCreatedDTO struct {
	Index    int                `json:"index"`
	Location string             `json:"location"`
	Resource ResourceSummaryDTO `json:"resource"`
}

type BatchSkippedDTO struct {
	Index              int    `json:"index"`
	Location           string `json:"location"`
	ExistingResourceID string `json:"existingResourceId"`
	Reason             string `json:"reason"`
}

type BatchFailedDTO struct {
	Index    int    `json:"index"`
	Location string `json:"location"`
	Code     string `json:"code"`
	Message  string `json:"message"`
}

type BatchCreateResourcesOutput struct {
	Created       []BatchCreatedDTO `json:"created"`
	Skipped       []BatchSkippedDTO `json:"skipped"`
	Failed        []BatchFailedDTO  `json:"failed"`
	ExpandedCount int               `json:"expandedCount"`
}

type UpdateResourceInput struct {
	ID         string    `json:"id" jsonschema:"Resource ID to update"`
	Title      *string   `json:"title,omitempty" jsonschema:"New non-empty title; omit or pass null to keep unchanged (empty string is rejected)"`
	Note       *string   `json:"note,omitempty" jsonschema:"New note; omit or pass null to keep unchanged; pass empty string to clear"`
	Tags       *[]string `json:"tags,omitempty" jsonschema:"Full replacement list of tag names (empty array clears all tags); mutually exclusive with addTags/removeTags"`
	AddTags    []string  `json:"addTags,omitempty" jsonschema:"Incremental tag names to add (get-or-create); mutually exclusive with tags"`
	RemoveTags []string  `json:"removeTags,omitempty" jsonschema:"Incremental tag names to remove (idempotently ignores missing tags); mutually exclusive with tags"`
}

type DeleteResourceInput struct {
	ID string `json:"id" jsonschema:"Resource ID to delete from the library (does not delete external files)"`
}

type DeleteResourceOutput struct {
	DeletedID string `json:"deletedId"`
}

type AddSourceInput struct {
	ResourceID string `json:"resourceId" jsonschema:"Target resource ID"`
	SourceType string `json:"sourceType" jsonschema:"Source type: file or url"`
	Location   string `json:"location" jsonschema:"Absolute file path or http/https URL"`
}

type ReplaceSourceInput struct {
	SourceID      string `json:"sourceId" jsonschema:"Source ID to replace in-place"`
	Location      string `json:"location" jsonschema:"New absolute file path or http/https URL (must match existing source type)"`
	ForceTakeover bool   `json:"forceTakeover,omitempty" jsonschema:"When true, forcibly takes over a conflicting location from other resources in the same transaction (removing or clearing their conflicting sources); defaults to false"`
}

type ReplaceSourceOutput struct {
	ResourceDetailDTO
	DisplacedResourceIDs []string `json:"displacedResourceIds,omitempty"`
}

type SetPreferredSourceInput struct {
	ResourceID string `json:"resourceId" jsonschema:"Target resource ID"`
	SourceID   string `json:"sourceId" jsonschema:"Source ID to set as preferred"`
}

type RemoveSourceInput struct {
	SourceID string `json:"sourceId" jsonschema:"Source ID to remove (cannot remove the last remaining source of a resource)"`
}

type RefreshSourceInput struct {
	SourceID string `json:"sourceId" jsonschema:"Source ID to refresh (automatically dispatches local file check or SSRF-safe URL probe)"`
}

type RefreshSourceOutput struct {
	SourceType string            `json:"sourceType"`
	Available  bool              `json:"available"`
	Outcome    string            `json:"outcome,omitempty"`
	Reason     string            `json:"reason,omitempty"`
	Resource   ResourceDetailDTO `json:"resource"`
}

// --- Sync Folder Tool Input / Output DTOs ---

type SyncExclusionDTO struct {
	ExclusionID string `json:"exclusionId"`
	Kind        string `json:"kind"`
	Pattern     string `json:"pattern"`
	CreatedAt   int64  `json:"createdAt"`
}

type SyncFolderDTO struct {
	FolderID               string             `json:"folderId"`
	RootPath               string             `json:"rootPath"`
	Enabled                bool               `json:"enabled"`
	Status                 string             `json:"status"`
	ScanState              string             `json:"scanState"`
	LastSyncedAt           int64              `json:"lastSyncedAt"`
	LastError              string             `json:"lastError,omitempty"`
	SyncedResourceCount    int                `json:"syncedResourceCount"`
	PendingMassDeleteCount int                `json:"pendingMassDeleteCount"`
	RecoveryGeneration     int64              `json:"recoveryGeneration"`
	Exclusions             []SyncExclusionDTO `json:"exclusions"`
	CreatedAt              int64              `json:"createdAt"`
}

type SyncListFoldersInput struct{}

type SyncListFoldersOutput struct {
	Folders []SyncFolderDTO `json:"folders"`
}

type SyncExclusionInputDTO struct {
	Kind    string `json:"kind" jsonschema:"Exclusion kind: dir, file, or glob"`
	Pattern string `json:"pattern" jsonschema:"Relative directory/file path or glob pattern"`
}

type SyncPrescanFolderInput struct {
	RootPath   string                  `json:"rootPath" jsonschema:"Absolute local directory path to prescan"`
	Exclusions []SyncExclusionInputDTO `json:"exclusions,omitempty" jsonschema:"Optional candidate exclusion rules"`
}

type SyncSubdirCountDTO struct {
	RelPath   string `json:"relPath"`
	Name      string `json:"name"`
	FileCount int    `json:"fileCount"`
}

type SyncPrescanFolderOutput struct {
	RootPath   string               `json:"rootPath"`
	TotalFiles int                  `json:"totalFiles"`
	Subdirs    []SyncSubdirCountDTO `json:"subdirs"`
}

type SyncAddFolderInput struct {
	RootPath   string                  `json:"rootPath" jsonschema:"Absolute local directory path to add as a one-way sync folder"`
	Exclusions []SyncExclusionInputDTO `json:"exclusions,omitempty" jsonschema:"Optional initial exclusion rules"`
}

type SyncSetFolderEnabledInput struct {
	FolderID string `json:"folderId" jsonschema:"Sync folder ID"`
	Enabled  bool   `json:"enabled" jsonschema:"Target enabled state"`
}

type SyncRetryFolderInput struct {
	FolderID string `json:"folderId" jsonschema:"Sync folder ID to retry or trigger an async rescan"`
}

type SyncRemoveFolderInput struct {
	FolderID       string `json:"folderId" jsonschema:"Sync folder ID to remove"`
	RemoveUnedited bool   `json:"removeUnedited,omitempty" jsonschema:"If true, also removes auto-synced unedited resources from this folder (defaults to false)"`
}

type SyncRemoveFolderOutput struct {
	FolderID           string   `json:"folderId"`
	RemovedResourceIDs []string `json:"removedResourceIds"`
	KeptResourceIDs    []string `json:"keptResourceIds"`
}

type SyncAddExclusionInput struct {
	FolderID string `json:"folderId" jsonschema:"Sync folder ID"`
	Kind     string `json:"kind" jsonschema:"Exclusion kind: dir, file, or glob"`
	Pattern  string `json:"pattern" jsonschema:"Relative directory/file path or glob pattern"`
}

type SyncBatchAddExclusionPathsInput struct {
	FolderID string   `json:"folderId" jsonschema:"Sync folder ID"`
	Paths    []string `json:"paths" jsonschema:"List of local file or subdirectory paths inside the sync folder root to exclude (1 to 200 items, auto-classified as dir or file)"`
}

type SyncBatchAddExclusionPathsOutput struct {
	Folder              SyncFolderDTO `json:"folder"`
	AddedCount          int           `json:"addedCount"`
	SkippedOutsideCount int           `json:"skippedOutsideCount"`
	SkippedMissingCount int           `json:"skippedMissingCount"`
}

type SyncRemoveExclusionInput struct {
	ExclusionID string `json:"exclusionId" jsonschema:"Exclusion ID from sync_list_folders"`
}

type SyncClearDeletedFileExclusionsInput struct {
	FolderID string `json:"folderId" jsonschema:"Sync folder ID whose deleted_file exclusions should be cleared"`
}

type SyncConfirmFolderMassDeleteInput struct {
	FolderID           string `json:"folderId" jsonschema:"Sync folder ID in paused_mass_delete state"`
	RecoveryGeneration int64  `json:"recoveryGeneration" jsonschema:"Latest recoveryGeneration from sync_list_folders to guard against stale snapshots"`
}

type SyncConfirmFolderMassDeleteOutput struct {
	FolderID     string `json:"folderId"`
	AddedCount   int    `json:"addedCount"`
	UpdatedCount int    `json:"updatedCount"`
	RemovedCount int    `json:"removedCount"`
	TrippedState string `json:"trippedState,omitempty"`
}

// --- RSS Subscription Tool Input / Output DTOs ---

type RSSFeedDTO struct {
	FeedID            string `json:"feedId"`
	FeedURL           string `json:"feedUrl"`
	Title             string `json:"title"`
	SiteURL           string `json:"siteUrl,omitempty"`
	TagID             string `json:"tagId"`
	TagName           string `json:"tagName"`
	TagColor          string `json:"tagColor,omitempty"`
	Enabled           bool   `json:"enabled"`
	PollIntervalSec   int    `json:"pollIntervalSec"`
	InitialLimit      int    `json:"initialLimit"`
	Status            string `json:"status"`
	LastError         string `json:"lastError,omitempty"`
	ConsecutiveErrors int    `json:"consecutiveErrors"`
	LastPolledAt      int64  `json:"lastPolledAt"`
	ItemCount         int    `json:"itemCount"`
	CreatedAt         int64  `json:"createdAt"`
}

type RSSListFeedsInput struct{}

type RSSListFeedsOutput struct {
	Feeds []RSSFeedDTO `json:"feeds"`
}

type RSSAddFeedInput struct {
	FeedURL         string `json:"feedUrl" jsonschema:"HTTP or HTTPS URL of the RSS, Atom, or JSON Feed"`
	TagName         string `json:"tagName,omitempty" jsonschema:"Optional protected semantic tag name bound to this feed; derived from feed title/host if omitted"`
	PollIntervalSec int    `json:"pollIntervalSec,omitempty" jsonschema:"Optional polling interval in seconds (default 1800, minimum 60)"`
	InitialLimit    int    `json:"initialLimit,omitempty" jsonschema:"Optional max items imported on first backfill (default 50, range 1-200)"`
}

type RSSRemoveFeedInput struct {
	FeedID         string `json:"feedId" jsonschema:"RSS feed ID to unsubscribe"`
	RemoveUnedited bool   `json:"removeUnedited,omitempty" jsonschema:"If true, also removes unedited RSS-only resources exclusively owned by this feed (defaults to false)"`
}

type RSSRemoveFeedOutput struct {
	FeedID             string   `json:"feedId"`
	RemovedResourceIDs []string `json:"removedResourceIds"`
}

type RSSSetFeedEnabledInput struct {
	FeedID  string `json:"feedId" jsonschema:"RSS feed ID"`
	Enabled bool   `json:"enabled" jsonschema:"Target enabled state"`
}

type RSSRefreshFeedInput struct {
	FeedID string `json:"feedId" jsonschema:"RSS feed ID to poll immediately"`
}

// --- PR2 OS Tool Input / Output DTOs ---

type OSResourceInput struct {
	ResourceID string `json:"resourceId" jsonschema:"Target resource ID in the Interweave library"`
	SourceID   string `json:"sourceId,omitempty" jsonschema:"Optional source ID on the resource; defaults to preferred source"`
}

type OSActionOutput struct {
	ResourceID string `json:"resourceId"`
	SourceID   string `json:"sourceId"`
	SourceType string `json:"sourceType"`
	Location   string `json:"location"`
}

type OSDefaultAppOutput struct {
	AppName    string `json:"appName"`
	SourceType string `json:"sourceType"`
	Location   string `json:"location"`
}

type DeleteTagInput struct {
	TagID string `json:"tagId" jsonschema:"Semantic tag ID to delete"`
	Force bool   `json:"force,omitempty" jsonschema:"If true, detach the tag from all referencing resources before deleting; otherwise returns conflict if resourceCount > 0"`
}

type DeleteTagOutput struct {
	DeletedID             string `json:"deletedId"`
	DetachedResourceCount int    `json:"detachedResourceCount"`
}

type RenameTagInput struct {
	TagID string `json:"tagId" jsonschema:"Semantic tag ID to rename"`
	Name  string `json:"name" jsonschema:"New non-empty tag name (preserves id, color, and createdAt; returns conflict with existingTagId if already used by another tag)"`
}

type MergeTagsInput struct {
	SourceTagIDs []string `json:"sourceTagIds" jsonschema:"List of source tag IDs to merge into targetTagId and delete"`
	TargetTagID  string   `json:"targetTagId" jsonschema:"Destination tag ID that retains all merged resource associations"`
}

type MergeTagsOutput struct {
	TargetTag       TagDTO   `json:"targetTag"`
	MergedTagIDs    []string `json:"mergedTagIds"`
	ReassignedCount int      `json:"reassignedCount"`
}

// --- UI 筛选回显与视图状态接口与 DTOs ---

// UIViewController 收口桌面端 UI 视图状态读取与筛选同步指令下发（零 Wails 依赖），由组合根注入。
type UIViewController interface {
	GetViewState() UIViewState
	ApplyFilter(targetView string, criteria UIFilterCriteria) bool
	ClearFilter(targetView string, resetKind bool) bool
	Navigate(view string, settingsTab string, settingsSubPage string, extensionID string) bool
	OpenDrawer(drawer string, resourceID string, surface string) bool
	CloseDrawer(drawer string) bool
}

type UIAIFilterInput struct {
	ResourceIDs []string `json:"resourceIds" jsonschema:"Ordered, non-empty list of resource IDs selected by the agent (1 to 1000 items, deduplicated preserving order)"`
	Label       string   `json:"label,omitempty" jsonschema:"Optional concise label shown on the AI Filter chip (max 40 chars)"`
	Description string   `json:"description,omitempty" jsonschema:"Optional tooltip description explaining why these resources were selected (max 256 chars)"`
}

type UIAIFilter struct {
	ResourceIDs []string `json:"resourceIds"`
	Label       string   `json:"label,omitempty"`
	Description string   `json:"description,omitempty"`
}

type UIAIFilterStateSummary struct {
	Label                string   `json:"label,omitempty"`
	Description          string   `json:"description,omitempty"`
	ResourceIDCount      int      `json:"resourceIdCount"`
	ResourceIDs          []string `json:"resourceIds"`
	ResourceIDsTruncated bool     `json:"resourceIdsTruncated"`
}

type UIFilterCriteria struct {
	Query        string
	Tags         []string
	TagMatchMode string
	ExcludeTags  []string
	UntaggedOnly bool
	Kind         string
	Kinds        []string
	Formats      []string
	SourceType   string
	Origin       string
	Origins      []string
	Available    *bool
	AIFilter     *UIAIFilter
	UseAIOrder   bool
	SortBy       string
	SortOrder    string
}

type UILibraryFilterState struct {
	Query        string                  `json:"query"`
	Tags         []string                `json:"tags"`
	TagMatchMode string                  `json:"tagMatchMode"`
	ExcludeTags  []string                `json:"excludeTags"`
	UntaggedOnly bool                    `json:"untaggedOnly"`
	Kind         string                  `json:"kind"`
	Kinds        []string                `json:"kinds"`
	Formats      []string                `json:"formats"`
	SourceType   string                  `json:"sourceType"`
	Origin       string                  `json:"origin"`
	Origins      []string                `json:"origins"`
	Available    *bool                   `json:"available,omitempty"`
	AIFilter     *UIAIFilter             `json:"-"`
	AIFilterView *UIAIFilterStateSummary `json:"aiFilter,omitempty"`
	UseAIOrder   bool                    `json:"useAIOrder"`
	SortBy       string                  `json:"sortBy"`
	SortOrder    string                  `json:"sortOrder"`
}

type UIGalleryFilterState struct {
	Query        string                  `json:"query"`
	Tags         []string                `json:"tags"`
	TagMatchMode string                  `json:"tagMatchMode"`
	ExcludeTags  []string                `json:"excludeTags"`
	UntaggedOnly bool                    `json:"untaggedOnly"`
	Kind         string                  `json:"kind"`
	Formats      []string                `json:"formats"`
	SourceType   string                  `json:"sourceType"`
	Origin       string                  `json:"origin"`
	Origins      []string                `json:"origins"`
	AIFilter     *UIAIFilter             `json:"-"`
	AIFilterView *UIAIFilterStateSummary `json:"aiFilter,omitempty"`
	UseAIOrder   bool                    `json:"useAIOrder"`
	SortBy       string                  `json:"sortBy"`
	SortOrder    string                  `json:"sortOrder"`
}

type UISettingsState struct {
	Open           bool   `json:"open"`
	Tab            string `json:"tab"`
	LibrarySubPage string `json:"librarySubPage"`
}

type UIDrawerState struct {
	Kind       string `json:"kind"`
	ResourceID string `json:"resourceId,omitempty"`
}

type UIViewState struct {
	WindowAvailable bool
	StateSynced     bool
	ActiveView      string
	Library         UILibraryFilterState
	Gallery         UIGalleryFilterState
	Settings        UISettingsState
	Drawer          UIDrawerState
}

type UIGetViewStateInput struct{}

type UIGetViewStateOutput struct {
	WindowAvailable bool                 `json:"windowAvailable"`
	StateSynced     bool                 `json:"stateSynced"`
	ActiveView      string               `json:"activeView"`
	Library         UILibraryFilterState `json:"library"`
	Gallery         UIGalleryFilterState `json:"gallery"`
	Settings        UISettingsState      `json:"settings"`
	Drawer          UIDrawerState        `json:"drawer"`
}

type UIApplyFilterInput struct {
	TargetView   string           `json:"targetView,omitempty" jsonschema:"Target UI view: auto (default), library, or gallery"`
	Query        string           `json:"query,omitempty" jsonschema:"Optional search keyword matched against title, note, tag names, and all source locations (max 256 chars)"`
	Tags         []string         `json:"tags,omitempty" jsonschema:"Optional list of exact semantic tag names"`
	TagMatchMode string           `json:"tagMatchMode,omitempty" jsonschema:"Tag matching mode when tags is non-empty: and (default) or or"`
	ExcludeTags  []string         `json:"excludeTags,omitempty" jsonschema:"Optional list of semantic tag names to exclude"`
	UntaggedOnly bool             `json:"untaggedOnly,omitempty" jsonschema:"When true, only match resources without any semantic tags (mutually exclusive with tags)"`
	Kind         string           `json:"kind,omitempty" jsonschema:"Optional single resource kind filter (backward-compatible; combined and deduplicated with kinds): image, video, audio, document, json, archive, web, or file (gallery only accepts a single image, video, or audio)"`
	Kinds        []string         `json:"kinds,omitempty" jsonschema:"Optional list of resource kinds (combined and deduplicated with kind; empty or unsupported entries return invalid_argument; gallery only supports a single media kind: image, video, or audio)"`
	Formats      []string         `json:"formats,omitempty" jsonschema:"Optional lowercase file extensions without leading dot (e.g. png, jpg, pdf)"`
	SourceType   string           `json:"sourceType,omitempty" jsonschema:"Optional filter by source type: file or url (matches any source in library, preferred source in gallery)"`
	Origin       string           `json:"origin,omitempty" jsonschema:"Optional single ingestion origin filter (backward-compatible; combined and deduplicated with origins): manual, sync_folder, rss, or extension"`
	Origins      []string         `json:"origins,omitempty" jsonschema:"Optional list of ingestion origins (union semantics, combined and deduplicated with origin): manual, sync_folder, rss, or extension"`
	Available    *bool            `json:"available,omitempty" jsonschema:"Optional filter by aggregate availability (available=false is not supported in gallery)"`
	AIFilter     *UIAIFilterInput `json:"aiFilter,omitempty" jsonschema:"Optional AI Filter specifying an ordered list of resourceIds (1..1000) and label; intersected with any other criteria. Preserves resourceIds order unless sortBy or sortOrder is explicitly set."`
	SortBy       string           `json:"sortBy,omitempty" jsonschema:"Optional sort field: created_at (default), updated_at, title, tag_name, or size_bytes (indexed file fingerprint size, zero disk I/O)"`
	SortOrder    string           `json:"sortOrder,omitempty" jsonschema:"Optional sort direction: desc (default) or asc"`
	PreviewLimit *int             `json:"previewLimit,omitempty" jsonschema:"Maximum preview items to return (default 20, 0 returns no items, max 50)"`
}

type UIAppliedCriteriaDTO struct {
	Query           string                  `json:"query"`
	Tags            []string                `json:"tags"`
	TagMatchMode    string                  `json:"tagMatchMode"`
	ExcludeTags     []string                `json:"excludeTags"`
	UntaggedOnly    bool                    `json:"untaggedOnly"`
	Kind            string                  `json:"kind"`
	Kinds           []string                `json:"kinds"`
	Formats         []string                `json:"formats"`
	SourceType      string                  `json:"sourceType"`
	SourceTypeScope string                  `json:"sourceTypeScope"`
	Origin          string                  `json:"origin"`
	Origins         []string                `json:"origins"`
	Available       *bool                   `json:"available"`
	AIFilter        *UIAIFilterStateSummary `json:"aiFilter,omitempty"`
	UseAIOrder      bool                    `json:"useAIOrder"`
	GalleryOnly     bool                    `json:"galleryOnly"`
	SortBy          string                  `json:"sortBy"`
	SortOrder       string                  `json:"sortOrder"`
}

type UIApplyFilterOutput struct {
	AppliedView     string               `json:"appliedView"`
	SyncedToWindow  bool                 `json:"syncedToWindow"`
	AppliedCriteria UIAppliedCriteriaDTO `json:"appliedCriteria"`
	MatchedTotal    int                  `json:"matchedTotal"`
	Items           []ResourceSummaryDTO `json:"items"`
	HasMore         bool                 `json:"hasMore"`
}

type UIClearFilterInput struct {
	TargetView string `json:"targetView,omitempty" jsonschema:"View to clear: current (default), library, gallery, or all"`
	ResetKind  bool   `json:"resetKind,omitempty" jsonschema:"When true and clearing gallery, also resets media kind tab to all (default false)"`
}

type UIClearFilterOutput struct {
	ClearedViews   []string `json:"clearedViews"`
	SyncedToWindow bool     `json:"syncedToWindow"`
}

// --- 新增批量、非批量核心缺口与 GUI 操控 DTOs ---

type GetResourcesByIDsInput struct {
	IDs []string `json:"ids" jsonschema:"List of resource IDs to fetch (1 to 200 items, deduplicated preserving order)"`
}

type GetResourcesByIDsOutput struct {
	Items      []ResourceDetailDTO `json:"items"`
	MissingIDs []string            `json:"missingIds"`
}

type GetBridgeResourcesInput struct {
	TagAID string `json:"tagAId" jsonschema:"First semantic tag ID"`
	TagBID string `json:"tagBId" jsonschema:"Second semantic tag ID"`
	Limit  int    `json:"limit,omitempty" jsonschema:"Maximum resources to return (default 50, max 100)"`
	Offset int    `json:"offset,omitempty" jsonschema:"Pagination offset (default 0)"`
}

type GetBridgeResourcesOutput struct {
	TagAID     string               `json:"tagAId"`
	TagBID     string               `json:"tagBId"`
	TotalCount int                  `json:"totalCount"`
	Items      []ResourceSummaryDTO `json:"items"`
	HasMore    bool                 `json:"hasMore"`
}

type BatchTagMutationInput struct {
	ResourceIDs []string `json:"resourceIds" jsonschema:"List of resource IDs to update (1 to 200 items, deduplicated)"`
	TagNames    []string `json:"tagNames" jsonschema:"List of semantic tag names to add or remove (1 to 50 items, deduplicated)"`
}

type BatchTagMutationFailureDTO struct {
	ResourceID string `json:"resourceId"`
	Code       string `json:"code"`
	Message    string `json:"message"`
}

type BatchTagMutationOutput struct {
	UpdatedResources      []ResourceSummaryDTO         `json:"updatedResources"`
	UpdatedCount          int                          `json:"updatedCount"`
	FailedItems           []BatchTagMutationFailureDTO `json:"failedItems"`
	SkippedUnavailableIDs []string                     `json:"skippedUnavailableIds"`
	SkippedProtectedTags  []string                     `json:"skippedProtectedTags"`
}

type BatchDeleteResourcesInput struct {
	ResourceIDs []string `json:"resourceIds" jsonschema:"List of resource IDs to delete from the library (1 to 200 items; does not delete external files on disk)"`
}

type BatchDeleteFailureDTO struct {
	ResourceID string `json:"resourceId"`
	Code       string `json:"code"`
	Message    string `json:"message"`
}

type BatchDeleteResourcesOutput struct {
	DeletedIDs  []string                `json:"deletedIds"`
	FailedItems []BatchDeleteFailureDTO `json:"failedItems"`
}

type BatchRestoreSourceItemInput struct {
	SourceID   string `json:"sourceId" jsonschema:"Source ID to restore"`
	TargetType string `json:"targetType" jsonschema:"Target source type: file or url"`
	Location   string `json:"location" jsonschema:"New absolute file path or http/https URL"`
	Snapshot   string `json:"snapshot,omitempty" jsonschema:"Optional scan fingerprint snapshot (only valid when targetType is 'file')"`
}

type BatchRestoreSourcesInput struct {
	Items []BatchRestoreSourceItemInput `json:"items" jsonschema:"List of source restoration items (1 to 100 items, executed sequentially without forceTakeover)"`
}

type SourceLocationConflictDTO struct {
	ResourceID    string `json:"resourceId"`
	ResourceTitle string `json:"resourceTitle"`
	SourceID      string `json:"sourceId"`
	Location      string `json:"location"`
}

type BatchRestoreSourceItemOutput struct {
	Index        int                         `json:"index"`
	SourceID     string                      `json:"sourceId"`
	Resource     *ResourceDetailDTO          `json:"resource,omitempty"`
	Conflicts    []SourceLocationConflictDTO `json:"conflicts,omitempty"`
	ErrorCode    string                      `json:"errorCode,omitempty"`
	ErrorMessage string                      `json:"errorMessage,omitempty"`
}

type BatchRestoreSourcesOutput struct {
	Results        []BatchRestoreSourceItemOutput `json:"results"`
	SucceededCount int                            `json:"succeededCount"`
	ConflictCount  int                            `json:"conflictCount"`
	FailedCount    int                            `json:"failedCount"`
}

type ProbeURLSourceInput struct {
	SourceID string `json:"sourceId" jsonschema:"URL source ID to probe with short budget"`
}

type ProbeURLSourceOutput struct {
	Outcome  string             `json:"outcome"`
	Message  string             `json:"message,omitempty"`
	Resource *ResourceDetailDTO `json:"resource,omitempty"`
}

type RSSPreviewFeedInput struct {
	FeedURL string `json:"feedUrl" jsonschema:"HTTP or HTTPS URL of the RSS, Atom, or JSON Feed to preview"`
}

type RSSFeedPreviewDTO struct {
	FeedURL          string `json:"feedUrl"`
	Title            string `json:"title"`
	SiteURL          string `json:"siteUrl,omitempty"`
	ItemCount        int    `json:"itemCount"`
	SuggestedTagName string `json:"suggestedTagName"`
	ExistingTag      bool   `json:"existingTag"`
	TagConflict      bool   `json:"tagConflict"`
}

type UINavigateInput struct {
	View            string `json:"view" jsonschema:"Target view: library, gallery, map, extensions, or settings"`
	SettingsTab     string `json:"settingsTab,omitempty" jsonschema:"Optional settings tab when view is 'settings': general, appearance, or library"`
	SettingsSubPage string `json:"settingsSubPage,omitempty" jsonschema:"Optional library settings subpage when view is 'settings': root, sync, rss, or extension (auto-selects settingsTab='library' if omitted)"`
	ExtensionID     string `json:"extensionId,omitempty" jsonschema:"Optional extension ID when view is 'settings' and settingsSubPage is 'extension' (auto-selects settingsTab='library' if omitted)"`
}

type UINavigateOutput struct {
	View            string `json:"view"`
	SettingsTab     string `json:"settingsTab,omitempty"`
	SettingsSubPage string `json:"settingsSubPage,omitempty"`
	ExtensionID     string `json:"extensionId,omitempty"`
	SyncedToWindow  bool   `json:"syncedToWindow"`
}

type UIOpenDrawerInput struct {
	Drawer     string `json:"drawer" jsonschema:"Drawer to open: preview or detail"`
	ResourceID string `json:"resourceId" jsonschema:"Resource ID to inspect or preview"`
}

type UIOpenDrawerOutput struct {
	Drawer         string `json:"drawer"`
	ResourceID     string `json:"resourceId"`
	Surface        string `json:"surface"`
	SyncedToWindow bool   `json:"syncedToWindow"`
}

type UICloseDrawerInput struct {
	Drawer string `json:"drawer,omitempty" jsonschema:"Drawer or dialog to close: preview, detail, settings, or all (default)"`
}

type UICloseDrawerOutput struct {
	Drawer         string `json:"drawer"`
	SyncedToWindow bool   `json:"syncedToWindow"`
}
