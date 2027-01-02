package core

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// BatchTagMutationFailure 描述批量标签变更中单个资源失败的原因。
type BatchTagMutationFailure struct {
	ResourceID string
	Error      string
	Err        error `json:"-"`
}

// BatchTagMutationResult 描述批量打标签或批量移除标签的结构化结果。
// 所有切片字段均保证为非 nil 空切片，便于上游与绑定层直接消费。
type BatchTagMutationResult struct {
	UpdatedResources      []ResourceView
	FailedResources       []BatchTagMutationFailure
	SkippedUnavailableIDs []string
	SkippedProtectedTags  []string
}

func newEmptyBatchTagMutationResult() BatchTagMutationResult {
	return BatchTagMutationResult{
		UpdatedResources:      []ResourceView{},
		FailedResources:       []BatchTagMutationFailure{},
		SkippedUnavailableIDs: []string{},
		SkippedProtectedTags:  []string{},
	}
}

func dedupeNonEmptyIDs(ids []string) []string {
	out := make([]string, 0, len(ids))
	seen := make(map[string]struct{}, len(ids))
	for _, raw := range ids {
		id := strings.TrimSpace(raw)
		if id == "" {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	return out
}

// filterExistingAvailableResources 在事务内分批校验资源存在性与来源可用性，
// 缺失 ID 记入 failed，无可用来源的资源记入 skippedUnavailable，其余保序返回。
func (s *Library) filterExistingAvailableResources(
	ctx context.Context,
	tx *sql.Tx,
	uniqueIDs []string,
) (availableIDs []string, failed []BatchTagMutationFailure, skippedUnavailable []string, err error) {
	existingSet := make(map[string]struct{}, len(uniqueIDs))
	for _, chunk := range chunkIDs(uniqueIDs, inQueryBatch) {
		rows, err := s.resources.GetByIDs(ctx, tx, chunk)
		if err != nil {
			return nil, nil, nil, err
		}
		for _, res := range rows {
			existingSet[res.ID] = struct{}{}
		}
	}

	existingIDs := make([]string, 0, len(existingSet))
	failed = make([]BatchTagMutationFailure, 0)
	for _, resID := range uniqueIDs {
		if _, ok := existingSet[resID]; !ok {
			failed = append(failed, BatchTagMutationFailure{
				ResourceID: resID,
				Error:      ErrResourceNotFound.Error(),
				Err:        ErrResourceNotFound,
			})
			continue
		}
		existingIDs = append(existingIDs, resID)
	}
	if len(existingIDs) == 0 {
		return []string{}, failed, []string{}, nil
	}

	sourcesByResource := make(map[string][]Source, len(existingIDs))
	for _, chunk := range chunkIDs(existingIDs, inQueryBatch) {
		part, err := s.sources.ListByResources(ctx, tx, chunk)
		if err != nil {
			return nil, nil, nil, err
		}
		for rid, list := range part {
			sourcesByResource[rid] = list
		}
	}

	availableIDs = make([]string, 0, len(existingIDs))
	skippedUnavailable = make([]string, 0)
	for _, resID := range existingIDs {
		hasAvailable := false
		for _, src := range sourcesByResource[resID] {
			if src.Available {
				hasAvailable = true
				break
			}
		}
		if !hasAvailable {
			skippedUnavailable = append(skippedUnavailable, resID)
			continue
		}
		availableIDs = append(availableIDs, resID)
	}
	return availableIDs, failed, skippedUnavailable, nil
}

// BatchAddTagsToResources 为多个可用资源批量追加标签（单事务执行、单次事件发射）。
// 不存在的资源记入 FailedResources，不可用资源记入 SkippedUnavailableIDs，均不阻断其余项。
func (s *Library) BatchAddTagsToResources(
	ctx context.Context,
	resourceIDs []string,
	tagNames []string,
	opts ...MutationOption,
) (BatchTagMutationResult, error) {
	result := newEmptyBatchTagMutationResult()
	uniqueIDs := dedupeNonEmptyIDs(resourceIDs)
	if len(uniqueIDs) == 0 || len(tagNames) == 0 {
		return result, nil
	}

	stdNames, err := normalizeTagNames(tagNames)
	if err != nil {
		return result, err
	}

	now := time.Now().UnixMilli()
	touchedIDs := make([]string, 0, len(uniqueIDs))

	err = s.db.WithTx(ctx, func(tx *sql.Tx) error {
		availableIDs, failed, skippedUnavailable, err := s.filterExistingAvailableResources(ctx, tx, uniqueIDs)
		if err != nil {
			return err
		}
		result.FailedResources = failed
		result.SkippedUnavailableIDs = skippedUnavailable
		if len(availableIDs) == 0 {
			return nil
		}

		existingTagsMap := make(map[string][]Tag, len(availableIDs))
		for _, chunk := range chunkIDs(availableIDs, inQueryBatch) {
			part, err := s.tags.TagsByResources(ctx, tx, chunk)
			if err != nil {
				return err
			}
			for rid, list := range part {
				existingTagsMap[rid] = list
			}
		}

		resolvedTags := make([]Tag, 0, len(stdNames))
		for i, stdName := range stdNames {
			tag, err := resolveOrCreateTag(ctx, tx, s.tags, stdName, now+int64(i))
			if err != nil {
				return err
			}
			resolvedTags = append(resolvedTags, tag)
		}

		for _, resID := range availableIDs {
			attachedSet := make(map[string]struct{}, len(existingTagsMap[resID]))
			for _, t := range existingTagsMap[resID] {
				attachedSet[t.ID] = struct{}{}
			}

			resourceChanged := false
			nonProtectedAdded := false
			for i, tag := range resolvedTags {
				if _, alreadyAttached := attachedSet[tag.ID]; alreadyAttached {
					continue
				}
				if err := s.taggings.Insert(ctx, tx, storage.TaggingModel{
					ResourceID: resID,
					TagID:      tag.ID,
					CreatedAt:  now + int64(i),
				}); err != nil {
					return err
				}
				resourceChanged = true
				if !tag.Protected {
					nonProtectedAdded = true
				}
			}
			if nonProtectedAdded {
				if err := s.rss.MarkUserEditedIfRSS(ctx, tx, resID); err != nil {
					return err
				}
				if err := s.extStore.MarkUserEditedIfExtension(ctx, tx, resID); err != nil {
					return err
				}
			}
			if resourceChanged {
				touchedIDs = append(touchedIDs, resID)
			}
		}
		return nil
	})
	if err != nil {
		return newEmptyBatchTagMutationResult(), err
	}

	if len(touchedIDs) > 0 {
		s.notifyLibraryChanged(LibraryChangeEvent{
			Scope:       LibraryChangeScopeTags,
			ResourceIDs: touchedIDs,
			Origin:      resolveMutationOrigin(opts),
		})
		views, err := s.GetResourcesByIDs(ctx, touchedIDs)
		if err != nil {
			return result, err
		}
		result.UpdatedResources = views
	}
	return result, nil
}

// BatchRemoveTagsFromResources 从多个可用资源批量移除标签（单事务执行、单次孤儿清理与事件发射）。
// 受保护标签自动跳过并记入 SkippedProtectedTags；不存在的标签或未挂载关系幂等跳过。
func (s *Library) BatchRemoveTagsFromResources(
	ctx context.Context,
	resourceIDs []string,
	tagNames []string,
	opts ...MutationOption,
) (BatchTagMutationResult, error) {
	result := newEmptyBatchTagMutationResult()
	uniqueIDs := dedupeNonEmptyIDs(resourceIDs)
	if len(uniqueIDs) == 0 || len(tagNames) == 0 {
		return result, nil
	}

	stdNames, err := normalizeTagNames(tagNames)
	if err != nil {
		return result, err
	}

	touchedIDs := make([]string, 0, len(uniqueIDs))

	err = s.db.WithTx(ctx, func(tx *sql.Tx) error {
		availableIDs, failed, skippedUnavailable, err := s.filterExistingAvailableResources(ctx, tx, uniqueIDs)
		if err != nil {
			return err
		}
		result.FailedResources = failed
		result.SkippedUnavailableIDs = skippedUnavailable
		if len(availableIDs) == 0 {
			return nil
		}

		removableTags := make([]Tag, 0, len(stdNames))
		skippedProtected := make([]string, 0)
		for _, stdName := range stdNames {
			tag, err := s.tags.GetByName(ctx, tx, stdName)
			if errors.Is(err, storage.ErrTagNotFound) {
				continue
			}
			if err != nil {
				return err
			}
			if tag.Protected {
				skippedProtected = append(skippedProtected, tag.Name)
				continue
			}
			removableTags = append(removableTags, tag)
		}
		result.SkippedProtectedTags = skippedProtected
		if len(removableTags) == 0 {
			return nil
		}

		for _, resID := range availableIDs {
			resourceTouched := false
			for _, tag := range removableTags {
				err := s.taggings.Delete(ctx, tx, resID, tag.ID)
				if errors.Is(err, storage.ErrTaggingNotFound) {
					continue
				}
				if err != nil {
					return err
				}
				resourceTouched = true
			}
			if resourceTouched {
				if err := s.rss.MarkUserEditedIfRSS(ctx, tx, resID); err != nil {
					return err
				}
				if err := s.extStore.MarkUserEditedIfExtension(ctx, tx, resID); err != nil {
					return err
				}
				touchedIDs = append(touchedIDs, resID)
			}
		}

		if len(touchedIDs) > 0 {
			if _, err := s.tags.PruneOrphans(ctx, tx); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return newEmptyBatchTagMutationResult(), err
	}

	if len(touchedIDs) > 0 {
		s.notifyLibraryChanged(LibraryChangeEvent{
			Scope:       LibraryChangeScopeTags,
			ResourceIDs: touchedIDs,
			Origin:      resolveMutationOrigin(opts),
		})
		views, err := s.GetResourcesByIDs(ctx, touchedIDs)
		if err != nil {
			return result, err
		}
		result.UpdatedResources = views
	}
	return result, nil
}
