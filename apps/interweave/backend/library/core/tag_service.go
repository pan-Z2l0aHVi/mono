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
)

// AddTagToResource 标准名称决定标签身份，确保全库复用而不依赖别名或层级。
func (s *Library) AddTagToResource(ctx context.Context, resourceID string, inputTagName string, opts ...MutationOption) (Tag, error) {
	stdName, err := normalize.TagName(inputTagName)
	if err != nil {
		return Tag{}, fmt.Errorf("invalid tag name: %w", err)
	}

	now := time.Now().UnixMilli()
	var tag Tag

	err = s.db.WithTx(ctx, func(tx *sql.Tx) error {
		// 不为不存在的资源制造悬挂归属。
		exists, err := s.resources.Exists(ctx, tx, resourceID)
		if err != nil {
			return err
		}
		if !exists {
			return ErrResourceNotFound
		}

		existingTagsMap, err := s.tags.TagsByResources(ctx, tx, []string{resourceID})
		if err != nil {
			return err
		}
		alreadyAttached := false
		for _, t := range existingTagsMap[resourceID] {
			if t.Name == stdName {
				alreadyAttached = true
				break
			}
		}

		stored, err := resolveOrCreateTag(ctx, tx, s.tags, stdName, now)
		if err != nil {
			return err
		}
		tag = stored

		// 同一 Resource 对同一标签只能保留一份归属。
		if err := s.taggings.Insert(ctx, tx, storage.TaggingModel{
			ResourceID: resourceID,
			TagID:      tag.ID,
			CreatedAt:  now,
		}); err != nil {
			return err
		}

		if !alreadyAttached && !tag.Protected {
			if err := s.rss.MarkUserEditedIfRSS(ctx, tx, resourceID); err != nil {
				return err
			}
			if err := s.extStore.MarkUserEditedIfExtension(ctx, tx, resourceID); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return Tag{}, err
	}

	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeTags,
		ResourceIDs: []string{resourceID},
		Origin:      resolveMutationOrigin(opts),
	})
	return tag, nil
}

// normalizeTagNames 归一化一批标签名并去重；任一名称非法即整体失败，保持调用方的事务性预期。
func normalizeTagNames(names []string) ([]string, error) {
	stdNames := make([]string, 0, len(names))
	seen := make(map[string]struct{}, len(names))
	for _, name := range names {
		stdName, err := normalize.TagName(name)
		if err != nil {
			return nil, fmt.Errorf("invalid tag name: %w", err)
		}
		if _, dup := seen[stdName]; dup {
			continue
		}
		seen[stdName] = struct{}{}
		stdNames = append(stdNames, stdName)
	}
	return stdNames, nil
}

// resolveOrCreateTag 在事务内按标准名复用既有标签，缺失时新建并补色。
// 全部写标签的路径（单标签增删、UpdateResource、纳入时初始标签）共享这份身份规则。
func resolveOrCreateTag(ctx context.Context, tx *sql.Tx, tags storage.TagStore, stdName string, now int64) (Tag, error) {
	// 优先复用既有标签，保持资源网络收敛。
	stored, err := tags.GetByName(ctx, tx, stdName)
	if errors.Is(err, storage.ErrTagNotFound) {
		stored = Tag{ID: id.NewID(), Name: stdName, CreatedAt: now}
		if err := tags.Insert(ctx, tx, stored); err != nil {
			return Tag{}, err
		}
		color := storage.RandomTagColor()
		if err := tags.EnsureColor(ctx, tx, stdName, color); err != nil {
			return Tag{}, err
		}
		// tag_colors 的行只随 tags 的行一起产生（新建时同事务写入，启动补色只遍历
		// 已有标签），所以走到这里的名称必定还没有颜色行，OR IGNORE 不会与刚生成的
		// 色分叉，返回值与后续读取一致。
		stored.Color = color
	} else if err != nil {
		return Tag{}, err
	}
	return stored, nil
}

// RemoveTagFromResource 解除单个 Resource 的归属；受保护标签拒绝移除；若标签引用归零则同事务清理孤儿标签。
func (s *Library) RemoveTagFromResource(ctx context.Context, resourceID string, tagID string, opts ...MutationOption) error {
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		protected, err := s.tags.IsProtected(ctx, tx, tagID)
		if err != nil {
			return err
		}
		if protected {
			return ErrProtectedTag
		}
		if err := mapNotFound(s.taggings.Delete(ctx, tx, resourceID, tagID)); err != nil {
			return err
		}
		if err := s.rss.MarkUserEditedIfRSS(ctx, tx, resourceID); err != nil {
			return err
		}
		if err := s.extStore.MarkUserEditedIfExtension(ctx, tx, resourceID); err != nil {
			return err
		}
		_, err = s.tags.PruneOrphans(ctx, tx)
		return err
	})
	if err != nil {
		return err
	}
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeTags,
		ResourceIDs: []string{resourceID},
		Origin:      resolveMutationOrigin(opts),
	})
	return nil
}

// 通过已有标签建议降低新建近义标签的概率。
func (s *Library) SuggestTags(ctx context.Context, query string, limit int) ([]Tag, error) {
	if limit <= 0 {
		limit = 10
	}

	trimmed := strings.TrimSpace(query)
	var tags []Tag
	var err error
	if trimmed == "" {
		tags, err = s.tags.List(ctx, s.db.SqlDB(), limit)
	} else {
		likePattern := "%" + escapeLike(trimmed) + "%"
		tags, err = s.tags.SearchByName(ctx, s.db.SqlDB(), likePattern, limit)
	}
	if err != nil {
		return nil, err
	}
	return tags, nil
}

// DeleteTagResult 描述删除标签的结果。
type DeleteTagResult struct {
	DeletedID             string
	DetachedResourceCount int
}

// MergeTagsResult 描述合并标签的结果。
type MergeTagsResult struct {
	TargetTag       Tag
	MergedTagIDs    []string
	ReassignedCount int
}

// DeleteTag 删除语义标签本体；受保护标签即使 force=true 也拒绝删除；若仍被资源引用且 force=false，返回 TagInUseError。
func (s *Library) DeleteTag(ctx context.Context, tagID string, force bool, opts ...MutationOption) (DeleteTagResult, error) {
	trimmedID := strings.TrimSpace(tagID)
	if trimmedID == "" {
		return DeleteTagResult{}, fmt.Errorf("tagId is required")
	}

	var affectedResources []string
	var detached int
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		existing, err := s.tags.Get(ctx, tx, trimmedID)
		if err != nil {
			return mapNotFound(err)
		}
		if existing.Protected {
			return ErrProtectedTag
		}
		rids, err := s.tags.ListResourceIDsByTag(ctx, tx, trimmedID)
		if err != nil {
			return err
		}
		if len(rids) > 0 && !force {
			return &TagInUseError{TagID: trimmedID, ResourceCount: len(rids)}
		}
		if len(rids) > 0 {
			n, err := s.tags.DeleteTaggingsByTag(ctx, tx, trimmedID)
			if err != nil {
				return err
			}
			detached = int(n)
			affectedResources = rids
		}
		if err := mapNotFound(s.tags.Delete(ctx, tx, trimmedID)); err != nil {
			return err
		}
		return s.tags.DeleteColor(ctx, tx, existing.Name)
	})
	if err != nil {
		return DeleteTagResult{}, err
	}

	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeTags,
		ResourceIDs: affectedResources,
		Origin:      resolveMutationOrigin(opts),
	})
	return DeleteTagResult{
		DeletedID:             trimmedID,
		DetachedResourceCount: detached,
	}, nil
}

// RenameTag 原位重命名语义标签，保留 id、color 与 createdAt；受保护标签拒绝重命名；若新名称已被其他标签占用则返回 TagNameConflictError。
func (s *Library) RenameTag(ctx context.Context, tagID string, newName string, opts ...MutationOption) (Tag, error) {
	trimmedID := strings.TrimSpace(tagID)
	if trimmedID == "" {
		return Tag{}, fmt.Errorf("tagId is required")
	}
	stdName, err := normalize.TagName(newName)
	if err != nil {
		return Tag{}, fmt.Errorf("invalid tag name: %w", err)
	}

	var updated Tag
	var affectedResources []string
	err = s.db.WithTx(ctx, func(tx *sql.Tx) error {
		existing, err := s.tags.Get(ctx, tx, trimmedID)
		if err != nil {
			return mapNotFound(err)
		}
		if existing.Protected {
			return ErrProtectedTag
		}
		if existing.Name == stdName {
			updated = existing
			return nil
		}
		if conflict, err := s.tags.GetByName(ctx, tx, stdName); err == nil {
			return &TagNameConflictError{ExistingTagID: conflict.ID, Name: stdName}
		} else if !errors.Is(err, storage.ErrTagNotFound) {
			return err
		}

		rids, err := s.tags.ListResourceIDsByTag(ctx, tx, trimmedID)
		if err != nil {
			return err
		}
		affectedResources = rids
		if err := s.tags.Rename(ctx, tx, trimmedID, existing.Name, stdName); err != nil {
			return mapNotFound(err)
		}
		updated, err = s.tags.Get(ctx, tx, trimmedID)
		return mapNotFound(err)
	})
	if err != nil {
		return Tag{}, err
	}

	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeTags,
		ResourceIDs: affectedResources,
		Origin:      resolveMutationOrigin(opts),
	})
	return updated, nil
}

// MergeTags 把多个源标签的挂载原子合并到目标标签并删除源标签；任一源或目标为受保护标签时拒绝合并。
func (s *Library) MergeTags(ctx context.Context, sourceTagIDs []string, targetTagID string, opts ...MutationOption) (MergeTagsResult, error) {
	targetID := strings.TrimSpace(targetTagID)
	if targetID == "" {
		return MergeTagsResult{}, fmt.Errorf("targetTagId is required")
	}
	seen := make(map[string]struct{}, len(sourceTagIDs))
	sources := make([]string, 0, len(sourceTagIDs))
	for _, raw := range sourceTagIDs {
		sid := strings.TrimSpace(raw)
		if sid == "" || sid == targetID {
			continue
		}
		if _, dup := seen[sid]; dup {
			continue
		}
		seen[sid] = struct{}{}
		sources = append(sources, sid)
	}
	if len(sources) == 0 {
		return MergeTagsResult{}, fmt.Errorf("sourceTagIds must contain at least one tag different from targetTagId")
	}

	var targetTag Tag
	var reassigned int
	var affectedResources []string
	affectedSet := make(map[string]struct{})
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		var err error
		targetTag, err = s.tags.Get(ctx, tx, targetID)
		if err != nil {
			return mapNotFound(err)
		}
		if targetTag.Protected {
			return ErrProtectedTag
		}
		// 先全量校验源标签受保护状态，确保失败时零局部写入。
		srcTags := make([]Tag, 0, len(sources))
		for _, sid := range sources {
			srcTag, err := s.tags.Get(ctx, tx, sid)
			if err != nil {
				return mapNotFound(err)
			}
			if srcTag.Protected {
				return ErrProtectedTag
			}
			srcTags = append(srcTags, srcTag)
		}
		for _, srcTag := range srcTags {
			sid := srcTag.ID
			rids, err := s.tags.ListResourceIDsByTag(ctx, tx, sid)
			if err != nil {
				return err
			}
			for _, rid := range rids {
				if _, ok := affectedSet[rid]; !ok {
					affectedSet[rid] = struct{}{}
					affectedResources = append(affectedResources, rid)
				}
			}
			n, err := s.tags.ReassignTaggings(ctx, tx, sid, targetID)
			if err != nil {
				return err
			}
			reassigned += int(n)
			if err := s.tags.Delete(ctx, tx, sid); err != nil {
				return mapNotFound(err)
			}
			if err := s.tags.DeleteColor(ctx, tx, srcTag.Name); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return MergeTagsResult{}, err
	}

	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeTags,
		ResourceIDs: affectedResources,
		Origin:      resolveMutationOrigin(opts),
	})
	return MergeTagsResult{
		TargetTag:       targetTag,
		MergedTagIDs:    sources,
		ReassignedCount: reassigned,
	}, nil
}
