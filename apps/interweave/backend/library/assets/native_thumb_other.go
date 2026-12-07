//go:build !darwin && !windows && !linux

package assets

import (
	"context"
	"time"
)

func extractNativeThumbnailPlatform(_ context.Context, _ string, _ nativeThumbMode, _ int) ([]byte, error) {
	return nil, ErrUnsupportedThumbnail
}

func closeNativeThumbnailResourcesPlatform(_ time.Duration) {}
