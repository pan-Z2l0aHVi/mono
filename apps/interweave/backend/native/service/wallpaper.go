package service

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
	"regexp"
	"sort"
	"strings"
	"time"

	_ "golang.org/x/image/bmp"
	_ "golang.org/x/image/tiff"
	_ "golang.org/x/image/webp"
)

const (
	maxWallpaperBytes      = 32 << 20    // 32 MiB 单张壁纸上限
	maxWallpaperDimension  = 16384       // 单边最大像素
	maxWallpaperPixels     = 100_000_000 // 100 MP 像素炸弹上限
	maxWallpaperCacheBytes = 256 << 20   // 256 MiB 远程壁纸缓存 LRU 上限
)

var (
	// ErrWallpaperTooLarge 表示壁纸文件或远端下载体积超过 32 MiB 上限。
	ErrWallpaperTooLarge = errors.New("wallpaper exceeds 32 MiB size limit")
	// ErrWallpaperInvalidImage 表示壁纸文件不是合法的受支持图像格式。
	ErrWallpaperInvalidImage = errors.New("wallpaper is not a valid supported image")
	// ErrWallpaperPixelLimit 表示壁纸图像分辨率超过安全上限（防像素炸弹）。
	ErrWallpaperPixelLimit = errors.New("wallpaper image dimensions exceed safety limit")
)

// StreamFetcher 是壁纸下载用的流式读取口：HTTP 边界在 remote，native 只持有一个注入的函数，
// 不 import remote。实现方负责超时预算（remote.Fetcher 的 10 秒总时限）。
type StreamFetcher func(ctx context.Context, url string) (io.ReadCloser, error)

type wallpaperApplier func(ctx context.Context, path string) error

type OSServiceOption func(*OSService)

// WithStreamFetcher 注入壁纸下载的流式读取。main.go 装配；nil 时远程壁纸不可用。
func WithStreamFetcher(fetcher StreamFetcher) OSServiceOption {
	return func(s *OSService) { s.streamFetcher = fetcher }
}

// WithWallpaperCacheDir 指定远程壁纸的缓存目录；main.go 按应用数据目录装配。
func WithWallpaperCacheDir(dir string) OSServiceOption {
	return func(s *OSService) { s.wallpaperCacheDir = dir }
}

// withWallpaperApplier 注入包内壁纸设置 seam，供单测隔离宿主桌面且不进入 Wails bindings。
func withWallpaperApplier(applier wallpaperApplier) OSServiceOption {
	return func(s *OSService) { s.wallpaperApplier = applier }
}

/*
 * SetWallpaper 把一张图像设为桌面壁纸（用户在右键菜单主动触发的受控 OS 入口）。
 *
 * location 是 file 来源的原始路径或 url 来源的原始链接。remote 为 true 时先经注入的
 * StreamFetcher 流式下载到壁纸缓存目录（按链接哈希缓存，不落临时目录之外的地方），
 * 再从缓存文件设置；为 false 时直接使用原路径——Interweave 引用外部内容而不接管它，
 * 设置壁纸不复制、不移动、不修改来源文件本身。
 */
func (s *OSService) SetWallpaper(ctx context.Context, location string, remote bool) error {
	return s.SetWallpaperWithFetcher(ctx, location, remote, s.streamFetcher)
}

// SetWallpaperWithFetcher 允许后端调用方（如 MCP）注入独立的 SSRF 安全 StreamFetcher，
// 复用同一套 32 MiB 体积校验、图像解码防像素炸弹与 256 MiB LRU 缓存驱逐。
//
//wails:ignore
func (s *OSService) SetWallpaperWithFetcher(ctx context.Context, location string, remote bool, fetcher StreamFetcher) error {
	if strings.TrimSpace(location) == "" {
		return fmt.Errorf("wallpaper: location is empty")
	}
	path := location
	if remote {
		downloaded, err := s.downloadWallpaper(ctx, location, fetcher)
		if err != nil {
			return err
		}
		path = downloaded
	} else {
		info, err := os.Stat(path)
		if err != nil {
			return fmt.Errorf("wallpaper: source file is unreadable: %w", err)
		}
		if info.IsDir() {
			return fmt.Errorf("wallpaper: source is a directory")
		}
		if info.Size() > maxWallpaperBytes {
			return fmt.Errorf("wallpaper: %w", ErrWallpaperTooLarge)
		}
		if err := validateWallpaperImageFile(path); err != nil {
			return fmt.Errorf("wallpaper: %w", err)
		}
	}
	applier := s.wallpaperApplier
	if applier == nil {
		applier = setWallpaperFromFile
	}
	return applier(ctx, path)
}

// validateWallpaperImageFile 仅读取图像头（DecodeConfig）验证格式与像素边界，不分配全量像素缓冲。
func validateWallpaperImageFile(path string) error {
	f, err := os.Open(path)
	if err != nil {
		return fmt.Errorf("open image: %w", err)
	}
	defer f.Close()

	cfg, _, err := image.DecodeConfig(f)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrWallpaperInvalidImage, err)
	}
	if cfg.Width <= 0 || cfg.Height <= 0 {
		return ErrWallpaperInvalidImage
	}
	if cfg.Width > maxWallpaperDimension || cfg.Height > maxWallpaperDimension || int64(cfg.Width)*int64(cfg.Height) > maxWallpaperPixels {
		return fmt.Errorf("%w (%dx%d)", ErrWallpaperPixelLimit, cfg.Width, cfg.Height)
	}
	return nil
}

// wallpaperExtPattern 收敛缓存文件扩展名：只留字母数字点，防路径拼接意外。
var wallpaperExtPattern = regexp.MustCompile(`^[A-Za-z0-9.]{1,8}$`)

func wallpaperCacheName(location string) string {
	digest := sha256.Sum256([]byte(location))
	name := hex.EncodeToString(digest[:8])
	ext := ""
	if parsed, err := url.Parse(location); err == nil {
		ext = strings.ToLower(filepath.Ext(parsed.Path))
	}
	if !wallpaperExtPattern.MatchString(ext) || ext == "." {
		ext = ".png"
	}
	return name + ext
}

func (s *OSService) downloadWallpaper(ctx context.Context, location string, fetcher StreamFetcher) (string, error) {
	if fetcher == nil {
		return "", fmt.Errorf("wallpaper: downloader is not available")
	}
	if s.wallpaperCacheDir == "" {
		return "", fmt.Errorf("wallpaper: cache directory is not configured")
	}
	if err := os.MkdirAll(s.wallpaperCacheDir, 0o755); err != nil {
		return "", fmt.Errorf("wallpaper: prepare cache directory: %w", err)
	}
	final := filepath.Join(s.wallpaperCacheDir, wallpaperCacheName(location))
	if info, err := os.Stat(final); err == nil && !info.IsDir() {
		// 同一链接已有缓存：命中时刷新 mtime 维持 LRU 活跃度。
		now := time.Now()
		_ = os.Chtimes(final, now, now)
		return final, nil
	}

	reader, err := fetcher(ctx, location)
	if err != nil {
		return "", fmt.Errorf("wallpaper: download failed: %w", err)
	}
	defer reader.Close()

	temp, err := os.CreateTemp(s.wallpaperCacheDir, "wallpaper-*.part")
	if err != nil {
		return "", fmt.Errorf("wallpaper: create temp file: %w", err)
	}
	tempPath := temp.Name()
	written, copyErr := io.Copy(temp, io.LimitReader(reader, maxWallpaperBytes+1))
	closeErr := temp.Close()
	if copyErr != nil || closeErr != nil {
		_ = os.Remove(tempPath)
		return "", fmt.Errorf("wallpaper: save download: %v", firstError(copyErr, closeErr))
	}
	if written > maxWallpaperBytes {
		_ = os.Remove(tempPath)
		return "", fmt.Errorf("wallpaper: %w", ErrWallpaperTooLarge)
	}
	if err := validateWallpaperImageFile(tempPath); err != nil {
		_ = os.Remove(tempPath)
		return "", fmt.Errorf("wallpaper: %w", err)
	}
	// 临时文件原子改名成缓存名：中断不会留下半个壁纸文件被误用。
	if err := os.Rename(tempPath, final); err != nil {
		_ = os.Remove(tempPath)
		return "", fmt.Errorf("wallpaper: finalize cache file: %w", err)
	}
	evictWallpaperCacheLRU(s.wallpaperCacheDir, maxWallpaperCacheBytes, filepath.Base(final))
	return final, nil
}

// evictWallpaperCacheLRU 当缓存目录总占用超出 limitBytes 时按 mtime 从旧到新清理，保留刚写入的 keepBase。
func evictWallpaperCacheLRU(cacheDir string, limitBytes int64, keepBase string) {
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
		if f.name == keepBase {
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
