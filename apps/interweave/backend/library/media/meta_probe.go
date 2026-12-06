package media

import (
	"context"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/mediaprobe"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
)

// ProbeFileMediaMeta 提取本地图像或视频文件的展示宽高与时长元数据。
// 优先使用跨平台纯 Go 容器/图像头解析；遇到 HEIC/AVIF/WMV 等原生格式时回落平台缩略图解码获取等比宽高。
func ProbeFileMediaMeta(ctx context.Context, path string, isVideo bool) (core.MediaMeta, bool) {
	if path == "" {
		return core.MediaMeta{}, false
	}
	if !isVideo {
		if w, h, ok := mediaprobe.ProbeImageFile(path); ok {
			return core.MediaMeta{Width: w, Height: h}, true
		}
		if data, err := extractNativeThumbnailFn(ctx, path, false, thumbnailMaxEdge); err == nil && len(data) > 0 {
			if w, h, ok := mediaprobe.ProbeImageBytes(data); ok {
				return core.MediaMeta{Width: w, Height: h}, true
			}
		}
		return core.MediaMeta{}, false
	}

	if vm, ok := mediaprobe.ProbeVideoFile(path); ok {
		return core.MediaMeta{
			Width:      vm.Width,
			Height:     vm.Height,
			DurationMs: vm.DurationMs,
		}, true
	}
	if data, err := extractNativeThumbnailFn(ctx, path, true, thumbnailMaxEdge); err == nil && len(data) > 0 {
		if w, h, ok := mediaprobe.ProbeImageBytes(data); ok {
			return core.MediaMeta{Width: w, Height: h}, true
		}
	}
	return core.MediaMeta{}, false
}
