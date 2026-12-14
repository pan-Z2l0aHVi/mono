package assets

import (
	"bytes"
	"context"
	"os"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/formatprobe"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// ProbeFileMediaMeta 提取本地图片、视频或音频的展示字段。
// 纯 Go 容器解析优先；视频宽高缺失时回退平台原生视频抽帧。
func ProbeFileMediaMeta(ctx context.Context, path string, kind storage.ResourceKind) (core.MediaProbe, bool) {
	if path == "" {
		return core.MediaProbe{}, false
	}
	if kind != storage.ResourceKindImage && kind != storage.ResourceKindVideo && kind != storage.ResourceKindAudio {
		return core.MediaProbe{}, false
	}

	if statInfo, err := os.Stat(path); err != nil || core.IsCloudPlaceholder(statInfo) {
		return core.MediaProbe{}, false
	}
	f, err := os.Open(path)
	if err != nil {
		return core.MediaProbe{}, false
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return core.MediaProbe{}, false
	}
	desc, ok := formatprobe.Probe(f, info.Size())
	res := core.MediaProbe{
		Meta: core.MediaMeta{
			Width:      desc.Width,
			Height:     desc.Height,
			DurationMs: desc.DurationMs,
		},
		VideoTrack: desc.VideoTrack,
	}

	switch kind {
	case storage.ResourceKindImage:
		if ok && res.Meta.Width > 0 && res.Meta.Height > 0 {
			return res, true
		}
		if data, err := extractNativeThumbnailFn(ctx, path, nativeThumbStill, thumbnailMaxEdge); err == nil && len(data) > 0 {
			if w, h, ok := imageDimensions(data); ok {
				res.Meta.Width, res.Meta.Height = w, h
				return res, true
			}
		}
		return core.MediaProbe{}, false

	case storage.ResourceKindVideo:
		if ok && (res.VideoTrack == formatprobe.VideoTrackAbsent || (res.Meta.Width > 0 && res.Meta.Height > 0)) {
			return res, true
		}
		if data, err := extractNativeThumbnailFn(ctx, path, nativeThumbVideoFrame, thumbnailMaxEdge); err == nil && len(data) > 0 {
			if w, h, ok := imageDimensions(data); ok {
				res.Meta.Width, res.Meta.Height = w, h
				res.VideoTrack = formatprobe.VideoTrackPresent
				return res, true
			}
		}
		return res, ok

	case storage.ResourceKindAudio:
		return res, ok && res.Meta.DurationMs > 0
	}
	return core.MediaProbe{}, false
}

func imageDimensions(data []byte) (int, int, bool) {
	desc, ok := formatprobe.Probe(bytes.NewReader(data), int64(len(data)))
	if !ok || desc.Width <= 0 || desc.Height <= 0 {
		return 0, 0, false
	}
	return desc.Width, desc.Height, true
}
