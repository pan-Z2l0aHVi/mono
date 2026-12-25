package core

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
)

// ImportExpansion 是一次展开的结果：可纳入的文件清单，以及实际递归展开的顶层文件夹数。
// 前端用 Folders 决定确认文案是否补一句「N 个文件夹已递归展开」——纯文件多选不提示。
type ImportExpansion struct {
	Files   []string
	Folders int
}

// ExpandImportPaths 把一批用户选中的入口（文件与文件夹混合，来自选择面板、拖入或剪贴板）
// 展开为可纳入的文件位置清单：目录递归展开，普通文件原样保留。
// 只列目录、不读取内容：展示分类与可用性探测仍走既有纳入路径（CreateResource / PrepareFilePreview）。
// 顶层条目按显式意图处理——跟随符号链接到目标（文件按目标纳入，目录按目标递归），
// 目录内部的符号链接一律跳过（避免成环与别名），连同隐藏项（"." 前缀含子树）与非普通文件。
// 导入面向用户整理的资料，不收 .DS_Store、.git 内部或缓存；目录本身不是 Source。
// 用户显式选中的隐藏目录不拦：它就是导入意图，只过滤其内部的隐藏项。
// 重复路径（同时选中目录与其内部文件）只保留一份，最终按字典序产出确定顺序。
// 展开先于确认完成：返回清单的长度就是阈值判据，因此这里不设遍历上限；超大目录的
// 遍历与 IPC 清单一律由用户显式选中它的动作触发，页面在展开后展示批次大小再请求放行。
func (s *Library) ExpandImportPaths(ctx context.Context, paths []string) (ImportExpansion, error) {
	exp, _, err := s.expandImportPaths(ctx, paths, 0)
	return exp, err
}

// expandImportPaths 是目录/文件导入展开的唯一底层实现。
// maxCollect <= 0 表示无上限；maxCollect > 0 时收集满 maxCollect 条即早停并返回 exceeded=true。
func (s *Library) expandImportPaths(ctx context.Context, paths []string, maxCollect int) (ImportExpansion, bool, error) {
	initialCap := 64
	if maxCollect > 0 && maxCollect < initialCap {
		initialCap = maxCollect
	}
	files := make([]string, 0, initialCap)
	seen := make(map[string]bool, len(paths))
	// folders 只数顶层选中并成功展开的目录；目录内部的子目录不算，文案说的是「选了哪些文件夹」。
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
		// 顶层跟随符号链接到真实目标：显式选中的链接文件纳入其目标文件，链接目录按目标递归；
		// 链接成环或选择到确认之间被删除的条目只影响自身，不拖垮整批。
		resolved, err := filepath.EvalSymlinks(root)
		if err != nil {
			continue
		}
		info, err := os.Stat(resolved)
		if err != nil {
			continue
		}
		if info.IsDir() {
			// 同一目录被重复选中（面板与拖入重叠、父子目录同时选中）只展开一次、只计一个。
			if seen[resolved] {
				continue
			}
			seen[resolved] = true
			walkErr := collectImportFiles(ctx, resolved, seen, &files, maxCollect, errStopEarly)
			if errors.Is(walkErr, errStopEarly) {
				exceeded = true
			} else if walkErr != nil {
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
			if maxCollect > 0 && len(files) >= maxCollect {
				exceeded = true
				break
			}
		}
	}
	sort.Strings(files)
	return ImportExpansion{Files: files, Folders: folders}, exceeded, nil
}

// collectImportFiles 递归收集目录下可纳入的文件，跳过规则见 ExpandImportPaths。
func collectImportFiles(
	ctx context.Context,
	root string,
	seen map[string]bool,
	files *[]string,
	maxCollect int,
	errStopEarly error,
) error {
	return filepath.WalkDir(root, func(path string, entry fs.DirEntry, walkErr error) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if walkErr != nil {
			// 无权限等单点读失败只砍掉对应子树，不让整批导入失败。
			if entry != nil && entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if path != root && strings.HasPrefix(entry.Name(), ".") {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if entry.IsDir() {
			// 走过的目录记账：父目录已展开时，用户再单独选中其子目录不再重复展开、不再计数。
			if path != root {
				seen[filepath.Clean(path)] = true
			}
			return nil
		}
		// 符号链接不跟进也不纳入：目录链会成环，文件链的可用性归监听与探测口径。
		entryType := entry.Type()
		if entryType&os.ModeSymlink != 0 {
			return nil
		}
		if !entryType.IsRegular() {
			// 仅当文件系统未提供 d_type（entryType == 0）时回退 lstat；已确认非普通文件直接跳过。
			if entryType != 0 {
				return nil
			}
			fileInfo, err := entry.Info()
			if err != nil || !fileInfo.Mode().IsRegular() {
				return nil
			}
		}
		clean := filepath.Clean(path)
		if !seen[clean] {
			seen[clean] = true
			*files = append(*files, clean)
			if maxCollect > 0 && len(*files) >= maxCollect {
				return errStopEarly
			}
		}
		return nil
	})
}
