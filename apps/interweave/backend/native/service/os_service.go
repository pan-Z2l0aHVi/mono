package service

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

// 将操作系统能力限制在明确、可审查的桌面入口。壁纸下载与缓存目录由 main.go 装配（见 wallpaper.go）。
type OSService struct {
	streamFetcher     StreamFetcher
	wallpaperCacheDir string
	wallpaperApplier  wallpaperApplier
	cacheMu           sync.Mutex
	activeCacheFiles  map[string]int
}

// 保持原生能力与 Wails 注册边界集中。
func NewOSService(options ...OSServiceOption) *OSService {
	service := &OSService{
		wallpaperCacheDir: defaultWallpaperCacheDir(),
		wallpaperApplier:  setWallpaperFromFile,
		activeCacheFiles:  make(map[string]int),
	}
	for _, option := range options {
		option(service)
	}
	return service
}

// defaultWallpaperCacheDir 给装配处一个兜底；正常路径 main.go 会显式注入应用数据目录下的缓存目录。
func defaultWallpaperCacheDir() string {
	if userCache, err := os.UserCacheDir(); err == nil && userCache != "" {
		return filepath.Join(userCache, "interweave", "wallpapers")
	}
	return ""
}

// 始终交还给系统默认应用，Interweave 不接管外部内容。
func (s *OSService) OpenExternal(ctx context.Context, target string) error {
	if strings.TrimSpace(target) == "" {
		return fmt.Errorf("target path or URL cannot be empty")
	}
	return openExternalPlatform(ctx, target)
}

// 只定位外部文件，不修改文件系统内容。
func (s *OSService) ShowInFileManager(ctx context.Context, filePath string) error {
	if strings.TrimSpace(filePath) == "" {
		return fmt.Errorf("file path cannot be empty")
	}
	return showInFileManagerPlatform(ctx, filePath)
}
