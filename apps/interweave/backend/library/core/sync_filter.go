// cspell:ignore opdownload crdownload

package core

import (
	"errors"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strings"

	"golang.org/x/text/unicode/norm"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// 同步文件夹领域错误哨兵。
var (
	ErrSyncFolderNotFound          = errors.New("sync folder not found")
	ErrSyncExclusionNotFound       = errors.New("sync exclusion not found")
	ErrSyncRootInvalid             = errors.New("sync folder root path is invalid or not a directory")
	ErrSyncRootIsFilesystemRoot    = errors.New("cannot sync filesystem root directory")
	ErrSyncRootOverlapsExisting    = errors.New("sync folder overlaps with an existing sync folder")
	ErrSyncRootOverlapsInternalDir = errors.New("cannot sync a directory that overlaps with Interweave internal data directory")
	ErrSyncExclusionPatternEmpty   = errors.New("exclusion pattern cannot be empty")
	ErrSyncExclusionOutsideRoot    = errors.New("excluded directory must be inside the sync folder")
	ErrSyncRecoveryGenerationStale = errors.New("sync folder circuit breaker state has changed, please recheck")
)

var (
	// syncCaseInsensitiveFS 标记宿主平台是否按大小写不敏感口径比对路径（macOS / Windows）。
	syncCaseInsensitiveFS = runtime.GOOS == "darwin" || runtime.GOOS == "windows"
)

// ResolveSyncRootPath 归一化并解析顶层 symlink，校验目标为真实存在的非根本地目录。
func ResolveSyncRootPath(raw string) (string, error) {
	clean, err := normalize.FilePath(raw)
	if err != nil {
		return "", ErrSyncRootInvalid
	}
	resolved, err := filepath.EvalSymlinks(clean)
	if err != nil {
		return "", ErrSyncRootInvalid
	}
	resolved = filepath.Clean(resolved)
	info, err := os.Stat(resolved)
	if err != nil || !info.IsDir() {
		return "", ErrSyncRootInvalid
	}
	if isFilesystemRoot(resolved) {
		return "", ErrSyncRootIsFilesystemRoot
	}
	return resolved, nil
}

// ResolvePathForSyncComparison 尽可能解析顶层符号链接，失败时向上查找最近已存在祖先目录再拼接尾部路径。
func ResolvePathForSyncComparison(raw string) string {
	clean := filepath.Clean(strings.TrimSpace(raw))
	if clean == "" || clean == "." {
		return clean
	}
	if resolved, err := filepath.EvalSymlinks(clean); err == nil {
		return filepath.Clean(resolved)
	}
	// 目标或多级父目录可能尚未创建/已删除，向上循环找到最近已存在祖先目录解析符号链接（如 macOS /tmp -> /private/tmp）。
	var tail []string
	cur := clean
	for {
		parent := filepath.Dir(cur)
		if parent == cur {
			return clean
		}
		tail = append(tail, filepath.Base(cur))
		cur = parent
		if resolvedDir, err := filepath.EvalSymlinks(cur); err == nil {
			parts := make([]string, 0, len(tail)+1)
			parts = append(parts, resolvedDir)
			for i := len(tail) - 1; i >= 0; i-- {
				parts = append(parts, tail[i])
			}
			return filepath.Clean(filepath.Join(parts...))
		}
	}
}

func isFilesystemRoot(cleanPath string) bool {
	if cleanPath == "/" || cleanPath == `\` {
		return true
	}
	// Windows 卷根如 C:\ 或 \\server\share\
	return filepath.Dir(cleanPath) == cleanPath
}

// PlatformPathKey 生成用于跨平台内存索引与比对的规范化路径 key：
// 统一使用 POSIX '/'；在 macOS / Windows 上叠加 Unicode NFC 与大小写折叠。
func PlatformPathKey(raw string) string {
	slash := filepath.ToSlash(filepath.Clean(raw))
	if syncCaseInsensitiveFS {
		return strings.ToLower(norm.NFC.String(slash))
	}
	return slash
}

// NormalizeExclusionPattern 把排除规则统一规范化为 POSIX '/' 相对路径 + Unicode NFC。
func NormalizeExclusionPattern(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	s = strings.ReplaceAll(s, `\`, `/`)
	s = norm.NFC.String(s)
	s = strings.TrimPrefix(s, "./")
	s = strings.Trim(s, "/")
	for strings.Contains(s, "//") {
		s = strings.ReplaceAll(s, "//", "/")
	}
	return s
}

// ExclusionPatternKey 返回排除规则用于跨平台去重与匹配的规范化 key。
func ExclusionPatternKey(pattern string) string {
	normPat := NormalizeExclusionPattern(pattern)
	if syncCaseInsensitiveFS {
		return strings.ToLower(normPat)
	}
	return normPat
}

// SyncRelativePath 计算 absPath 相对于 rootPath 的 POSIX '/' + NFC 相对路径。
// 若 absPath 不在 rootPath 内部（或等于 rootPath 自身），返回 "", false。
func SyncRelativePath(rootPath, absPath string) (string, bool) {
	resolvedRoot := ResolvePathForSyncComparison(rootPath)
	resolvedAbs := ResolvePathForSyncComparison(absPath)

	rootSlash := strings.TrimSuffix(filepath.ToSlash(resolvedRoot), "/")
	absSlash := filepath.ToSlash(resolvedAbs)

	rootKey := PlatformPathKey(rootSlash)
	absKey := PlatformPathKey(absSlash)

	if absKey == rootKey {
		return "", false
	}
	prefix := rootKey + "/"
	if !strings.HasPrefix(absKey, prefix) {
		return "", false
	}

	// 保持原始大小写形态用于展示与落库，仅对路径分隔符和 NFC 做规范化。
	// 因为 NFC 长度可能与原串不同，用规范化后的 rune/字节切分最安全：先对两串做 NFC 再按字节前缀切分。
	rootNFC := norm.NFC.String(rootSlash)
	absNFC := norm.NFC.String(absSlash)
	if len(absNFC) > len(rootNFC)+1 && strings.EqualFold(absNFC[:len(rootNFC)], rootNFC) && absNFC[len(rootNFC)] == '/' {
		return NormalizeExclusionPattern(absNFC[len(rootNFC)+1:]), true
	}
	// 兜底：若大小写折叠改变了字节长度（极罕见 Unicode 字符），退回相对 key。
	return NormalizeExclusionPattern(absKey[len(prefix):]), true
}

// IsNestedOrDuplicateRoot 判断 candidateRoot 是否与已有同步目录重复或存在父子嵌套关系。
func IsNestedOrDuplicateRoot(candidateRoot string, existingRoots []string) bool {
	candKey := strings.TrimSuffix(PlatformPathKey(ResolvePathForSyncComparison(candidateRoot)), "/")
	for _, existing := range existingRoots {
		existKey := strings.TrimSuffix(PlatformPathKey(ResolvePathForSyncComparison(existing)), "/")
		if candKey == existKey {
			return true
		}
		if strings.HasPrefix(candKey, existKey+"/") || strings.HasPrefix(existKey, candKey+"/") {
			return true
		}
	}
	return false
}

// IsDefaultIgnoredEntry 是手动目录导入与自动同步共享的静态噪声过滤规则。
func IsDefaultIgnoredEntry(name string, isDir bool) bool {
	if name == "" {
		return true
	}
	// 所有 "." 开头隐藏文件与隐藏目录（含 .git、.DS_Store、.foo.icloud）
	if strings.HasPrefix(name, ".") {
		return true
	}
	lower := strings.ToLower(name)
	if isDir {
		return lower == "node_modules" || lower == "$recycle.bin" || lower == "system volume information"
	}
	// Windows 非点号系统元数据文件
	if lower == "thumbs.db" || lower == "desktop.ini" {
		return true
	}
	// Office 与常见浏览器/编辑器临时文件
	if strings.HasPrefix(lower, "~$") {
		return true
	}
	for _, suffix := range []string{".download", ".opdownload", ".crdownload", ".part", ".tmp"} {
		if strings.HasSuffix(lower, suffix) {
			return true
		}
	}
	return false
}

// IsTempFileName 判断文件名是否为下载中或编辑器临时文件。
func IsTempFileName(name string) bool {
	lower := strings.ToLower(name)
	if strings.HasPrefix(lower, "~$") {
		return true
	}
	for _, suffix := range []string{".download", ".opdownload", ".crdownload", ".part", ".tmp"} {
		if strings.HasSuffix(lower, suffix) {
			return true
		}
	}
	return false
}

// MatchExclusion 判断相对路径 relPath 是否命中某条排除规则。
func MatchExclusion(excl storage.SyncExclusionModel, relPath string, isDir bool) bool {
	patKey := ExclusionPatternKey(excl.Pattern)
	relKey := ExclusionPatternKey(relPath)
	if patKey == "" || relKey == "" {
		return false
	}
	switch excl.Kind {
	case storage.SyncExclusionKindDir:
		return relKey == patKey || strings.HasPrefix(relKey, patKey+"/")
	case storage.SyncExclusionKindFile, storage.SyncExclusionKindDeletedFile:
		return !isDir && relKey == patKey
	case storage.SyncExclusionKindGlob:
		if !strings.Contains(patKey, "/") {
			// 无斜杠的轻量模式（如 "*.tmp"、"build"）匹配任意层级的文件名/目录名，以及路径段。
			if matchGlobSegment(patKey, path.Base(relKey)) {
				return true
			}
			for _, seg := range strings.Split(relKey, "/") {
				if matchGlobSegment(patKey, seg) {
					return true
				}
			}
			return false
		}
		return MatchGlob(patKey, relKey)
	default:
		return false
	}
}

// MatchDirOrGlobExclusions 仅判断 dir 与 glob 排除规则（不含 deleted_file），
// 用于同步管线「过滤 → 移动配对 → deleted_file 校验」的第一阶段。
func MatchDirOrGlobExclusions(exclusions []storage.SyncExclusionModel, relPath string, isDir bool) bool {
	for _, excl := range exclusions {
		if excl.Kind == storage.SyncExclusionKindDeletedFile {
			continue
		}
		if MatchExclusion(excl, relPath, isDir) {
			return true
		}
	}
	return false
}

// MatchDeletedFileExclusions 判断相对路径是否命中 deleted_file 排除规则，返回命中的规则。
func MatchDeletedFileExclusions(exclusions []storage.SyncExclusionModel, relPath string) (storage.SyncExclusionModel, bool) {
	for _, excl := range exclusions {
		if excl.Kind == storage.SyncExclusionKindDeletedFile && MatchExclusion(excl, relPath, false) {
			return excl, true
		}
	}
	return storage.SyncExclusionModel{}, false
}

// MatchGlob 支持 POSIX '/' 路径上的 '*', '?', '**' 通配符匹配。
func MatchGlob(pattern, target string) bool {
	patSegments := strings.Split(pattern, "/")
	tgtSegments := strings.Split(target, "/")
	return matchGlobSegments(patSegments, tgtSegments)
}

func matchGlobSegments(patSegments, tgtSegments []string) bool {
	pi, ti := 0, 0
	starPat, starTgt := -1, -1
	for ti < len(tgtSegments) {
		if pi < len(patSegments) && patSegments[pi] == "**" {
			starPat = pi
			starTgt = ti
			pi++
		} else if pi < len(patSegments) && matchGlobSegment(patSegments[pi], tgtSegments[ti]) {
			pi++
			ti++
		} else if starPat != -1 {
			starTgt++
			ti = starTgt
			pi = starPat + 1
		} else {
			return false
		}
	}
	for pi < len(patSegments) && patSegments[pi] == "**" {
		pi++
	}
	return pi == len(patSegments)
}

func matchGlobSegment(pattern, segment string) bool {
	ok, err := path.Match(pattern, segment)
	return err == nil && ok
}
