package mcp

import (
	"context"
	"fmt"
	"strings"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

const (
	defaultUIPreviewLimit = 20
	maxUIPreviewLimit     = 50
)

func registerUITools(
	srv *mcpSDK.Server,
	lib LibraryReader,
	ui UIViewController,
	logf func(format string, args ...any),
) {
	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name: "ui_get_view_state",
		Description: "Read the current Interweave desktop UI view and active filter state snapshot (ephemeral in-memory state; does not modify UI or open a window). " +
			"Returns windowAvailable, stateSynced, activeView, and current library/gallery filters.",
		Annotations: readOnlyAnnotations("Get UI View State"),
	}, func(_ context.Context, _ *mcpSDK.CallToolRequest, _ UIGetViewStateInput) (*mcpSDK.CallToolResult, UIGetViewStateOutput, error) {
		if ui == nil {
			return nil, UIGetViewStateOutput{
				WindowAvailable: false,
				StateSynced:     false,
				ActiveView:      "other",
				Library:         emptyUILibraryFilterState(),
				Gallery:         emptyUIGalleryFilterState(),
			}, nil
		}
		st := normalizeUIViewState(ui.GetViewState())
		return nil, UIGetViewStateOutput(st), nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name: "ui_apply_filter",
		Description: "Apply filter and sort criteria to the Interweave desktop UI (Library or Gallery) and return the exact matched total plus top-N preview items. " +
			"Replaces all filter criteria in the target view (supports multi-select kinds in Library; in Gallery, omitting kind/kinds resets the media kind tab to 'all' and only a single media kind is accepted). " +
			"When appliedView is 'gallery', gallery renderable-media constraints (galleryOnly=true) and preferred-source sourceType semantics (sourceTypeScope='preferred') are automatically applied; " +
			"in 'library', sourceType matches any source (sourceTypeScope='any'). " +
			"Does not steal OS window focus; if no window is open or ready, returns syncedToWindow=false while still returning query results.",
		Annotations: makeAnnotations("Apply UI Filter", false, false, true, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in UIApplyFilterInput) (*mcpSDK.CallToolResult, UIApplyFilterOutput, error) {
		targetView := strings.ToLower(strings.TrimSpace(in.TargetView))
		if targetView == "" {
			targetView = "auto"
		}
		if targetView != "auto" && targetView != "library" && targetView != "gallery" {
			return toolErrorResult("invalid_argument", "targetView must be 'auto', 'library', or 'gallery'", nil), UIApplyFilterOutput{}, nil
		}

		previewLimit := defaultUIPreviewLimit
		if in.PreviewLimit != nil {
			if *in.PreviewLimit < 0 || *in.PreviewLimit > maxUIPreviewLimit {
				return toolErrorResult("invalid_argument", "previewLimit must be between 0 and 50", nil), UIApplyFilterOutput{}, nil
			}
			previewLimit = *in.PreviewLimit
		}

		criteria, errMsg := normalizeUIFilterCriteria(in)
		if errMsg != "" {
			return toolErrorResult("invalid_argument", errMsg, nil), UIApplyFilterOutput{}, nil
		}

		galleryCompat, incompatibleReasonReason := checkGalleryCompatibility(criteria)
		if targetView == "gallery" && !galleryCompat {
			return toolErrorResult(
				"invalid_argument",
				fmt.Sprintf("criteria incompatible with gallery view (%s); use targetView='library' instead", incompatibleReasonReason),
				nil,
			), UIApplyFilterOutput{}, nil
		}

		appliedView := targetView
		if targetView == "auto" {
			var viewState UIViewState
			if ui != nil {
				viewState = ui.GetViewState()
			}
			appliedView = resolveAutoTargetView(viewState, criteria, galleryCompat)
		}

		galleryOnly := appliedView == "gallery"
		sourceTypeScope := "any"
		if galleryOnly {
			sourceTypeScope = "preferred"
		}

		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		res, err := lib.SearchResources(callCtx, core.SearchResourcesQuery{
			Query:                   criteria.Query,
			Tags:                    criteria.Tags,
			TagMatchMode:            criteria.TagMatchMode,
			ExcludeTags:             criteria.ExcludeTags,
			UntaggedOnly:            criteria.UntaggedOnly,
			Kind:                    criteria.Kind,
			Kinds:                   criteria.Kinds,
			Formats:                 criteria.Formats,
			SourceType:              storage.SourceType(criteria.SourceType),
			SourceTypePreferredOnly: galleryOnly,
			Available:               criteria.Available,
			GalleryOnly:             galleryOnly,
			SortBy:                  criteria.SortBy,
			SortOrder:               criteria.SortOrder,
			Limit:                   previewLimit,
			Offset:                  0,
			NoItems:                 previewLimit == 0,
		})
		if err != nil {
			return mapToolError[UIApplyFilterOutput](err, logf)
		}

		items := make([]ResourceSummaryDTO, len(res.Items))
		for i, v := range res.Items {
			items[i] = toResourceSummaryDTO(v)
		}

		synced := false
		if ui != nil {
			synced = ui.ApplyFilter(appliedView, criteria)
		}

		return nil, UIApplyFilterOutput{
			AppliedView:    appliedView,
			SyncedToWindow: synced,
			AppliedCriteria: UIAppliedCriteriaDTO{
				Query:           criteria.Query,
				Tags:            criteria.Tags,
				TagMatchMode:    criteria.TagMatchMode,
				ExcludeTags:     criteria.ExcludeTags,
				UntaggedOnly:    criteria.UntaggedOnly,
				Kind:            criteria.Kind,
				Kinds:           criteria.Kinds,
				Formats:         criteria.Formats,
				SourceType:      criteria.SourceType,
				SourceTypeScope: sourceTypeScope,
				Available:       criteria.Available,
				GalleryOnly:     galleryOnly,
				SortBy:          criteria.SortBy,
				SortOrder:       criteria.SortOrder,
			},
			MatchedTotal: res.Total,
			Items:        items,
			HasMore:      len(items) < res.Total,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name: "ui_clear_filter",
		Description: "Clear active filter criteria in the Interweave desktop UI. " +
			"targetView='current' (default) clears only the active library or gallery view when synced, or clears both library and gallery when on map/other or unsynced. " +
			"resetKind (default false) only affects gallery and also resets the media kind tab to 'all' when true. " +
			"When syncedToWindow is false (no window open or not yet synced), clearedViews is returned as an empty array [].",
		Annotations: makeAnnotations("Clear UI Filter", false, false, true, false),
	}, func(_ context.Context, _ *mcpSDK.CallToolRequest, in UIClearFilterInput) (*mcpSDK.CallToolResult, UIClearFilterOutput, error) {
		targetView := strings.ToLower(strings.TrimSpace(in.TargetView))
		if targetView == "" {
			targetView = "current"
		}
		if targetView != "current" && targetView != "library" && targetView != "gallery" && targetView != "all" {
			return toolErrorResult("invalid_argument", "targetView must be 'current', 'library', 'gallery', or 'all'", nil), UIClearFilterOutput{}, nil
		}

		if ui == nil {
			return nil, UIClearFilterOutput{
				ClearedViews:   []string{},
				SyncedToWindow: false,
			}, nil
		}

		resolved := targetView
		if targetView == "current" {
			st := ui.GetViewState()
			if st.StateSynced && (st.ActiveView == "library" || st.ActiveView == "gallery") {
				resolved = st.ActiveView
			} else {
				resolved = "all"
			}
		}

		synced := ui.ClearFilter(resolved, in.ResetKind)
		if !synced {
			return nil, UIClearFilterOutput{
				ClearedViews:   []string{},
				SyncedToWindow: false,
			}, nil
		}

		cleared := []string{resolved}
		if resolved == "all" {
			cleared = []string{"library", "gallery"}
		}
		return nil, UIClearFilterOutput{
			ClearedViews:   cleared,
			SyncedToWindow: true,
		}, nil
	})
}

func normalizeUIFilterCriteria(in UIApplyFilterInput) (UIFilterCriteria, string) {
	norm, err := core.NormalizeSearchQuery(core.SearchResourcesQuery{
		Query:        in.Query,
		Tags:         in.Tags,
		TagMatchMode: in.TagMatchMode,
		ExcludeTags:  in.ExcludeTags,
		UntaggedOnly: in.UntaggedOnly,
		Kind:         in.Kind,
		Kinds:        in.Kinds,
		Formats:      in.Formats,
		SourceType:   storage.SourceType(in.SourceType),
		Available:    in.Available,
		SortBy:       in.SortBy,
		SortOrder:    in.SortOrder,
	})
	if err != nil {
		return UIFilterCriteria{}, err.Error()
	}
	return UIFilterCriteria{
		Query:        norm.Query,
		Tags:         norm.Tags,
		TagMatchMode: norm.TagMatchMode,
		ExcludeTags:  norm.ExcludeTags,
		UntaggedOnly: norm.UntaggedOnly,
		Kind:         norm.Kind,
		Kinds:        norm.Kinds,
		Formats:      norm.Formats,
		SourceType:   string(norm.SourceType),
		Available:    norm.Available,
		SortBy:       norm.SortBy,
		SortOrder:    norm.SortOrder,
	}, ""
}

func checkGalleryCompatibility(c UIFilterCriteria) (bool, string) {
	if c.Available != nil && !*c.Available {
		return false, "available=false is not supported in gallery"
	}
	if len(c.Kinds) > 1 {
		return false, "multiple kinds are not supported in gallery"
	}
	effectiveKind := c.Kind
	if len(c.Kinds) == 1 {
		effectiveKind = c.Kinds[0]
	}
	if effectiveKind != "" && effectiveKind != "image" && effectiveKind != "video" && effectiveKind != "audio" {
		return false, fmt.Sprintf("kind=%q is not a gallery media kind (image, video, audio)", effectiveKind)
	}
	return true, ""
}

func resolveAutoTargetView(viewState UIViewState, c UIFilterCriteria, galleryCompat bool) string {
	if viewState.StateSynced && viewState.ActiveView == "gallery" && galleryCompat {
		return "gallery"
	}
	if viewState.StateSynced && viewState.ActiveView == "library" {
		return "library"
	}
	if len(c.Kinds) == 1 && galleryCompat {
		return "gallery"
	}
	return "library"
}

// NormalizeKindsPair 将视图状态中的单选 kind 与多选 kinds 归一化为互洽对：
// 去重保序且过滤空项，始终返回非 nil slice；仅当恰有 1 项时回填 single kind。
func NormalizeKindsPair(kind string, kinds []string) (string, []string) {
	out := make([]string, 0, len(kinds)+1)
	seen := make(map[string]struct{}, len(kinds)+1)
	appendIfValid := func(raw string) {
		k := strings.ToLower(strings.TrimSpace(raw))
		if k == "" {
			return
		}
		if _, dup := seen[k]; dup {
			return
		}
		seen[k] = struct{}{}
		out = append(out, k)
	}
	appendIfValid(kind)
	for _, item := range kinds {
		appendIfValid(item)
	}
	single := ""
	if len(out) == 1 {
		single = out[0]
	}
	return single, out
}

func emptyUILibraryFilterState() UILibraryFilterState {
	return UILibraryFilterState{
		Tags:         []string{},
		TagMatchMode: "and",
		ExcludeTags:  []string{},
		Kinds:        []string{},
		Formats:      []string{},
		SortBy:       "created_at",
		SortOrder:    "desc",
	}
}

func emptyUIGalleryFilterState() UIGalleryFilterState {
	return UIGalleryFilterState{
		Tags:         []string{},
		TagMatchMode: "and",
		ExcludeTags:  []string{},
		Formats:      []string{},
		SortBy:       "created_at",
		SortOrder:    "desc",
	}
}

func normalizeUIViewState(st UIViewState) UIViewState {
	if st.ActiveView == "" {
		st.ActiveView = "other"
	}
	if st.Library.Tags == nil {
		st.Library.Tags = []string{}
	}
	if st.Library.ExcludeTags == nil {
		st.Library.ExcludeTags = []string{}
	}
	st.Library.Kind, st.Library.Kinds = NormalizeKindsPair(st.Library.Kind, st.Library.Kinds)
	if st.Library.Formats == nil {
		st.Library.Formats = []string{}
	}
	if st.Library.TagMatchMode == "" {
		st.Library.TagMatchMode = "and"
	}
	if st.Library.SortBy == "" {
		st.Library.SortBy = "created_at"
	}
	if st.Library.SortOrder == "" {
		st.Library.SortOrder = "desc"
	}
	if st.Gallery.Tags == nil {
		st.Gallery.Tags = []string{}
	}
	if st.Gallery.ExcludeTags == nil {
		st.Gallery.ExcludeTags = []string{}
	}
	if st.Gallery.Formats == nil {
		st.Gallery.Formats = []string{}
	}
	if st.Gallery.TagMatchMode == "" {
		st.Gallery.TagMatchMode = "and"
	}
	if st.Gallery.SortBy == "" {
		st.Gallery.SortBy = "created_at"
	}
	if st.Gallery.SortOrder == "" {
		st.Gallery.SortOrder = "desc"
	}
	return st
}
