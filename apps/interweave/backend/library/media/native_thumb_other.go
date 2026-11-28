//go:build !darwin && !windows

package media

import (
	"context"
	"time"
)

func extractNativeThumbnailPlatform(_ context.Context, _ string, _ bool, _ int) ([]byte, error) {
	return nil, ErrUnsupportedThumbnail
}

func closeNativeThumbnailResourcesPlatform(_ time.Duration) {}
