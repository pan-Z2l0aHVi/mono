package main

import (
	"context"
	"errors"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions"
	coreLibrary "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

// coreExtensionLibraryAdapter 将 core.Library 的 9 个扩展方法适配到 extensions.HostLibraryAPI 窄接口。
type coreExtensionLibraryAdapter struct {
	lib *coreLibrary.Library
}

var _ extensions.HostLibraryAPI = coreExtensionLibraryAdapter{}

func (a coreExtensionLibraryAdapter) ProbeURLForExtension(ctx context.Context, targetURL string, budget time.Duration) (extensions.HostProbeResult, error) {
	if a.lib == nil {
		return extensions.HostProbeResult{URL: targetURL}, errors.New("library is not initialized")
	}
	// core.ExtensionProbeResult.outcome 为未导出字段，此处仅回传探测可达性。
	if _, err := a.lib.ProbeURLForExtension(ctx, targetURL, budget); err != nil {
		return extensions.HostProbeResult{URL: targetURL, Reachable: false}, err
	}
	return extensions.HostProbeResult{URL: targetURL, Reachable: true}, nil
}

func (a coreExtensionLibraryAdapter) UpsertExtensionURLResource(ctx context.Context, in extensions.HostUpsertInput) (extensions.HostUpsertOutcome, error) {
	if a.lib == nil {
		return extensions.HostUpsertOutcome{}, errors.New("library is not initialized")
	}
	out, err := a.lib.UpsertExtensionURLResource(ctx, coreLibrary.ExtensionUpsertInput{
		ExtensionID: in.ExtensionID,
		ScopeID:     in.ScopeID,
		TargetURL:   in.URL,
		Title:       in.Title,
		Note:        in.Description,
		Tags:        in.Tags,
	})
	if err != nil {
		return extensions.HostUpsertOutcome{}, err
	}
	return extensions.HostUpsertOutcome{
		ResourceID: out.ResourceID,
		Created:    out.Created,
		Updated:    out.Updated,
	}, nil
}

func (a coreExtensionLibraryAdapter) ProtectTagForExtension(ctx context.Context, extensionID, scopeID, rawTagName string) (extensions.HostTag, error) {
	if a.lib == nil {
		return extensions.HostTag{}, errors.New("library is not initialized")
	}
	tag, err := a.lib.ProtectTagForExtension(ctx, extensionID, scopeID, rawTagName)
	if err != nil {
		return extensions.HostTag{}, err
	}
	return extensions.HostTag{
		ID:   tag.ID,
		Name: tag.Name,
	}, nil
}

func (a coreExtensionLibraryAdapter) UnprotectTagsForExtensionScope(ctx context.Context, extensionID, scopeID string) error {
	if a.lib == nil {
		return errors.New("library is not initialized")
	}
	return a.lib.UnprotectTagsForExtensionScope(ctx, extensionID, scopeID)
}

func (a coreExtensionLibraryAdapter) UnprotectAllTagsForExtension(ctx context.Context, extensionID string) error {
	if a.lib == nil {
		return errors.New("library is not initialized")
	}
	return a.lib.UnprotectAllTagsForExtension(ctx, extensionID)
}

func (a coreExtensionLibraryAdapter) ReconcileExtensionProtectedTags(ctx context.Context, extensionID string, activeScopes []string) (int, error) {
	if a.lib == nil {
		return 0, errors.New("library is not initialized")
	}
	return a.lib.ReconcileExtensionProtectedTags(ctx, extensionID, activeScopes)
}

func (a coreExtensionLibraryAdapter) DeleteExtensionScopeResources(ctx context.Context, extensionID, scopeID string, removeUnedited bool) ([]string, error) {
	if a.lib == nil {
		return nil, errors.New("library is not initialized")
	}
	return a.lib.DeleteExtensionScopeResources(ctx, extensionID, scopeID, removeUnedited)
}

func (a coreExtensionLibraryAdapter) SearchExtensionResources(ctx context.Context, extensionID string, query extensions.HostSearchQuery) (extensions.HostSearchResult, error) {
	if a.lib == nil {
		return extensions.HostSearchResult{}, errors.New("library is not initialized")
	}
	res, err := a.lib.SearchResources(ctx, coreLibrary.SearchResourcesQuery{
		Query:       query.Query,
		ExtensionID: extensionID,
		Limit:       query.Limit,
		Offset:      query.Offset,
	})
	if err != nil {
		return extensions.HostSearchResult{}, err
	}
	items := make([]extensions.HostSearchResultItem, 0, len(res.Items))
	for _, rv := range res.Items {
		urlVal := ""
		for _, src := range rv.Sources {
			if src.IsPreferred && src.Type == storage.SourceTypeURL {
				urlVal = src.Location
				break
			}
		}
		if urlVal == "" {
			for _, src := range rv.Sources {
				if src.Type == storage.SourceTypeURL {
					urlVal = src.Location
					break
				}
			}
		}
		items = append(items, extensions.HostSearchResultItem{
			ID:      rv.Resource.ID,
			ScopeID: query.ScopeID,
			URL:     urlVal,
			Title:   rv.Resource.Title,
		})
	}
	return extensions.HostSearchResult{
		Items: items,
		Total: res.Total,
	}, nil
}

func (a coreExtensionLibraryAdapter) EmitExtensionBatchApplied(scopeID string, addedIDs, updatedIDs, removedIDs []string) {
	if a.lib == nil {
		return
	}
	a.lib.EmitExtensionBatchApplied(scopeID, addedIDs, updatedIDs, removedIDs)
}

// remoteExtensionNetAdapter 将 remote.ExtensionFetcher 适配到 extensions.HostNetFetcher 窄接口。
type remoteExtensionNetAdapter struct {
	fetcher *remote.ExtensionFetcher
}

var _ extensions.HostNetFetcher = remoteExtensionNetAdapter{}

func (a remoteExtensionNetAdapter) Fetch(ctx context.Context, req extensions.HostFetchRequest) (extensions.HostFetchResponse, error) {
	if a.fetcher == nil {
		return extensions.HostFetchResponse{}, errors.New("extension net fetcher is not initialized")
	}
	timeoutMs := 0
	if req.Timeout > 0 {
		timeoutMs = int(req.Timeout / time.Millisecond)
		if timeoutMs == 0 {
			timeoutMs = 1
		}
	}
	// remote.ExtensionFetcher 仅允许 GET/HEAD，不转发 req.Body。
	resp, err := a.fetcher.Fetch(ctx, remote.ExtensionFetchRequest{
		Method:    req.Method,
		URL:       req.URL,
		Headers:   req.Headers,
		TimeoutMs: timeoutMs,
	})
	if err != nil {
		return extensions.HostFetchResponse{}, err
	}
	return extensions.HostFetchResponse{
		StatusCode: resp.StatusCode,
		Headers:    resp.Headers,
		Body:       string(resp.Body),
		FinalURL:   resp.FinalURL,
		Truncated:  resp.Truncated,
	}, nil
}

// groupScopesByExtension 将受影响的作用域按 ExtensionID 分组并去重 ScopeID。
func groupScopesByExtension(scopes []storage.ExtensionResourceScopeModel) map[string][]string {
	if len(scopes) == 0 {
		return nil
	}
	grouped := make(map[string][]string)
	seen := make(map[string]map[string]struct{})
	for _, sc := range scopes {
		if sc.ExtensionID == "" {
			continue
		}
		if _, ok := seen[sc.ExtensionID]; !ok {
			seen[sc.ExtensionID] = make(map[string]struct{})
		}
		if _, dup := seen[sc.ExtensionID][sc.ScopeID]; dup {
			continue
		}
		seen[sc.ExtensionID][sc.ScopeID] = struct{}{}
		grouped[sc.ExtensionID] = append(grouped[sc.ExtensionID], sc.ScopeID)
	}
	return grouped
}
