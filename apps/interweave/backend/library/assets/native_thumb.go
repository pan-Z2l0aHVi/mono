package assets

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets/nativethumb"
)

// nativeThumbMode 选择平台原生缩略图的提取方式：静态候选、视频抽帧或 PDF 首页渲染。
type nativeThumbMode uint8

const (
	nativeThumbStill nativeThumbMode = iota
	nativeThumbVideoFrame
	nativeThumbPDFPage
)

// nativeThumbnailExtractor 是本地文件原生缩略图提取的兼容抽象（供既有单测注入 fake）。
type nativeThumbnailExtractor func(ctx context.Context, originalPath string, mode nativeThumbMode, maxEdge int) ([]byte, error)

// nativeInputThumbnailExtractor 是统一支持本地文件、受控 Loopback URL 与内存字节的原生提取注入点。
type nativeInputThumbnailExtractor func(ctx context.Context, in nativethumb.Input, mode nativethumb.Mode, maxEdge int) ([]byte, error)

// extractNativeThumbnailFn 是本地文件原生提取的包级注入点；生产代码不得在运行期改写。
var extractNativeThumbnailFn nativeThumbnailExtractor = extractNativeFileDefault

// extractNativeInputFn 是统一原生提取的包级注入点（默认委托 nativethumb.Extract）；生产代码不得在运行期改写。
var extractNativeInputFn nativeInputThumbnailExtractor = extractNativeInputDefault

// closeNativeThumbnailResourcesFn 在 ThumbnailStore.Close() 时回收平台原生后台资源（如 Windows STA/MTA worker 池）。
var closeNativeThumbnailResourcesFn = nativethumb.Close

func extractNativeFileDefault(ctx context.Context, originalPath string, mode nativeThumbMode, maxEdge int) ([]byte, error) {
	return extractNativeInputFn(ctx, nativethumb.Input{FilePath: originalPath}, toNativeThumbMode(mode), maxEdge)
}

// errPlatformNativeUnsupported 标识当前平台尚未实现对应的原生提取能力，保留 ErrUnsupportedThumbnail 语义以便调用方统一降级。
var errPlatformNativeUnsupported = fmt.Errorf("platform native thumbnail unsupported: %w", ErrUnsupportedThumbnail)

func extractNativeInputDefault(ctx context.Context, in nativethumb.Input, mode nativethumb.Mode, maxEdge int) ([]byte, error) {
	data, err := nativethumb.Extract(ctx, in, mode, maxEdge)
	if errors.Is(err, nativethumb.ErrPlatformUnsupported) {
		return nil, errPlatformNativeUnsupported
	}
	if errors.Is(err, nativethumb.ErrUnsupported) {
		return nil, ErrUnsupportedThumbnail
	}
	return data, err
}

func toNativeThumbMode(mode nativeThumbMode) nativethumb.Mode {
	switch mode {
	case nativeThumbVideoFrame:
		return nativethumb.ModeVideoFrame
	case nativeThumbPDFPage:
		return nativethumb.ModePDFPage
	default:
		return nativethumb.ModeStill
	}
}

func closeNativeThumbnailResources(drainTimeout time.Duration) {
	if closeNativeThumbnailResourcesFn != nil {
		closeNativeThumbnailResourcesFn(drainTimeout)
	}
}
