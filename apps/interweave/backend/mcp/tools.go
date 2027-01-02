package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/rss"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

const (
	toolCallTimeout        = 10 * time.Second
	longToolCallTimeout    = 30 * time.Second
	maxNotePreviewRunes    = 200
	maxDetailNoteBytes     = 32 << 10 // 32 KiB
	maxLocationMatchResult = 100
	maxBatchCreateItems    = 100
	maxBatchResourceIDs    = 200
	maxBatchTagNames       = 50
	maxBatchExclusionPaths = 200
	maxBatchRestoreItems   = 100
)

type toolErrorPayload struct {
	Code    string         `json:"code"`
	Message string         `json:"message"`
	Details map[string]any `json:"details,omitempty"`
}

func boolPtr(v bool) *bool { return &v }

// makeAnnotations 显式声明 MCP ToolAnnotations 四元组，绝不依赖客户端默认值。
func makeAnnotations(title string, readOnly, destructive, idempotent, openWorld bool) *mcpSDK.ToolAnnotations {
	return &mcpSDK.ToolAnnotations{
		Title:           title,
		ReadOnlyHint:    readOnly,
		DestructiveHint: boolPtr(destructive),
		IdempotentHint:  idempotent,
		OpenWorldHint:   boolPtr(openWorld),
	}
}

func readOnlyAnnotations(title string) *mcpSDK.ToolAnnotations {
	return makeAnnotations(title, true, false, true, false)
}

func registerLibraryReadTools(srv *mcpSDK.Server, lib LibraryReader, logf func(format string, args ...any)) {
	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_search_resources",
		Description: "Search and filter resources in the local Interweave library with pagination. Returns lightweight summaries; call library_get_resource for full sources and notes.",
		Annotations: readOnlyAnnotations("Search Library Resources"),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in SearchResourcesInput) (*mcpSDK.CallToolResult, SearchResourcesOutput, error) {
		if in.Limit < 0 || in.Limit > 100 {
			return toolErrorResult("invalid_argument", "limit must be between 0 and 100", nil), SearchResourcesOutput{}, nil
		}
		if in.Offset < 0 {
			return toolErrorResult("invalid_argument", "offset must be >= 0", nil), SearchResourcesOutput{}, nil
		}
		var resourceIDs []string
		if len(in.ResourceIDs) > 0 {
			resourceIDs = dedupeTrimmedStrings(in.ResourceIDs)
			if len(resourceIDs) > maxBatchResourceIDs {
				return toolErrorResult("limit_exceeded", "resourceIds exceeded maximum limit of 200 items", map[string]any{
					"limit":    maxBatchResourceIDs,
					"provided": len(resourceIDs),
				}), SearchResourcesOutput{}, nil
			}
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		res, err := lib.SearchResources(callCtx, core.SearchResourcesQuery{
			Query:        in.Query,
			Tags:         in.Tags,
			TagMatchMode: in.TagMatchMode,
			ExcludeTags:  in.ExcludeTags,
			UntaggedOnly: in.UntaggedOnly,
			Kind:         in.Kind,
			Kinds:        in.Kinds,
			Formats:      in.Formats,
			SourceType:   storage.SourceType(strings.TrimSpace(in.SourceType)),
			Origin:       storage.IngestionOrigin(strings.TrimSpace(in.Origin)),
			Origins:      ingestionOriginsFromStrings(in.Origins),
			ExtensionID:  strings.TrimSpace(in.ExtensionID),
			Available:    in.Available,
			ResourceIDs:  resourceIDs,
			SortBy:       in.SortBy,
			SortOrder:    in.SortOrder,
			Limit:        in.Limit,
			Offset:       in.Offset,
		})
		if err != nil {
			return mapToolError[SearchResourcesOutput](err, logf)
		}

		items := make([]ResourceSummaryDTO, len(res.Items))
		for i, v := range res.Items {
			items[i] = toResourceSummaryDTO(v)
		}
		hasMore := in.Offset+len(items) < res.Total
		return nil, SearchResourcesOutput{Items: items, Total: res.Total, HasMore: hasMore}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_get_resource",
		Description: "Get full metadata, sources, and semantic tags of a single resource by ID. Does not read external file or webpage contents.",
		Annotations: readOnlyAnnotations("Get Resource Detail"),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in GetResourceInput) (*mcpSDK.CallToolResult, ResourceDetailDTO, error) {
		if strings.TrimSpace(in.ID) == "" {
			return toolErrorResult("invalid_argument", "id is required", nil), ResourceDetailDTO{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		view, err := lib.GetResource(callCtx, strings.TrimSpace(in.ID))
		if err != nil {
			return mapToolError[ResourceDetailDTO](err, logf)
		}
		return nil, toResourceDetailDTO(*view), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_get_resources_by_ids",
		Description: "Batch-fetch full metadata, sources, and semantic tags for up to 200 resources by ID in a single call. Preserves input order and reports any unknown IDs in missingIds.",
		Annotations: readOnlyAnnotations("Get Resources by IDs"),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in GetResourcesByIDsInput) (*mcpSDK.CallToolResult, GetResourcesByIDsOutput, error) {
		ids := dedupeTrimmedStrings(in.IDs)
		if len(ids) == 0 {
			return toolErrorResult("invalid_argument", "ids must contain at least one non-empty resource ID", nil), GetResourcesByIDsOutput{}, nil
		}
		if len(ids) > maxBatchResourceIDs {
			return toolErrorResult("limit_exceeded", "ids exceeded maximum limit of 200 items", map[string]any{
				"limit":    maxBatchResourceIDs,
				"provided": len(ids),
			}), GetResourcesByIDsOutput{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		views, err := lib.GetResourcesByIDs(callCtx, ids)
		if err != nil {
			return mapToolError[GetResourcesByIDsOutput](err, logf)
		}
		found := make(map[string]core.ResourceView, len(views))
		for _, v := range views {
			found[v.Resource.ID] = v
		}
		items := make([]ResourceDetailDTO, 0, len(views))
		missing := make([]string, 0)
		for _, id := range ids {
			if v, ok := found[id]; ok {
				items = append(items, toResourceDetailDTO(v))
			} else {
				missing = append(missing, id)
			}
		}
		return nil, GetResourcesByIDsOutput{
			Items:      items,
			MissingIDs: missing,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_get_bridge_resources",
		Description: "Get resources that share two semantic tags (a bridge edge in the semantic map), with pagination.",
		Annotations: readOnlyAnnotations("Get Bridge Resources"),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in GetBridgeResourcesInput) (*mcpSDK.CallToolResult, GetBridgeResourcesOutput, error) {
		tagAID := strings.TrimSpace(in.TagAID)
		tagBID := strings.TrimSpace(in.TagBID)
		if tagAID == "" || tagBID == "" {
			return toolErrorResult("invalid_argument", "tagAId and tagBId are required", nil), GetBridgeResourcesOutput{}, nil
		}
		if in.Limit < 0 || in.Limit > 100 {
			return toolErrorResult("invalid_argument", "limit must be between 0 and 100", nil), GetBridgeResourcesOutput{}, nil
		}
		if in.Offset < 0 {
			return toolErrorResult("invalid_argument", "offset must be >= 0", nil), GetBridgeResourcesOutput{}, nil
		}
		limit := in.Limit
		if limit == 0 {
			limit = 50
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		res, err := lib.GetBridgeResources(callCtx, tagAID, tagBID, limit, in.Offset)
		if err != nil {
			return mapToolError[GetBridgeResourcesOutput](err, logf)
		}
		items := make([]ResourceSummaryDTO, len(res.Resources))
		for i, v := range res.Resources {
			items[i] = toResourceSummaryDTO(v)
		}
		return nil, GetBridgeResourcesOutput{
			TagAID:     res.TagA.ID,
			TagBID:     res.TagB.ID,
			TotalCount: res.Total,
			Items:      items,
			HasMore:    res.HasMore,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_find_resources_by_location",
		Description: "Find existing resources matching an exact local file path or http/https URL using Interweave's cross-platform normalization.",
		Annotations: readOnlyAnnotations("Find Resources by Location"),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in FindByLocationInput) (*mcpSDK.CallToolResult, FindByLocationOutput, error) {
		srcType := storage.SourceType(strings.TrimSpace(in.SourceType))
		if srcType != storage.SourceTypeFile && srcType != storage.SourceTypeURL {
			return toolErrorResult("invalid_argument", "sourceType must be 'file' or 'url'", nil), FindByLocationOutput{}, nil
		}
		if strings.TrimSpace(in.Location) == "" {
			return toolErrorResult("invalid_argument", "location is required", nil), FindByLocationOutput{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		matches, err := lib.FindResourceLocationMatches(callCtx, in.Location, srcType)
		if err != nil {
			return mapToolError[FindByLocationOutput](err, logf)
		}
		truncated := false
		if len(matches) > maxLocationMatchResult {
			truncated = true
			matches = matches[:maxLocationMatchResult]
		}
		out := make([]LocationMatchDTO, len(matches))
		for i, m := range matches {
			loc := m.Location
			if srcType == storage.SourceTypeURL {
				loc = redactURLUserinfo(loc)
			}
			out[i] = LocationMatchDTO{
				ResourceID: m.ResourceID,
				Title:      m.Title,
				Location:   loc,
			}
		}
		return nil, FindByLocationOutput{Matches: out, Truncated: truncated}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_list_tags",
		Description: "List semantic tags with associated resource counts, ordered by usage descending, with optional prefix filter and pagination.",
		Annotations: readOnlyAnnotations("List Semantic Tags"),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in ListTagsInput) (*mcpSDK.CallToolResult, ListTagsOutput, error) {
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		hasCountFilter := in.MinResourceCount != nil || in.MaxResourceCount != nil
		if !hasCountFilter {
			res, err := lib.ListTags(callCtx, core.ListTagsQuery{
				Prefix: in.Prefix,
				Limit:  in.Limit,
				Offset: in.Offset,
			})
			if err != nil {
				return mapToolError[ListTagsOutput](err, logf)
			}
			items := make([]TagWithCountDTO, len(res.Items))
			for i, item := range res.Items {
				items[i] = TagWithCountDTO{
					ID:            item.Tag.ID,
					Name:          item.Tag.Name,
					Color:         string(item.Tag.Color),
					Protected:     item.Tag.Protected,
					ResourceCount: item.ResourceCount,
					IsOrphan:      item.ResourceCount == 0,
					CreatedAt:     item.Tag.CreatedAt,
				}
			}
			return nil, ListTagsOutput{Items: items, Total: res.Total}, nil
		}

		var filtered []TagWithCountDTO
		offset := 0
		for {
			res, err := lib.ListTags(callCtx, core.ListTagsQuery{
				Prefix: in.Prefix,
				Limit:  100,
				Offset: offset,
			})
			if err != nil {
				return mapToolError[ListTagsOutput](err, logf)
			}
			for _, item := range res.Items {
				if in.MinResourceCount != nil && item.ResourceCount < *in.MinResourceCount {
					continue
				}
				if in.MaxResourceCount != nil && item.ResourceCount > *in.MaxResourceCount {
					continue
				}
				filtered = append(filtered, TagWithCountDTO{
					ID:            item.Tag.ID,
					Name:          item.Tag.Name,
					Color:         string(item.Tag.Color),
					Protected:     item.Tag.Protected,
					ResourceCount: item.ResourceCount,
					IsOrphan:      item.ResourceCount == 0,
					CreatedAt:     item.Tag.CreatedAt,
				})
			}
			offset += len(res.Items)
			if len(res.Items) == 0 || offset >= res.Total {
				break
			}
		}
		total := len(filtered)
		start := min(max(in.Offset, 0), len(filtered))
		limit := in.Limit
		if limit <= 0 {
			limit = 50
		} else if limit > 100 {
			limit = 100
		}
		end := min(start+limit, len(filtered))
		page := filtered[start:end]
		if page == nil {
			page = []TagWithCountDTO{}
		}
		return nil, ListTagsOutput{Items: page, Total: total}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_suggest_tags",
		Description: "Suggest existing semantic tags matching an optional query substring to help reuse existing tags.",
		Annotations: readOnlyAnnotations("Suggest Semantic Tags"),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in SuggestTagsInput) (*mcpSDK.CallToolResult, SuggestTagsOutput, error) {
		limit := in.Limit
		if limit < 0 {
			return toolErrorResult("invalid_argument", "limit must be >= 0", nil), SuggestTagsOutput{}, nil
		}
		if limit == 0 {
			limit = 10
		}
		if limit > 50 {
			limit = 50
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		tags, err := lib.SuggestTags(callCtx, in.Query, limit)
		if err != nil {
			return mapToolError[SuggestTagsOutput](err, logf)
		}
		items := make([]TagDTO, len(tags))
		for i, t := range tags {
			items[i] = TagDTO{
				ID:        t.ID,
				Name:      t.Name,
				Color:     string(t.Color),
				Protected: t.Protected,
				CreatedAt: t.CreatedAt,
			}
		}
		return nil, SuggestTagsOutput{Items: items}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_get_global_map",
		Description: "Get a bounded global semantic tag co-occurrence graph (nodes, edges, and unconnected resource count). Guarantees zero dangling edges.",
		Annotations: readOnlyAnnotations("Get Global Semantic Map"),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in GetGlobalMapInput) (*mcpSDK.CallToolResult, GetGlobalMapOutput, error) {
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		gm, err := lib.GetGlobalMapBounded(callCtx, core.GlobalMapOptions{
			MaxNodes: in.MaxNodes,
			MaxEdges: in.MaxEdges,
		})
		if err != nil {
			return mapToolError[GetGlobalMapOutput](err, logf)
		}
		nodes := make([]MapNodeDTO, len(gm.TagNodes))
		for i, n := range gm.TagNodes {
			nodes[i] = MapNodeDTO{
				TagID:         n.TagID,
				Name:          n.Name,
				ResourceCount: n.ResourceCount,
			}
		}
		edges := make([]MapEdgeDTO, len(gm.TagEdges))
		for i, e := range gm.TagEdges {
			edges[i] = MapEdgeDTO{
				SourceTagID: e.SourceTagID,
				TargetTagID: e.TargetTagID,
				Weight:      e.Weight,
			}
		}
		return nil, GetGlobalMapOutput{
			TagNodes:           nodes,
			TagEdges:           edges,
			UnconnectedCount:   gm.UnconnectedCount,
			TotalResourceCount: gm.TotalResourceCount,
			Truncated:          gm.Truncated,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "library_get_local_map",
		Description: "Get a bounded local neighborhood graph around a single semantic tag, including co-occurring tags and associated resource summaries.",
		Annotations: readOnlyAnnotations("Get Local Semantic Map"),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in GetLocalMapInput) (*mcpSDK.CallToolResult, GetLocalMapOutput, error) {
		if strings.TrimSpace(in.TagID) == "" {
			return toolErrorResult("invalid_argument", "tagId is required", nil), GetLocalMapOutput{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		lm, err := lib.GetLocalMapBounded(callCtx, strings.TrimSpace(in.TagID), core.LocalMapOptions{
			MaxNodes:     in.MaxNodes,
			MaxResources: in.MaxResources,
		})
		if err != nil {
			return mapToolError[GetLocalMapOutput](err, logf)
		}
		resources := make([]ResourceSummaryDTO, len(lm.Resources))
		for i, v := range lm.Resources {
			resources[i] = toResourceSummaryDTO(v)
		}
		cooccurring := make([]MapNodeDTO, len(lm.CooccurringTags))
		for i, n := range lm.CooccurringTags {
			cooccurring[i] = MapNodeDTO{
				TagID:         n.TagID,
				Name:          n.Name,
				ResourceCount: n.ResourceCount,
			}
		}
		return nil, GetLocalMapOutput{
			FocusedTag: TagDTO{
				ID:        lm.FocusedTag.ID,
				Name:      lm.FocusedTag.Name,
				Color:     string(lm.FocusedTag.Color),
				Protected: lm.FocusedTag.Protected,
				CreatedAt: lm.FocusedTag.CreatedAt,
			},
			Resources:       resources,
			CooccurringTags: cooccurring,
			Truncated:       lm.Truncated,
		}, nil
	})
}

func toResourceSummaryDTO(view core.ResourceView) ResourceSummaryDTO {
	tags := make([]string, len(view.Tags))
	for i, t := range view.Tags {
		tags[i] = t.Name
	}
	prefType := ""
	prefLoc := ""
	avail := false
	for _, s := range view.Sources {
		if s.Available {
			avail = true
		}
		if s.IsPreferred {
			prefType = string(s.Type)
			prefLoc = s.Location
			if s.Type == storage.SourceTypeURL {
				prefLoc = redactURLUserinfo(prefLoc)
			}
		}
	}
	return ResourceSummaryDTO{
		ID:                  view.Resource.ID,
		Title:               view.Resource.Title,
		NotePreview:         truncateRunes(view.Resource.Note, maxNotePreviewRunes),
		Kind:                string(view.Kind),
		SourceCount:         len(view.Sources),
		PreferredSourceType: prefType,
		PreferredLocation:   prefLoc,
		IngestionOrigin:     string(view.Resource.IngestionOrigin),
		Available:           avail,
		Tags:                tags,
		CreatedAt:           view.Resource.CreatedAt,
		UpdatedAt:           view.Resource.UpdatedAt,
	}
}

func toResourceDetailDTO(view core.ResourceView) ResourceDetailDTO {
	sources := make([]SourceDTO, len(view.Sources))
	preferredID := ""
	for i, s := range view.Sources {
		loc := s.Location
		if s.Type == storage.SourceTypeURL {
			loc = redactURLUserinfo(loc)
		}
		if s.IsPreferred {
			preferredID = s.ID
		}
		sources[i] = SourceDTO{
			ID:          s.ID,
			Type:        string(s.Type),
			Location:    loc,
			Available:   s.Available,
			IsPreferred: s.IsPreferred,
			OrderIndex:  s.OrderIndex,
			CreatedAt:   s.CreatedAt,
			UpdatedAt:   s.UpdatedAt,
		}
	}
	tags := make([]TagDTO, len(view.Tags))
	for i, t := range view.Tags {
		tags[i] = TagDTO{
			ID:        t.ID,
			Name:      t.Name,
			Color:     string(t.Color),
			Protected: t.Protected,
			CreatedAt: t.CreatedAt,
		}
	}
	note, truncated := truncateUTF8Bytes(view.Resource.Note, maxDetailNoteBytes)
	return ResourceDetailDTO{
		ID:                view.Resource.ID,
		Title:             view.Resource.Title,
		Note:              note,
		NoteTruncated:     truncated,
		Kind:              string(view.Kind),
		IngestionOrigin:   string(view.Resource.IngestionOrigin),
		PreferredSourceID: preferredID,
		SizeBytes:         view.SizeBytes,
		Sources:           sources,
		Tags:              tags,
		CreatedAt:         view.Resource.CreatedAt,
		UpdatedAt:         view.Resource.UpdatedAt,
	}
}

func truncateRunes(s string, maxRunes int) string {
	if utf8.RuneCountInString(s) <= maxRunes {
		return s
	}
	runes := []rune(s)
	return string(runes[:maxRunes]) + "…"
}

func truncateUTF8Bytes(s string, maxBytes int) (string, bool) {
	if len(s) <= maxBytes {
		return s, false
	}
	end := maxBytes
	for end > 0 && !utf8.RuneStart(s[end]) {
		end--
	}
	return s[:end], true
}

// redactURLUserinfo 剥离 URL 中可能嵌入的 user:pass@ 凭据，防止通过 MCP 泄露。
func redactURLUserinfo(raw string) string {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.User == nil {
		return raw
	}
	parsed.User = nil
	return parsed.String()
}

// redactLocationIfURL 对 http/https URL 剥离 userinfo，本地路径原样返回。
func redactLocationIfURL(raw string) string {
	lower := strings.ToLower(strings.TrimSpace(raw))
	if strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://") {
		return redactURLUserinfo(raw)
	}
	return raw
}

// classifyDomainError 统一将领域与运行时错误映射为 MCP 协议错误码与脱敏文案，
// 供单条 Tool（mapToolError）与批量失败项（classifyBatchFailedItem）共享同一真源。
func classifyDomainError(err error, logf func(format string, args ...any), logLabel string) (string, string) {
	if err == nil {
		return "internal_error", "internal error"
	}
	switch {
	case errors.Is(err, core.ErrResourceNotFound),
		errors.Is(err, core.ErrTagNotFound),
		errors.Is(err, core.ErrSourceNotFound),
		errors.Is(err, core.ErrSourceNotFoundOnResource),
		errors.Is(err, core.ErrSyncFolderNotFound),
		errors.Is(err, core.ErrSyncExclusionNotFound),
		errors.Is(err, core.ErrRSSFeedNotFound):
		return "not_found", err.Error()
	case errors.Is(err, core.ErrProtectedTag):
		return "forbidden", err.Error()
	case errors.Is(err, core.ErrSourceLocationDrifted),
		errors.Is(err, core.ErrDuplicateSourceOnResource),
		errors.Is(err, core.ErrSyncRecoveryGenerationStale),
		errors.Is(err, core.ErrRSSFeedExists),
		errors.Is(err, core.ErrRSSTagConflict):
		return "conflict", err.Error()
	case errors.Is(err, core.ErrCannotRemoveOnlySource),
		errors.Is(err, core.ErrSyncRootIsFilesystemRoot),
		errors.Is(err, core.ErrSyncRootOverlapsExisting),
		errors.Is(err, core.ErrSyncRootOverlapsInternalDir),
		errors.Is(err, remote.ErrSSRFBlocked):
		return "constraint_violation", err.Error()
	case errors.Is(err, core.ErrInvalidQuery),
		errors.Is(err, core.ErrResourceTitleEmpty),
		errors.Is(err, core.ErrConflictingTagParams),
		errors.Is(err, core.ErrFileNotServable),
		errors.Is(err, core.ErrEmptySourceLocation),
		errors.Is(err, core.ErrOnlyURLSourceRefreshable),
		errors.Is(err, core.ErrSyncRootInvalid),
		errors.Is(err, core.ErrSyncExclusionOutsideRoot),
		errors.Is(err, core.ErrSyncExclusionPatternEmpty),
		errors.Is(err, core.ErrRSSFeedInvalid),
		errors.Is(err, rss.ErrFeedTooLarge):
		return "invalid_argument", err.Error()
	case errors.Is(err, context.DeadlineExceeded), errors.Is(err, context.Canceled):
		return "timeout", "request timed out or was cancelled"
	case isSQLiteBusyError(err):
		return "overloaded", "database is temporarily busy; retry shortly"
	default:
		msg := err.Error()
		if strings.Contains(msg, "invalid file path:") ||
			strings.Contains(msg, "invalid URL:") ||
			strings.Contains(msg, "invalid tag name:") ||
			strings.Contains(msg, "unsupported source type:") {
			return "invalid_argument", msg
		}
		if logf != nil {
			logf("interweave: %s internal error: %v", logLabel, err)
		}
		return "internal_error", "internal error"
	}
}

// classifyBatchFailedItem 复用 classifyDomainError 分类批量创建单条错误，并对内部错误统一脱敏。
func classifyBatchFailedItem(f core.BatchFailedItem, logf func(format string, args ...any)) (string, string) {
	return classifyDomainError(f.Err, logf, "mcp batch item")
}

func mapToolError[Out any](err error, logf func(format string, args ...any)) (*mcpSDK.CallToolResult, Out, error) {
	var zero Out
	var tagInUseErr *core.TagInUseError
	if errors.As(err, &tagInUseErr) {
		return toolErrorResult("conflict", "tag is still referenced by resources", map[string]any{
			"tagId":         tagInUseErr.TagID,
			"resourceCount": tagInUseErr.ResourceCount,
		}), zero, nil
	}
	var tagNameConflictErr *core.TagNameConflictError
	if errors.As(err, &tagNameConflictErr) {
		return toolErrorResult("conflict", "tag name already exists", map[string]any{
			"existingTagId": tagNameConflictErr.ExistingTagID,
			"name":          tagNameConflictErr.Name,
		}), zero, nil
	}
	var conflictErr *core.LocationConflictError
	if errors.As(err, &conflictErr) {
		return toolErrorResult("conflict", "location already exists on another resource", map[string]any{
			"existingResourceId": conflictErr.ExistingResourceID,
			"location":           redactLocationIfURL(conflictErr.Location),
		}), zero, nil
	}

	code, msg := classifyDomainError(err, logf, "mcp tool")
	return toolErrorResult(code, msg, nil), zero, nil
}

func isSQLiteBusyError(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToUpper(err.Error())
	return strings.Contains(msg, "SQLITE_BUSY") || strings.Contains(msg, "DATABASE IS LOCKED")
}

func toolErrorResult(code string, message string, details map[string]any) *mcpSDK.CallToolResult {
	encoded, _ := json.Marshal(toolErrorPayload{Code: code, Message: message, Details: details})
	return &mcpSDK.CallToolResult{
		IsError: true,
		Content: []mcpSDK.Content{
			&mcpSDK.TextContent{Text: string(encoded)},
		},
	}
}

func dedupeTrimmedStrings(raw []string) []string {
	out := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))
	for _, item := range raw {
		trimmed := strings.TrimSpace(item)
		if trimmed == "" {
			continue
		}
		if _, dup := seen[trimmed]; dup {
			continue
		}
		seen[trimmed] = struct{}{}
		out = append(out, trimmed)
	}
	return out
}
