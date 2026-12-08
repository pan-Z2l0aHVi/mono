//go:build !darwin && !windows && !linux

package nativethumb

import (
	"context"
	"time"
)

func extractPlatform(_ context.Context, _ Input, _ Mode, _ int) ([]byte, error) {
	return nil, ErrPlatformUnsupported
}

func closePlatform(_ time.Duration) {}
