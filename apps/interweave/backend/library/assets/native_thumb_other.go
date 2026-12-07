//go:build !darwin && !windows

package assets

import (
	"context"
	"time"
)

func extractNativeThumbnailPlatform(_ context.Context, _ string, _ nativeThumbMode, _ int) ([]byte, error) {
	return nil, ErrUnsupportedThumbnail
}

func closeNativeThumbnailResourcesPlatform(_ time.Duration) {}
