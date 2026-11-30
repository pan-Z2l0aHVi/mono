package core

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

// MutationOrigin 标明库内领域变更的发起方，供前端防抖合并与日志观测区分来源。
type MutationOrigin string

const (
	MutationOriginGUI  MutationOrigin = "gui"
	MutationOriginMCP  MutationOrigin = "mcp"
	MutationOriginSync MutationOrigin = "sync"
)

// LibraryChangeScope 描述粗粒度 library:changed 事件的影响范围。
type LibraryChangeScope string

const (
	LibraryChangeScopeResources LibraryChangeScope = "resources"
	LibraryChangeScopeTags      LibraryChangeScope = "tags"
	LibraryChangeScopeAll       LibraryChangeScope = "all"
)

// LibraryChangeEvent 是 core 写事务提交并在释放 writeMu 后向外非阻塞发射的领域变更事件。
type LibraryChangeEvent struct {
	Scope       LibraryChangeScope
	ResourceIDs []string
	Origin      MutationOrigin
}

// 扩展领域错误哨兵，供外观层与 MCP 错误映射复用。
var (
	ErrConflictingTagParams        = errors.New("conflicting tag parameters")
	ErrSourceLocationDrifted       = errors.New("source location changed during refresh")
	ErrSyncRootOverlapsInternalDir = errors.New("cannot sync a directory that overlaps with Interweave internal data directory")
)

// LocationConflictError 表示归一化位置已存在于库内某个资源，携带已有 resourceId 供 Agent 串联。
type LocationConflictError struct {
	ExistingResourceID string
	Location           string
}

func (e *LocationConflictError) Error() string {
	return fmt.Sprintf("location already exists on resource %s", e.ExistingResourceID)
}

// UpdateResourceInput 描述单事务原子更新资源的输入。
// 指针字段区分「省略/nil = 不变」与「显式空串/空切片 = 清空」；Title 禁止清空为空串。
// Tags（全量覆盖）与 AddTags/RemoveTags（增量增删）互斥。
type UpdateResourceInput struct {
	Title      *string
	Note       *string
	Tags       *[]string
	AddTags    []string
	RemoveTags []string
	Origin     MutationOrigin
}

// UpdateResource 在单个 SQLite 事务内原子更新资源的标题、备注与标签，失败整体回滚且不发事件；
// 提交成功后仅触发一次 library:changed。
func (s *Library) UpdateResource(ctx context.Context, resourceID string, input UpdateResourceInput) (*ResourceView, error) {
	if input.Tags != nil && (len(input.AddTags) > 0 || len(input.RemoveTags) > 0) {
		return nil, fmt.Errorf("%w: cannot combine tags with addTags or removeTags", ErrConflictingTagParams)
	}

	var trimmedTitle string
	if input.Title != nil {
		trimmedTitle = strings.TrimSpace(*input.Title)
		if trimmedTitle == "" {
			return nil, ErrResourceTitleEmpty
		}
	}

	var fullTags []string
	if input.Tags != nil {
		stdNames, err := normalizeTagNames(*input.Tags)
		if err != nil {
			return nil, err
		}
		fullTags = stdNames
	}

	var addTags []string
	if len(input.AddTags) > 0 {
		stdNames, err := normalizeTagNames(input.AddTags)
		if err != nil {
			return nil, err
		}
		addTags = stdNames
	}

	var removeTags []string
	if len(input.RemoveTags) > 0 {
		stdNames, err := normalizeTagNames(input.RemoveTags)
		if err != nil {
			return nil, err
		}
		removeTags = stdNames
	}

	// 检查规范化后的 addTags 与 removeTags 是否存在交集。
	if len(addTags) > 0 && len(removeTags) > 0 {
		removeSet := make(map[string]struct{}, len(removeTags))
		for _, name := range removeTags {
			removeSet[name] = struct{}{}
		}
		for _, name := range addTags {
			if _, overlap := removeSet[name]; overlap {
				return nil, fmt.Errorf("%w: tag %q appears in both addTags and removeTags", ErrConflictingTagParams, name)
			}
		}
	}

	resourceTouched := input.Title != nil || input.Note != nil
	tagsTouched := input.Tags != nil || len(addTags) > 0 || len(removeTags) > 0

	now := time.Now().UnixMilli()
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		exists, err := s.resources.Exists(ctx, tx, resourceID)
		if err != nil {
			return err
		}
		if !exists {
			return ErrResourceNotFound
		}

		if input.Title != nil {
			if err := mapNotFound(s.resources.UpdateTitle(ctx, tx, resourceID, trimmedTitle, now)); err != nil {
				return err
			}
			if err := s.sync.MarkTitleEditedIfSynced(ctx, tx, resourceID); err != nil {
				return err
			}
		}

		if input.Note != nil {
			if err := mapNotFound(s.resources.UpdateNote(ctx, tx, resourceID, *input.Note, now)); err != nil {
				return err
			}
		}

		if input.Tags != nil {
			keepIDs := make([]string, 0, len(fullTags))
			for idx, stdName := range fullTags {
				tag, err := resolveOrCreateTag(ctx, tx, s.tags, stdName, now)
				if err != nil {
					return err
				}
				keepIDs = append(keepIDs, tag.ID)
				if err := s.taggings.Insert(ctx, tx, storage.TaggingModel{
					ResourceID: resourceID,
					TagID:      tag.ID,
					CreatedAt:  now + int64(idx),
				}); err != nil {
					return err
				}
			}
			if err := s.taggings.DeleteExcept(ctx, tx, resourceID, keepIDs); err != nil {
				return err
			}
		} else {
			for idx, stdName := range addTags {
				tag, err := resolveOrCreateTag(ctx, tx, s.tags, stdName, now)
				if err != nil {
					return err
				}
				if err := s.taggings.Insert(ctx, tx, storage.TaggingModel{
					ResourceID: resourceID,
					TagID:      tag.ID,
					CreatedAt:  now + int64(idx),
				}); err != nil {
					return err
				}
			}
			for _, stdName := range removeTags {
				tag, err := s.tags.GetByName(ctx, tx, stdName)
				if errors.Is(err, storage.ErrTagNotFound) {
					continue // 未绑定或不存在的标签幂等忽略
				}
				if err != nil {
					return err
				}
				if err := s.taggings.Delete(ctx, tx, resourceID, tag.ID); err != nil && !errors.Is(err, storage.ErrTaggingNotFound) {
					return err
				}
			}
		}

		return nil
	})
	if err != nil {
		return nil, err
	}

	if resourceTouched || tagsTouched {
		scope := LibraryChangeScopeResources
		if resourceTouched && tagsTouched {
			scope = LibraryChangeScopeAll
		} else if tagsTouched {
			scope = LibraryChangeScopeTags
		}
		s.notifyLibraryChanged(LibraryChangeEvent{
			Scope:       scope,
			ResourceIDs: []string{resourceID},
			Origin:      defaultOrigin(input.Origin),
		})
	}

	return s.GetResource(ctx, resourceID)
}

// CreateResourceStrictInput 扩展单条创建输入（支持可选初始 Note 与 Origin）。
type CreateResourceStrictInput struct {
	Kind         storage.SourceType
	Location     string
	InitialTitle string
	Note         string
	Tags         []string
	Origin       MutationOrigin
}

// CreateResourceStrict 在事务内强制检查归一化位置唯一性（冲突返回 *LocationConflictError），
// MCP 来源对 URL 强制走共享 SSRF 安全 Fetcher，提交成功后发射单次 library:changed。
func (s *Library) CreateResourceStrict(ctx context.Context, input CreateResourceStrictInput) (*ResourceView, error) {
	view, err := s.createResourceStrictNoEvent(ctx, input)
	if err != nil {
		return nil, err
	}
	s.resyncIndex()
	scope := LibraryChangeScopeResources
	if len(input.Tags) > 0 {
		scope = LibraryChangeScopeAll
	}
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       scope,
		ResourceIDs: []string{view.Resource.ID},
		Origin:      defaultOrigin(input.Origin),
	})
	return view, nil
}

func (s *Library) createResourceStrictNoEvent(ctx context.Context, input CreateResourceStrictInput) (*ResourceView, error) {
	location, err := s.ingest.normalizeInput(input.Location, input.Kind)
	if err != nil {
		return nil, err
	}

	// 锁外探测：MCP 来源使用 SSRF 安全客户端，拦截内网/环回目标。
	outcome, probeErr := s.probeForOrigin(ctx, location, input.Kind, input.Origin)
	if probeErr != nil {
		return nil, probeErr
	}

	defaultTitle := outcome.defaultTitle
	if trimmed := strings.TrimSpace(input.InitialTitle); trimmed != "" {
		defaultTitle = trimmed
	}

	result, err := s.ingest.write(ctx, ingestWrite{
		mode:         ingestNewResource,
		defaultTitle: defaultTitle,
		note:         input.Note,
		srcType:      input.Kind,
		location:     location,
		probe:        outcome,
		tagNames:     input.Tags,
		beforeTx: func(tx *sql.Tx) error {
			existing, err := s.sources.ListSourcesByLocations(ctx, tx, input.Kind, []string{location})
			if err != nil {
				return err
			}
			if len(existing) > 0 {
				return &LocationConflictError{
					ExistingResourceID: existing[0].ResourceID,
					Location:           location,
				}
			}
			return nil
		},
	})
	if err != nil {
		return nil, err
	}
	return s.GetResource(ctx, result.resourceID)
}

// BatchCreateItemInput 描述批量创建的单条输入项（file 可为文件或目录，url 为链接）。
type BatchCreateItemInput struct {
	Kind         storage.SourceType
	Location     string
	InitialTitle string
	Note         string
	Tags         []string
}

type BatchCreatedItem struct {
	Index    int
	Location string
	View     *ResourceView
}

type BatchSkippedItem struct {
	Index              int
	Location           string
	ExistingResourceID string
	Reason             string
}

type BatchFailedItem struct {
	Index    int
	Location string
	Code     string
	Message  string
	Err      error
}

type BatchCreateSummary struct {
	Created       []BatchCreatedItem
	Skipped       []BatchSkippedItem
	Failed        []BatchFailedItem
	ExpandedCount int
	LimitExceeded bool
}

// ExpandImportPathsBounded 在上限 limit 基础上实行 limit+1 早停截断，避免遍历超大目录树。
func (s *Library) ExpandImportPathsBounded(ctx context.Context, paths []string, limit int) (ImportExpansion, bool, error) {
	if limit <= 0 {
		limit = 100
	}
	return s.expandImportPathsWithMaxCollect(ctx, paths, limit+1)
}

func (s *Library) expandImportPathsWithMaxCollect(ctx context.Context, paths []string, maxCollect int) (ImportExpansion, bool, error) {
	if maxCollect <= 0 {
		maxCollect = 1
	}
	files := make([]string, 0, min(64, maxCollect))
	seen := make(map[string]bool, len(paths))
	folders := 0
	exceeded := false
	errStopEarly := errors.New("import expansion limit reached")

	for _, raw := range paths {
		if err := ctx.Err(); err != nil {
			return ImportExpansion{}, false, err
		}
		root, err := normalize.FilePath(raw)
		if err != nil {
			return ImportExpansion{}, false, fmt.Errorf("invalid import path: %w", err)
		}
		resolved, err := filepath.EvalSymlinks(root)
		if err != nil {
			continue
		}
		info, err := os.Stat(resolved)
		if err != nil {
			continue
		}
		if info.IsDir() {
			if seen[resolved] {
				continue
			}
			seen[resolved] = true
			walkErr := filepath.WalkDir(resolved, func(path string, entry fs.DirEntry, wErr error) error {
				if err := ctx.Err(); err != nil {
					return err
				}
				if wErr != nil {
					if entry != nil && entry.IsDir() {
						return filepath.SkipDir
					}
					return nil
				}
				if path != resolved && strings.HasPrefix(entry.Name(), ".") {
					if entry.IsDir() {
						return filepath.SkipDir
					}
					return nil
				}
				if entry.IsDir() {
					if path != resolved {
						seen[filepath.Clean(path)] = true
					}
					return nil
				}
				if entry.Type()&os.ModeSymlink != 0 {
					return nil
				}
				fileInfo, err := entry.Info()
				if err != nil || !fileInfo.Mode().IsRegular() {
					return nil
				}
				clean := filepath.Clean(path)
				if !seen[clean] {
					seen[clean] = true
					files = append(files, clean)
					if len(files) >= maxCollect {
						exceeded = true
						return errStopEarly
					}
				}
				return nil
			})
			if walkErr != nil && !errors.Is(walkErr, errStopEarly) {
				return ImportExpansion{}, false, walkErr
			}
			folders++
			if exceeded {
				break
			}
			continue
		}
		if !info.Mode().IsRegular() {
			continue
		}
		if !seen[resolved] {
			seen[resolved] = true
			files = append(files, resolved)
			if len(files) >= maxCollect {
				exceeded = true
				break
			}
		}
	}
	sort.Strings(files)
	return ImportExpansion{Files: files, Folders: folders}, exceeded, nil
}

// BatchCreateResourcesMCP 执行有界批量创建：
//   - 目录展开后（去重前）按 limit+1 早停校验，超限立即返回 LimitExceeded=true；
//   - 逐项独立事务提交，重复 location 归入 Skipped（附 existingResourceId），单条失败不阻断其余项；
//   - defer 中统一执行 resyncIndex()，并在有成功创建项时发射单次聚合 library:changed。
func (s *Library) BatchCreateResourcesMCP(
	ctx context.Context,
	items []BatchCreateItemInput,
	limit int,
	origin MutationOrigin,
) (BatchCreateSummary, error) {
	if limit <= 0 {
		limit = 100
	}
	summary := BatchCreateSummary{
		Created: make([]BatchCreatedItem, 0),
		Skipped: make([]BatchSkippedItem, 0),
		Failed:  make([]BatchFailedItem, 0),
	}
	if len(items) == 0 {
		return summary, nil
	}

	// 展开 file 目录并计算去重前总条目数，命中 limit+1 立即早停。
	type expandedEntry struct {
		input BatchCreateItemInput
	}
	expanded := make([]expandedEntry, 0, min(len(items), limit+1))
	for _, item := range items {
		if err := ctx.Err(); err != nil {
			return summary, err
		}
		if item.Kind == storage.SourceTypeFile {
			// 若路径是目录，使用有界展开。
			if normPath, err := normalize.FilePath(item.Location); err == nil {
				if info, statErr := os.Stat(normPath); statErr == nil && info.IsDir() {
					remaining := limit - len(expanded)
					// remaining == 0 时仍需以 maxCollect=1 探测目录是否真实含可导入文件，避免空目录误报超限。
					exp, exceeded, expErr := s.expandImportPathsWithMaxCollect(ctx, []string{normPath}, remaining+1)
					if expErr != nil {
						return summary, expErr
					}
					for _, f := range exp.Files {
						expanded = append(expanded, expandedEntry{
							input: BatchCreateItemInput{
								Kind:     storage.SourceTypeFile,
								Location: f,
								Note:     item.Note,
								Tags:     item.Tags,
							},
						})
					}
					if exceeded || len(expanded) > limit {
						summary.ExpandedCount = len(expanded)
						summary.LimitExceeded = true
						return summary, nil
					}
					continue
				}
			}
		}
		expanded = append(expanded, expandedEntry{input: item})
		if len(expanded) > limit {
			summary.ExpandedCount = len(expanded)
			summary.LimitExceeded = true
			return summary, nil
		}
	}
	summary.ExpandedCount = len(expanded)

	createdIDs := make([]string, 0, len(expanded))
	anyTags := false
	defer func() {
		if len(createdIDs) > 0 {
			s.resyncIndex()
			scope := LibraryChangeScopeResources
			if anyTags {
				scope = LibraryChangeScopeAll
			}
			s.notifyLibraryChanged(LibraryChangeEvent{
				Scope:       scope,
				ResourceIDs: createdIDs,
				Origin:      defaultOrigin(origin),
			})
		}
	}()

	for idx, entry := range expanded {
		if err := ctx.Err(); err != nil {
			summary.Failed = append(summary.Failed, BatchFailedItem{
				Index:    idx,
				Location: entry.input.Location,
				Code:     "timeout",
				Message:  "batch interrupted by timeout or cancellation",
			})
			continue
		}
		view, err := s.createResourceStrictNoEvent(ctx, CreateResourceStrictInput{
			Kind:         entry.input.Kind,
			Location:     entry.input.Location,
			InitialTitle: entry.input.InitialTitle,
			Note:         entry.input.Note,
			Tags:         entry.input.Tags,
			Origin:       origin,
		})
		if err != nil {
			var conflictErr *LocationConflictError
			if errors.As(err, &conflictErr) {
				summary.Skipped = append(summary.Skipped, BatchSkippedItem{
					Index:              idx,
					Location:           conflictErr.Location,
					ExistingResourceID: conflictErr.ExistingResourceID,
					Reason:             "duplicate_location",
				})
				continue
			}
			code := classifyBatchItemError(err)
			summary.Failed = append(summary.Failed, BatchFailedItem{
				Index:    idx,
				Location: entry.input.Location,
				Code:     code,
				Message:  err.Error(),
				Err:      err,
			})
			continue
		}
		createdIDs = append(createdIDs, view.Resource.ID)
		if len(entry.input.Tags) > 0 {
			anyTags = true
		}
		summary.Created = append(summary.Created, BatchCreatedItem{
			Index:    idx,
			Location: entry.input.Location,
			View:     view,
		})
	}

	return summary, nil
}

// AddSourceStrict 为资源追加来源，事务内校验归一化位置唯一性（重复返回 *LocationConflictError），
// MCP 来源走 SSRF 安全探测，提交成功后发射单次 library:changed。
func (s *Library) AddSourceStrict(
	ctx context.Context,
	resourceID string,
	srcType storage.SourceType,
	input string,
	origin MutationOrigin,
) (*ResourceView, error) {
	location, err := s.ingest.normalizeInput(input, srcType)
	if err != nil {
		return nil, err
	}
	if err := s.requireResource(ctx, resourceID); err != nil {
		return nil, err
	}
	outcome, probeErr := s.probeForOrigin(ctx, location, srcType, origin)
	if probeErr != nil {
		return nil, probeErr
	}

	if _, err := s.ingest.write(ctx, ingestWrite{
		mode:       ingestAppendSource,
		resourceID: resourceID,
		srcType:    srcType,
		location:   location,
		probe:      outcome,
		beforeTx: func(tx *sql.Tx) error {
			existing, err := s.sources.ListSourcesByLocations(ctx, tx, srcType, []string{location})
			if err != nil {
				return err
			}
			if len(existing) > 0 {
				return &LocationConflictError{
					ExistingResourceID: existing[0].ResourceID,
					Location:           location,
				}
			}
			return nil
		},
	}); err != nil {
		return nil, err
	}

	s.resyncIndex()
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeResources,
		ResourceIDs: []string{resourceID},
		Origin:      defaultOrigin(origin),
	})
	return s.GetResource(ctx, resourceID)
}

// ReplaceSourceWithOrigin 替换来源位置；MCP 来源走 SSRF 安全探测，成功后发射 library:changed。
func (s *Library) ReplaceSourceWithOrigin(
	ctx context.Context,
	sourceID string,
	input string,
	origin MutationOrigin,
) (*ResourceView, error) {
	existing, err := s.getSource(ctx, sourceID)
	if err != nil {
		return nil, err
	}
	location, err := s.ingest.normalizeInput(input, existing.Type)
	if err != nil {
		return nil, err
	}
	outcome, probeErr := s.probeForOrigin(ctx, location, existing.Type, origin)
	if probeErr != nil {
		return nil, probeErr
	}

	origServable := false
	if existing.Type == storage.SourceTypeFile {
		if verdict, _ := ProbeFileServability(existing.Location); verdict == FileServable {
			origServable = true
		}
	}
	var detachedFolderID string
	if _, err := s.ingest.write(ctx, ingestWrite{
		mode:     ingestReplaceSource,
		sourceID: sourceID,
		srcType:  existing.Type,
		location: location,
		probe:    outcome,
		afterTx: func(tx *sql.Tx, now int64) error {
			link, ok, err := s.sync.GetSourceLink(ctx, tx, sourceID)
			if err != nil || !ok {
				return err
			}
			detachedFolderID = link.FolderID
			if origServable {
				if folder, fErr := s.sync.GetFolder(ctx, tx, link.FolderID); fErr == nil {
					if rel, relOK := SyncRelativePath(folder.RootPath, existing.Location); relOK {
						if err := s.insertDeletedFileExclusionTx(ctx, tx, link.FolderID, rel, now); err != nil {
							return err
						}
					}
				}
			}
			if err := s.sync.DeleteSourceLink(ctx, tx, sourceID); err != nil {
				return err
			}
			return s.sync.CleanupOrphanResourceMeta(ctx, tx)
		},
	}); err != nil {
		return nil, err
	}

	s.resyncIndex()
	if detachedFolderID != "" {
		s.notifySyncFolderChanged(detachedFolderID)
	}
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeResources,
		ResourceIDs: []string{existing.ResourceID},
		Origin:      defaultOrigin(origin),
	})
	return s.GetResource(ctx, existing.ResourceID)
}

// RefreshSourceResult 描述受检来源刷新后的视图与探测明细。
type RefreshSourceResult struct {
	Resource   *ResourceView
	SourceType storage.SourceType
	Available  bool
	Reason     string
}

// RefreshSourceChecked 实现四阶段写管线：
// 锁外探测（MCP URL 走 8s SSRF 安全客户端）→ 事务内二次校验 source.Location 未漂移（漂移返回 ErrSourceLocationDrifted）
// → 提交后发射 library:changed。
func (s *Library) RefreshSourceChecked(
	ctx context.Context,
	sourceID string,
	origin MutationOrigin,
) (RefreshSourceResult, error) {
	src, err := s.getSource(ctx, sourceID)
	if err != nil {
		return RefreshSourceResult{}, err
	}

	outcome, probeErr := s.probeForOrigin(ctx, src.Location, src.Type, origin)
	if probeErr != nil {
		return RefreshSourceResult{}, probeErr
	}

	if _, err := s.ingest.write(ctx, ingestWrite{
		mode:     ingestRefreshSource,
		sourceID: sourceID,
		probe:    outcome,
		beforeTx: func(tx *sql.Tx) error {
			cur, err := s.sources.Get(ctx, tx, sourceID)
			if err != nil {
				return mapNotFound(err)
			}
			if cur.Location != src.Location || cur.Type != src.Type {
				return ErrSourceLocationDrifted
			}
			return nil
		},
	}); err != nil {
		return RefreshSourceResult{}, err
	}

	if src.Type == storage.SourceTypeFile && outcome.available {
		s.ingest.fingerprints.Record(sourceID, src.Location)
	}

	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeResources,
		ResourceIDs: []string{src.ResourceID},
		Origin:      defaultOrigin(origin),
	})

	view, err := s.GetResource(ctx, src.ResourceID)
	if err != nil {
		return RefreshSourceResult{}, err
	}
	reason := ""
	if !outcome.available {
		if src.Type == storage.SourceTypeFile {
			reason = "file_unavailable"
		} else {
			reason = "url_unreachable"
		}
	}
	return RefreshSourceResult{
		Resource:   view,
		SourceType: src.Type,
		Available:  outcome.available,
		Reason:     reason,
	}, nil
}

// DeleteResourceWithOrigin 删除资源并按指定 origin 发射 library:changed。
func (s *Library) DeleteResourceWithOrigin(ctx context.Context, resourceID string, origin MutationOrigin) error {
	if err := s.DeleteResource(ctx, resourceID); err != nil {
		return err
	}
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeAll,
		ResourceIDs: []string{resourceID},
		Origin:      defaultOrigin(origin),
	})
	return nil
}

// SetPreferredSourceWithOrigin 设置首选来源并按指定 origin 发射 library:changed。
func (s *Library) SetPreferredSourceWithOrigin(
	ctx context.Context,
	resourceID string,
	sourceID string,
	origin MutationOrigin,
) (*ResourceView, error) {
	view, err := s.SetPreferredSource(ctx, resourceID, sourceID)
	if err != nil {
		return nil, err
	}
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeResources,
		ResourceIDs: []string{resourceID},
		Origin:      defaultOrigin(origin),
	})
	return view, nil
}

// RemoveSourceWithOrigin 移除来源并按指定 origin 发射 library:changed。
func (s *Library) RemoveSourceWithOrigin(
	ctx context.Context,
	sourceID string,
	origin MutationOrigin,
) (*ResourceView, error) {
	view, err := s.RemoveSource(ctx, sourceID)
	if err != nil {
		return nil, err
	}
	s.notifyLibraryChanged(LibraryChangeEvent{
		Scope:       LibraryChangeScopeResources,
		ResourceIDs: []string{view.Resource.ID},
		Origin:      defaultOrigin(origin),
	})
	return view, nil
}

func (s *Library) probeForOrigin(
	ctx context.Context,
	location string,
	srcType storage.SourceType,
	origin MutationOrigin,
) (probeOutcome, error) {
	if srcType == storage.SourceTypeURL && origin == MutationOriginMCP {
		fetcher := s.safeFetcher
		if fetcher == nil {
			fetcher = remote.NewSSRFSafeFetcher(8 * time.Second)
		}
		return s.ingest.probeWithFetcher(ctx, location, srcType, fetcher, 8*time.Second)
	}
	return s.ingest.probe(ctx, location, srcType), nil
}

func defaultOrigin(origin MutationOrigin) MutationOrigin {
	if origin == "" {
		return MutationOriginGUI
	}
	return origin
}

func classifyBatchItemError(err error) string {
	switch {
	case errors.Is(err, remote.ErrSSRFBlocked):
		return "constraint_violation"
	case errors.Is(err, context.DeadlineExceeded), errors.Is(err, context.Canceled):
		return "timeout"
	case errors.Is(err, ErrInvalidQuery),
		errors.Is(err, ErrResourceTitleEmpty),
		errors.Is(err, ErrConflictingTagParams):
		return "invalid_argument"
	default:
		msg := err.Error()
		if strings.Contains(msg, "invalid file path:") ||
			strings.Contains(msg, "invalid URL:") ||
			strings.Contains(msg, "invalid tag name:") ||
			strings.Contains(msg, "unsupported source type:") {
			return "invalid_argument"
		}
		return "internal_error"
	}
}
