package service

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// ExclusionPickerRequest 描述打开受限本地排除项选择器的参数。
type ExclusionPickerRequest struct {
	RootPath       string
	Title          string
	InvalidMessage string
	Mode           string
}

// ExclusionPathPicker 打开限定根目录范围的本地排除项选择器，返回所选绝对路径列表。
type ExclusionPathPicker func(ctx context.Context, req ExclusionPickerRequest) ([]string, error)

// ServiceOption 配置 library 外观服务的可选依赖。
type ServiceOption func(*serviceConfig)

type serviceConfig struct {
	urls            assets.URLBuilder
	locale          func() i18n.Locale
	exclusionPicker ExclusionPathPicker
}

// WithMediaURLBuilder 注入媒体与缩略图 URL 构造器（Windows LocalServer 或默认 AssetServer）。
func WithMediaURLBuilder(urls assets.URLBuilder) ServiceOption {
	return func(cfg *serviceConfig) {
		cfg.urls = urls
	}
}

// WithLocaleProvider 注入当前生效语种读取器，用于本地化外观层返回的用户可见提示。
func WithLocaleProvider(locale func() i18n.Locale) ServiceOption {
	return func(cfg *serviceConfig) {
		cfg.locale = locale
	}
}

// WithExclusionPathPicker 注入按同步根目录受限的原生文件/文件夹选择器。
func WithExclusionPathPicker(picker ExclusionPathPicker) ServiceOption {
	return func(cfg *serviceConfig) {
		cfg.exclusionPicker = picker
	}
}

func resolveServiceConfig(opts ...ServiceOption) serviceConfig {
	var cfg serviceConfig
	for _, opt := range opts {
		if opt != nil {
			opt(&cfg)
		}
	}
	return cfg
}

// 解析 Source 的抓取元数据；空串或非法 JSON 一律返回 nil，解析失败不阻塞视图装配。
func parseSourceMetadata(metadataJSON string) *SourceMetadataDTO {
	if metadataJSON == "" {
		return nil
	}
	var metadata SourceMetadataDTO
	if err := json.Unmarshal([]byte(metadataJSON), &metadata); err != nil {
		return nil
	}
	return &metadata
}

// mapped 将领域切片逐项映射为视图切片，并保证结果非 nil——
// Wails/JSON 序列化要求空集合输出 [] 而非 null，这一语义在此统一收口。
func mapped[From any, To any](items []From, mapFn func(From) To) []To {
	result := make([]To, 0, len(items))
	for _, item := range items {
		result = append(result, mapFn(item))
	}
	return result
}

func nonNilStrings(items []string) []string {
	if items == nil {
		return []string{}
	}
	out := make([]string, len(items))
	copy(out, items)
	return out
}

func sourceToDTO(src core.Source) SourceDTO {
	return sourceToDTOWithURLs(src, assets.URLBuilder{})
}

func sourceToDTOWithURLs(src core.Source, urls assets.URLBuilder) SourceDTO {
	dto := SourceDTO{
		ID:          src.ID,
		ResourceID:  src.ResourceID,
		Type:        src.Type,
		Location:    src.Location,
		Available:   src.Available,
		IsPreferred: src.IsPreferred,
		OrderIndex:  src.OrderIndex,
		Metadata:    parseSourceMetadata(src.MetadataJSON),
		Width:       src.Width,
		Height:      src.Height,
		DurationMs:  src.DurationMs,
		CreatedAt:   src.CreatedAt,
		UpdatedAt:   src.UpdatedAt,
	}
	if src.Location != "" {
		if src.Type == storage.SourceTypeFile {
			dto.MediaURL = urls.SourceMediaURL(src.ID)
			kind := core.ResourceKindForFile(src.Location)
			if core.ThumbnailAllowed(kind, src.Location) {
				dto.ThumbnailURL = versionedThumbnailURL(urls.SourceThumbnailURL(src.ID), src.UpdatedAt)
			}
		} else if src.Type == storage.SourceTypeURL {
			kind := core.ResourceKindForSource(src)
			if kind == storage.ResourceKindImage {
				dto.MediaURL = urls.SourceMediaURL(src.ID)
			}
			if kind == storage.ResourceKindImage || kind == storage.ResourceKindVideo || kind == storage.ResourceKindAudio || kind == storage.ResourceKindWeb || core.URLPDFThumbnailAllowed(src) {
				dto.ThumbnailURL = versionedThumbnailURL(urls.SourceThumbnailURL(src.ID), src.UpdatedAt)
			}
		}
	}
	return dto
}

// versionedThumbnailURL 追加 updated_at 版本，使封面落库或上传后 <img> 重新加载。
func versionedThumbnailURL(url string, updatedAt int64) string {
	if url == "" || updatedAt <= 0 {
		return url
	}
	separator := "?"
	if strings.Contains(url, "?") {
		separator = "&"
	}
	return fmt.Sprintf("%s%sv=%d", url, separator, updatedAt)
}

// NewSourceAvailabilityEventDTO 把领域层的翻转事实映射为推送载荷；
// SizeBytes 只在首选文件 Source 翻转时透传。
func NewSourceAvailabilityEventDTO(change core.AvailabilityChange) SourceAvailabilityEventDTO {
	dto := SourceAvailabilityEventDTO{
		SourceID:   change.SourceID,
		ResourceID: change.ResourceID,
		Type:       change.Type,
		Available:  change.Available,
		ChangedAt:  change.ChangedAt,
	}
	if change.SizeBytes != nil {
		size := *change.SizeBytes
		dto.SizeBytes = &size
	}
	return dto
}

// 把领域层的探测结论映射为前端可见结论；两套取值必须逐项对应。
func sourceProbeOutcomeDTO(outcome core.ProbeOutcome) SourceProbeOutcome {
	switch outcome {
	case core.ProbeOutcomeAvailable:
		return SourceProbeOutcomeAvailable
	case core.ProbeOutcomeUnavailable:
		return SourceProbeOutcomeUnavailable
	default:
		return SourceProbeOutcomeInconclusive
	}
}

func tagToDTO(tag core.Tag) TagDTO {
	color := tag.Color
	if color == "" {
		// 库内标签缺颜色行时读出空串，而空串不在闭集词汇内：直接透传会让前端拿到
		// 一个既无底色也无文字色的 chip。归一到中性色是确定性的——随机兜底会让
		// 无色标签每读一次就跳一次色，反而破坏「同名标签恒定同色」。
		color = storage.TagColorGray
	}
	return TagDTO{
		ID:        tag.ID,
		Name:      tag.Name,
		CreatedAt: tag.CreatedAt,
		Color:     color,
		Protected: tag.Protected,
	}
}

// 将领域 Resource 视图映射为前端可见视图；首选入口由 SourceDTO.is_preferred 承载。
func resourceViewToDTO(view *core.ResourceView) *ResourceDTO {
	return resourceViewToDTOWithURLs(view, assets.URLBuilder{})
}

func resourceViewToDTOWithURLs(view *core.ResourceView, urls assets.URLBuilder) *ResourceDTO {
	dto := &ResourceDTO{
		ID:              view.Resource.ID,
		Title:           view.Resource.Title,
		Kind:            view.Kind,
		Manual:          view.Resource.Manual,
		IngestionOrigin: view.Resource.IngestionOrigin,
		Note:            view.Resource.Note,
		CreatedAt:       view.Resource.CreatedAt,
		UpdatedAt:       view.Resource.UpdatedAt,
	}
	if view.SizeBytes != nil {
		size := *view.SizeBytes
		dto.SizeBytes = &size
	}
	sources := mapped(view.Sources, func(src core.Source) SourceDTO {
		return sourceToDTOWithURLs(src, urls)
	})
	dto.Sources = sources
	dto.Tags = mapped(view.Tags, tagToDTO)
	return dto
}

func syncExclusionToDTO(e storage.SyncExclusionModel) SyncExclusionDTO {
	return SyncExclusionDTO{
		ID:        e.ID,
		FolderID:  e.FolderID,
		Kind:      e.Kind,
		Pattern:   e.Pattern,
		CreatedAt: e.CreatedAt,
	}
}

func syncFolderViewToDTO(view core.SyncFolderView) SyncFolderDTO {
	return SyncFolderDTO{
		ID:                  view.ID,
		RootPath:            view.RootPath,
		Enabled:             view.Enabled,
		Status:              view.Status,
		LastError:           view.LastError,
		LastSyncedAt:        view.LastSyncedAt,
		CreatedAt:           view.CreatedAt,
		SyncedCount:         view.SyncedCount,
		Exclusions:          mapped(view.Exclusions, syncExclusionToDTO),
		BreakerMissingCount: view.BreakerMissingCount,
		BreakerGeneration:   view.BreakerGeneration,
	}
}

func syncPrescanToDTO(res core.SyncPrescanResult) SyncPrescanResultDTO {
	return SyncPrescanResultDTO{
		RootPath:   res.RootPath,
		TotalFiles: res.TotalFiles,
		Subdirs: mapped(res.Subdirs, func(s core.SyncSubdirCount) SyncSubdirCountDTO {
			return SyncSubdirCountDTO{
				RelPath:   s.RelPath,
				Name:      s.Name,
				FileCount: s.FileCount,
			}
		}),
	}
}

func syncReconcileResultToDTO(res core.ReconcileResult) SyncReconcileResultDTO {
	return SyncReconcileResultDTO{
		AddedIDs:     nonNilStrings(res.AddedIDs),
		UpdatedIDs:   nonNilStrings(res.UpdatedIDs),
		RemovedIDs:   nonNilStrings(res.RemovedIDs),
		TrippedState: res.TrippedState,
	}
}

// NewSyncBatchEventDTO 将领域层的节流批量变更映射为前端事件载荷。
func NewSyncBatchEventDTO(ev core.SyncBatchEvent) SyncBatchEventDTO {
	return SyncBatchEventDTO{
		FolderID:   ev.FolderID,
		AddedIDs:   nonNilStrings(ev.AddedIDs),
		UpdatedIDs: nonNilStrings(ev.UpdatedIDs),
		RemovedIDs: nonNilStrings(ev.RemovedIDs),
		FullReload: ev.FullReload,
	}
}

// NewSyncFolderEventDTO 将领域层的目录状态与进度映射为前端事件载荷。
func NewSyncFolderEventDTO(ev core.SyncFolderEvent) SyncFolderEventDTO {
	return SyncFolderEventDTO{
		Folder:        syncFolderViewToDTO(ev.Folder),
		Syncing:       ev.Syncing,
		ProgressDone:  ev.ProgressDone,
		ProgressTotal: ev.ProgressTotal,
	}
}

func rssFeedViewToDTO(view core.RSSFeedView) RSSFeedDTO {
	color := view.TagColor
	if color == "" {
		color = storage.TagColorGray
	}
	lastError := ""
	if view.LastError != nil {
		lastError = *view.LastError
	}
	var lastPolledAt int64
	if view.LastPolledAt != nil {
		lastPolledAt = *view.LastPolledAt
	}
	return RSSFeedDTO{
		ID:                view.ID,
		FeedURL:           view.FeedURL,
		Title:             view.Title,
		SiteURL:           view.SiteURL,
		TagID:             view.TagID,
		TagName:           view.TagName,
		TagColor:          color,
		Enabled:           view.Enabled,
		PollIntervalSec:   view.PollIntervalSec,
		InitialLimit:      view.InitialLimit,
		Status:            view.Status,
		LastError:         lastError,
		ConsecutiveErrors: view.ConsecutiveErrors,
		LastPolledAt:      lastPolledAt,
		ItemCount:         view.ResourceCount,
		CreatedAt:         view.CreatedAt,
	}
}

func rssFeedPreviewToDTO(preview core.RSSFeedPreview) RSSFeedPreviewDTO {
	return RSSFeedPreviewDTO{
		FeedURL:          preview.FeedURL,
		Title:            preview.Title,
		SiteURL:          preview.SiteURL,
		ItemCount:        preview.ItemCount,
		SuggestedTagName: preview.SuggestedTagName,
		ExistingTag:      preview.ExistingTag,
		TagConflict:      preview.TagConflict,
	}
}

// NewRSSFeedEventDTO 将领域层的 RSS 订阅状态与抓取进度映射为前端事件载荷。
func NewRSSFeedEventDTO(ev core.RSSFeedEvent) RSSFeedEventDTO {
	return RSSFeedEventDTO{
		Feed:    rssFeedViewToDTO(ev.Feed),
		Syncing: ev.Syncing,
		Removed: ev.Removed,
	}
}

func toCooccurringTagDTO(n core.TagAggregate) CooccurringTagDTO {
	color := n.Color
	if color == "" {
		color = storage.TagColorGray
	}
	return CooccurringTagDTO{
		TagID:         n.TagID,
		Name:          n.Name,
		Color:         color,
		ResourceCount: n.ResourceCount,
	}
}

func topologyThumbnailURL(item core.ResourceTopologyItem, urls assets.URLBuilder) string {
	if item.PreferredSourceID == "" {
		return ""
	}
	if item.PreferredSourceType != storage.SourceTypeFile && item.PreferredSourceType != storage.SourceTypeURL {
		return ""
	}
	// 拓扑条目没有 location，无法判定文档白名单，文档在此不下发缩略图。
	if !core.ThumbnailAllowed(item.Kind, "") {
		return ""
	}
	return versionedThumbnailURL(urls.SourceThumbnailURL(item.PreferredSourceID), item.PreferredSourceUpdatedAt)
}
