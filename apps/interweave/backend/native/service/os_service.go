package service

import (
	"context"
	"fmt"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/download"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/opener"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/wallpaper"
)

// 将操作系统能力限制在明确、可审查的桌面入口。壁纸下载与缓存目录由 main.go 装配（见 wallpaper.go）。
type OSService struct {
	wallpaper            *wallpaper.Service
	wallpaperOptions     []wallpaper.Option
	streamFetcher        StreamFetcher
	downloadFetcher      StreamFetcher
	downloadMetaFetcher  download.MetaStreamFetcher
	downloadEventEmitter func(name string, data any)
	webPreview           WebPreviewController
}

// 保持原生能力与 Wails 注册边界集中。
func NewOSService(options ...OSServiceOption) *OSService {
	service := &OSService{}
	for _, option := range options {
		option(service)
	}
	service.wallpaper = wallpaper.New(service.wallpaperOptions...)
	return service
}

// 始终交还给系统默认应用，Interweave 不接管外部内容。
func (s *OSService) OpenExternal(ctx context.Context, target string) error {
	if strings.TrimSpace(target) == "" {
		return fmt.Errorf("target path or URL cannot be empty")
	}
	return opener.OpenExternal(ctx, target)
}

// 只定位外部文件，不修改文件系统内容。
func (s *OSService) ShowInFileManager(ctx context.Context, filePath string) error {
	if strings.TrimSpace(filePath) == "" {
		return fmt.Errorf("file path cannot be empty")
	}
	return opener.ShowInFileManager(ctx, filePath)
}
