package core

import (
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// filePathIndex 是严格单次操作作用域（operation-scoped）的本地文件路径归一化索引。
// 它缓存父目录级 symlink 解析结果，避免同一目录下数千文件重复触发 filepath.EvalSymlinks 系统调用，
// 并维护规范化 PlatformPathKey -> []Source 映射用于冲突判定与原位移动更新。
// 严禁跨操作长期持有，防止外部文件系统变更导致 symlink 缓存失真。
type filePathIndex struct {
	dirCache     map[string]string
	byKey        map[string][]Source
	knownLocByID map[string]string
}

func newFilePathIndex(sources []Source) *filePathIndex {
	idx := &filePathIndex{
		dirCache:     make(map[string]string, 16),
		byKey:        make(map[string][]Source, len(sources)),
		knownLocByID: make(map[string]string, len(sources)),
	}
	for _, src := range sources {
		if src.IsEmpty() {
			continue
		}
		key := idx.Key(src.Location)
		idx.byKey[key] = append(idx.byKey[key], src)
		if src.ID != "" {
			idx.knownLocByID[src.ID] = src.Location
		}
	}
	return idx
}

func newFilePathIndexFromLocations(locations []string) *filePathIndex {
	idx := &filePathIndex{
		dirCache: make(map[string]string, 16),
		byKey:    make(map[string][]Source, len(locations)),
	}
	for _, loc := range locations {
		if loc == "" {
			continue
		}
		key := idx.Key(loc)
		idx.byKey[key] = append(idx.byKey[key], Source{Location: loc})
	}
	return idx
}

func (idx *filePathIndex) resolveDir(dir string) string {
	if resolved, ok := idx.dirCache[dir]; ok {
		return resolved
	}
	resolved := ResolvePathForSyncComparison(dir)
	idx.dirCache[dir] = resolved
	return resolved
}

// Resolve 复用目录级 symlink 缓存解析路径；若目标本身为符号链接则回退全量 ResolvePathForSyncComparison。
func (idx *filePathIndex) Resolve(raw string) string {
	clean := filepath.Clean(strings.TrimSpace(raw))
	if clean == "" || clean == "." {
		return clean
	}
	dir := filepath.Dir(clean)
	if dir == clean {
		return idx.resolveDir(clean)
	}
	if info, err := os.Lstat(clean); err == nil && info.Mode()&os.ModeSymlink != 0 {
		return ResolvePathForSyncComparison(clean)
	}
	resolvedDir := idx.resolveDir(dir)
	return filepath.Clean(filepath.Join(resolvedDir, filepath.Base(clean)))
}

// ResolveRegular 仅用于调用方已确认非符号链接的普通文件（如 WalkDir 已过滤 ModeSymlink），零额外系统调用。
func (idx *filePathIndex) ResolveRegular(clean string) string {
	if clean == "" || clean == "." {
		return clean
	}
	dir := filepath.Dir(clean)
	if dir == clean {
		return idx.resolveDir(clean)
	}
	resolvedDir := idx.resolveDir(dir)
	return filepath.Clean(filepath.Join(resolvedDir, filepath.Base(clean)))
}

// Key 返回 raw 对应的跨平台规范化路径 key。
func (idx *filePathIndex) Key(raw string) string {
	return PlatformPathKey(idx.Resolve(raw))
}

// KeyRegular 返回已知非符号链接路径对应的跨平台规范化路径 key。
func (idx *filePathIndex) KeyRegular(clean string) string {
	return PlatformPathKey(idx.ResolveRegular(clean))
}

// HasKey 判断规范化路径是否已被任意 Source 占用。
func (idx *filePathIndex) HasKey(raw string) bool {
	return len(idx.byKey[idx.Key(raw)]) > 0
}

// HasKeyRegular 判断已知非符号链接路径是否已被任意 Source 占用。
func (idx *filePathIndex) HasKeyRegular(clean string) bool {
	return len(idx.byKey[idx.KeyRegular(clean)]) > 0
}

// Conflicts 返回占用同一规范化路径且非 excludeSourceID 的冲突 Source（确定性排序）。
// 大小写自重命名场景下（oldKey == newKey），由于排除了 sourceID 自身，不会误报冲突。
func (idx *filePathIndex) Conflicts(raw string, excludeSourceID string) []Source {
	list := idx.byKey[idx.Key(raw)]
	if len(list) == 0 {
		return nil
	}
	var conflicts []Source
	for _, src := range list {
		if src.ID == excludeSourceID || src.IsEmpty() {
			continue
		}
		conflicts = append(conflicts, src)
	}
	sort.Slice(conflicts, func(i, j int) bool {
		if conflicts[i].ResourceID != conflicts[j].ResourceID {
			return conflicts[i].ResourceID < conflicts[j].ResourceID
		}
		return conflicts[i].ID < conflicts[j].ID
	})
	return conflicts
}

// HasNormalizedConflictAgainst 在复用目录级 symlink 缓存的前提下，对照事务内最新全量 file Source
// 校验是否存在与 targetPath 同一规范化 key 的外部并发写入冲突。
// 已被索引追踪且 location 未变化的条目直接 O(1) 跳过（已在 Conflicts 预检中覆盖），
// 仅对快照之后新增或 location 发生变更的条目计算规范化 key。
func (idx *filePathIndex) HasNormalizedConflictAgainst(targetPath, excludeSourceID string, liveSources []Source) bool {
	targetKey := idx.Key(targetPath)
	for _, live := range liveSources {
		if live.ID == excludeSourceID || live.IsEmpty() {
			continue
		}
		if prevLoc, known := idx.knownLocByID[live.ID]; known && prevLoc == live.Location {
			continue
		}
		if idx.Key(live.Location) == targetKey {
			return true
		}
	}
	return false
}

// UpdateMove 仅在 OS 移动与 DB 事务均提交成功后增量更新索引；
// 显式豁免 oldKey == newKey 的大小写自重命名（仅原位刷新 Location）。
func (idx *filePathIndex) UpdateMove(oldPath, newPath string, sourceID string) {
	if sourceID != "" {
		if idx.knownLocByID == nil {
			idx.knownLocByID = make(map[string]string)
		}
		idx.knownLocByID[sourceID] = newPath
	}
	oldKey := idx.Key(oldPath)
	newKey := idx.Key(newPath)
	if oldKey == newKey {
		list := idx.byKey[oldKey]
		for i := range list {
			if list[i].ID == sourceID {
				list[i].Location = newPath
			}
		}
		return
	}
	var moved Source
	found := false
	if list := idx.byKey[oldKey]; len(list) > 0 {
		kept := list[:0]
		for _, src := range list {
			if src.ID == sourceID {
				moved = src
				moved.Location = newPath
				found = true
				continue
			}
			kept = append(kept, src)
		}
		if len(kept) == 0 {
			delete(idx.byKey, oldKey)
		} else {
			idx.byKey[oldKey] = kept
		}
	}
	if !found {
		moved = Source{ID: sourceID, Location: newPath}
	}
	idx.byKey[newKey] = append(idx.byKey[newKey], moved)
}

// Invalidate 在事务失败时使指定路径及其目录缓存失效，防止后续误判。
func (idx *filePathIndex) Invalidate(raw string) {
	clean := filepath.Clean(strings.TrimSpace(raw))
	if clean != "" && clean != "." {
		delete(idx.dirCache, filepath.Dir(clean))
	}
}
