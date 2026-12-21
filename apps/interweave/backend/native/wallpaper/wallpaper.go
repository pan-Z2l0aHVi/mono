package wallpaper

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	_ "golang.org/x/image/bmp"
	_ "golang.org/x/image/tiff"
	_ "golang.org/x/image/webp"
)

const (
	maxWallpaperBytes        = 32 << 20         // 32 MiB 单张壁纸上限
	maxWallpaperDimension    = 16384            // 单边最大像素
	maxWallpaperPixels       = 100_000_000      // 100 MP 像素炸弹上限
	maxWallpaperCacheBytes   = 256 << 20        // 256 MiB 远程壁纸缓存 LRU 上限
	wallpaperDownloadTimeout = 60 * time.Second // 远程壁纸下载超时预算（覆盖大图传输同时防止无限挂起）
)

var (
	// ErrWallpaperTooLarge 表示壁纸文件或远端下载体积超过 32 MiB 上限。
	ErrWallpaperTooLarge = errors.New("wallpaper exceeds 32 MiB size limit")
	// ErrWallpaperInvalidImage 表示壁纸文件不是合法的受支持图像格式。
	ErrWallpaperInvalidImage = errors.New("wallpaper is not a valid supported image")
	// ErrWallpaperPixelLimit 表示壁纸图像分辨率超过安全上限（防像素炸弹）。
	ErrWallpaperPixelLimit = errors.New("wallpaper image dimensions exceed safety limit")
)

// allowedWallpaperCacheExts 将远程壁纸缓存扩展名收敛到已解码支持的图像后缀，绝不落盘可执行后缀。
var allowedWallpaperCacheExts = map[string]bool{
	".png":  true,
	".jpg":  true,
	".jpeg": true,
	".gif":  true,
	".webp": true,
	".bmp":  true,
	".tif":  true,
	".tiff": true,
}

var canonicalWallpaperExts = []string{".jpg", ".png", ".webp", ".bmp", ".gif", ".tiff"}

// StreamFetcher 是壁纸下载用的流式读取口：HTTP 边界在 remote，native 只持有一个注入的函数，
// 不 import remote。downloadWallpaper 会为无 deadline 的上下文兜底施加 wallpaperDownloadTimeout。
type StreamFetcher func(ctx context.Context, url string) (io.ReadCloser, error)

type applier func(ctx context.Context, path string) error

// Service 持有远程壁纸下载与缓存状态；由 service.OSService 组合并对外暴露 Wails 方法。
type Service struct {
	streamFetcher    StreamFetcher
	cacheDir         string
	applier          applier
	cacheMu          sync.Mutex
	activeCacheFiles map[string]int
}

// Option 配置壁纸 Service。
type Option func(*Service)

// DefaultCacheDir 给装配处一个兜底；正常路径 main.go 会显式注入应用数据目录下的缓存目录。
func DefaultCacheDir() string {
	if userCache, err := os.UserCacheDir(); err == nil && userCache != "" {
		return filepath.Join(userCache, "interweave", "wallpapers")
	}
	return ""
}

// New 构造壁纸 Service；未注入缓存目录时使用用户缓存目录。
func New(options ...Option) *Service {
	service := &Service{
		cacheDir:         DefaultCacheDir(),
		applier:          setWallpaperFromFile,
		activeCacheFiles: make(map[string]int),
	}
	for _, option := range options {
		option(service)
	}
	return service
}

// WithStreamFetcher 注入壁纸下载的流式读取。main.go 装配；nil 时远程壁纸不可用。
func WithStreamFetcher(fetcher StreamFetcher) Option {
	return func(s *Service) { s.streamFetcher = fetcher }
}

// WithCacheDir 指定远程壁纸的缓存目录；main.go 按应用数据目录装配。
func WithCacheDir(dir string) Option {
	return func(s *Service) { s.cacheDir = dir }
}

// withApplier 注入包内壁纸设置 seam，供单测隔离宿主桌面且不进入 Wails bindings。
func withApplier(applier applier) Option {
	return func(s *Service) { s.applier = applier }
}

/*
 * SetWallpaper 把一张图像设为桌面壁纸（用户在右键菜单主动触发的受控 OS 入口）。
 *
 * location 是 file 来源的原始路径或 url 来源的原始链接。remote 为 true 时先经注入的
 * StreamFetcher 流式下载到壁纸缓存目录（按链接哈希缓存，不落临时目录之外的地方），
 * 再从缓存文件设置；为 false 时直接使用原路径——Interweave 引用外部内容而不接管它，
 * 设置壁纸不复制、不移动、不修改来源文件本身。
 */
func (s *Service) SetWallpaper(ctx context.Context, location string, remote bool) error {
	return s.SetWallpaperWithFetcher(ctx, location, remote, s.streamFetcher)
}

// SetWallpaperWithFetcher 允许后端调用方（如 MCP）注入独立的 SSRF 安全 StreamFetcher，
// 复用同一套 32 MiB 体积校验、图像解码防像素炸弹与 256 MiB LRU 缓存驱逐。
//
//wails:ignore
func (s *Service) SetWallpaperWithFetcher(ctx context.Context, location string, remote bool, fetcher StreamFetcher) error {
	if strings.TrimSpace(location) == "" {
		return fmt.Errorf("wallpaper: location is empty")
	}
	path := location
	var releaseCachePin func()
	if remote {
		downloaded, release, err := s.downloadWallpaper(ctx, location, fetcher)
		if err != nil {
			return err
		}
		path = downloaded
		releaseCachePin = release
		defer releaseCachePin()
	} else {
		info, err := os.Stat(path)
		if err != nil {
			return fmt.Errorf("wallpaper: source file is unreadable: %w", err)
		}
		if !info.Mode().IsRegular() {
			return fmt.Errorf("wallpaper: source is not a regular file")
		}
		if info.Size() > maxWallpaperBytes {
			return fmt.Errorf("wallpaper: %w", ErrWallpaperTooLarge)
		}
		if _, err := validateWallpaperImageFile(path); err != nil {
			return fmt.Errorf("wallpaper: %w", err)
		}
	}
	applier := s.applier
	if applier == nil {
		applier = setWallpaperFromFile
	}
	return applier(ctx, path)
}

// validateWallpaperImageFile 仅读取图像头（DecodeConfig）验证格式与像素边界，不分配全量像素缓冲。
func validateWallpaperImageFile(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", fmt.Errorf("open image: %w", err)
	}
	defer f.Close()

	cfg, format, err := image.DecodeConfig(f)
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrWallpaperInvalidImage, err)
	}
	if cfg.Width <= 0 || cfg.Height <= 0 {
		return "", ErrWallpaperInvalidImage
	}
	if cfg.Width > maxWallpaperDimension || cfg.Height > maxWallpaperDimension || int64(cfg.Width)*int64(cfg.Height) > maxWallpaperPixels {
		return "", fmt.Errorf("%w (%dx%d)", ErrWallpaperPixelLimit, cfg.Width, cfg.Height)
	}
	return strings.ToLower(format), nil
}

func wallpaperCachePrefix(location string) string {
	digest := sha256.Sum256([]byte(location))
	return hex.EncodeToString(digest[:8])
}

// imageFormatExts 将 Go image.DecodeConfig 格式名映射到受支持的扩展名列表（索引 0 为规范落盘扩展名）。
var imageFormatExts = map[string][]string{
	"jpeg": {".jpg", ".jpeg"},
	"png":  {".png"},
	"gif":  {".gif"},
	"webp": {".webp"},
	"bmp":  {".bmp"},
	"tiff": {".tiff", ".tif"},
}

func extForImageFormat(format string) string {
	if exts := imageFormatExts[strings.ToLower(format)]; len(exts) > 0 {
		return exts[0]
	}
	return ""
}

func extMatchesImageFormat(ext, format string) bool {
	exts := imageFormatExts[strings.ToLower(format)]
	return slices.Contains(exts, strings.ToLower(ext))
}

func wallpaperCacheName(location string) string {
	name := wallpaperCachePrefix(location)
	ext := ""
	if parsed, err := url.Parse(location); err == nil {
		ext = strings.ToLower(filepath.Ext(parsed.Path))
	}
	if !allowedWallpaperCacheExts[ext] {
		ext = ".png"
	}
	return name + ext
}

func wallpaperCacheNameForFormat(location, format string) string {
	if ext := extForImageFormat(format); ext != "" {
		return wallpaperCachePrefix(location) + ext
	}
	return wallpaperCacheName(location)
}

func (s *Service) pinCacheFileLocked(base string) func() {
	if s.activeCacheFiles == nil {
		s.activeCacheFiles = make(map[string]int)
	}
	s.activeCacheFiles[base]++
	return func() {
		s.cacheMu.Lock()
		if s.activeCacheFiles[base] <= 1 {
			delete(s.activeCacheFiles, base)
		} else {
			s.activeCacheFiles[base]--
		}
		s.cacheMu.Unlock()
	}
}

func (s *Service) inspectCachedWallpaperLocked(path string) (string, bool) {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxWallpaperBytes {
		return "", false
	}
	format, err := validateWallpaperImageFile(path)
	if err != nil {
		return "", false
	}
	return format, true
}

func (s *Service) cleanupUnpinnedSiblingCachesLocked(candidates []string, keepBase string) {
	for _, sibling := range candidates {
		if sibling == keepBase || s.activeCacheFiles[sibling] > 0 {
			continue
		}
		siblingPath := filepath.Join(s.cacheDir, sibling)
		if info, err := os.Lstat(siblingPath); err == nil && info.Mode().IsRegular() {
			_ = os.Remove(siblingPath)
		}
	}
}

func (s *Service) findValidCachedWallpaperLocked(location string) (string, string, bool) {
	prefix := wallpaperCachePrefix(location)
	hinted := wallpaperCacheName(location)
	candidates := make([]string, 0, len(canonicalWallpaperExts)+1)
	seen := make(map[string]bool, len(canonicalWallpaperExts)+1)
	addCandidate := func(base string) {
		if !seen[base] {
			seen[base] = true
			candidates = append(candidates, base)
		}
	}
	addCandidate(hinted)
	for _, ext := range canonicalWallpaperExts {
		addCandidate(prefix + ext)
	}

	for _, base := range candidates {
		path := filepath.Join(s.cacheDir, base)
		if _, err := os.Lstat(path); err != nil {
			continue
		}
		format, ok := s.inspectCachedWallpaperLocked(path)
		if !ok {
			if s.activeCacheFiles[base] == 0 {
				_ = os.Remove(path)
			}
			continue
		}
		if extMatchesImageFormat(filepath.Ext(base), format) {
			s.cleanupUnpinnedSiblingCachesLocked(candidates, base)
			return path, base, true
		}
		// 历史缓存后缀与实际图像格式不符（如无后缀链接落成了 .png 实为 JPEG）：原地更正后缀避免 OS 壁纸 API 误判。
		canonicalBase := wallpaperCacheNameForFormat(location, format)
		canonicalPath := filepath.Join(s.cacheDir, canonicalBase)
		// 若规范目标文件已存在且合法，优先复用它并清理未钉住的旧错配文件。
		if existingFormat, ok := s.inspectCachedWallpaperLocked(canonicalPath); ok && extMatchesImageFormat(filepath.Ext(canonicalBase), existingFormat) {
			if s.activeCacheFiles[base] == 0 {
				_ = os.Remove(path)
			}
			return canonicalPath, canonicalBase, true
		}
		// 任一路径正被并发 applier 钉住时不得重命名或删除，直接沿用当前有效文件。
		if s.activeCacheFiles[base] > 0 || s.activeCacheFiles[canonicalBase] > 0 {
			return path, base, true
		}
		if err := os.Rename(path, canonicalPath); err == nil {
			return canonicalPath, canonicalBase, true
		}
		_ = os.Remove(path)
	}
	return "", "", false
}

func (s *Service) downloadWallpaper(ctx context.Context, location string, fetcher StreamFetcher) (string, func(), error) {
	if fetcher == nil {
		return "", nil, fmt.Errorf("wallpaper: downloader is not available")
	}
	if s.cacheDir == "" {
		return "", nil, fmt.Errorf("wallpaper: cache directory is not configured")
	}
	if err := os.MkdirAll(s.cacheDir, 0o755); err != nil {
		return "", nil, fmt.Errorf("wallpaper: prepare cache directory: %w", err)
	}

	// 先在锁内检查缓存命中：校验常规文件（Lstat 防符号链接）、体积上限与图像头完整性；损坏则清理重下。
	s.cacheMu.Lock()
	if cachedPath, cachedBase, ok := s.findValidCachedWallpaperLocked(location); ok {
		now := time.Now()
		_ = os.Chtimes(cachedPath, now, now)
		release := s.pinCacheFileLocked(cachedBase)
		s.cacheMu.Unlock()
		return cachedPath, release, nil
	}
	s.cacheMu.Unlock()

	// 网络下载在锁外执行，避免阻塞其他壁纸的缓存命中与驱逐；为下载施加超时预算。
	downloadCtx, cancel := context.WithTimeout(ctx, wallpaperDownloadTimeout)
	defer cancel()
	reader, err := fetcher(downloadCtx, location)
	if err != nil {
		return "", nil, fmt.Errorf("wallpaper: download failed: %w", err)
	}
	defer reader.Close()

	temp, err := os.CreateTemp(s.cacheDir, "wallpaper-*.part")
	if err != nil {
		return "", nil, fmt.Errorf("wallpaper: create temp file: %w", err)
	}
	tempPath := temp.Name()
	written, copyErr := io.Copy(temp, io.LimitReader(reader, maxWallpaperBytes+1))
	closeErr := temp.Close()
	if copyErr != nil || closeErr != nil {
		_ = os.Remove(tempPath)
		return "", nil, fmt.Errorf("wallpaper: save download: %v", firstError(copyErr, closeErr))
	}
	if written > maxWallpaperBytes {
		_ = os.Remove(tempPath)
		return "", nil, fmt.Errorf("wallpaper: %w", ErrWallpaperTooLarge)
	}
	format, err := validateWallpaperImageFile(tempPath)
	if err != nil {
		_ = os.Remove(tempPath)
		return "", nil, fmt.Errorf("wallpaper: %w", err)
	}

	cacheBase := wallpaperCacheNameForFormat(location, format)
	final := filepath.Join(s.cacheDir, cacheBase)

	// 落盘改名与 LRU 驱逐在 cacheMu 保护下串行执行，并钉住在用缓存文件防止被并发驱逐。
	s.cacheMu.Lock()
	defer s.cacheMu.Unlock()
	if existingFormat, ok := s.inspectCachedWallpaperLocked(final); ok && extMatchesImageFormat(filepath.Ext(cacheBase), existingFormat) {
		_ = os.Remove(tempPath)
		now := time.Now()
		_ = os.Chtimes(final, now, now)
		release := s.pinCacheFileLocked(cacheBase)
		return final, release, nil
	}
	if err := os.Rename(tempPath, final); err != nil {
		_ = os.Remove(tempPath)
		return "", nil, fmt.Errorf("wallpaper: finalize cache file: %w", err)
	}
	release := s.pinCacheFileLocked(cacheBase)
	evictWallpaperCacheLRU(s.cacheDir, maxWallpaperCacheBytes, s.activeCacheFiles)
	return final, release, nil
}

// evictWallpaperCacheLRU 当缓存目录总占用超出 limitBytes 时按 mtime 从旧到新清理，跳过 pinned 集合中正在应用的缓存文件。
func evictWallpaperCacheLRU(cacheDir string, limitBytes int64, pinned map[string]int) {
	entries, err := os.ReadDir(cacheDir)
	if err != nil {
		return
	}
	type cacheFile struct {
		name    string
		size    int64
		modTime time.Time
	}
	var files []cacheFile
	var total int64
	for _, entry := range entries {
		if entry.IsDir() || strings.HasSuffix(entry.Name(), ".part") {
			continue
		}
		info, err := entry.Info()
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		total += info.Size()
		files = append(files, cacheFile{
			name:    entry.Name(),
			size:    info.Size(),
			modTime: info.ModTime(),
		})
	}
	if total <= limitBytes {
		return
	}
	sort.Slice(files, func(i, j int) bool {
		return files[i].modTime.Before(files[j].modTime)
	})
	for _, f := range files {
		if total <= limitBytes {
			break
		}
		if pinned[f.name] > 0 {
			continue
		}
		if err := os.Remove(filepath.Join(cacheDir, f.name)); err == nil {
			total -= f.size
		}
	}
}

func firstError(errs ...error) error {
	for _, err := range errs {
		if err != nil {
			return err
		}
	}
	return nil
}
