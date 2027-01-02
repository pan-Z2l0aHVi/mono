package mcp

import (
	"context"
	"fmt"
	"net/url"
	"strings"
	"unicode"
	"unicode/utf8"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

const (
	defaultUIPreviewLimit    = 20
	maxUIPreviewLimit        = 50
	maxAIFilterLabelRunes    = 40
	maxAIFilterDescRunes     = 256
	maxAIFilterStateIDReturn = 50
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
				Settings:        defaultUISettingsState(),
				Drawer:          defaultUIDrawerState(),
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

		var viewState UIViewState
		appliedView := targetView
		if targetView == "auto" {
			if ui != nil {
				viewState = ui.GetViewState()
			}
			appliedView = resolveAutoTargetView(viewState, criteria, galleryCompat)
		}

		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		var aiResourceIDs []string
		if criteria.AIFilter != nil {
			aiResourceIDs = criteria.AIFilter.ResourceIDs
		}

		runSearch := func(forGallery bool, limit int) (core.SearchResourcesResult, error) {
			return lib.SearchResources(callCtx, core.SearchResourcesQuery{
				Query:                   criteria.Query,
				Tags:                    criteria.Tags,
				TagMatchMode:            criteria.TagMatchMode,
				ExcludeTags:             criteria.ExcludeTags,
				UntaggedOnly:            criteria.UntaggedOnly,
				Kind:                    criteria.Kind,
				Kinds:                   criteria.Kinds,
				Formats:                 criteria.Formats,
				SourceType:              storage.SourceType(criteria.SourceType),
				SourceTypePreferredOnly: forGallery,
				Origin:                  storage.IngestionOrigin(criteria.Origin),
				Origins:                 ingestionOriginsFromStrings(criteria.Origins),
				Available:               criteria.Available,
				GalleryOnly:             forGallery,
				ResourceIDs:             aiResourceIDs,
				PreserveResourceIDOrder: criteria.UseAIOrder,
				SortBy:                  criteria.SortBy,
				SortOrder:               criteria.SortOrder,
				Limit:                   limit,
				Offset:                  0,
				NoItems:                 limit == 0,
			})
		}

		var res core.SearchResourcesResult
		var err error
		if targetView == "auto" && criteria.AIFilter != nil {
			outsideMainViews := !viewState.StateSynced || (viewState.ActiveView != "library" && viewState.ActiveView != "gallery")
			if outsideMainViews && galleryCompat {
				// 活跃视图不在 library/gallery（如 map/other/未同步）时，仅当全部命中项均画廊可渲染且 >0 才进画廊。
				libRes, libErr := runSearch(false, previewLimit)
				if libErr != nil {
					return mapToolError[UIApplyFilterOutput](libErr, logf)
				}
				if libRes.Total > 0 {
					galRes, galErr := runSearch(true, previewLimit)
					if galErr != nil {
						return mapToolError[UIApplyFilterOutput](galErr, logf)
					}
					if galRes.Total == libRes.Total {
						appliedView = "gallery"
						res = galRes
					} else {
						appliedView = "library"
						res = libRes
					}
				} else {
					appliedView = "library"
					res = libRes
				}
			} else if appliedView == "gallery" {
				res, err = runSearch(true, previewLimit)
				if err != nil {
					return mapToolError[UIApplyFilterOutput](err, logf)
				}
				if res.Total == 0 {
					libRes, libErr := runSearch(false, previewLimit)
					if libErr != nil {
						return mapToolError[UIApplyFilterOutput](libErr, logf)
					}
					if libRes.Total > 0 {
						appliedView = "library"
						res = libRes
					}
				}
			} else {
				res, err = runSearch(false, previewLimit)
				if err != nil {
					return mapToolError[UIApplyFilterOutput](err, logf)
				}
			}
		} else {
			res, err = runSearch(appliedView == "gallery", previewLimit)
			if err != nil {
				return mapToolError[UIApplyFilterOutput](err, logf)
			}
		}

		galleryOnly := appliedView == "gallery"
		sourceTypeScope := "any"
		if galleryOnly {
			sourceTypeScope = "preferred"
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
				Origin:          criteria.Origin,
				Origins:         criteria.Origins,
				Available:       criteria.Available,
				AIFilter:        summarizeAIFilter(criteria.AIFilter),
				UseAIOrder:      criteria.UseAIOrder,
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

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name: "ui_navigate",
		Description: "Navigate the Interweave desktop UI to a main view ('library', 'gallery', 'map', 'extensions') or open the App Settings dialog directly to a tab ('general', 'appearance', 'library') and optional library subpage ('root', 'sync', 'rss', 'extension'). " +
			"Does not steal OS window focus.",
		Annotations: makeAnnotations("Navigate UI View", false, false, true, false),
	}, func(_ context.Context, _ *mcpSDK.CallToolRequest, in UINavigateInput) (*mcpSDK.CallToolResult, UINavigateOutput, error) {
		view := strings.ToLower(strings.TrimSpace(in.View))
		switch view {
		case "library", "gallery", "map", "extensions", "settings":
		default:
			return toolErrorResult("invalid_argument", "view must be 'library', 'gallery', 'map', 'extensions', or 'settings'", nil), UINavigateOutput{}, nil
		}

		settingsTab := strings.ToLower(strings.TrimSpace(in.SettingsTab))
		settingsSubPage := strings.ToLower(strings.TrimSpace(in.SettingsSubPage))
		extensionID := strings.TrimSpace(in.ExtensionID)
		if view != "settings" {
			if settingsTab != "" || settingsSubPage != "" || extensionID != "" {
				return toolErrorResult("invalid_argument", "settingsTab, settingsSubPage, and extensionId are only allowed when view is 'settings'", nil), UINavigateOutput{}, nil
			}
		} else {
			if settingsTab != "" && settingsTab != "general" && settingsTab != "appearance" && settingsTab != "library" {
				return toolErrorResult("invalid_argument", "settingsTab must be 'general', 'appearance', or 'library'", nil), UINavigateOutput{}, nil
			}
			if settingsSubPage != "" && settingsSubPage != "root" && settingsSubPage != "sync" && settingsSubPage != "rss" && settingsSubPage != "extension" {
				return toolErrorResult("invalid_argument", "settingsSubPage must be 'root', 'sync', 'rss', or 'extension'", nil), UINavigateOutput{}, nil
			}
			if settingsSubPage == "extension" {
				if extensionID == "" {
					return toolErrorResult("invalid_argument", "extensionId is required when settingsSubPage is 'extension'", nil), UINavigateOutput{}, nil
				}
				if settingsTab == "" {
					settingsTab = "library"
				} else if settingsTab != "library" {
					return toolErrorResult("invalid_argument", "settingsSubPage 'extension' requires settingsTab='library'", nil), UINavigateOutput{}, nil
				}
			} else if extensionID != "" {
				return toolErrorResult("invalid_argument", "extensionId is only allowed when settingsSubPage is 'extension'", nil), UINavigateOutput{}, nil
			}
			if settingsSubPage == "sync" || settingsSubPage == "rss" {
				if settingsTab == "" {
					settingsTab = "library"
				} else if settingsTab != "library" {
					return toolErrorResult("invalid_argument", "settingsSubPage 'sync' or 'rss' requires settingsTab='library'", nil), UINavigateOutput{}, nil
				}
			}
			if settingsTab == "" {
				settingsTab = "general"
			}
			if settingsSubPage == "" {
				settingsSubPage = "root"
			}
		}

		synced := false
		if ui != nil {
			synced = ui.Navigate(view, settingsTab, settingsSubPage, extensionID)
		}
		return nil, UINavigateOutput{
			View:            view,
			SettingsTab:     settingsTab,
			SettingsSubPage: settingsSubPage,
			ExtensionID:     extensionID,
			SyncedToWindow:  synced,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name: "ui_open_drawer",
		Description: "Open the resource preview or detail drawer in the Interweave desktop UI for a specific resourceId. " +
			"Does not steal main window focus; however, when drawer='preview' targets a web URL resource (surface='web_preview'), the desktop app opens its native WebPreview child window to match desktop behavior.",
		Annotations: makeAnnotations("Open Resource Drawer", false, false, true, false),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in UIOpenDrawerInput) (*mcpSDK.CallToolResult, UIOpenDrawerOutput, error) {
		drawer := strings.ToLower(strings.TrimSpace(in.Drawer))
		if drawer != "preview" && drawer != "detail" {
			return toolErrorResult("invalid_argument", "drawer must be 'preview' or 'detail'", nil), UIOpenDrawerOutput{}, nil
		}
		resourceID := strings.TrimSpace(in.ResourceID)
		if resourceID == "" {
			return toolErrorResult("invalid_argument", "resourceId is required", nil), UIOpenDrawerOutput{}, nil
		}
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		view, err := lib.GetResource(callCtx, resourceID)
		if err != nil {
			return mapToolError[UIOpenDrawerOutput](err, logf)
		}

		surface := "detail_drawer"
		if drawer == "preview" {
			if isWebPreviewResource(*view) {
				surface = "web_preview"
			} else {
				surface = "preview_drawer"
			}
		}

		synced := false
		if ui != nil {
			synced = ui.OpenDrawer(drawer, resourceID, surface)
		}
		return nil, UIOpenDrawerOutput{
			Drawer:         drawer,
			ResourceID:     resourceID,
			Surface:        surface,
			SyncedToWindow: synced,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "ui_close_drawer",
		Description: "Close an open resource preview drawer (including native WebPreview), resource detail drawer, app settings dialog, or all overlays in the Interweave desktop UI. Does not steal OS window focus.",
		Annotations: makeAnnotations("Close UI Drawer", false, false, true, false),
	}, func(_ context.Context, _ *mcpSDK.CallToolRequest, in UICloseDrawerInput) (*mcpSDK.CallToolResult, UICloseDrawerOutput, error) {
		drawer := strings.ToLower(strings.TrimSpace(in.Drawer))
		if drawer == "" {
			drawer = "all"
		}
		switch drawer {
		case "preview", "detail", "settings", "all":
		default:
			return toolErrorResult("invalid_argument", "drawer must be 'preview', 'detail', 'settings', or 'all'", nil), UICloseDrawerOutput{}, nil
		}

		synced := false
		if ui != nil {
			synced = ui.CloseDrawer(drawer)
		}
		return nil, UICloseDrawerOutput{
			Drawer:         drawer,
			SyncedToWindow: synced,
		}, nil
	})
}

func collapseInlineText(raw string) string {
	var b strings.Builder
	b.Grow(len(raw))
	lastSpace := false
	for _, r := range raw {
		if unicode.IsControl(r) || unicode.IsSpace(r) {
			if !lastSpace {
				b.WriteByte(' ')
				lastSpace = true
			}
			continue
		}
		b.WriteRune(r)
		lastSpace = false
	}
	return strings.TrimSpace(b.String())
}

func summarizeAIFilter(f *UIAIFilter) *UIAIFilterStateSummary {
	if f == nil || len(f.ResourceIDs) == 0 {
		return nil
	}
	limit := len(f.ResourceIDs)
	truncated := false
	if limit > maxAIFilterStateIDReturn {
		limit = maxAIFilterStateIDReturn
		truncated = true
	}
	ids := make([]string, limit)
	copy(ids, f.ResourceIDs[:limit])
	return &UIAIFilterStateSummary{
		Label:                f.Label,
		Description:          f.Description,
		ResourceIDCount:      len(f.ResourceIDs),
		ResourceIDs:          ids,
		ResourceIDsTruncated: truncated,
	}
}

func normalizeUIFilterCriteria(in UIApplyFilterInput) (UIFilterCriteria, string) {
	var rawResourceIDs []string
	var aiLabel, aiDesc string
	if in.AIFilter != nil {
		if len(in.AIFilter.ResourceIDs) == 0 {
			return UIFilterCriteria{}, "aiFilter.resourceIds must contain at least 1 resource ID"
		}
		rawResourceIDs = in.AIFilter.ResourceIDs
		aiLabel = collapseInlineText(in.AIFilter.Label)
		if utf8.RuneCountInString(aiLabel) > maxAIFilterLabelRunes {
			return UIFilterCriteria{}, fmt.Sprintf("aiFilter.label exceeds maximum of %d characters", maxAIFilterLabelRunes)
		}
		aiDesc = collapseInlineText(in.AIFilter.Description)
		if utf8.RuneCountInString(aiDesc) > maxAIFilterDescRunes {
			return UIFilterCriteria{}, fmt.Sprintf("aiFilter.description exceeds maximum of %d characters", maxAIFilterDescRunes)
		}
	}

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
		Origin:       storage.IngestionOrigin(in.Origin),
		Origins:      ingestionOriginsFromStrings(in.Origins),
		Available:    in.Available,
		ResourceIDs:  rawResourceIDs,
		SortBy:       in.SortBy,
		SortOrder:    in.SortOrder,
	})
	if err != nil {
		return UIFilterCriteria{}, err.Error()
	}

	var aiFilter *UIAIFilter
	useAIOrder := false
	if in.AIFilter != nil {
		aiFilter = &UIAIFilter{
			ResourceIDs: norm.ResourceIDs,
			Label:       aiLabel,
			Description: aiDesc,
		}
		if strings.TrimSpace(in.SortBy) == "" && strings.TrimSpace(in.SortOrder) == "" {
			useAIOrder = true
		}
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
		Origin:       string(norm.Origin),
		Origins:      ingestionOriginStrings(norm.Origins),
		Available:    norm.Available,
		AIFilter:     aiFilter,
		UseAIOrder:   useAIOrder,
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

// NormalizeOriginsPair 将视图状态中的单选 origin 与多选 origins 归一化为互洽对：
// 去重保序且过滤空项，始终返回非 nil slice；仅当恰有 1 项时回填 single origin。
func NormalizeOriginsPair(origin string, origins []string) (string, []string) {
	out := make([]string, 0, len(origins)+1)
	seen := make(map[string]struct{}, len(origins)+1)
	appendIfValid := func(raw string) {
		o := strings.ToLower(strings.TrimSpace(raw))
		if o == "" {
			return
		}
		if _, dup := seen[o]; dup {
			return
		}
		seen[o] = struct{}{}
		out = append(out, o)
	}
	appendIfValid(origin)
	for _, item := range origins {
		appendIfValid(item)
	}
	single := ""
	if len(out) == 1 {
		single = out[0]
	}
	return single, out
}

func ingestionOriginsFromStrings(raw []string) []storage.IngestionOrigin {
	if len(raw) == 0 {
		return nil
	}
	out := make([]storage.IngestionOrigin, len(raw))
	for i, item := range raw {
		out[i] = storage.IngestionOrigin(item)
	}
	return out
}

func ingestionOriginStrings(raw []storage.IngestionOrigin) []string {
	out := make([]string, len(raw))
	for i, item := range raw {
		out[i] = string(item)
	}
	return out
}

func emptyUILibraryFilterState() UILibraryFilterState {
	return UILibraryFilterState{
		Tags:         []string{},
		TagMatchMode: "and",
		ExcludeTags:  []string{},
		Kinds:        []string{},
		Formats:      []string{},
		Origins:      []string{},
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
		Origins:      []string{},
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
	st.Library.Origin, st.Library.Origins = NormalizeOriginsPair(st.Library.Origin, st.Library.Origins)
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
	st.Gallery.Origin, st.Gallery.Origins = NormalizeOriginsPair(st.Gallery.Origin, st.Gallery.Origins)
	if st.Gallery.TagMatchMode == "" {
		st.Gallery.TagMatchMode = "and"
	}
	if st.Gallery.SortBy == "" {
		st.Gallery.SortBy = "created_at"
	}
	if st.Gallery.SortOrder == "" {
		st.Gallery.SortOrder = "desc"
	}
	st.Library.AIFilterView = summarizeAIFilter(st.Library.AIFilter)
	if st.Library.AIFilterView == nil {
		st.Library.UseAIOrder = false
	}
	st.Gallery.AIFilterView = summarizeAIFilter(st.Gallery.AIFilter)
	if st.Gallery.AIFilterView == nil {
		st.Gallery.UseAIOrder = false
	}
	if st.Settings.Tab == "" {
		st.Settings.Tab = "general"
	}
	if st.Settings.LibrarySubPage == "" {
		st.Settings.LibrarySubPage = "root"
	}
	if st.Drawer.Kind == "" {
		st.Drawer.Kind = "none"
	}
	if st.Drawer.Kind == "none" {
		st.Drawer.ResourceID = ""
	}
	return st
}

func defaultUISettingsState() UISettingsState {
	return UISettingsState{
		Open:           false,
		Tab:            "general",
		LibrarySubPage: "root",
	}
}

func defaultUIDrawerState() UIDrawerState {
	return UIDrawerState{
		Kind: "none",
	}
}

// isWebPreviewResource 与前端 resolveWebPreviewTarget 保持同构：
// 首选来源为 http/https URL 且资源类型非 image/video/audio/archive 时走原生 WebPreview 窗口。
func isWebPreviewResource(res core.ResourceView) bool {
	var preferred *core.Source
	for i := range res.Sources {
		if res.Sources[i].IsPreferred {
			preferred = &res.Sources[i]
			break
		}
	}
	if preferred == nil && len(res.Sources) > 0 {
		preferred = &res.Sources[0]
	}
	if preferred == nil || preferred.Type != storage.SourceTypeURL {
		return false
	}
	loc := strings.TrimSpace(preferred.Location)
	if loc == "" {
		return false
	}
	switch res.Kind {
	case storage.ResourceKindImage, storage.ResourceKindVideo, storage.ResourceKindAudio, storage.ResourceKindArchive:
		return false
	}
	parsed, err := url.Parse(loc)
	if err != nil {
		return false
	}
	scheme := strings.ToLower(parsed.Scheme)
	return scheme == "http" || scheme == "https"
}
