package core

import (
	"context"
	"runtime"
	"sort"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

type sourceInputOptions struct {
	requireServableFile bool
}

// prepareSourceInput 统一执行入口归一化与可用性探测，供纳入、追加、更换与找回路径复用。
// requireServableFile 为 true 时，本地文件不可服务直接返回 ErrFileNotServable；
// 网络链接格式合法即可通过（探测不可达时由 outcome.available() == false 表达）。
func (s *Library) prepareSourceInput(
	ctx context.Context,
	input string,
	srcType storage.SourceType,
	origin MutationOrigin,
	opts sourceInputOptions,
) (string, probeOutcome, error) {
	location, err := s.ingest.normalizeInput(input, srcType)
	if err != nil {
		return "", probeOutcome{}, err
	}
	outcome, probeErr := s.probeForOrigin(ctx, location, srcType, origin)
	if probeErr != nil {
		return "", probeOutcome{}, probeErr
	}
	if srcType == storage.SourceTypeFile && opts.requireServableFile && !outcome.available() {
		return "", probeOutcome{}, ErrFileNotServable
	}
	return location, outcome, nil
}

// findConflictingSourcesTx 按统一口径查找库内已占用 (srcType, location) 的其他 Source（排除 excludeSourceID）。
// 在大小写不敏感平台（darwin/windows）上对本地文件叠加 PlatformPathKey 比对，保证与同步目录去重口径一致。
func (s *Library) findConflictingSourcesTx(
	ctx context.Context,
	q storage.Queryer,
	srcType storage.SourceType,
	location string,
	excludeSourceID string,
) ([]Source, error) {
	if location == "" {
		return nil, nil
	}
	var candidates []Source
	if srcType == storage.SourceTypeFile && (runtime.GOOS == "darwin" || runtime.GOOS == "windows") {
		allFiles, listErr := s.sources.ListFileSources(ctx, q)
		if listErr != nil {
			return nil, listErr
		}
		idx := newFilePathIndex(allFiles)
		return idx.Conflicts(location, excludeSourceID), nil
	} else {
		existing, listErr := s.sources.ListSourcesByLocations(ctx, q, srcType, []string{location})
		if listErr != nil {
			return nil, listErr
		}
		for _, src := range existing {
			if src.ID == excludeSourceID || src.IsEmpty() {
				continue
			}
			candidates = append(candidates, src)
		}
	}
	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].ResourceID != candidates[j].ResourceID {
			return candidates[i].ResourceID < candidates[j].ResourceID
		}
		return candidates[i].ID < candidates[j].ID
	})
	return candidates, nil
}

// buildLocationConflictErrorTx 为冲突 Source 集合补充所属资源标题，构造确定性排序的 LocationConflictError。
func (s *Library) buildLocationConflictErrorTx(
	ctx context.Context,
	q storage.Queryer,
	location string,
	conflicts []Source,
) *LocationConflictError {
	if len(conflicts) == 0 {
		return nil
	}
	resIDs := make([]string, 0, len(conflicts))
	seenRes := make(map[string]struct{}, len(conflicts))
	for _, src := range conflicts {
		if _, dup := seenRes[src.ResourceID]; !dup {
			seenRes[src.ResourceID] = struct{}{}
			resIDs = append(resIDs, src.ResourceID)
		}
	}
	titleByRes := make(map[string]string, len(resIDs))
	if rows, err := s.resources.GetByIDs(ctx, q, resIDs); err == nil {
		for _, res := range rows {
			titleByRes[res.ID] = res.Title
		}
	}
	items := make([]SourceLocationConflict, 0, len(conflicts))
	for _, src := range conflicts {
		items = append(items, SourceLocationConflict{
			ResourceID:    src.ResourceID,
			ResourceTitle: titleByRes[src.ResourceID],
			SourceID:      src.ID,
			Location:      src.Location,
		})
	}
	return &LocationConflictError{
		ExistingResourceID: items[0].ResourceID,
		Location:           location,
		Conflicts:          items,
	}
}

// loadOccupiedFilePathKeys 预加载库内已被其他文件 Source 占用的规范化路径集合（供扫描与文件移动检测排除冲突候选）。
func (s *Library) loadOccupiedFilePathKeys(ctx context.Context, q storage.Queryer, excludeSourceID string) (map[string]struct{}, error) {
	files, err := s.sources.ListFileSources(ctx, q)
	if err != nil {
		return nil, err
	}
	idx := newFilePathIndex(files)
	occupied := make(map[string]struct{}, len(files))
	for _, src := range files {
		if src.ID == excludeSourceID || src.IsEmpty() {
			continue
		}
		occupied[idx.Key(src.Location)] = struct{}{}
	}
	return occupied, nil
}
