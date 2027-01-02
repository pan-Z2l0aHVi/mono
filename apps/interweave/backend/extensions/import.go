// cspell:ignore nolint gosec

package extensions

import (
	"archive/zip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strings"
)

const (
	maxZipFileBytes             int64 = 50 << 20  // 50 MiB
	maxZipEntryCount                  = 2048      // 总条目数上限，防海量空目录/__MACOSX DoS
	maxExtractedFileCount             = 512       // 有效常规文件上限
	maxExtractedTotalBytes      int64 = 100 << 20 // 100 MiB 解压总量上限
	maxExtractedSingleFileBytes int64 = 50 << 20  // 50 MiB 单文件上限
)

type rawZipEntry struct {
	file  *zip.File
	clean string
}

type normalizedZipEntry struct {
	file    *zip.File
	relPath string
}

type manifestValidationOptions struct {
	allowMissingBuiltinLogo bool
	expectedID              string
	goos                    string
	goarch                  string
}

// ImportPackage 校验并从本地 .zip 包原子导入第三方扩展，导入成功后直接处于已安装启用态。
//
// 行为契约：
//   - 与内置扩展 ID 冲突时无论 overwrite 真假均硬拦截，返回 ErrBuiltinExtensionConflict；
//   - 当 expectedID 非空且与包内 manifest.id 不一致时返回 ErrImportTargetMismatch（防止覆盖确认期间 zip 被外部替换）；
//   - 与已安装第三方扩展 ID 冲突且 overwrite=false 时返回 ImportStatusConflict（不落盘），交由前端弹确认框；
//   - 导入或覆盖成功后原子写入 state.json（enabled=true）、更新内存态并广播 extensions:event（action="imported"）。
func (s *Service) ImportPackage(zipPath string, overwrite bool, expectedID string) (ImportPackageResult, error) {
	cleanedZipPath := strings.TrimSpace(zipPath)
	if cleanedZipPath == "" {
		return ImportPackageResult{}, fmt.Errorf("%w: empty zip path", ErrInvalidZipPackage)
	}
	if strings.TrimSpace(s.userDir) == "" {
		return ImportPackageResult{}, fmt.Errorf("extensions user directory is empty")
	}
	if err := os.MkdirAll(s.userDir, 0o750); err != nil {
		return ImportPackageResult{}, fmt.Errorf("create extensions directory: %w", err)
	}

	info, err := os.Stat(cleanedZipPath)
	if err != nil {
		return ImportPackageResult{}, fmt.Errorf("%w: %v", ErrInvalidZipPackage, err)
	}
	if !info.Mode().IsRegular() {
		return ImportPackageResult{}, fmt.Errorf("%w: path is not a regular file", ErrInvalidZipPackage)
	}
	if info.Size() <= 0 || info.Size() > maxZipFileBytes {
		return ImportPackageResult{}, fmt.Errorf("%w: archive size %d bytes out of allowed range", ErrPackageTooLarge, info.Size())
	}

	reader, err := zip.OpenReader(cleanedZipPath)
	if err != nil {
		return ImportPackageResult{}, fmt.Errorf("%w: %v", ErrInvalidZipPackage, err)
	}
	defer func() {
		_ = reader.Close()
	}()

	entries, err := collectValidatedZipEntries(reader.File)
	if err != nil {
		return ImportPackageResult{}, err
	}

	stagingDir, err := os.MkdirTemp(s.userDir, ".import-*")
	if err != nil {
		return ImportPackageResult{}, fmt.Errorf("create import staging directory: %w", err)
	}
	committed := false
	defer func() {
		if !committed {
			_ = os.RemoveAll(stagingDir)
		}
	}()

	if err := extractZipEntries(stagingDir, entries); err != nil {
		return ImportPackageResult{}, err
	}

	manifest, err := loadAndValidateManifest(stagingDir, manifestValidationOptions{
		allowMissingBuiltinLogo: false,
		goos:                    s.releaseClient.goos,
		goarch:                  s.releaseClient.goarch,
	})
	if err != nil {
		return ImportPackageResult{}, err
	}

	if err := writeStagingEnabledState(stagingDir); err != nil {
		return ImportPackageResult{}, err
	}

	s.mu.Lock()
	if _, busy := s.installing[manifest.ID]; busy {
		s.mu.Unlock()
		return ImportPackageResult{}, fmt.Errorf("%w: %s", ErrInstallInProgress, manifest.ID)
	}
	existing, exists := s.states[manifest.ID]
	if exists && existing.Source == SourceBuiltin {
		s.mu.Unlock()
		return ImportPackageResult{}, fmt.Errorf("%w: %s", ErrBuiltinExtensionConflict, manifest.ID)
	}
	if trimmedExpected := strings.TrimSpace(expectedID); trimmedExpected != "" && manifest.ID != trimmedExpected {
		s.mu.Unlock()
		return ImportPackageResult{}, fmt.Errorf("%w: expected %q, got %q", ErrImportTargetMismatch, trimmedExpected, manifest.ID)
	}
	if exists && existing.Source == SourceThirdParty && !overwrite {
		existingCopy := cloneExtensionState(existing)
		incomingCopy := cloneManifest(manifest)
		s.mu.Unlock()
		return ImportPackageResult{
			Status:   ImportStatusConflict,
			Existing: &existingCopy,
			Incoming: &incomingCopy,
		}, nil
	}

	targetDir := filepath.Join(s.userDir, manifest.ID)
	overwritten := exists && existing.Source == SourceThirdParty
	rt := s.runtime
	if overwritten && rt != nil {
		s.installing[manifest.ID] = struct{}{}
		s.mu.Unlock()
		if err := rt.Stop(context.Background(), manifest.ID); err != nil {
			log.Printf("interweave: extensions: stop %s before overwrite failed: %v", manifest.ID, err)
		}
		s.mu.Lock()
		delete(s.installing, manifest.ID)
	}
	if err := commitStagingDir(s.userDir, stagingDir, targetDir); err != nil {
		s.mu.Unlock()
		return ImportPackageResult{}, err
	}
	committed = true

	installed := ExtensionState{
		Manifest:  manifest,
		Source:    SourceThirdParty,
		Installed: true,
		Enabled:   true,
		SizeBytes: dirSizeBytes(targetDir),
	}
	s.states[manifest.ID] = installed
	s.revision++
	rev := s.revision
	emitter := s.emitter
	installedCopy := cloneExtensionState(installed)
	s.mu.Unlock()

	if rt != nil && installedCopy.Enabled && installedCopy.Manifest.Backend != nil && strings.TrimSpace(installedCopy.Manifest.Backend.Entry) != "" {
		if err := rt.Start(context.Background(), installedCopy); err != nil {
			log.Printf("interweave: extensions: start %s after import failed: %v", manifest.ID, err)
		}
	}

	if emitter != nil {
		emitter(EventName, ExtensionEvent{
			Action:   "imported",
			Revision: rev,
			Payload: map[string]any{
				"id":          manifest.ID,
				"installed":   true,
				"enabled":     true,
				"overwritten": overwritten,
			},
		})
	}

	return ImportPackageResult{
		Status:      ImportStatusImported,
		Extension:   &installedCopy,
		Overwritten: overwritten,
	}, nil
}

func collectValidatedZipEntries(files []*zip.File) ([]normalizedZipEntry, error) {
	if len(files) > maxZipEntryCount {
		return nil, fmt.Errorf("%w: zip contains %d entries (limit %d)", ErrPackageTooLarge, len(files), maxZipEntryCount)
	}

	regulars := make([]rawZipEntry, 0, len(files))

	for _, f := range files {
		cleanPath, isDir, err := sanitizeZipEntryPath(f.Name)
		if err != nil {
			return nil, err
		}
		if cleanPath == "" || isIgnoredArchiveMeta(cleanPath) {
			continue
		}
		mode := f.Mode()
		if mode&os.ModeSymlink != 0 {
			return nil, fmt.Errorf("%w: symlink entry %q is not allowed", ErrDisallowedEntry, f.Name)
		}
		if isDir || f.FileInfo().IsDir() {
			continue
		}
		if !mode.IsRegular() {
			return nil, fmt.Errorf("%w: non-regular entry %q is not allowed", ErrDisallowedEntry, f.Name)
		}
		regulars = append(regulars, rawZipEntry{file: f, clean: cleanPath})
	}

	if len(regulars) == 0 {
		return nil, fmt.Errorf("%w: archive contains no extension files", ErrInvalidManifest)
	}

	stripPrefix, err := resolveArchiveRootPrefix(regulars)
	if err != nil {
		return nil, err
	}

	result := make([]normalizedZipEntry, 0, len(regulars))
	seenLower := make(map[string]struct{}, len(regulars))
	for _, entry := range regulars {
		rel := strings.TrimPrefix(entry.clean, stripPrefix)
		if rel == "" {
			continue
		}
		if strings.EqualFold(rel, "state.json") {
			// state.json 由宿主独占维护，跳过包内自带状态文件。
			continue
		}
		lowerKey := strings.ToLower(rel)
		if _, dup := seenLower[lowerKey]; dup {
			return nil, fmt.Errorf("%w: duplicate entry %q", ErrInvalidZipPackage, rel)
		}
		seenLower[lowerKey] = struct{}{}
		result = append(result, normalizedZipEntry{
			file:    entry.file,
			relPath: rel,
		})
	}

	if len(result) > maxExtractedFileCount {
		return nil, fmt.Errorf("%w: archive contains %d files (limit %d)", ErrPackageTooLarge, len(result), maxExtractedFileCount)
	}
	return result, nil
}

func sanitizeZipEntryPath(raw string) (cleanPath string, isDir bool, err error) {
	if raw == "" {
		return "", false, fmt.Errorf("%w: empty zip entry name", ErrInvalidZipPackage)
	}
	if strings.ContainsRune(raw, 0) || strings.Contains(raw, "\\") {
		return "", false, fmt.Errorf("%w: invalid path %q", ErrPathTraversal, raw)
	}
	if strings.HasPrefix(raw, "/") {
		return "", false, fmt.Errorf("%w: absolute path %q", ErrPathTraversal, raw)
	}
	isDir = strings.HasSuffix(raw, "/")
	trimmed := strings.TrimSuffix(raw, "/")
	if trimmed == "" || trimmed == "." {
		return "", true, nil
	}
	for _, seg := range strings.Split(trimmed, "/") {
		if seg == "" || seg == "." || seg == ".." {
			return "", false, fmt.Errorf("%w: unsafe segment in %q", ErrPathTraversal, raw)
		}
	}
	cleaned := path.Clean(trimmed)
	if cleaned == "." || cleaned == ".." || strings.HasPrefix(cleaned, "../") || strings.HasPrefix(cleaned, "/") {
		return "", false, fmt.Errorf("%w: unsafe path %q", ErrPathTraversal, raw)
	}
	return cleaned, isDir, nil
}

func isIgnoredArchiveMeta(cleanPath string) bool {
	if cleanPath == "__MACOSX" || strings.HasPrefix(cleanPath, "__MACOSX/") {
		return true
	}
	return path.Base(cleanPath) == ".DS_Store"
}

func resolveArchiveRootPrefix(regulars []rawZipEntry) (string, error) {
	for _, entry := range regulars {
		if entry.clean == "manifest.json" {
			return "", nil
		}
	}

	var commonTop string
	hasWrappedManifest := false
	for _, entry := range regulars {
		slash := strings.IndexByte(entry.clean, '/')
		if slash <= 0 {
			return "", fmt.Errorf("%w: missing manifest.json at archive root", ErrInvalidManifest)
		}
		top := entry.clean[:slash]
		if commonTop == "" {
			commonTop = top
		} else if commonTop != top {
			return "", fmt.Errorf("%w: missing manifest.json at archive root", ErrInvalidManifest)
		}
		if entry.clean[slash+1:] == "manifest.json" {
			hasWrappedManifest = true
		}
	}
	if !hasWrappedManifest || commonTop == "" {
		return "", fmt.Errorf("%w: missing manifest.json at archive root", ErrInvalidManifest)
	}
	return commonTop + "/", nil
}

func extractZipEntries(stagingDir string, entries []normalizedZipEntry) error {
	var totalWritten int64
	for _, entry := range entries {
		destPath := filepath.Join(stagingDir, filepath.FromSlash(entry.relPath))
		rel, err := filepath.Rel(stagingDir, destPath)
		if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
			return fmt.Errorf("%w: %q", ErrPathTraversal, entry.relPath)
		}
		if err := os.MkdirAll(filepath.Dir(destPath), 0o750); err != nil {
			return fmt.Errorf("create staging parent dir: %w", err)
		}

		remaining := maxExtractedTotalBytes - totalWritten
		if remaining < 0 {
			return fmt.Errorf("%w: extracted size exceeds %d bytes", ErrPackageTooLarge, maxExtractedTotalBytes)
		}
		fileLimit := maxExtractedSingleFileBytes
		if remaining < fileLimit {
			fileLimit = remaining
		}

		written, err := extractSingleZipEntry(entry.file, destPath, fileLimit)
		if err != nil {
			return err
		}
		totalWritten += written
	}
	return nil
}

func extractSingleZipEntry(f *zip.File, destPath string, limit int64) (int64, error) {
	rc, err := f.Open()
	if err != nil {
		return 0, fmt.Errorf("%w: open %q: %v", ErrInvalidZipPackage, f.Name, err)
	}
	defer func() {
		_ = rc.Close()
	}()

	out, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0o600) //nolint:gosec // G304: destPath validated under stagingDir
	if err != nil {
		return 0, fmt.Errorf("create extracted file %q: %w", f.Name, err)
	}

	written, copyErr := io.Copy(out, io.LimitReader(rc, limit+1))
	closeErr := out.Close()
	if copyErr != nil {
		return 0, fmt.Errorf("%w: extract %q: %v", ErrInvalidZipPackage, f.Name, copyErr)
	}
	if closeErr != nil {
		return 0, fmt.Errorf("close extracted file %q: %w", f.Name, closeErr)
	}
	if written > limit {
		return 0, fmt.Errorf("%w: entry %q exceeds size limit", ErrPackageTooLarge, f.Name)
	}
	return written, nil
}

func backendBinaryRelPath(goos, goarch, entry string) string {
	name := entry
	if goos == "windows" {
		name += ".exe"
	}
	return path.Join("bin", goos+"-"+goarch, name)
}

func chmodStagingExecutable(stagingDir, cleanRel string) error {
	realRoot, err := filepath.EvalSymlinks(stagingDir)
	if err != nil {
		return err
	}
	candidate := filepath.Join(realRoot, filepath.FromSlash(cleanRel))
	realTarget, err := filepath.EvalSymlinks(candidate)
	if err != nil {
		return err
	}
	rel, err := filepath.Rel(realRoot, realTarget)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return ErrPathTraversal
	}
	info, err := os.Lstat(realTarget)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return ErrDisallowedEntry
	}
	return os.Chmod(realTarget, 0o700) //nolint:gosec // G302: declared backend binary requires owner execute bit
}

func loadAndValidateManifest(stagingDir string, opts manifestValidationOptions) (Manifest, error) {
	manifestPath := filepath.Join(stagingDir, "manifest.json")
	raw, err := readFileBounded(manifestPath, maxManifestBytes)
	if err != nil {
		return Manifest{}, fmt.Errorf("%w: read manifest.json: %v", ErrInvalidManifest, err)
	}

	m, err := parseAndValidateManifest(raw, "")
	if err != nil {
		if errors.Is(err, ErrDisallowedEntry) {
			return Manifest{}, err
		}
		return Manifest{}, fmt.Errorf("%w: %v", ErrInvalidManifest, err)
	}
	if expectedID := strings.TrimSpace(opts.expectedID); expectedID != "" && m.ID != expectedID {
		return Manifest{}, fmt.Errorf("%w: expected manifest id %q, got %q", ErrInvalidManifest, expectedID, m.ID)
	}

	goos := strings.TrimSpace(opts.goos)
	if goos == "" {
		goos = runtime.GOOS
	}
	goarch := strings.TrimSpace(opts.goarch)
	if goarch == "" {
		goarch = runtime.GOARCH
	}

	if m.Frontend != nil {
		if m.Frontend.Preview != nil {
			cleanEntry, err := validateFrontendJSEntry(m.Frontend.Preview.Entry, "preview")
			if err != nil {
				return Manifest{}, err
			}
			if err := ensureStagingRegularFile(stagingDir, cleanEntry); err != nil {
				return Manifest{}, fmt.Errorf("%w: frontend slot %q entry %q not found", ErrMissingExtensionAsset, "preview", m.Frontend.Preview.Entry)
			}
		}
		if m.Frontend.Settings != nil {
			cleanEntry, err := validateFrontendJSEntry(m.Frontend.Settings.Entry, "settings")
			if err != nil {
				return Manifest{}, err
			}
			if err := ensureStagingRegularFile(stagingDir, cleanEntry); err != nil {
				return Manifest{}, fmt.Errorf("%w: frontend slot %q entry %q not found", ErrMissingExtensionAsset, "settings", m.Frontend.Settings.Entry)
			}
		}
	}

	if trimmedLogo := strings.TrimSpace(m.Logo); trimmedLogo != "" && !isExternalOrDataURL(trimmedLogo) {
		cleanLogo, err := sanitizeAssetEntry(trimmedLogo)
		if err != nil {
			return Manifest{}, fmt.Errorf("%w: logo path %q is disallowed", ErrDisallowedEntry, m.Logo)
		}
		if err := ensureStagingRegularFile(stagingDir, cleanLogo); err != nil && !opts.allowMissingBuiltinLogo {
			return Manifest{}, fmt.Errorf("%w: logo %q not found", ErrMissingExtensionAsset, m.Logo)
		}
	}

	var backendRel string
	if m.Backend != nil {
		cleanEntry, err := validateBackendEntry(m.Backend.Entry)
		if err != nil {
			return Manifest{}, err
		}
		backendRel = backendBinaryRelPath(goos, goarch, cleanEntry)
		if err := ensureStagingRegularFile(stagingDir, backendRel); err != nil {
			return Manifest{}, fmt.Errorf("%w: backend binary %q not found", ErrMissingExtensionAsset, backendRel)
		}
	}

	if backendRel != "" && goos != "windows" && runtime.GOOS != "windows" {
		if err := chmodStagingExecutable(stagingDir, backendRel); err != nil {
			return Manifest{}, fmt.Errorf("chmod backend binary %q: %w", backendRel, err)
		}
	}

	return m, nil
}

func isExternalOrDataURL(raw string) bool {
	lower := strings.ToLower(raw)
	return strings.HasPrefix(lower, "https://") || strings.HasPrefix(lower, "data:")
}

func sanitizeRelativeFilePath(raw string) (string, error) {
	if raw == "" || strings.Contains(raw, "\\") || strings.ContainsRune(raw, 0) {
		return "", ErrPathTraversal
	}
	trimmed := strings.TrimPrefix(raw, "./")
	if strings.HasPrefix(trimmed, "/") || trimmed == "" {
		return "", ErrPathTraversal
	}
	for _, seg := range strings.Split(trimmed, "/") {
		if seg == "" || seg == "." || seg == ".." {
			return "", ErrPathTraversal
		}
	}
	cleaned := path.Clean(trimmed)
	if cleaned == "." || cleaned == ".." || strings.HasPrefix(cleaned, "../") || strings.HasPrefix(cleaned, "/") {
		return "", ErrPathTraversal
	}
	return cleaned, nil
}

func ensureStagingRegularFile(stagingDir, cleanRel string) error {
	target := filepath.Join(stagingDir, filepath.FromSlash(cleanRel))
	info, err := os.Lstat(target)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return ErrDisallowedEntry
	}
	return nil
}

func writeStagingEnabledState(stagingDir string) error {
	return writeStagingState(stagingDir, true)
}

func writeStagingState(stagingDir string, enabled bool) error {
	data, err := json.MarshalIndent(persistedState{Enabled: enabled}, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal extension state: %w", err)
	}
	data = append(data, '\n')
	if err := os.WriteFile(filepath.Join(stagingDir, "state.json"), data, 0o600); err != nil {
		return fmt.Errorf("write extension state: %w", err)
	}
	return nil
}

func commitStagingDir(userDir, stagingDir, targetDir string) error {
	_, statErr := os.Lstat(targetDir)
	if errors.Is(statErr, os.ErrNotExist) {
		if err := os.Rename(stagingDir, targetDir); err != nil {
			return fmt.Errorf("install extension directory: %w", err)
		}
		return nil
	}
	if statErr != nil {
		return fmt.Errorf("inspect target extension directory: %w", statErr)
	}

	backupDir, err := reserveTempDirPath(userDir, ".backup-*")
	if err != nil {
		return fmt.Errorf("reserve backup directory: %w", err)
	}
	if err := os.Rename(targetDir, backupDir); err != nil {
		return fmt.Errorf("backup existing extension directory: %w", err)
	}
	if err := os.Rename(stagingDir, targetDir); err != nil {
		if rollbackErr := os.Rename(backupDir, targetDir); rollbackErr != nil {
			log.Printf("interweave: extensions: rollback failed for %s: %v", targetDir, rollbackErr)
		}
		return fmt.Errorf("replace extension directory: %w", err)
	}
	if err := os.RemoveAll(backupDir); err != nil {
		// 目录切换已完成，清理旧备份失败仅记日志，交由下次启动 cleanupStaleStateTemps 回收。
		log.Printf("interweave: extensions: cleanup backup %s failed: %v", backupDir, err)
	}
	return nil
}

func reserveTempDirPath(userDir, pattern string) (string, error) {
	dir, err := os.MkdirTemp(userDir, pattern)
	if err != nil {
		return "", err
	}
	if err := os.Remove(dir); err != nil {
		return "", err
	}
	return dir, nil
}

func cloneManifest(m Manifest) Manifest {
	return cloneExtensionState(ExtensionState{Manifest: m}).Manifest
}
