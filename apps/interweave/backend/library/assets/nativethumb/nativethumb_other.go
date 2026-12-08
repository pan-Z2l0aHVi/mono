//go:build !darwin && !windows

package nativethumb

import (
	"context"
	"time"
)

func extractPlatform(_ context.Context, _ Input, _ Mode, _ int) ([]byte, error) {
	return nil, ErrUnsupported
}

func closePlatform(_ time.Duration) {}
