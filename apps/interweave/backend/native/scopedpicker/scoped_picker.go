package scopedpicker

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
)

// ScopedPickerMode 控制受限目录选择器可选的对象类型。
const (
	ScopedPickerModeAny  = "any"
	ScopedPickerModeDir  = "dir"
	ScopedPickerModeFile = "file"
)

// ScopedPickerOptions 描述限定根目录范围的原生文件/文件夹选择面板配置。
type ScopedPickerOptions struct {
	RootPath       string
	Title          string
	Message        string
	InvalidMessage string
	Mode           string
}

// ScopedPickerResult 表示原生选择器一次异步弹层的选择结果。
type ScopedPickerResult struct {
	Paths []string
	Err   error
}

// ResolveScopedPickerMode 将外部传入的 mode 规范化为合法闭集。
func ResolveScopedPickerMode(mode string) (canChooseFiles bool, canChooseDirs bool) {
	switch mode {
	case ScopedPickerModeDir:
		return false, true
	case ScopedPickerModeFile:
		return true, false
	default:
		return true, true
	}
}

// ResolvePickerRoot 校验并解析受限选择器的根目录（解析符号链接与绝对路径）。
func ResolvePickerRoot(rawRoot string) (string, error) {
	trimmed := strings.TrimSpace(rawRoot)
	if trimmed == "" {
		return "", errors.New("scoped picker root path is empty")
	}
	abs, err := filepath.Abs(trimmed)
	if err != nil {
		return "", err
	}
	resolved, err := filepath.EvalSymlinks(abs)
	if err != nil {
		resolved = filepath.Clean(abs)
	}
	info, err := os.Stat(resolved)
	if err != nil || !info.IsDir() {
		return "", errors.New("scoped picker root is not an accessible directory")
	}
	return resolved, nil
}

// IsPathStrictlyInsideRoot 判断 candidate 解析后是否严格位于 resolvedRoot 内部（不包含 root 自身）。
func IsPathStrictlyInsideRoot(resolvedRoot, candidate string) bool {
	rootClean := normalizeForContainment(resolvedRoot)
	if rootClean == "" {
		return false
	}
	candClean := normalizeForContainment(candidate)
	if candClean == "" || candClean == rootClean {
		return false
	}
	rel, err := filepath.Rel(rootClean, candClean)
	if err != nil || rel == "." || rel == "" {
		return false
	}
	if rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return false
	}
	return !filepath.IsAbs(rel)
}

func normalizeForContainment(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	abs, err := filepath.Abs(trimmed)
	if err != nil {
		return ""
	}
	if resolved, err := filepath.EvalSymlinks(abs); err == nil {
		return filepath.Clean(resolved)
	}
	return filepath.Clean(abs)
}
