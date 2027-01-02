package core

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/id"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

const (
	// ProtectedTagOwnerExtension 表示受保护标签归属于扩展作用域。
	ProtectedTagOwnerExtension = "extension"
	// ProtectedTagOwnerSystem 表示受保护标签归属于系统内建能力。
	ProtectedTagOwnerSystem = "system"
)

// ExtensionProbeResult 是单条扩展 URL 锁外探测的封装结果。
type ExtensionProbeResult struct {
	outcome probeOutcome
}

// ExtensionUpsertInput 描述扩展单条 URL 资源的幂等写入输入。
type ExtensionUpsertInput struct {
	ExtensionID    string
	ScopeID        string
	TargetURL      string
	Title          string
	Note           string
	Tags           []string
	FallbackWidth  int
	FallbackHeight int
	FallbackDurMs  int64
	Probe          ExtensionProbeResult
	SkipNotify     bool
}

// ExtensionUpsertOutcome 汇报单条扩展 URL 写入事务的结果。
type ExtensionUpsertOutcome struct {
	ResourceID string
	SourceID   string
	Created    bool
	Updated    bool
}

// ProbeURLForExtension 显式使用 SSRF 安全 Fetcher 对单条扩展 URL 执行限时探测。
func (s *Library) ProbeURLForExtension(
	ctx context.Context,
	targetURL string,
	budget time.Duration,
) (ExtensionProbeResult, error) {
	fetcher := s.safeFetcher
	if fetcher == nil {
		fetcher = remote.NewSSRFSafeFetcher(8 * time.Second)
	}
	if budget <= 0 {
		budget = 5 * time.Second
	}
	out, err := s.ingest.probe(ctx, targetURL, storage.SourceTypeURL, fetcher, budget)
	if err != nil {
		return ExtensionProbeResult{}, err
	}
	return ExtensionProbeResult{outcome: out}, nil
}

// UpsertExtensionURLResource 在单事务内为扩展幂等写入或复用 URL 资源。
// URL 已存在时复用首个既有 Source，登记作用域并幂等补打标签，不覆盖原标题、笔记与来源归属。
func (s *Library) UpsertExtensionURLResource(ctx context.Context, in ExtensionUpsertInput) (ExtensionUpsertOutcome, error) {
	extID := strings.TrimSpace(in.ExtensionID)
	if extID == "" {
		return ExtensionUpsertOutcome{}, fmt.Errorf("extensionId is required")
	}
	scopeID := strings.TrimSpace(in.ScopeID)
	if scopeID == "" {
		return ExtensionUpsertOutcome{}, fmt.Errorf("scopeId is required")
	}
	normURL, err := s.ingest.normalizeInput(in.TargetURL, storage.SourceTypeURL)
	if err != nil {
		return ExtensionUpsertOutcome{}, err
	}
	stdTags, err := normalizeTagNames(in.Tags)
	if err != nil {
		return ExtensionUpsertOutcome{}, err
	}

	now := time.Now().UnixMilli()
	var outcome ExtensionUpsertOutcome

	err = s.db.WithTx(ctx, func(tx *sql.Tx) error {
		existingSources, err := s.sources.ListSourcesByLocations(ctx, tx, storage.SourceTypeURL, []string{normURL})
		if err != nil {
			return err
		}

		if len(existingSources) > 0 {
			src := existingSources[0]
			if err := s.extStore.InsertScopeOrIgnore(ctx, tx, storage.ExtensionResourceScopeModel{
				ExtensionID: extID,
				ScopeID:     scopeID,
				SourceID:    src.ID,
				ResourceID:  src.ResourceID,
				CreatedAt:   now,
			}); err != nil {
				return err
			}
			for idx, stdName := range stdTags {
				tag, err := resolveOrCreateTag(ctx, tx, s.tags, stdName, now)
				if err != nil {
					return err
				}
				if err := s.taggings.Insert(ctx, tx, storage.TaggingModel{
					ResourceID: src.ResourceID,
					TagID:      tag.ID,
					CreatedAt:  now + int64(idx),
				}); err != nil {
					return err
				}
			}
			outcome = ExtensionUpsertOutcome{
				ResourceID: src.ResourceID,
				SourceID:   src.ID,
				Updated:    true,
			}
			return nil
		}

		title := strings.TrimSpace(in.Title)
		if title == "" {
			title = strings.TrimSpace(in.Probe.outcome.defaultTitle)
		}
		if title == "" {
			title = normURL
		}

		resID := id.NewID()
		srcID := id.NewID()
		if err := s.resources.Insert(ctx, tx, storage.ResourceModel{
			ID:        resID,
			Title:     title,
			Note:      in.Note,
			CreatedAt: now,
			UpdatedAt: now,
		}); err != nil {
			return err
		}
		if err := s.sources.Insert(ctx, tx, storage.SourceModel{
			ID:           srcID,
			ResourceID:   resID,
			Type:         storage.SourceTypeURL,
			Location:     normURL,
			Available:    in.Probe.outcome.available(),
			IsPreferred:  true,
			OrderIndex:   0,
			MetadataJSON: in.Probe.outcome.metadataJSON,
			CreatedAt:    now,
			UpdatedAt:    now,
		}); err != nil {
			return err
		}

		mediaW := in.Probe.outcome.media.Width
		mediaH := in.Probe.outcome.media.Height
		mediaDur := in.Probe.outcome.media.DurationMs
		if mediaW <= 0 && in.FallbackWidth > 0 {
			mediaW = in.FallbackWidth
		}
		if mediaH <= 0 && in.FallbackHeight > 0 {
			mediaH = in.FallbackHeight
		}
		if mediaDur <= 0 && in.FallbackDurMs > 0 {
			mediaDur = in.FallbackDurMs
		}
		if mediaW > 0 || mediaH > 0 || mediaDur > 0 {
			if err := s.sources.UpsertMediaMeta(ctx, tx, srcID, mediaW, mediaH, mediaDur, now); err != nil {
				return err
			}
		}

		if err := s.extStore.InsertOriginOrIgnore(ctx, tx, storage.ExtensionResourceOriginModel{
			ResourceID:  resID,
			ExtensionID: extID,
			UserEdited:  false,
			CreatedAt:   now,
		}); err != nil {
			return err
		}
		if err := s.extStore.InsertScopeOrIgnore(ctx, tx, storage.ExtensionResourceScopeModel{
			ExtensionID: extID,
			ScopeID:     scopeID,
			SourceID:    srcID,
			ResourceID:  resID,
			CreatedAt:   now,
		}); err != nil {
			return err
		}

		for idx, stdName := range stdTags {
			tag, err := resolveOrCreateTag(ctx, tx, s.tags, stdName, now)
			if err != nil {
				return err
			}
			if err := s.taggings.Insert(ctx, tx, storage.TaggingModel{
				ResourceID: resID,
				TagID:      tag.ID,
				CreatedAt:  now + int64(idx),
			}); err != nil {
				return err
			}
		}

		outcome = ExtensionUpsertOutcome{
			ResourceID: resID,
			SourceID:   srcID,
			Created:    true,
		}
		return nil
	})
	if err != nil {
		return ExtensionUpsertOutcome{}, err
	}

	if outcome.Created && len(in.Probe.outcome.artwork) > 0 {
		s.ingest.saveURLArtwork(ctx, outcome.SourceID, normURL, in.Probe.outcome.artwork)
	}
	if outcome.Created {
		s.resyncIndex()
	}
	if !in.SkipNotify {
		if outcome.Created {
			s.EmitExtensionBatchApplied(scopeID, []string{outcome.ResourceID}, nil, nil)
		} else if outcome.Updated {
			s.EmitExtensionBatchApplied(scopeID, nil, []string{outcome.ResourceID}, nil)
		}
		changeScope := LibraryChangeScopeResources
		if len(stdTags) > 0 {
			changeScope = LibraryChangeScopeAll
		}
		s.NotifyExtensionLibraryChanged(changeScope, []string{outcome.ResourceID})
	}
	return outcome, nil
}

// ProtectTagForExtension 为指定扩展作用域幂等锁定受保护标签；若已被其他归属者占用则返回 ErrProtectedTag。
func (s *Library) ProtectTagForExtension(ctx context.Context, extensionID, scopeID, rawTagName string) (Tag, error) {
	extID := strings.TrimSpace(extensionID)
	if extID == "" {
		return Tag{}, fmt.Errorf("extensionId is required")
	}
	scope := strings.TrimSpace(scopeID)
	if scope == "" {
		return Tag{}, fmt.Errorf("scopeId is required")
	}
	stdName, err := normalize.TagName(rawTagName)
	if err != nil {
		return Tag{}, fmt.Errorf("invalid tag name: %w", err)
	}

	now := time.Now().UnixMilli()
	var tag Tag
	var changed bool
	err = s.db.WithTx(ctx, func(tx *sql.Tx) error {
		stored, err := resolveOrCreateTag(ctx, tx, s.tags, stdName, now)
		if err != nil {
			return err
		}
		prot, exists, err := s.tags.GetProtection(ctx, tx, stored.ID)
		if err != nil {
			return err
		}
		if exists {
			if prot.OwnerKind == ProtectedTagOwnerExtension && prot.OwnerID == extID && prot.OwnerScope == scope {
				stored.Protected = true
				tag = stored
				return nil
			}
			return ErrProtectedTag
		}
		if err := s.tags.Protect(ctx, tx, storage.ProtectedTagModel{
			TagID:      stored.ID,
			OwnerKind:  ProtectedTagOwnerExtension,
			OwnerID:    extID,
			OwnerScope: scope,
			CreatedAt:  now,
		}); err != nil {
			if strings.Contains(err.Error(), "UNIQUE") || strings.Contains(err.Error(), "PRIMARY KEY") {
				return ErrProtectedTag
			}
			return err
		}
		changed = true
		stored.Protected = true
		tag = stored
		return nil
	})
	if err != nil {
		return Tag{}, err
	}
	if changed {
		s.NotifyExtensionLibraryChanged(LibraryChangeScopeTags, nil)
	}
	return tag, nil
}

// UnprotectTagsForExtensionScope 解除指定扩展作用域下的受保护标签并清理孤儿标签。
func (s *Library) UnprotectTagsForExtensionScope(ctx context.Context, extensionID, scopeID string) error {
	extID := strings.TrimSpace(extensionID)
	if extID == "" {
		return fmt.Errorf("extensionId is required")
	}
	scope := strings.TrimSpace(scopeID)
	if scope == "" {
		return fmt.Errorf("scopeId is required")
	}
	var changed bool
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		entries, err := s.tags.ListProtectedByOwner(ctx, tx, ProtectedTagOwnerExtension, extID)
		if err != nil {
			return err
		}
		hasMatch := false
		for _, entry := range entries {
			if entry.OwnerScope == scope {
				hasMatch = true
				break
			}
		}
		if err := s.tags.UnprotectByOwnerScope(ctx, tx, ProtectedTagOwnerExtension, extID, scope); err != nil {
			return err
		}
		pruned, err := s.tags.PruneOrphans(ctx, tx)
		if err != nil {
			return err
		}
		changed = hasMatch || pruned > 0
		return nil
	})
	if err != nil {
		return err
	}
	if changed {
		s.NotifyExtensionLibraryChanged(LibraryChangeScopeTags, nil)
	}
	return nil
}

// UnprotectAllTagsForExtension 解除指定扩展名下的全部受保护标签并清理孤儿标签。
func (s *Library) UnprotectAllTagsForExtension(ctx context.Context, extensionID string) error {
	extID := strings.TrimSpace(extensionID)
	if extID == "" {
		return fmt.Errorf("extensionId is required")
	}
	var changed bool
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		entries, err := s.tags.ListProtectedByOwner(ctx, tx, ProtectedTagOwnerExtension, extID)
		if err != nil {
			return err
		}
		if err := s.tags.UnprotectByOwner(ctx, tx, ProtectedTagOwnerExtension, extID); err != nil {
			return err
		}
		pruned, err := s.tags.PruneOrphans(ctx, tx)
		if err != nil {
			return err
		}
		changed = len(entries) > 0 || pruned > 0
		return nil
	})
	if err != nil {
		return err
	}
	if changed {
		s.NotifyExtensionLibraryChanged(LibraryChangeScopeTags, nil)
	}
	return nil
}

// ReconcileExtensionProtectedTags 按 activeScopes 对账扩展受保护标签，解除不在活跃集合内的作用域保护并清理孤儿标签。
func (s *Library) ReconcileExtensionProtectedTags(ctx context.Context, extensionID string, activeScopes []string) (int, error) {
	extID := strings.TrimSpace(extensionID)
	if extID == "" {
		return 0, fmt.Errorf("extensionId is required")
	}
	activeSet := make(map[string]struct{}, len(activeScopes))
	for _, raw := range activeScopes {
		if sc := strings.TrimSpace(raw); sc != "" {
			activeSet[sc] = struct{}{}
		}
	}

	var unprotectedCount int
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		entries, err := s.tags.ListProtectedByOwner(ctx, tx, ProtectedTagOwnerExtension, extID)
		if err != nil {
			return err
		}
		staleScopes := make(map[string]struct{})
		for _, entry := range entries {
			if _, ok := activeSet[entry.OwnerScope]; !ok {
				staleScopes[entry.OwnerScope] = struct{}{}
				unprotectedCount++
			}
		}
		for staleScope := range staleScopes {
			if err := s.tags.UnprotectByOwnerScope(ctx, tx, ProtectedTagOwnerExtension, extID, staleScope); err != nil {
				return err
			}
		}
		if unprotectedCount > 0 {
			if _, err := s.tags.PruneOrphans(ctx, tx); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	if unprotectedCount > 0 {
		s.NotifyExtensionLibraryChanged(LibraryChangeScopeTags, nil)
	}
	return unprotectedCount, nil
}

// DeleteExtensionScopeResources 单事务内按需删除该作用域独占且未编辑的资源、解除作用域关联与受保护标签，并清理孤儿标签。
func (s *Library) DeleteExtensionScopeResources(ctx context.Context, extensionID, scopeID string, removeUnedited bool) ([]string, error) {
	extID := strings.TrimSpace(extensionID)
	if extID == "" {
		return nil, fmt.Errorf("extensionId is required")
	}
	scope := strings.TrimSpace(scopeID)
	if scope == "" {
		return nil, fmt.Errorf("scopeId is required")
	}

	var removedResourceIDs []string
	var removedSourceIDs []string

	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		if removeUnedited {
			deletable, err := s.extStore.ListUneditedDeletableByScope(ctx, tx, extID, scope)
			if err != nil {
				return err
			}
			if len(deletable) > 0 {
				sourcesByRes, err := s.sources.ListByResources(ctx, tx, deletable)
				if err != nil {
					return err
				}
				for _, rid := range deletable {
					for _, src := range sourcesByRes[rid] {
						removedSourceIDs = append(removedSourceIDs, src.ID)
					}
					if err := s.resources.Delete(ctx, tx, rid); err != nil && !errors.Is(err, storage.ErrResourceNotFound) {
						return err
					}
					removedResourceIDs = append(removedResourceIDs, rid)
				}
			}
		}

		if err := s.extStore.DeleteScopesByExtensionScope(ctx, tx, extID, scope); err != nil {
			return err
		}
		if err := s.tags.UnprotectByOwnerScope(ctx, tx, ProtectedTagOwnerExtension, extID, scope); err != nil {
			return err
		}
		_, err := s.tags.PruneOrphans(ctx, tx)
		return err
	})
	if err != nil {
		return nil, err
	}

	if len(removedSourceIDs) > 0 {
		s.invalidateSourceThumbnails(removedSourceIDs...)
		s.invalidateSourceRemoteImages(removedSourceIDs...)
		for _, sid := range removedSourceIDs {
			s.clearMediaProbeState(sid)
		}
	}
	s.resyncIndex()
	if len(removedResourceIDs) > 0 {
		s.EmitExtensionBatchApplied(scope, nil, nil, removedResourceIDs)
	}
	s.NotifyExtensionLibraryChanged(LibraryChangeScopeAll, removedResourceIDs)
	return removedResourceIDs, nil
}

// EmitExtensionBatchApplied 复用同步增量批量事件通道，通知前端按 ID 增量拉取变更资源。
func (s *Library) EmitExtensionBatchApplied(scopeID string, addedIDs, updatedIDs, removedIDs []string) {
	if len(addedIDs) == 0 && len(updatedIDs) == 0 && len(removedIDs) == 0 {
		return
	}
	s.emitSyncBatch(SyncBatchEvent{
		FolderID:   scopeID,
		AddedIDs:   addedIDs,
		UpdatedIDs: updatedIDs,
		RemovedIDs: removedIDs,
	})
}

// NotifyExtensionLibraryChanged 发射粗粒度 library:changed（来源标记为 MutationOriginExtension）。
func (s *Library) NotifyExtensionLibraryChanged(scope LibraryChangeScope, resourceIDs []string) {
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       scope,
		ResourceIDs: resourceIDs,
		Origin:      MutationOriginExtension,
	})
}
