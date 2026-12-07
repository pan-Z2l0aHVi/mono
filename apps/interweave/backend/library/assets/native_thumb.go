package assets

import (
	"context"
	"time"
)

// nativeThumbMode 选择平台原生缩略图的提取方式：静态候选或视频抽帧。
type nativeThumbMode uint8

const (
	nativeThumbStill nativeThumbMode = iota
	nativeThumbVideoFrame
)

// nativeThumbnailExtractor 是平台原生缩略图提取的统一抽象（单测可替换为 fake 实现）。
type nativeThumbnailExtractor func(ctx context.Context, originalPath string, mode nativeThumbMode, maxEdge int) ([]byte, error)

// extractNativeThumbnailFn 是原生缩略图提取的包级注入点；生产代码不得在运行期改写。
var extractNativeThumbnailFn nativeThumbnailExtractor = extractNativeThumbnailPlatform

// closeNativeThumbnailResourcesFn 在 ThumbnailStore.Close() 时回收平台原生后台资源（如 Windows STA worker 池）。
var closeNativeThumbnailResourcesFn = closeNativeThumbnailResourcesPlatform

func closeNativeThumbnailResources(drainTimeout time.Duration) {
	if closeNativeThumbnailResourcesFn != nil {
		closeNativeThumbnailResourcesFn(drainTimeout)
	}
}
