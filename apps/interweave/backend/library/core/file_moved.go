package core

import (
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

const (
	movedFileLayer1Timeout          = 500 * time.Millisecond
	movedFileTargetedScanTimeout    = 2 * time.Second
	movedFileTargetedMaxDepth       = 3
	movedFileTargetedMaxVisitedDirs = 256
	movedFileTargetedMaxVisitedFile = 4096
)

// FindMovedFileCandidate 采用双层检测为即将失效的手动文件 Source 定位移动后的唯一新路径：
//  1. 实时层：优先检查 recentCreates（已监听目录内刚收到的 Create 事件路径）；
//  2. 定向扫描层：若移出到未监听目录，在短预算内对原目录父级及常见用户目录做轻量指纹扫描。
//
// 仅对手动添加的普通文件资源（Manual == true && Available == true）生效；必须唯一命中才返回 found=true。
// 同步文件夹托管资源（Manual == false）继续由 syncwatch 静默对账。
func (s *Library) FindMovedFileCandidate(ctx context.Context, sourceID string, recentCreates []string) (string, bool, error) {
	src, err := s.sources.Get(ctx, s.db.SqlDB(), sourceID)
	if err != nil {
		return "", false, err
	}
	if src.Type != storage.SourceTypeFile || !src.Available || src.Location == "" {
		return "", false, nil
	}
	res, err := s.resources.Get(ctx, s.db.SqlDB(), src.ResourceID)
	if err != nil {
		return "", false, err
	}
	if !res.Manual {
		return "", false, nil
	}

	fp, err := s.ingest.fingerprints.Get(ctx, sourceID)
	if err != nil || (fp.Identity == "" && fp.Hash == "") {
		return "", false, nil
	}

	oldClean := filepath.Clean(src.Location)
	occupiedKeys, err := s.loadOccupiedFilePathKeys(ctx, s.db.SqlDB(), src.ID)
	if err != nil {
		return "", false, err
	}
	matches := make(map[string]struct{})

	// 第 1 层：同目录重命名 / 已监听目录间移动（实时 Create 路径直接比对指纹，受显式小预算保护）。
	l1Ctx, l1Cancel := context.WithTimeout(ctx, movedFileLayer1Timeout)
	defer l1Cancel()
	for _, rawPath := range recentCreates {
		if l1Ctx.Err() != nil {
			break
		}
		candidatePath := filepath.Clean(rawPath)
		if candidatePath == "" || candidatePath == oldClean {
			continue
		}
		if _, taken := occupiedKeys[PlatformPathKey(ResolvePathForSyncComparison(candidatePath))]; taken {
			continue
		}
		if matchesStoredFingerprint(l1Ctx, candidatePath, fp) {
			matches[candidatePath] = struct{}{}
		}
	}

	if len(matches) == 1 {
		for newLoc := range matches {
			return newLoc, true, nil
		}
	}
	if len(matches) > 1 {
		return "", false, nil
	}

	// 第 2 层：移出到未监听目录时的轻量定向指纹扫描（严格限定深度、文件数与超时预算）。
	scanCtx, cancel := context.WithTimeout(ctx, movedFileTargetedScanTimeout)
	defer cancel()

	scanRoots := movedFileScanRoots(oldClean)
	visitedDirs := 0
	visitedFiles := 0

	for _, root := range scanRoots {
		if scanCtx.Err() != nil || visitedDirs >= movedFileTargetedMaxVisitedDirs || visitedFiles >= movedFileTargetedMaxVisitedFile {
			break
		}
		rootDepth := pathDepth(root)
		_ = filepath.WalkDir(root, func(path string, d fs.DirEntry, walkErr error) error {
			if scanCtx.Err() != nil || len(matches) > 1 {
				return filepath.SkipAll
			}
			if walkErr != nil {
				return nil
			}
			cleanPath := filepath.Clean(path)
			if d.IsDir() {
				if cleanPath != root && shouldSkipMovedScanDir(d.Name()) {
					return filepath.SkipDir
				}
				if pathDepth(cleanPath)-rootDepth > movedFileTargetedMaxDepth {
					return filepath.SkipDir
				}
				visitedDirs++
				if visitedDirs > movedFileTargetedMaxVisitedDirs {
					return filepath.SkipAll
				}
				return nil
			}
			visitedFiles++
			if visitedFiles > movedFileTargetedMaxVisitedFile {
				return filepath.SkipAll
			}
			if cleanPath == oldClean {
				return nil
			}
			if _, taken := occupiedKeys[PlatformPathKey(ResolvePathForSyncComparison(cleanPath))]; taken {
				return nil
			}
			if matchesStoredFingerprint(scanCtx, cleanPath, fp) {
				matches[cleanPath] = struct{}{}
				if len(matches) > 1 {
					return filepath.SkipAll
				}
			}
			return nil
		})
	}

	if len(matches) != 1 {
		return "", false, nil
	}
	for newLoc := range matches {
		return newLoc, true, nil
	}
	return "", false, nil
}

// FollowMovedFile 在运行期（前台或后台托盘）检测到手动文件原路径消失时，定位唯一新路径并静默跟随更新：
// 仅当目标路径可服务且无重复来源占用时更新成功并返回 true；否则返回 false，由调用方标记为已失效。
func (s *Library) FollowMovedFile(ctx context.Context, sourceID string, recentCreates []string) (bool, error) {
	newLocation, found, err := s.FindMovedFileCandidate(ctx, sourceID, recentCreates)
	if err != nil || !found || newLocation == "" {
		return false, err
	}
	_, err = s.ReplaceSourceWithOptions(ctx, sourceID, newLocation, ReplaceSourceOptions{
		TargetType:          storage.SourceTypeFile,
		RequireServableFile: true,
		ForceTakeover:       false,
	}, WithOrigin(MutationOriginSync))
	if err != nil {
		return false, err
	}
	return true, nil
}

func matchesStoredFingerprint(ctx context.Context, path string, target fileFingerprint) bool {
	info, err := os.Stat(path)
	if ClassifyFileStat(err, info) != FileServable || info == nil {
		return false
	}
	if info.Size() != target.Size {
		return false
	}
	cand := fingerprintInfo(path, info)
	if target.Identity != "" && cand.Identity != "" && cand.Identity == target.Identity {
		return true
	}
	if target.Hash != "" {
		if h, err := hashFile(ctx, path); err == nil && h == target.Hash {
			return true
		}
	}
	return false
}

func movedFileScanRoots(oldClean string) []string {
	seen := make(map[string]struct{})
	var roots []string
	addRoot := func(dir string) {
		if dir == "" {
			return
		}
		clean := filepath.Clean(dir)
		if _, ok := seen[clean]; ok {
			return
		}
		if info, err := os.Stat(clean); err == nil && info.IsDir() {
			seen[clean] = struct{}{}
			roots = append(roots, clean)
		}
	}

	oldDir := filepath.Dir(oldClean)
	addRoot(oldDir)
	parentDir := filepath.Dir(oldDir)
	// 避免把根目录（/ 或 C:\）整盘纳入轻量扫描。
	if parentDir != oldDir && parentDir != filepath.VolumeName(parentDir)+string(filepath.Separator) {
		addRoot(parentDir)
	}
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		for _, sub := range []string{"Desktop", "Documents", "Downloads", "Pictures", "Music", "Movies"} {
			addRoot(filepath.Join(home, sub))
		}
	}
	return roots
}

func pathDepth(p string) int {
	clean := filepath.Clean(p)
	if clean == "." || clean == string(filepath.Separator) {
		return 0
	}
	return strings.Count(clean, string(filepath.Separator))
}

func shouldSkipMovedScanDir(name string) bool {
	if name == "" || strings.HasPrefix(name, ".") {
		return true
	}
	switch name {
	case "node_modules", "Library", "AppData", "Windows", "Program Files", "Program Files (x86)", "System", "Applications":
		return true
	default:
		return false
	}
}
