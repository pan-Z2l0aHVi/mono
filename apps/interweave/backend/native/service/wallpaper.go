package service

import (
	"context"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/wallpaper"
)

// StreamFetcher 是壁纸下载用的流式读取口：HTTP 边界在 remote，native 只持有一个注入的函数，
// 不 import remote。实现方负责超时预算（remote.Fetcher 的 10 秒总时限）。
type StreamFetcher = wallpaper.StreamFetcher

var (
	// ErrWallpaperTooLarge 表示壁纸文件或远端下载体积超过 32 MiB 上限。
	ErrWallpaperTooLarge = wallpaper.ErrWallpaperTooLarge
	// ErrWallpaperInvalidImage 表示壁纸文件不是合法的受支持图像格式。
	ErrWallpaperInvalidImage = wallpaper.ErrWallpaperInvalidImage
	// ErrWallpaperPixelLimit 表示壁纸图像分辨率超过安全上限（防像素炸弹）。
	ErrWallpaperPixelLimit = wallpaper.ErrWallpaperPixelLimit
)

// OSServiceOption 配置 OSService；壁纸相关选项转发给 wallpaper.Service。
type OSServiceOption func(*OSService)

// WithStreamFetcher 注入壁纸下载的流式读取。main.go 装配；nil 时远程壁纸不可用。
func WithStreamFetcher(fetcher StreamFetcher) OSServiceOption {
	return func(s *OSService) {
		s.streamFetcher = fetcher
		s.wallpaperOptions = append(s.wallpaperOptions, wallpaper.WithStreamFetcher(fetcher))
	}
}

// WithWallpaperCacheDir 指定远程壁纸的缓存目录；main.go 按应用数据目录装配。
func WithWallpaperCacheDir(dir string) OSServiceOption {
	return func(s *OSService) {
		s.wallpaperOptions = append(s.wallpaperOptions, wallpaper.WithCacheDir(dir))
	}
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
	return s.wallpaper.SetWallpaper(ctx, location, remote)
}

// SetWallpaperWithFetcher 允许后端调用方（如 MCP）注入独立的 SSRF 安全 StreamFetcher，
// 复用同一套 32 MiB 体积校验、图像解码防像素炸弹与 256 MiB LRU 缓存驱逐。
//
//wails:ignore
func (s *OSService) SetWallpaperWithFetcher(ctx context.Context, location string, remote bool, fetcher StreamFetcher) error {
	return s.wallpaper.SetWallpaperWithFetcher(ctx, location, remote, fetcher)
}
