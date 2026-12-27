package core

import (
	"context"
	"database/sql"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/id"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

const (
	// SyncBatchTxSize 控制自动同步分批入库的单事务条目数，批间释放 writeMu 避免饿死前台写入。
	SyncBatchTxSize = 80
	// SyncFullReloadThreshold 单次事件变更总数超过该值时置 FullReload=true，由前端整表刷新。
	SyncFullReloadThreshold = 200
	// SyncMassDeleteMinCount 触发比例熔断的最小缺失条目数，避免小目录（<20）合法清空被误拦。
	SyncMassDeleteMinCount = 20
	// SyncImportConfirmThreshold 首次添加同步目录的确认护栏阈值，与前端批量导入阈值（20）统一。
	SyncImportConfirmThreshold = 20
)

// SyncAvailabilityReporter 抽象 watch.AvailabilityGate.Report，保持 core 零 watch 导入，
// 同时保证所有可用性写入严格经由 AvailabilityGate（AGENTS.md 硬约束）。
type SyncAvailabilityReporter interface {
	Report(ctx context.Context, sourceID string, available bool) (bool, error)
}

// SyncFolderView 是同步文件夹及其运行状态与排除规则的装配视图。
type SyncFolderView struct {
	storage.SyncFolderModel
	SyncedCount         int
	Exclusions          []storage.SyncExclusionModel
	BreakerMissingCount int
	BreakerGeneration   int64
}

// SyncSubdirCount 是无状态预扫返回的子目录文件计数项，供前端零 IPC 算术扣减。
type SyncSubdirCount struct {
	RelPath   string
	Name      string
	FileCount int
}

// SyncPrescanResult 是首次添加同步目录的无状态预扫结果（后端不缓存全量路径切片）。
type SyncPrescanResult struct {
	RootPath   string
	TotalFiles int
	Subdirs    []SyncSubdirCount
}

// SyncBatchEvent 是节流聚合后的资源库增量变更事件，供前端按 ID 增量拉取并合并刷新。
type SyncBatchEvent struct {
	FolderID   string
	AddedIDs   []string
	UpdatedIDs []string
	RemovedIDs []string
	FullReload bool
}

// SyncFolderEvent 推送同步文件夹状态、进度与诊断信息变更。
type SyncFolderEvent struct {
	Folder        SyncFolderView
	Syncing       bool
	ProgressDone  int
	ProgressTotal int
}

type syncBreakerSnapshot struct {
	missingCount int
	generation   int64
}

// syncState 持有每个目录的轻量内存态（熔断快照代际号与可选事件回调）。
type syncState struct {
	mu       sync.RWMutex
	breakers map[string]syncBreakerSnapshot
	nextGen  int64

	availability SyncAvailabilityReporter
	onBatch      func(SyncBatchEvent)
	onFolder     func(SyncFolderEvent)
	onRSSFeed    func(RSSFeedEvent)
}

func (st *syncState) setRSSHandler(fn func(RSSFeedEvent)) {
	st.mu.Lock()
	st.onRSSFeed = fn
	st.mu.Unlock()
}

func (st *syncState) rssHandler() func(RSSFeedEvent) {
	st.mu.RLock()
	fn := st.onRSSFeed
	st.mu.RUnlock()
	return fn
}

func newSyncState() *syncState {
	return &syncState{
		breakers: make(map[string]syncBreakerSnapshot),
	}
}

func (st *syncState) setBreaker(folderID string, missingCount int) syncBreakerSnapshot {
	st.mu.Lock()
	defer st.mu.Unlock()
	st.nextGen++
	snap := syncBreakerSnapshot{missingCount: missingCount, generation: st.nextGen}
	st.breakers[folderID] = snap
	return snap
}

func (st *syncState) getBreaker(folderID string) (syncBreakerSnapshot, bool) {
	st.mu.RLock()
	defer st.mu.RUnlock()
	snap, ok := st.breakers[folderID]
	return snap, ok
}

func (st *syncState) clearBreaker(folderID string) {
	st.mu.Lock()
	defer st.mu.Unlock()
	delete(st.breakers, folderID)
}

// SetSyncAvailabilityReporter 注入 watch.AvailabilityGate，由 library.NewRuntime 装配。
func (s *Library) SetSyncAvailabilityReporter(reporter SyncAvailabilityReporter) {
	s.syncState.mu.Lock()
	s.syncState.availability = reporter
	s.syncState.mu.Unlock()
}

// SetSyncEventHandlers 注入批量资源变更与目录状态变更回调，由装配层转发至 Wails 前端事件。
func (s *Library) SetSyncEventHandlers(onBatch func(SyncBatchEvent), onFolder func(SyncFolderEvent)) {
	s.syncState.mu.Lock()
	s.syncState.onBatch = onBatch
	s.syncState.onFolder = onFolder
	s.syncState.mu.Unlock()
}

func (s *Library) emitSyncBatch(ev SyncBatchEvent) {
	if len(ev.AddedIDs) == 0 && len(ev.UpdatedIDs) == 0 && len(ev.RemovedIDs) == 0 && !ev.FullReload {
		return
	}
	if len(ev.AddedIDs)+len(ev.UpdatedIDs)+len(ev.RemovedIDs) > SyncFullReloadThreshold {
		ev.FullReload = true
	}
	s.syncState.mu.RLock()
	fn := s.syncState.onBatch
	s.syncState.mu.RUnlock()
	if fn != nil {
		fn(ev)
	}
}

func (s *Library) emitSyncFolderEvent(ctx context.Context, folderID string, syncing bool, done, total int) {
	if folderID == "" {
		return
	}
	s.syncState.mu.RLock()
	fn := s.syncState.onFolder
	s.syncState.mu.RUnlock()
	if fn == nil {
		return
	}
	view, err := s.GetSyncFolder(ctx, folderID)
	if err != nil {
		return
	}
	fn(SyncFolderEvent{
		Folder:        view,
		Syncing:       syncing,
		ProgressDone:  done,
		ProgressTotal: total,
	})
}

func (s *Library) emitSyncFolderChangedPostCommit(ctx context.Context, folderID string) {
	if folderID == "" {
		return
	}
	emitCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer cancel()
	s.emitSyncFolderEvent(emitCtx, folderID, false, 0, 0)
}

func (s *Library) reportSyncAvailability(ctx context.Context, sourceID string, available bool) {
	s.syncState.mu.RLock()
	rep := s.syncState.availability
	s.syncState.mu.RUnlock()
	if rep != nil {
		_, _ = rep.Report(ctx, sourceID, available)
		return
	}
	// 无外部 gate（如纯 core 单测）时直接落库。
	_, _ = s.ApplyFileAvailability(ctx, sourceID, available)
}

// IsUneditedAutoSynced 是全系统唯一的“自动同步且无人工编辑”判定函数。
func IsUneditedAutoSynced(item storage.SyncLinkedSource) bool {
	return item.TagCount == 0 && item.Note == "" && !item.TitleEdited && item.SourceCount == 1
}

// ListSyncFolders 返回全部已配置同步文件夹的完整视图。
func (s *Library) ListSyncFolders(ctx context.Context) ([]SyncFolderView, error) {
	folders, err := s.sync.ListFolders(ctx, s.db.SqlDB())
	if err != nil {
		return nil, err
	}
	allExcl, err := s.sync.ListAllExclusions(ctx, s.db.SqlDB())
	if err != nil {
		return nil, err
	}
	exclByFolder := make(map[string][]storage.SyncExclusionModel, len(folders))
	for _, e := range allExcl {
		exclByFolder[e.FolderID] = append(exclByFolder[e.FolderID], e)
	}

	countsByFolder, err := s.sync.CountSourceLinksByFolders(ctx, s.db.SqlDB())
	if err != nil {
		return nil, err
	}

	views := make([]SyncFolderView, 0, len(folders))
	for _, f := range folders {
		excl := exclByFolder[f.ID]
		if excl == nil {
			excl = []storage.SyncExclusionModel{}
		}
		snap, _ := s.syncState.getBreaker(f.ID)
		views = append(views, SyncFolderView{
			SyncFolderModel:     f,
			SyncedCount:         countsByFolder[f.ID],
			Exclusions:          excl,
			BreakerMissingCount: snap.missingCount,
			BreakerGeneration:   snap.generation,
		})
	}
	return views, nil
}

// GetSyncFolder 返回单个同步文件夹的装配视图。
func (s *Library) GetSyncFolder(ctx context.Context, folderID string) (SyncFolderView, error) {
	folder, err := s.sync.GetFolder(ctx, s.db.SqlDB(), folderID)
	if err != nil {
		if errors.Is(err, storage.ErrSyncFolderNotFound) {
			return SyncFolderView{}, ErrSyncFolderNotFound
		}
		return SyncFolderView{}, err
	}
	excl, err := s.sync.ListExclusionsByFolder(ctx, s.db.SqlDB(), folderID)
	if err != nil {
		return SyncFolderView{}, err
	}
	count, err := s.sync.CountSourceLinksByFolder(ctx, s.db.SqlDB(), folderID)
	if err != nil {
		return SyncFolderView{}, err
	}
	snap, _ := s.syncState.getBreaker(folderID)
	return SyncFolderView{
		SyncFolderModel:     folder,
		SyncedCount:         count,
		Exclusions:          excl,
		BreakerMissingCount: snap.missingCount,
		BreakerGeneration:   snap.generation,
	}, nil
}

// PrescanSyncFolder 执行完全无状态的可取消预扫，返回待导入文件总数与轻量子目录文件计数。
// 后端不缓存任何路径切片；弹窗内勾选子目录由前端基于 Subdirs 计数做纯算术扣减。
func (s *Library) PrescanSyncFolder(ctx context.Context, rawPath string, exclusions []storage.SyncExclusionModel) (SyncPrescanResult, error) {
	resolvedRoot, err := ResolveSyncRootPath(rawPath)
	if err != nil {
		return SyncPrescanResult{}, err
	}
	if len(s.protectedDirs) > 0 && IsNestedOrDuplicateRoot(resolvedRoot, s.protectedDirs) {
		return SyncPrescanResult{}, ErrSyncRootOverlapsInternalDir
	}
	existingFolders, err := s.sync.ListFolders(ctx, s.db.SqlDB())
	if err != nil {
		return SyncPrescanResult{}, err
	}
	existingRoots := make([]string, len(existingFolders))
	for i, f := range existingFolders {
		existingRoots[i] = f.RootPath
	}
	if IsNestedOrDuplicateRoot(resolvedRoot, existingRoots) {
		return SyncPrescanResult{}, ErrSyncRootOverlapsExisting
	}

	existingLocs, err := s.sources.ListFileSourceLocations(ctx, s.db.SqlDB())
	if err != nil {
		return SyncPrescanResult{}, err
	}
	pathIdx := newFilePathIndexFromLocations(existingLocs)

	// 仅统计一级子目录的文件数（直观且无嵌套重复扣减问题），供前端弹窗一键排除子目录时精确算术扣减。
	topSubdirCounts := make(map[string]int)
	totalFiles := 0

	walkErr := filepath.WalkDir(resolvedRoot, func(p string, entry fs.DirEntry, wErr error) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if wErr != nil {
			if entry != nil && entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if p == resolvedRoot {
			return nil
		}
		if IsDefaultIgnoredEntry(entry.Name(), entry.IsDir()) {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if entry.Type()&os.ModeSymlink != 0 {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		rel, ok := SyncRelativePath(resolvedRoot, p)
		if !ok {
			return nil
		}
		if MatchDirOrGlobExclusions(exclusions, rel, entry.IsDir()) {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if entry.IsDir() {
			return nil
		}
		info, infoErr := entry.Info()
		if infoErr != nil || !info.Mode().IsRegular() {
			return nil
		}
		if pathIdx.HasKeyRegular(filepath.Clean(p)) {
			return nil
		}
		totalFiles++
		if slashIdx := strings.IndexByte(rel, '/'); slashIdx > 0 {
			topDir := rel[:slashIdx]
			topSubdirCounts[topDir]++
		}
		return nil
	})
	if walkErr != nil {
		return SyncPrescanResult{}, walkErr
	}

	subdirs := make([]SyncSubdirCount, 0, len(topSubdirCounts))
	for rel, count := range topSubdirCounts {
		subdirs = append(subdirs, SyncSubdirCount{
			RelPath:   rel,
			Name:      rel,
			FileCount: count,
		})
	}
	sort.Slice(subdirs, func(i, j int) bool {
		if subdirs[i].FileCount != subdirs[j].FileCount {
			return subdirs[i].FileCount > subdirs[j].FileCount
		}
		return subdirs[i].RelPath < subdirs[j].RelPath
	})

	return SyncPrescanResult{
		RootPath:   resolvedRoot,
		TotalFiles: totalFiles,
		Subdirs:    subdirs,
	}, nil
}

// AddSyncFolderInput 描述新建同步文件夹的输入与可选前置排除规则。
type AddSyncFolderInput struct {
	RootPath   string
	Exclusions []SyncExclusionInput
}

// SyncExclusionInput 描述单条待添加的排除规则。
type SyncExclusionInput struct {
	Kind    storage.SyncExclusionKind
	Pattern string
}

// AddSyncFolder 校验并落库同步文件夹与初始排除规则（实际首扫由上层协调器异步或显式触发）。
func (s *Library) AddSyncFolder(ctx context.Context, input AddSyncFolderInput) (SyncFolderView, error) {
	resolvedRoot, err := ResolveSyncRootPath(input.RootPath)
	if err != nil {
		return SyncFolderView{}, err
	}
	if len(s.protectedDirs) > 0 && IsNestedOrDuplicateRoot(resolvedRoot, s.protectedDirs) {
		return SyncFolderView{}, ErrSyncRootOverlapsInternalDir
	}

	now := time.Now().UnixMilli()
	folderID := id.NewID()
	err = s.db.WithTx(ctx, func(tx *sql.Tx) error {
		existing, err := s.sync.ListFolders(ctx, tx)
		if err != nil {
			return err
		}
		roots := make([]string, len(existing))
		for i, f := range existing {
			roots[i] = f.RootPath
		}
		if IsNestedOrDuplicateRoot(resolvedRoot, roots) {
			return ErrSyncRootOverlapsExisting
		}
		if err := s.sync.InsertFolder(ctx, tx, storage.SyncFolderModel{
			ID:        folderID,
			RootPath:  resolvedRoot,
			Enabled:   true,
			Status:    storage.SyncFolderStatusActive,
			CreatedAt: now,
		}); err != nil {
			return err
		}
		for _, item := range input.Exclusions {
			pat, normErr := normalizeExclusionInput(resolvedRoot, item.Kind, item.Pattern)
			if normErr != nil {
				return normErr
			}
			if err := s.sync.InsertExclusionOrIgnore(ctx, tx, storage.SyncExclusionModel{
				ID:        id.NewID(),
				FolderID:  folderID,
				Pattern:   pat,
				Kind:      item.Kind,
				CreatedAt: now,
			}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return SyncFolderView{}, err
	}

	s.resyncIndex()
	return s.GetSyncFolder(ctx, folderID)
}

// RemoveSyncFolder 移除同步文件夹配置：
// 默认仅解绑并清除失去全部 sync_source_links 资源的 sync_resource_meta（转为 manual=true 保留）；
// 若 removeUnedited=true，则按统一未编辑判定清理该目录自动导入且未编辑的资源（不写 deleted_file）。
func (s *Library) RemoveSyncFolder(ctx context.Context, folderID string, removeUnedited bool) ([]string, error) {
	removedIDs, _, err := s.RemoveSyncFolderDetailed(ctx, folderID, removeUnedited)
	return removedIDs, err
}

// RemoveSyncFolderDetailed 移除同步文件夹配置，同时返回被删除的资源 ID 与因已编辑或 removeUnedited=false 而保留为手工的资源 ID。
func (s *Library) RemoveSyncFolderDetailed(ctx context.Context, folderID string, removeUnedited bool) ([]string, []string, error) {
	var removedIDs []string
	var removedSourceIDs []string
	var keptIDs []string
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		if _, err := s.sync.GetFolder(ctx, tx, folderID); err != nil {
			if errors.Is(err, storage.ErrSyncFolderNotFound) {
				return ErrSyncFolderNotFound
			}
			return err
		}
		linked, err := s.sync.ListLinkedSourcesByFolder(ctx, tx, folderID)
		if err != nil {
			return err
		}
		seenRes := make(map[string]bool)
		var pendingRemoval []string
		for _, item := range linked {
			if seenRes[item.ResourceID] {
				continue
			}
			seenRes[item.ResourceID] = true
			if removeUnedited && IsUneditedAutoSynced(item) {
				pendingRemoval = append(pendingRemoval, item.ResourceID)
			} else {
				keptIDs = append(keptIDs, item.ResourceID)
			}
		}
		// 级联删除会移除 Resource 的全部 Source，不只本文件夹关联的那一条；
		// 与 DeleteResource / DeleteAutoSyncedResource 一样按 Resource 取全量 Source 再清理探测缓存。
		if len(pendingRemoval) > 0 {
			sourcesByResource, err := s.sources.ListByResources(ctx, tx, pendingRemoval)
			if err != nil {
				return err
			}
			for _, resourceID := range pendingRemoval {
				if err := s.resources.Delete(ctx, tx, resourceID); err != nil && !errors.Is(err, storage.ErrResourceNotFound) {
					return err
				}
				removedIDs = append(removedIDs, resourceID)
				for _, src := range sourcesByResource[resourceID] {
					removedSourceIDs = append(removedSourceIDs, src.ID)
				}
			}
		}
		if err := s.sync.DeleteFolder(ctx, tx, folderID); err != nil {
			return err
		}
		if len(removedIDs) > 0 {
			if _, err := s.tags.PruneOrphans(ctx, tx); err != nil {
				return err
			}
		}
		return s.sync.CleanupOrphanResourceMeta(ctx, tx)
	})
	if err != nil {
		return nil, nil, err
	}

	s.syncState.clearBreaker(folderID)
	for _, sourceID := range removedSourceIDs {
		s.clearMediaProbeState(sourceID)
	}
	s.resyncIndex()
	if len(removedIDs) > 0 {
		s.emitSyncBatch(SyncBatchEvent{
			FolderID:   folderID,
			RemovedIDs: removedIDs,
		})
	}
	return removedIDs, keptIDs, nil
}

// SetSyncFolderEnabled 暂停或启用同步文件夹。
func (s *Library) SetSyncFolderEnabled(ctx context.Context, folderID string, enabled bool) (SyncFolderView, error) {
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		if err := s.sync.UpdateFolderEnabled(ctx, tx, folderID, enabled); err != nil {
			if errors.Is(err, storage.ErrSyncFolderNotFound) {
				return ErrSyncFolderNotFound
			}
			return err
		}
		return nil
	})
	if err != nil {
		return SyncFolderView{}, err
	}
	s.resyncIndex()
	view, err := s.GetSyncFolder(ctx, folderID)
	if err == nil {
		s.emitSyncFolderEvent(ctx, folderID, false, 0, 0)
	}
	return view, err
}

// AddSyncExclusion 新增一条排除规则；若为 dir/file/glob，在同事务内移除命中新规则的未编辑自动同步资源，
// 已手动编辑的资源解绑 sync_source_links 转为 manual=true 保留，再触发 watch.Watcher 交接。
func (s *Library) AddSyncExclusion(ctx context.Context, folderID string, kind storage.SyncExclusionKind, rawPattern string) (SyncFolderView, error) {
	now := time.Now().UnixMilli()
	var removedIDs []string
	var removedSourceIDs []string
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		folder, err := s.sync.GetFolder(ctx, tx, folderID)
		if err != nil {
			if errors.Is(err, storage.ErrSyncFolderNotFound) {
				return ErrSyncFolderNotFound
			}
			return err
		}
		pat, normErr := normalizeExclusionInput(folder.RootPath, kind, rawPattern)
		if normErr != nil {
			return normErr
		}
		existing, err := s.sync.ListExclusionsByFolder(ctx, tx, folderID)
		if err != nil {
			return err
		}
		targetKey := ExclusionPatternKey(pat)
		for _, e := range existing {
			if e.Kind == kind && ExclusionPatternKey(e.Pattern) == targetKey {
				return nil
			}
		}
		newExcl := storage.SyncExclusionModel{
			ID:        id.NewID(),
			FolderID:  folderID,
			Pattern:   pat,
			Kind:      kind,
			CreatedAt: now,
		}
		if err := s.sync.InsertExclusionOrIgnore(ctx, tx, newExcl); err != nil {
			return err
		}

		// 新增 dir/file/glob 排除规则时，同事务移除命中新规则的未编辑自动同步资源，已编辑资源脱钩转为 manual=true 保留。
		if kind == storage.SyncExclusionKindDir || kind == storage.SyncExclusionKindFile || kind == storage.SyncExclusionKindGlob {
			var applyErr error
			removedIDs, removedSourceIDs, applyErr = s.applyExclusionsToLinkedSources(ctx, tx, folder, []storage.SyncExclusionModel{newExcl})
			if applyErr != nil {
				return applyErr
			}
		}
		return nil
	})
	if err != nil {
		return SyncFolderView{}, err
	}

	for _, sourceID := range removedSourceIDs {
		s.clearMediaProbeState(sourceID)
	}
	s.resyncIndex()
	if len(removedIDs) > 0 {
		s.emitSyncBatch(SyncBatchEvent{
			FolderID:   folderID,
			RemovedIDs: removedIDs,
		})
	}
	view, err := s.GetSyncFolder(ctx, folderID)
	if err == nil {
		s.emitSyncFolderEvent(ctx, folderID, false, 0, len(removedIDs))
	}
	return view, err
}

// AddSyncExclusionPathsResult 汇报批量按本地路径添加排除项的结果。
type AddSyncExclusionPathsResult struct {
	Folder              SyncFolderView
	AddedCount          int
	SkippedOutsideCount int
	SkippedMissingCount int
}

// AddSyncExclusionPaths 批量把同步目录内的本地文件或子目录路径登记为手动排除项（自动判别 dir / file），
// 同步目录外的路径计入 SkippedOutsideCount 跳过，无法读取的路径计入 SkippedMissingCount 跳过，并同事务解绑既有同步链接。
func (s *Library) AddSyncExclusionPaths(ctx context.Context, folderID string, rawPaths []string) (AddSyncExclusionPathsResult, error) {
	now := time.Now().UnixMilli()
	var addedCount int
	var skippedOutsideCount int
	var skippedMissingCount int
	var removedIDs []string
	var removedSourceIDs []string

	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		folder, err := s.sync.GetFolder(ctx, tx, folderID)
		if err != nil {
			if errors.Is(err, storage.ErrSyncFolderNotFound) {
				return ErrSyncFolderNotFound
			}
			return err
		}
		existing, err := s.sync.ListExclusionsByFolder(ctx, tx, folderID)
		if err != nil {
			return err
		}
		seen := make(map[string]bool, len(existing))
		for _, e := range existing {
			seen[string(e.Kind)+":"+ExclusionPatternKey(e.Pattern)] = true
		}

		var inserted []storage.SyncExclusionModel
		for _, raw := range rawPaths {
			trimmed := strings.TrimSpace(raw)
			if trimmed == "" {
				continue
			}
			rel, ok := SyncRelativePath(folder.RootPath, trimmed)
			if !ok {
				skippedOutsideCount++
				continue
			}
			info, statErr := os.Stat(trimmed)
			if statErr != nil {
				skippedMissingCount++
				continue
			}
			kind := storage.SyncExclusionKindFile
			if info.IsDir() {
				kind = storage.SyncExclusionKindDir
			}
			dedupKey := string(kind) + ":" + ExclusionPatternKey(rel)
			if seen[dedupKey] {
				continue
			}
			seen[dedupKey] = true
			item := storage.SyncExclusionModel{
				ID:        id.NewID(),
				FolderID:  folderID,
				Pattern:   rel,
				Kind:      kind,
				CreatedAt: now,
			}
			if err := s.sync.InsertExclusionOrIgnore(ctx, tx, item); err != nil {
				return err
			}
			inserted = append(inserted, item)
		}
		addedCount = len(inserted)
		if len(inserted) > 0 {
			var applyErr error
			removedIDs, removedSourceIDs, applyErr = s.applyExclusionsToLinkedSources(ctx, tx, folder, inserted)
			if applyErr != nil {
				return applyErr
			}
		}
		return nil
	})
	if err != nil {
		return AddSyncExclusionPathsResult{}, err
	}

	for _, sourceID := range removedSourceIDs {
		s.clearMediaProbeState(sourceID)
	}
	if addedCount > 0 {
		s.resyncIndex()
	}
	if len(removedIDs) > 0 {
		s.emitSyncBatch(SyncBatchEvent{
			FolderID:   folderID,
			RemovedIDs: removedIDs,
		})
	}
	view, err := s.GetSyncFolder(ctx, folderID)
	if err != nil {
		return AddSyncExclusionPathsResult{}, err
	}
	if addedCount > 0 {
		s.emitSyncFolderEvent(ctx, folderID, false, 0, len(removedIDs))
	}
	return AddSyncExclusionPathsResult{
		Folder:              view,
		AddedCount:          addedCount,
		SkippedOutsideCount: skippedOutsideCount,
		SkippedMissingCount: skippedMissingCount,
	}, nil
}

func (s *Library) applyExclusionsToLinkedSources(
	ctx context.Context,
	tx *sql.Tx,
	folder storage.SyncFolderModel,
	rules []storage.SyncExclusionModel,
) ([]string, []string, error) {
	linked, err := s.sync.ListLinkedSourcesByFolder(ctx, tx, folder.ID)
	if err != nil {
		return nil, nil, err
	}
	matchedSourceIDsByResource := make(map[string]map[string]bool)
	var candidateResourceIDs []string
	seenCandidate := make(map[string]bool)
	var detachSourceIDs []string
	for _, item := range linked {
		rel, ok := SyncRelativePath(folder.RootPath, item.Location)
		if !ok {
			continue
		}
		matched := false
		for _, rule := range rules {
			if MatchExclusion(rule, rel, false) {
				matched = true
				break
			}
		}
		if !matched {
			continue
		}
		if IsUneditedAutoSynced(item) {
			set := matchedSourceIDsByResource[item.ResourceID]
			if set == nil {
				set = make(map[string]bool)
				matchedSourceIDsByResource[item.ResourceID] = set
			}
			set[item.SourceID] = true
			if !seenCandidate[item.ResourceID] {
				seenCandidate[item.ResourceID] = true
				candidateResourceIDs = append(candidateResourceIDs, item.ResourceID)
			}
		} else {
			detachSourceIDs = append(detachSourceIDs, item.SourceID)
		}
	}

	var removedIDs []string
	var removedSourceIDs []string
	if len(candidateResourceIDs) > 0 {
		sourcesByResource, err := s.sources.ListByResources(ctx, tx, candidateResourceIDs)
		if err != nil {
			return nil, nil, err
		}
		for _, resourceID := range candidateResourceIDs {
			sources := sourcesByResource[resourceID]
			matchedSet := matchedSourceIDsByResource[resourceID]
			allMatched := len(sources) > 0
			for _, src := range sources {
				if !matchedSet[src.ID] {
					allMatched = false
					break
				}
			}
			if !allMatched {
				for srcID := range matchedSet {
					detachSourceIDs = append(detachSourceIDs, srcID)
				}
				continue
			}
			if err := s.resources.Delete(ctx, tx, resourceID); err != nil && !errors.Is(err, storage.ErrResourceNotFound) {
				return nil, nil, err
			}
			removedIDs = append(removedIDs, resourceID)
			for _, src := range sources {
				removedSourceIDs = append(removedSourceIDs, src.ID)
			}
		}
	}
	if len(detachSourceIDs) > 0 {
		if err := s.sync.DeleteSourceLinks(ctx, tx, detachSourceIDs); err != nil {
			return nil, nil, err
		}
	}
	if len(removedIDs) > 0 {
		if _, err := s.tags.PruneOrphans(ctx, tx); err != nil {
			return nil, nil, err
		}
	}
	if len(removedIDs) > 0 || len(detachSourceIDs) > 0 {
		if err := s.sync.CleanupOrphanResourceMeta(ctx, tx); err != nil {
			return nil, nil, err
		}
	}
	return removedIDs, removedSourceIDs, nil
}

// RemoveSyncExclusion 删除一条排除规则，返回被删规则以供上层决定是否触发补扫或交接。
func (s *Library) RemoveSyncExclusion(ctx context.Context, exclusionID string) (storage.SyncExclusionModel, error) {
	var removed storage.SyncExclusionModel
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		excl, err := s.sync.GetExclusion(ctx, tx, exclusionID)
		if err != nil {
			if errors.Is(err, storage.ErrSyncExclusionNotFound) {
				return ErrSyncExclusionNotFound
			}
			return err
		}
		removed = excl
		return s.sync.DeleteExclusion(ctx, tx, exclusionID)
	})
	if err != nil {
		return storage.SyncExclusionModel{}, err
	}
	s.resyncIndex()
	s.emitSyncFolderEvent(ctx, removed.FolderID, false, 0, 0)
	return removed, nil
}

// ClearDeletedFileExclusions 一键清空指定目录下全部 deleted_file 防回流记录。
func (s *Library) ClearDeletedFileExclusions(ctx context.Context, folderID string) (SyncFolderView, error) {
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		if _, err := s.sync.GetFolder(ctx, tx, folderID); err != nil {
			if errors.Is(err, storage.ErrSyncFolderNotFound) {
				return ErrSyncFolderNotFound
			}
			return err
		}
		return s.sync.DeleteExclusionsByKind(ctx, tx, folderID, storage.SyncExclusionKindDeletedFile)
	})
	if err != nil {
		return SyncFolderView{}, err
	}
	view, err := s.GetSyncFolder(ctx, folderID)
	if err == nil {
		s.emitSyncFolderEvent(ctx, folderID, false, 0, 0)
	}
	return view, err
}

func normalizeExclusionInput(rootPath string, kind storage.SyncExclusionKind, raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", ErrSyncExclusionPatternEmpty
	}
	if (kind == storage.SyncExclusionKindDir || kind == storage.SyncExclusionKindFile) && filepath.IsAbs(trimmed) {
		rel, ok := SyncRelativePath(rootPath, trimmed)
		if !ok {
			return "", ErrSyncExclusionOutsideRoot
		}
		return rel, nil
	}
	normPat := NormalizeExclusionPattern(trimmed)
	if normPat == "" {
		return "", ErrSyncExclusionPatternEmpty
	}
	for _, seg := range strings.Split(normPat, "/") {
		if seg == "." || seg == ".." {
			return "", ErrSyncExclusionOutsideRoot
		}
	}
	return normPat, nil
}

// ReconcileOptions 控制一次对账的执行模式（首扫、熔断确认恢复、或局部子树对账）。
type ReconcileOptions struct {
	IsInitialScan       bool
	ConfirmMassDelete   bool
	ConfirmGeneration   int64
	SubtreeRelPrefix    string // 非空时仅对账该相对路径前缀下的子树
	IncludeManualHealth bool   // 为 true 时对目录内 manual=true 资源执行只读可用性自愈
	FollowManualMoves   bool   // 为 true 时（仅实时监听/降级轮询）对目录内缺失的 manual=true 资源执行静默移动跟随
}

// ReconcileResult 汇报一次对账的增删改摘要与是否触发熔断。
type ReconcileResult struct {
	AddedIDs     []string
	UpdatedIDs   []string
	RemovedIDs   []string
	TrippedState storage.SyncFolderStatus
}

type diskEntry struct {
	absPath  string
	relPath  string
	size     int64
	modified int64
}

// ReconcileSyncFolder 执行指定同步文件夹的全量或局部子树对账。
// 遵循 v4 规范：WalkDir 仅采 path+size+mtime，仅差集调 fileIdentity；
// 遇权限/I/O 错误标 inconclusive 跳过该子树删除；触发比例熔断时记录代际并中止删除。
func (s *Library) ReconcileSyncFolder(ctx context.Context, folderID string, opts ReconcileOptions) (ReconcileResult, error) {
	folder, err := s.sync.GetFolder(ctx, s.db.SqlDB(), folderID)
	if err != nil {
		if errors.Is(err, storage.ErrSyncFolderNotFound) {
			return ReconcileResult{}, ErrSyncFolderNotFound
		}
		return ReconcileResult{}, err
	}
	if !folder.Enabled {
		return ReconcileResult{}, nil
	}
	// 已处于 paused_* 熔断态且非显式恢复调用时直接跳过，防止定时/唤醒对账穿透熔断。
	if (folder.Status == storage.SyncFolderStatusPausedRootMissing || folder.Status == storage.SyncFolderStatusPausedMassDelete) && !opts.ConfirmMassDelete {
		return ReconcileResult{TrippedState: folder.Status}, nil
	}

	// 1. 校验根目录可达性
	rootInfo, statErr := os.Stat(folder.RootPath)
	if statErr != nil || !rootInfo.IsDir() {
		errMsg := ""
		if statErr != nil {
			errMsg = statErr.Error()
		}
		_ = s.updateFolderStatus(ctx, folderID, storage.SyncFolderStatusPausedRootMissing, errMsg, 0)
		s.emitSyncFolderEvent(ctx, folderID, false, 0, 0)
		return ReconcileResult{TrippedState: storage.SyncFolderStatusPausedRootMissing}, nil
	}

	exclusions, err := s.sync.ListExclusionsByFolder(ctx, s.db.SqlDB(), folderID)
	if err != nil {
		return ReconcileResult{}, err
	}
	linked, err := s.sync.ListLinkedSourcesByFolder(ctx, s.db.SqlDB(), folderID)
	if err != nil {
		return ReconcileResult{}, err
	}
	allFileSources, err := s.sources.ListFileSources(ctx, s.db.SqlDB())
	if err != nil {
		return ReconcileResult{}, err
	}
	pathIdx := newFilePathIndex(allFileSources)

	// 2. 扫描磁盘（仅采 path + size + mtime，不调 fileIdentity）
	walkRoot := folder.RootPath
	subtreePrefixKey := ""
	if opts.SubtreeRelPrefix != "" {
		normSub := NormalizeExclusionPattern(opts.SubtreeRelPrefix)
		if normSub != "" {
			candidate := filepath.Join(folder.RootPath, filepath.FromSlash(normSub))
			if safeRel, ok := SyncRelativePath(folder.RootPath, candidate); ok {
				walkRoot = candidate
				subtreePrefixKey = ExclusionPatternKey(safeRel)
			} else {
				return ReconcileResult{}, ErrSyncExclusionOutsideRoot
			}
		}
	}

	diskByKey := make(map[string]diskEntry)
	var inconclusivePrefixes []string

	if walkInfo, wStatErr := os.Stat(walkRoot); wStatErr == nil && walkInfo.IsDir() {
		walkErr := filepath.WalkDir(walkRoot, func(p string, entry fs.DirEntry, wErr error) error {
			if err := ctx.Err(); err != nil {
				return err
			}
			if wErr != nil {
				if !os.IsNotExist(wErr) {
					if rel, ok := SyncRelativePath(folder.RootPath, p); ok {
						inconclusivePrefixes = append(inconclusivePrefixes, ExclusionPatternKey(rel))
					} else if p == folder.RootPath {
						inconclusivePrefixes = append(inconclusivePrefixes, "")
					}
				}
				if entry != nil && entry.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			if p == folder.RootPath {
				return nil
			}
			if IsDefaultIgnoredEntry(entry.Name(), entry.IsDir()) {
				if entry.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			if entry.Type()&os.ModeSymlink != 0 {
				if entry.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			rel, ok := SyncRelativePath(folder.RootPath, p)
			if !ok {
				return nil
			}
			if MatchDirOrGlobExclusions(exclusions, rel, entry.IsDir()) {
				if entry.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			if entry.IsDir() {
				return nil
			}
			info, infoErr := entry.Info()
			if infoErr != nil {
				if !os.IsNotExist(infoErr) {
					inconclusivePrefixes = append(inconclusivePrefixes, ExclusionPatternKey(rel))
				}
				return nil
			}
			if !info.Mode().IsRegular() {
				return nil
			}
			cleanP := filepath.Clean(p)
			key := pathIdx.KeyRegular(cleanP)
			diskByKey[key] = diskEntry{
				absPath:  cleanP,
				relPath:  rel,
				size:     info.Size(),
				modified: info.ModTime().UnixNano(),
			}
			return nil
		})
		if walkErr != nil {
			return ReconcileResult{}, walkErr
		}
	} else if wStatErr != nil && !os.IsNotExist(wStatErr) && subtreePrefixKey != "" {
		inconclusivePrefixes = append(inconclusivePrefixes, subtreePrefixKey)
	}

	// 3. 构建 DB 索引（按平台归一化 key 映射到 []SyncLinkedSource）
	dbByKey := make(map[string][]storage.SyncLinkedSource, len(linked))
	var scopeLinked []storage.SyncLinkedSource
	for _, item := range linked {
		rel, ok := SyncRelativePath(folder.RootPath, item.Location)
		if subtreePrefixKey != "" {
			if !ok {
				continue
			}
			relKey := ExclusionPatternKey(rel)
			if relKey != subtreePrefixKey && !strings.HasPrefix(relKey, subtreePrefixKey+"/") {
				continue
			}
		}
		scopeLinked = append(scopeLinked, item)
		key := pathIdx.Key(item.Location)
		dbByKey[key] = append(dbByKey[key], item)
	}

	var result ReconcileResult
	needHashBackfill := false

	// 4. 识别同路径现存项（刷新原子保存/修改后的指纹，或自愈已失效项）与差集（新增、缺失）
	var missingItems []storage.SyncLinkedSource
	missingSet := make(map[string]bool)
	for _, item := range scopeLinked {
		key := pathIdx.Key(item.Location)
		disk, exists := diskByKey[key]
		if exists {
			if !item.Available {
				s.reportSyncAvailability(ctx, item.SourceID, true)
				result.UpdatedIDs = append(result.UpdatedIDs, item.ResourceID)
			}
			if !item.HasFingerprint || item.Fingerprint.Size != disk.size || item.Fingerprint.Modified != disk.modified {
				if info, err := os.Stat(disk.absPath); ClassifyFileStat(err, info) == FileServable {
					state := fingerprintInfo(disk.absPath, info)
					_ = s.db.WithTx(ctx, func(tx *sql.Tx) error {
						return (storage.FingerprintStore{}).Upsert(ctx, tx, item.SourceID, item.Location, state)
					})
					needHashBackfill = true
					result.UpdatedIDs = append(result.UpdatedIDs, item.ResourceID)
				}
			}
			continue
		}
		if !item.Available {
			// 历史已标记失效的已编辑资源不重复计入本轮新增缺失，防止反复触发比例熔断死循环。
			continue
		}
		if rel, ok := SyncRelativePath(folder.RootPath, item.Location); ok && isUnderInconclusive(ExclusionPatternKey(rel), inconclusivePrefixes) {
			continue
		}
		missingItems = append(missingItems, item)
		missingSet[item.SourceID] = true
	}

	var newDiskEntries []diskEntry
	for key, disk := range diskByKey {
		if _, exists := dbByKey[key]; !exists {
			newDiskEntries = append(newDiskEntries, disk)
		}
	}
	sort.Slice(newDiskEntries, func(i, j int) bool { return newDiskEntries[i].relPath < newDiskEntries[j].relPath })

	// 5. 跨批 identity 移动配对（仅对差集新增文件调 fileIdentity；仅匹配 available=1 或本批缺失的 linked）
	matchedMissingSourceIDs := make(map[string]bool)
	var unmatchedNew []diskEntry
	if len(newDiskEntries) > 0 {
		// 仅建立 available=1 或本批刚消失的候选 identity 索引，防历史 available=0 的 inode 复用劫持。
		byIdentity := make(map[string][]storage.SyncLinkedSource)
		for _, item := range linked {
			if item.Fingerprint.Identity == "" {
				continue
			}
			if !item.Available && !missingSet[item.SourceID] {
				continue
			}
			byIdentity[item.Fingerprint.Identity] = append(byIdentity[item.Fingerprint.Identity], item)
		}

		for _, disk := range newDiskEntries {
			if ctx.Err() != nil {
				return result, ctx.Err()
			}
			info, statErr := os.Stat(disk.absPath)
			if ClassifyFileStat(statErr, info) != FileServable {
				continue
			}
			fp := fingerprintInfo(disk.absPath, info)
			if fp.Identity != "" {
				if candidates := byIdentity[fp.Identity]; len(candidates) > 0 {
					if matched, ok := pickIdentityMoveCandidate(candidates, matchedMissingSourceIDs, fp); ok {
						if moved, moveErr := s.applyInPlaceMove(ctx, folder, matched, disk, fp, pathIdx); moveErr == nil && moved {
							matchedMissingSourceIDs[matched.SourceID] = true
							result.UpdatedIDs = append(result.UpdatedIDs, matched.ResourceID)
							continue
						}
					}
				}
			}
			unmatchedNew = append(unmatchedNew, disk)
		}
	}

	// 6. 过滤掉已被移动配对消费的缺失项，执行保护性熔断守卫
	finalMissing := make([]storage.SyncLinkedSource, 0, len(missingItems))
	for _, item := range missingItems {
		if !matchedMissingSourceIDs[item.SourceID] {
			finalMissing = append(finalMissing, item)
		}
	}

	totalActive := 0
	for _, item := range linked {
		if item.Available {
			totalActive++
		}
	}
	if len(finalMissing) >= SyncMassDeleteMinCount && totalActive > 0 && len(finalMissing)*2 >= totalActive {
		allowProceed := false
		if opts.ConfirmMassDelete {
			if snap, ok := s.syncState.getBreaker(folderID); ok && snap.generation == opts.ConfirmGeneration && len(finalMissing) <= snap.missingCount {
				allowProceed = true
				s.syncState.clearBreaker(folderID)
			} else {
				// 应用重启导致内存代际丢失或缺失规模扩大时，先刷新最新熔断快照并推送前端，避免目录永久锁死。
				s.syncState.setBreaker(folderID, len(finalMissing))
				_ = s.updateFolderStatus(ctx, folderID, storage.SyncFolderStatusPausedMassDelete, "", 0)
				s.emitSyncFolderEvent(ctx, folderID, false, 0, 0)
				return ReconcileResult{TrippedState: storage.SyncFolderStatusPausedMassDelete}, ErrSyncRecoveryGenerationStale
			}
		}
		if !allowProceed {
			s.syncState.setBreaker(folderID, len(finalMissing))
			_ = s.updateFolderStatus(ctx, folderID, storage.SyncFolderStatusPausedMassDelete, "", 0)
			s.emitSyncFolderEvent(ctx, folderID, false, 0, 0)
			return ReconcileResult{TrippedState: storage.SyncFolderStatusPausedMassDelete}, nil
		}
	}

	// 6.5 运行期实时对账时，同步目录内非排除范围的手动资源（manual=true）若原路径消失，
	// 优先基于本次未配对新增路径静默跟随（防产生重复自动同步资源），否则直接标记为已失效。
	// 冷启动/首扫/手动刷新/唤醒扫描保持 FollowManualMoves=false，只做只读可用性对账。
	if opts.FollowManualMoves {
		unmatchedNew = s.reconcileManualSourcesInFolder(ctx, folder, exclusions, linked, unmatchedNew, true, &result)
	}

	// 7. 批量入库未配对新增项（校验 deleted_file 与库内任意既有 file Source 查重）
	if len(unmatchedNew) > 0 {
		toCreate := make([]diskEntry, 0, len(unmatchedNew))
		for _, disk := range unmatchedNew {
			if _, deleted := MatchDeletedFileExclusions(exclusions, disk.relPath); deleted {
				continue
			}
			if pathIdx.HasKeyRegular(disk.absPath) {
				continue
			}
			toCreate = append(toCreate, disk)
		}

		totalToCreate := len(toCreate)
		createdDone := 0
		for start := 0; start < totalToCreate; start += SyncBatchTxSize {
			if ctx.Err() != nil {
				return result, ctx.Err()
			}
			end := min(start+SyncBatchTxSize, totalToCreate)
			added, batchErr := s.createAutoSyncedBatch(ctx, folder, toCreate[start:end])
			if batchErr != nil {
				return result, batchErr
			}
			result.AddedIDs = append(result.AddedIDs, added...)
			createdDone += end - start
			if opts.IsInitialScan {
				s.emitSyncFolderEvent(ctx, folderID, true, createdDone, totalToCreate)
			}
		}
		if len(result.AddedIDs) > 0 {
			needHashBackfill = true
		}
	}

	// 8. 执行缺失项的分级删除或转失效
	for _, item := range finalMissing {
		if ctx.Err() != nil {
			return result, ctx.Err()
		}
		verdict, _ := ProbeFileServability(item.Location)
		if verdict != FileDefinitelyUnavailable {
			continue
		}
		if IsUneditedAutoSynced(item) {
			if err := s.DeleteAutoSyncedResource(ctx, item.ResourceID); err == nil {
				result.RemovedIDs = append(result.RemovedIDs, item.ResourceID)
			}
		} else if item.Available {
			s.reportSyncAvailability(ctx, item.SourceID, false)
			result.UpdatedIDs = append(result.UpdatedIDs, item.ResourceID)
		}
	}

	// 9. 非移动跟随对账（首扫、冷启动、手动/唤醒恢复）启用手动资源只读自愈时，仅执行只读探测（不触发移动跟随）
	if opts.IncludeManualHealth && !opts.FollowManualMoves {
		_ = s.reconcileManualSourcesInFolder(ctx, folder, exclusions, linked, nil, false, nil)
	}

	// 10. 更新目录状态为 active 并清除熔断快照
	s.syncState.clearBreaker(folderID)
	nextStatus := folder.Status
	nextErr := folder.LastError
	if nextStatus != storage.SyncFolderStatusDegraded {
		nextStatus = storage.SyncFolderStatusActive
		nextErr = ""
	}
	_ = s.updateFolderStatus(ctx, folderID, nextStatus, nextErr, time.Now().UnixMilli())
	s.emitSyncFolderEvent(ctx, folderID, false, 0, 0)

	if needHashBackfill {
		s.TriggerHashBackfill()
	}

	s.emitSyncBatch(SyncBatchEvent{
		FolderID:   folderID,
		AddedIDs:   dedupStrings(result.AddedIDs),
		UpdatedIDs: dedupStrings(result.UpdatedIDs),
		RemovedIDs: dedupStrings(result.RemovedIDs),
		FullReload: opts.IsInitialScan && len(result.AddedIDs) > 0,
	})
	return result, nil
}

// RetrySyncFolder 重新检测 paused_root_missing 目录并在可达后恢复同步。
func (s *Library) RetrySyncFolder(ctx context.Context, folderID string) (ReconcileResult, error) {
	folder, err := s.sync.GetFolder(ctx, s.db.SqlDB(), folderID)
	if err != nil {
		if errors.Is(err, storage.ErrSyncFolderNotFound) {
			return ReconcileResult{}, ErrSyncFolderNotFound
		}
		return ReconcileResult{}, err
	}
	info, statErr := os.Stat(folder.RootPath)
	if statErr != nil || !info.IsDir() {
		errMsg := ""
		if statErr != nil {
			errMsg = statErr.Error()
		}
		_ = s.updateFolderStatus(ctx, folderID, storage.SyncFolderStatusPausedRootMissing, errMsg, 0)
		s.emitSyncFolderEvent(ctx, folderID, false, 0, 0)
		return ReconcileResult{TrippedState: storage.SyncFolderStatusPausedRootMissing}, nil
	}
	_ = s.updateFolderStatus(ctx, folderID, storage.SyncFolderStatusActive, "", 0)
	return s.ReconcileSyncFolder(ctx, folderID, ReconcileOptions{IncludeManualHealth: true})
}

// ConfirmSyncFolderMassDelete 用户确认 paused_mass_delete 快照后放行本轮对账。
func (s *Library) ConfirmSyncFolderMassDelete(ctx context.Context, folderID string, generation int64) (ReconcileResult, error) {
	return s.ReconcileSyncFolder(ctx, folderID, ReconcileOptions{
		ConfirmMassDelete:   true,
		ConfirmGeneration:   generation,
		IncludeManualHealth: true,
	})
}

// ReconcileSinglePath 用于恢复某条 deleted_file 或单路径增量事件补扫。
func (s *Library) ReconcileSinglePath(ctx context.Context, folderID string, relPath string) (ReconcileResult, error) {
	folder, err := s.sync.GetFolder(ctx, s.db.SqlDB(), folderID)
	if err != nil || !folder.Enabled {
		return ReconcileResult{}, err
	}
	if folder.Status == storage.SyncFolderStatusPausedRootMissing || folder.Status == storage.SyncFolderStatusPausedMassDelete {
		return ReconcileResult{TrippedState: folder.Status}, nil
	}
	normRel := NormalizeExclusionPattern(relPath)
	if normRel == "" {
		return ReconcileResult{}, nil
	}
	absPath := filepath.Join(folder.RootPath, filepath.FromSlash(normRel))
	if _, ok := SyncRelativePath(folder.RootPath, absPath); !ok {
		return ReconcileResult{}, ErrSyncExclusionOutsideRoot
	}
	info, statErr := os.Stat(absPath)
	if ClassifyFileStat(statErr, info) != FileServable {
		return ReconcileResult{}, nil
	}
	exclusions, err := s.sync.ListExclusionsByFolder(ctx, s.db.SqlDB(), folderID)
	if err != nil {
		return ReconcileResult{}, err
	}
	if MatchDirOrGlobExclusions(exclusions, normRel, false) {
		return ReconcileResult{}, nil
	}
	if _, deleted := MatchDeletedFileExclusions(exclusions, normRel); deleted {
		return ReconcileResult{}, nil
	}
	existingKeys, err := s.existingFileSourceKeySet(ctx, s.db.SqlDB())
	if err != nil {
		return ReconcileResult{}, err
	}
	if existingKeys[PlatformPathKey(ResolvePathForSyncComparison(absPath))] {
		return ReconcileResult{}, nil
	}
	added, err := s.createAutoSyncedBatch(ctx, folder, []diskEntry{{
		absPath:  filepath.Clean(absPath),
		relPath:  normRel,
		size:     info.Size(),
		modified: info.ModTime().UnixNano(),
	}})
	if err != nil {
		return ReconcileResult{}, err
	}
	if len(added) > 0 {
		s.TriggerHashBackfill()
		s.emitSyncBatch(SyncBatchEvent{FolderID: folderID, AddedIDs: added})
		s.emitSyncFolderEvent(ctx, folderID, false, 0, 0)
	}
	return ReconcileResult{AddedIDs: added}, nil
}

func (s *Library) createAutoSyncedBatch(ctx context.Context, folder storage.SyncFolderModel, entries []diskEntry) ([]string, error) {
	if len(entries) == 0 {
		return nil, nil
	}
	type preparedItem struct {
		disk      diskEntry
		fp        fileFingerprint
		mediaMeta MediaMeta
	}
	prepared := make([]preparedItem, 0, len(entries))
	for _, disk := range entries {
		info, err := os.Stat(disk.absPath)
		if ClassifyFileStat(err, info) != FileServable {
			continue
		}
		var mm MediaMeta
		kind := ResourceKindForFile(disk.absPath)
		fields := ExpectedFileMetaFields(kind, disk.absPath)
		if fields != 0 && s.ingest.mediaProber != nil {
			if probed, ok := s.ingest.mediaProber.ProbeFileMediaMeta(ctx, disk.absPath, kind); ok {
				mm = filterMediaMeta(probed.Meta, fields)
			}
		}
		prepared = append(prepared, preparedItem{
			disk:      disk,
			fp:        fingerprintInfo(disk.absPath, info),
			mediaMeta: mm,
		})
	}
	if len(prepared) == 0 {
		return nil, nil
	}

	now := time.Now().UnixMilli()
	addedIDs := make([]string, 0, len(prepared))
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		// 事务内二次校验排除规则与既有路径，根治 TOCTOU 竞态。
		exclusions, err := s.sync.ListExclusionsByFolder(ctx, tx, folder.ID)
		if err != nil {
			return err
		}
		existingKeys, err := s.existingFileSourceKeySet(ctx, tx)
		if err != nil {
			return err
		}
		fpStore := storage.FingerprintStore{}
		for i, item := range prepared {
			if MatchDirOrGlobExclusions(exclusions, item.disk.relPath, false) {
				continue
			}
			if _, deleted := MatchDeletedFileExclusions(exclusions, item.disk.relPath); deleted {
				continue
			}
			pathKey := PlatformPathKey(ResolvePathForSyncComparison(item.disk.absPath))
			if existingKeys[pathKey] {
				continue
			}
			ts := now + int64(i)
			resID := id.NewID()
			srcID := id.NewID()
			if err := s.resources.Insert(ctx, tx, Resource{
				ID:        resID,
				Title:     fileDefaultTitle(item.disk.absPath),
				Note:      "",
				CreatedAt: ts,
				UpdatedAt: ts,
			}); err != nil {
				return err
			}
			if err := s.sources.Insert(ctx, tx, Source{
				ID:           srcID,
				ResourceID:   resID,
				Type:         storage.SourceTypeFile,
				Location:     item.disk.absPath,
				Available:    true,
				IsPreferred:  true,
				OrderIndex:   0,
				MetadataJSON: "",
				CreatedAt:    ts,
				UpdatedAt:    ts,
			}); err != nil {
				return err
			}
			if err := fpStore.Upsert(ctx, tx, srcID, item.disk.absPath, item.fp); err != nil {
				return err
			}
			if item.mediaMeta.Width > 0 || item.mediaMeta.Height > 0 || item.mediaMeta.DurationMs > 0 {
				if err := s.sources.UpsertMediaMeta(ctx, tx, srcID, item.mediaMeta.Width, item.mediaMeta.Height, item.mediaMeta.DurationMs, ts); err != nil {
					return err
				}
			}
			if err := s.sync.InsertResourceMeta(ctx, tx, storage.SyncResourceMetaModel{
				ResourceID:  resID,
				TitleEdited: false,
			}); err != nil {
				return err
			}
			if err := s.sync.InsertSourceLink(ctx, tx, storage.SyncSourceLinkModel{
				SourceID: srcID,
				FolderID: folder.ID,
			}); err != nil {
				return err
			}
			existingKeys[pathKey] = true
			addedIDs = append(addedIDs, resID)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return addedIDs, nil
}

// pickIdentityMoveCandidate 按 identity 挑选唯一可信的移动源，防硬链接覆盖与误配。
func pickIdentityMoveCandidate(candidates []storage.SyncLinkedSource, alreadyMatched map[string]bool, fp fileFingerprint) (storage.SyncLinkedSource, bool) {
	var viable []storage.SyncLinkedSource
	for _, c := range candidates {
		if alreadyMatched[c.SourceID] {
			continue
		}
		if c.HasFingerprint && c.Fingerprint.Size != fp.Size {
			continue
		}
		// 仅当旧路径已明确消失时才认定为移动/重命名；若旧路径仍 FileServable 则是硬链接，跳过。
		if verdict, _ := ProbeFileServability(c.Location); verdict != FileDefinitelyUnavailable {
			continue
		}
		viable = append(viable, c)
	}
	if len(viable) == 1 {
		return viable[0], true
	}
	if len(viable) > 1 {
		var exact []storage.SyncLinkedSource
		for _, c := range viable {
			if c.HasFingerprint && c.Fingerprint.Modified == fp.Modified {
				exact = append(exact, c)
			}
		}
		if len(exact) == 1 {
			return exact[0], true
		}
	}
	return storage.SyncLinkedSource{}, false
}

// applyInPlaceMove 同事务原位更新 sources.location、source_fingerprints.location（保留 hash）、
// 未编辑标题（不置 title_edited=1）并清除目标路径上的 deleted_file 排除项。
func (s *Library) applyInPlaceMove(
	ctx context.Context,
	folder storage.SyncFolderModel,
	src storage.SyncLinkedSource,
	disk diskEntry,
	fp fileFingerprint,
	pathIdx *filePathIndex,
) (bool, error) {
	now := time.Now().UnixMilli()
	moved := false
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		exclusions, err := s.sync.ListExclusionsByFolder(ctx, tx, folder.ID)
		if err != nil {
			return err
		}
		// 全局唯一约束：若目标路径已被其他资源占用，直接跳过且不删除既有 deleted_file 排除项。
		if pathIdx != nil {
			if len(pathIdx.Conflicts(disk.absPath, src.SourceID)) > 0 {
				return nil
			}
			// 事务内对照最新全量 file Source 执行规范化查重（已入索引且未变更条目 O(1) 跳过，
			// 仅对并发新增或变更路径走同一 PlatformPathKey + symlink 归一化口径），防大小写/symlink 并发穿透。
			liveFiles, listErr := s.sources.ListFileSources(ctx, tx)
			if listErr != nil {
				return listErr
			}
			if pathIdx.HasNormalizedConflictAgainst(disk.absPath, src.SourceID, liveFiles) {
				return nil
			}
		} else {
			conflicts, err := s.findConflictingSourcesTx(ctx, tx, storage.SourceTypeFile, disk.absPath, src.SourceID)
			if err != nil {
				return err
			}
			if len(conflicts) > 0 {
				return nil
			}
		}
		// 清除目标路径上的 deleted_file（以用户本地主动重命名为准），仅二次校验 dir/glob。
		if delExcl, matched := MatchDeletedFileExclusions(exclusions, disk.relPath); matched {
			if err := s.sync.DeleteExclusion(ctx, tx, delExcl.ID); err != nil && !errors.Is(err, storage.ErrSyncExclusionNotFound) {
				return err
			}
		}
		if MatchDirOrGlobExclusions(exclusions, disk.relPath, false) {
			return nil
		}
		if err := s.sources.UpdateLocation(ctx, tx, src.SourceID, disk.absPath, now); err != nil {
			return err
		}
		fpStore := storage.FingerprintStore{}
		if src.HasFingerprint {
			if err := fpStore.UpdateLocation(ctx, tx, src.SourceID, disk.absPath); err != nil {
				return err
			}
		} else {
			if err := fpStore.Upsert(ctx, tx, src.SourceID, disk.absPath, fp); err != nil {
				return err
			}
		}
		if !src.TitleEdited {
			// 内部写路径：不置 sync_resource_meta.title_edited = 1。
			if err := s.resources.UpdateTitle(ctx, tx, src.ResourceID, fileDefaultTitle(disk.absPath), now); err != nil {
				return err
			}
		}
		moved = true
		return nil
	})
	if err == nil && moved {
		if pathIdx != nil {
			pathIdx.UpdateMove(src.Location, disk.absPath, src.SourceID)
		}
		if !src.Available {
			// 可用性翻转严格经 AvailabilityGate 落库并派发事件。
			s.reportSyncAvailability(ctx, src.SourceID, true)
		}
	} else if err != nil && pathIdx != nil {
		pathIdx.Invalidate(disk.absPath)
	}
	return moved, err
}

func (s *Library) reconcileManualSourcesInFolder(
	ctx context.Context,
	folder storage.SyncFolderModel,
	exclusions []storage.SyncExclusionModel,
	linked []storage.SyncLinkedSource,
	unmatchedNew []diskEntry,
	followMoves bool,
	result *ReconcileResult,
) []diskEntry {
	allSources, err := s.sources.ListFileSources(ctx, s.db.SqlDB())
	if err != nil {
		return unmatchedNew
	}
	linkedSet := make(map[string]bool, len(linked))
	for _, item := range linked {
		linkedSet[item.SourceID] = true
	}

	remaining := unmatchedNew
	for _, src := range allSources {
		if ctx.Err() != nil {
			return remaining
		}
		if linkedSet[src.ID] {
			continue
		}
		rel, ok := SyncRelativePath(folder.RootPath, src.Location)
		if !ok || matchDirOnlyExclusions(exclusions, rel) {
			continue
		}
		verdict, _ := ProbeFileServability(src.Location)
		switch verdict {
		case FileServable:
			if !src.Available {
				s.reportSyncAvailability(ctx, src.ID, true)
				if result != nil {
					result.UpdatedIDs = append(result.UpdatedIDs, src.ResourceID)
				}
			}
		case FileDefinitelyUnavailable:
			if !src.Available {
				continue
			}
			if followMoves {
				recentCreates := make([]string, 0, len(remaining))
				for _, disk := range remaining {
					recentCreates = append(recentCreates, disk.absPath)
				}
				followed, followErr := s.FollowMovedFile(ctx, src.ID, recentCreates)
				if followErr != nil && ctx.Err() != nil {
					return remaining
				}
				if followErr == nil && followed {
					if updated, getErr := s.sources.Get(ctx, s.db.SqlDB(), src.ID); getErr == nil {
						matchedKey := PlatformPathKey(ResolvePathForSyncComparison(updated.Location))
						filtered := remaining[:0]
						for _, disk := range remaining {
							if PlatformPathKey(ResolvePathForSyncComparison(disk.absPath)) == matchedKey {
								continue
							}
							filtered = append(filtered, disk)
						}
						remaining = filtered
					}
					if result != nil {
						result.UpdatedIDs = append(result.UpdatedIDs, src.ResourceID)
					}
					continue
				}
			}
			s.reportSyncAvailability(ctx, src.ID, false)
			if result != nil {
				result.UpdatedIDs = append(result.UpdatedIDs, src.ResourceID)
			}
		}
	}
	return remaining
}

func matchDirOnlyExclusions(exclusions []storage.SyncExclusionModel, relPath string) bool {
	for _, e := range exclusions {
		if (e.Kind == storage.SyncExclusionKindDir || e.Kind == storage.SyncExclusionKindFile) && MatchExclusion(e, relPath, false) {
			return true
		}
	}
	return false
}

func (s *Library) updateFolderStatus(ctx context.Context, folderID string, status storage.SyncFolderStatus, lastError string, lastSyncedAt int64) error {
	var prevStatus storage.SyncFolderStatus
	err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		if f, gErr := s.sync.GetFolder(ctx, tx, folderID); gErr == nil {
			prevStatus = f.Status
		}
		return s.sync.UpdateFolderStatus(ctx, tx, folderID, status, lastError, lastSyncedAt)
	})
	if err == nil && prevStatus != status {
		// 状态进出 paused_* 时通知 watch.Watcher 重建索引，及时接管或释放目录内 manual=true 文件。
		s.resyncIndex()
	}
	return err
}

func (s *Library) existingFileSourceKeySet(ctx context.Context, q storage.Queryer) (map[string]bool, error) {
	locs, err := s.sources.ListFileSourceLocations(ctx, q)
	if err != nil {
		return nil, err
	}
	idx := newFilePathIndexFromLocations(locs)
	keys := make(map[string]bool, len(idx.byKey))
	for k := range idx.byKey {
		keys[k] = true
	}
	return keys, nil
}

func isUnderInconclusive(relKey string, prefixes []string) bool {
	for _, prefix := range prefixes {
		if prefix == "" || relKey == prefix || strings.HasPrefix(relKey, prefix+"/") {
			return true
		}
	}
	return false
}

func dedupStrings(in []string) []string {
	if len(in) == 0 {
		return nil
	}
	seen := make(map[string]bool, len(in))
	out := make([]string, 0, len(in))
	for _, v := range in {
		if !seen[v] {
			seen[v] = true
			out = append(out, v)
		}
	}
	return out
}

// Media404Action 表示媒体 404 兜底请求在同步归属与熔断判定后的路由动作。
// 从 1 开始枚举以确保零值不落入任何放行/回退分支。
type Media404Action int

const (
	// Media404FallbackGate 表示 Source 不归属活跃同步目录或位于 dir 排除范围内，交由 AvailabilityGate 兜底落库。
	Media404FallbackGate Media404Action = iota + 1
	// Media404NotifySync 表示 Source 归属活跃且非熔断的同步目录，通知 syncwatch 快速复核。
	Media404NotifySync
	// Media404SuppressCircuitOpen 表示所属同步目录处于熔断态，禁止媒体 404 穿透保护。
	Media404SuppressCircuitOpen
)

// Media404Route 描述单次媒体 404 路由判定结果。
type Media404Route struct {
	Action   Media404Action
	FolderID string
}

func isSyncFolderCircuitOpen(status storage.SyncFolderStatus) bool {
	return status == storage.SyncFolderStatusPausedRootMissing || status == storage.SyncFolderStatusPausedMassDelete
}

func isSyncFolderActive(enabled bool, status storage.SyncFolderStatus) bool {
	return enabled && !isSyncFolderCircuitOpen(status)
}

func isLocationInSyncScope(location, rootPath string, dirExclusions []storage.SyncExclusionModel) bool {
	rel, ok := SyncRelativePath(rootPath, location)
	if !ok {
		return false
	}
	for _, dirExcl := range dirExclusions {
		if (dirExcl.Kind == storage.SyncExclusionKindDir || dirExcl.Kind == storage.SyncExclusionKindFile) &&
			MatchExclusion(dirExcl, rel, false) {
			return false
		}
	}
	return true
}

// ResolveMedia404Route 根据 Source 的同步归属、目录启用/熔断状态与 dir 排除规则判定媒体 404 路由动作。
// 任意 DB 读取错误均直接向上返回（fail-closed），不穿透至 AvailabilityGate。
func (s *Library) ResolveMedia404Route(ctx context.Context, sourceID string) (Media404Route, error) {
	if sourceID == "" {
		return Media404Route{Action: Media404FallbackGate}, nil
	}
	route := Media404Route{Action: Media404FallbackGate}
	err := s.db.WithReadTx(ctx, func(tx *sql.Tx) error {
		ownerships, err := s.sync.ListSourceSyncOwnership(ctx, tx, []string{sourceID})
		if err != nil {
			return err
		}
		if len(ownerships) == 0 {
			return nil
		}
		var enabledOwners []storage.SourceSyncOwnership
		for _, owner := range ownerships {
			if !owner.Enabled {
				continue
			}
			if isSyncFolderCircuitOpen(owner.Status) {
				route = Media404Route{
					Action:   Media404SuppressCircuitOpen,
					FolderID: owner.FolderID,
				}
				return nil
			}
			enabledOwners = append(enabledOwners, owner)
		}
		if len(enabledOwners) == 0 {
			return nil
		}
		src, err := s.sources.Get(ctx, tx, sourceID)
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return nil
			}
			return err
		}
		for _, owner := range enabledOwners {
			exclusions, err := s.sync.ListExclusionsByFolder(ctx, tx, owner.FolderID)
			if err != nil {
				return err
			}
			if isLocationInSyncScope(src.Location, owner.RootPath, exclusions) {
				route = Media404Route{
					Action:   Media404NotifySync,
					FolderID: owner.FolderID,
				}
				return nil
			}
		}
		return nil
	})
	if err != nil {
		return Media404Route{}, err
	}
	return route, nil
}

// SetSyncFolderStatus 供同步监听协调器在遇到 ENOSPC 降级或根目录失效时更新结构化状态。
func (s *Library) SetSyncFolderStatus(ctx context.Context, folderID string, status storage.SyncFolderStatus, lastError string) error {
	if err := s.updateFolderStatus(ctx, folderID, status, lastError, 0); err != nil {
		return err
	}
	s.emitSyncFolderEvent(ctx, folderID, false, 0, 0)
	return nil
}
